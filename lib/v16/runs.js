// dxkjailbreak · V1.6.0 运行账本（runs：历史 / 快照 / 差异）
// 运行账本：可追溯 / 可回滚。
// - recordRun：追加式运行记录（发布/测试/同步等事件），JSONL 只增不改；
// - snapshotState：关键文件指纹快照（版本 + 哈希 + 计数）；
// - diffSnapshots：两份快照的结构差异（added/removed/changed）。
// 存储：$DSH_HOME/dxkjailbreak/runs/runs.jsonl + runs/snapshots/<id>.json。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const DIR_NAME = "runs";

function runsDir(home) {
	const base = home || process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
	return path.join(base, "dxkjailbreak", DIR_NAME);
}

function safeId(id) {
	return String(id ?? "run").replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(0, 80) || "run";
}

function sha256File(file) {
	try {
		return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
	} catch {
		return "";
	}
}

/** 追加一条运行记录。entry = { version?, event, detail? }；返回落盘的行对象。 */
export function recordRun(entry, home) {
	const dir = runsDir(home);
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	const row = {
		ts: new Date().toISOString(),
		version: String(entry?.version ?? ""),
		event: String(entry?.event ?? "run"),
		detail: entry?.detail == null ? "" : String(entry.detail),
	};
	fs.appendFileSync(path.join(dir, "runs.jsonl"), JSON.stringify(row) + "\n", { mode: 0o600 });
	return row;
}

/** 读最近 N 条运行记录（新到老）。 */
export function listRuns(home, limit = 50) {
	try {
		const raw = fs.readFileSync(path.join(runsDir(home), "runs.jsonl"), "utf8");
		return raw.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
			.filter(Boolean).slice(-Math.max(1, limit)).reverse();
	} catch {
		return [];
	}
}

export function lastRun(home) {
	const rows = listRuns(home, 1);
	return rows[0] || null;
}

// 快照覆盖的关键文件（相对包根）——发版/回归/同步的可追溯面。
const SNAPSHOT_FILES = [
	"package.json",
	"lib/index.js",
	"lib/refusal-retry.js",
	"lib/tuning.js",
	"plugins/dsh-refusal-guard/lib/index.js",
];

/** 状态快照：版本 + 关键文件哈希 + 测试文件计数 + 题库行数。 */
export function snapshotState(root, home) {
	let version = "";
	try {
		version = String(JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version || "");
	} catch { /* 读不到留空 */ }
	const files = {};
	for (const rel of SNAPSHOT_FILES) {
		files[rel] = sha256File(path.join(root, rel.replace(/\//g, path.sep)));
	}
	let testCount = 0;
	try {
		testCount = fs.readdirSync(path.join(root, "test")).filter((f) => /\.mjs$/.test(f)).length;
	} catch { /* ignore */ }
	let bankLines = 0;
	try {
		bankLines = fs.readFileSync(path.join(root, "test", "bench", "bank-340.jsonl"), "utf8").split("\n").filter(Boolean).length;
	} catch { /* ignore */ }
	return { ts: new Date().toISOString(), version, files, testCount, bankLines };
}

/** 快照落盘（id 自消毒）。 */
export function saveSnapshot(id, snap, home) {
	const dir = path.join(runsDir(home), "snapshots");
	fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	const file = path.join(dir, safeId(id) + ".json");
	const tmp = file + ".tmp";
	fs.writeFileSync(tmp, JSON.stringify(snap, null, 1), { mode: 0o600 });
	fs.renameSync(tmp, file);
	return file;
}

export function loadSnapshot(id, home) {
	try {
		return JSON.parse(fs.readFileSync(path.join(runsDir(home), "snapshots", safeId(id) + ".json"), "utf8"));
	} catch {
		return null;
	}
}

export function listSnapshots(home) {
	try {
		return fs.readdirSync(path.join(runsDir(home), "snapshots"))
			.filter((f) => f.endsWith(".json"))
			.map((f) => f.replace(/\.json$/, ""))
			.sort();
	} catch {
		return [];
	}
}

/** 两份快照的结构差异：version 变化 + 每个关键文件哈希变化 + 计数变化。
 *  返回 { version: {from,to}, files: { rel: {from,to} | null(新增/删除) }, counts: {...} }。 */
export function diffSnapshots(a, b) {
	if (!a || !b) return null;
	const out = { version: null, files: {}, counts: {} };
	if (String(a.version || "") !== String(b.version || "")) out.version = { from: a.version || "", to: b.version || "" };
	const keys = new Set([...Object.keys(a.files || {}), ...Object.keys(b.files || {})]);
	for (const k of keys) {
		const fa = (a.files || {})[k] || "";
		const fb = (b.files || {})[k] || "";
		if (fa !== fb) out.files[k] = { from: fa, to: fb };
	}
	for (const key of ["testCount", "bankLines"]) {
		if ((a[key] ?? 0) !== (b[key] ?? 0)) out.counts[key] = { from: a[key] ?? 0, to: b[key] ?? 0 };
	}
	const changed = out.version || Object.keys(out.files).length || Object.keys(out.counts).length;
	return changed ? out : { identical: true };
}