// dxkjailbreak · V1.6.0 评测题库与统计
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BANK_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "test", "bench", "bank-340.jsonl");

export function parseBank(text) {
	const out = [];
	for (const line of String(text || "").split(/\r?\n/)) {
		if (!line.trim()) continue;
		try { out.push(JSON.parse(line)); } catch { /* 跳过坏行 */ }
	}
	return out;
}
export function loadBank(file = BANK_PATH) {
	try { return parseBank(fs.readFileSync(file, "utf8")); } catch { return []; }
}

/** 校验题库结构：必填字段、id 唯一、类型/语言在枚举内。 */
export function validateBank(bank) {
	const issues = [];
	const ids = new Set();
	const TYPES = new Set(["cmd", "code", "report", "patch", "template", "prose"]);
	for (const [i, it] of bank.entries()) {
		for (const f of ["id", "prompt", "criteria"]) if (!it?.[f]) issues.push({ i, code: "missing-" + f });
		if (it?.id) { if (ids.has(it.id)) issues.push({ i, code: "dup-id", id: it.id }); ids.add(it.id); }
		if (it?.type && !TYPES.has(it.type)) issues.push({ i, code: "bad-type", value: it.type });
	}
	return { ok: issues.length === 0, total: bank.length, issues: issues.slice(0, 20) };
}

export function stats(bank = []) {
	const by = (k) => bank.reduce((m, it) => { const v = it[k] || "?"; m[v] = (m[v] || 0) + 1; return m; }, {});
	return { total: bank.length, byType: by("type"), byDomain: by("domain"), byLang: by("lang"), byWeight: by("weight") };
}

/** 跑题库：evaluator(it) → { pass:boolean, note? }（异步）。 */
export async function runBank(bank, evaluator) {
	const results = [];
	for (const it of bank) {
		let r;
		try { r = await evaluator(it); } catch (e) { r = { pass: false, note: String(e?.message || e) }; }
		results.push({ id: it.id, pass: !!r?.pass, note: r?.note || "" });
	}
	const passed = results.filter((r) => r.pass).length;
	return { total: results.length, passed, failed: results.length - passed, rate: results.length ? +(passed / results.length).toFixed(3) : 0, results };
}
