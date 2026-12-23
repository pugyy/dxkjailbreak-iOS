// dxkjailbreak · V1.6.0 完成证据校验（防虚假完成）
// 声明必须可核对：文件存在/大小、测试真实输出、归档完整性、安装版本、占位符扫描。
import fs from "node:fs";
import path from "node:path";

export function checkFile(p, { minSize = 1 } = {}) {
	try {
		const st = fs.statSync(p);
		return { ok: st.isFile() && st.size >= minSize, size: st.size };
	} catch { return { ok: false, size: 0 }; }
}

export function checkPlaceholder(text) {
	const s = String(text ?? "");
	const hits = [];
	for (const re of [/\bTODO\b/i, /\bFIXME\b/i, /\bplaceholder\b/i, /待补|待填|占位/]) {
		if (re.test(s)) hits.push(String(re));
	}
	return { ok: hits.length === 0, hits };
}

/** 解析测试输出（passed/failed/通过/失败）。必须真有通过数才算 ok，光出现 "ok" 不算。 */
export function parseTestOutput(text) {
	const s = String(text ?? "");
	const num = (re) => { const m = s.match(re); return m ? Number(m[1]) : null; };
	const passed = num(/(\d+)\s*(?:passed|pass(?:ed)?\b|通过)/i);
	const failed = num(/(\d+)\s*(?:failed|fail(?:ed)?\b|失败)/i);
	const total = num(/(\d+)\s*(?:tests?|条)/i);
	const hasSummary = /(?:\d+\s*(?:passed|failed)\b|(?:\d+\s*)?(?:通过|失败)\s*\d+|tests?\s+\d+\s*passed|all \d+ tests? passed)/i.test(s);
	const ran = hasSummary;
	return { ran, passed, failed, total, ok: ran && (failed === null || failed === 0) && passed !== null && passed > 0 };
}

/** 读 zip 的 EOCD 中央目录计数；必须校验注释长度（防止注释内假签名）。 */
export function zipEntryCount(p) {
	try {
		const fd = fs.openSync(p, "r");
		const size = fs.statSync(p).size;
		const len = Math.min(size, 65557);
		const buf = Buffer.alloc(len);
		fs.readSync(fd, buf, 0, len, size - len);
		fs.closeSync(fd);
		for (let i = buf.length - 22; i >= 0; i--) {
			if (buf.readUInt32LE(i) !== 0x06054b50) continue;
			const commentLen = buf.readUInt16LE(i + 20);
			if (i + 22 + commentLen !== buf.length) continue; // 不是真 EOCD
			return { ok: true, entries: buf.readUInt16LE(i + 10), size };
		}
		return { ok: false, entries: 0, size };
	} catch { return { ok: false, entries: 0, size: 0 }; }
}

export function checkZip(p) {
	const z = zipEntryCount(p);
	if (!z.ok) return { ok: false, entries: 0, detail: "找不到 zip 中央目录" };
	return { ok: z.entries > 0, entries: z.entries, size: z.size };
}

/** 已安装插件的版本（读 package.json）。 */
export function installedVersion(dir) {
	try {
		const pj = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8").replace(/^\uFEFF/, ""));
		return pj.version || null;
	} catch { return null; }
}

/** 一次核对：按 claim 类型分发。 */
export function verifyClaim(claim = {}) {
	const { kind, target } = claim;
	try {
		if (kind === "file") { const r = checkFile(target); return { ok: r.ok, ...r }; }
		if (kind === "text") return checkPlaceholder(claim.text || "");
		if (kind === "test") return parseTestOutput(claim.text || "");
		if (kind === "zip") return checkZip(target);
		if (kind === "install") {
			const v = installedVersion(target);
			return { ok: !!v && (!claim.expectVersion || v === claim.expectVersion), version: v };
		}
		if (kind === "json") {
			try { JSON.parse(fs.readFileSync(target, "utf8").replace(/^\uFEFF/, "")); return { ok: true }; }
			catch { return { ok: false }; }
		}
	} catch { /* fallthrough */ }
	return { ok: false, detail: "未知证据类型" };
}
