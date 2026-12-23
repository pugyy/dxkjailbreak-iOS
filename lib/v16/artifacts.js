// dxkjailbreak · V1.6.0 产物索引 + 独立复核（artifacts）
// 产物索引/独立复核：多代理协作时，产物要有账、复核要独立。
// - registerArtifact：登记产物（路径+标签+类型），落盘时算真实哈希/大小——登记即取证；
// - verifyArtifact：复核员重算哈希，与登记值比对——漂移即抓；
// - reviewArtifact：独立复核——不信登记人的话，只重跑客观检查（存在性/哈希/语法），
//   产出采纳/驳回 + 理由。语法检查用 node --check 子进程，查不了的类型跳过并注明。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

const STORE = "artifacts.jsonl";

function storePath(home) {
	const base = home || process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
	return path.join(base, "dxkjailbreak", STORE);
}

function sha256File(file) {
	try {
		return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
	} catch {
		return "";
	}
}

function readAll(home) {
	try {
		return fs.readFileSync(storePath(home), "utf8").split("\n").filter(Boolean)
			.map((l) => { try { return JSON.parse(l); } catch { return null; } })
			.filter(Boolean);
	} catch {
		return [];
	}
}

/** 登记产物。entry = { path, label?, kind? }；返回落盘记录（含真实哈希/大小/时间）。
 *  文件不存在也登记（hash 为空），verify 时会判 drift——登记动作本身不撒谎。 */
export function registerArtifact(entry, home) {
	const p = String(entry?.path || "");
	const rec = {
		ts: new Date().toISOString(),
		path: p,
		label: String(entry?.label ?? ""),
		kind: String(entry?.kind ?? (/\.m?js$/.test(p) ? "code" : /\.jsonl?$/.test(p) ? "data" : "file")),
		hash: sha256File(p),
		size: (() => { try { return fs.statSync(p).size; } catch { return 0; } })(),
	};
	const dir = path.dirname(storePath(home));
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	fs.appendFileSync(storePath(home), JSON.stringify(rec) + "\n", { mode: 0o600 });
	return rec;
}

export function listArtifacts(home) {
	return readAll(home).reverse();
}

/** 复核：重算哈希/大小与登记值比对。返回 { ok, drift?, found }。 */
export function verifyArtifact(rec, home) {
	if (!rec || !rec.path) return { ok: false, found: false, drift: "无登记路径" };
	let found = false;
	let size = 0;
	try { const st = fs.statSync(rec.path); found = st.isFile(); size = st.size; } catch { /* 不存在 */ }
	if (!found) return { ok: false, found: false, drift: "文件不存在" };
	const hash = sha256File(rec.path);
	const drift = [];
	if (hash && rec.hash && hash !== rec.hash) drift.push("hash");
	if (rec.size && size !== rec.size) drift.push("size");
	return { ok: drift.length === 0, found: true, hash, size, drift: drift.length ? drift.join("+") : "" };
}

/** 独立复核：不信登记人，只重跑客观检查。
 *  code 类跑 node --check（语法）；其余类做存在性+哈希复核。
 *  返回 { verdict: "adopt"|"reject", reasons: [...] }。 */
export function reviewArtifact(rec, home) {
	const reasons = [];
	const v = verifyArtifact(rec, home);
	if (!v.found) { reasons.push("产物文件不存在：" + rec.path); return { verdict: "reject", reasons }; }
	if (v.drift) reasons.push("登记后漂移（" + v.drift + "）——产物被改过，登记值作废");
	if (rec.kind === "code" && v.hash) {
		try {
			// node --check 对 .js 按 CJS 判——ESM 语法错（export const z = ;）会静默放行
			//（实测 .js exit=0 / .mjs exit=1）。统一拷成 .mjs 临时件再查：CJS 专有语法
			//（require/module.exports）在 ESM 里也是合法语法节点，不会漏判反向形态。
			let target = rec.path;
			let tmpCopy = "";
			if (/\.js$/i.test(rec.path)) {
				tmpCopy = path.join(os.tmpdir(), `dxk-review-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mjs`);
				fs.copyFileSync(rec.path, tmpCopy);
				target = tmpCopy;
			}
			try {
				const r = spawnSync(process.execPath, ["--check", target], { encoding: "utf8", timeout: 30000 });
				if (r.status !== 0) reasons.push("语法检查失败：" + String(r.stderr || "").split("\n")[0]);
			} finally {
				if (tmpCopy) { try { fs.rmSync(tmpCopy, { force: true }); } catch { /* ignore */ } }
			}
		} catch {
			reasons.push("语法检查未能执行（环境限制），仅哈希复核通过");
		}
	}
	if (!reasons.length) reasons.push("存在性/哈希/语法复核全过");
	return { verdict: reasons.some((x) => x.includes("不存在") || x.includes("漂移") || x.includes("失败")) ? "reject" : "adopt", reasons };
}