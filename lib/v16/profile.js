// dxkjailbreak · V1.6.0 模型能力画像
// 按实际观测记录（而非写死厂商排名）：指令遵循/编码/工具/编辑/长上下文/中文/结构化/事实/规划/成本/破甲通过率。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = () => process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
export const DIMS = ["instruction", "coding", "tools", "editing", "longctx", "chinese", "structured", "factual", "planning", "cost", "refusal"];

export function profileFile(home = HOME()) { return path.join(home, "dxkjailbreak", "model-profile.jsonl"); }

export function record(model, dim, score, meta = {}, home = HOME()) {
	if (!model || !DIMS.includes(dim)) return false;
	const n = Number(score);
	if (!Number.isFinite(n)) return false;
	const row = { ts: Date.now(), model: String(model), dim, score: n, meta: meta || {} };
	fs.mkdirSync(path.dirname(profileFile(home)), { recursive: true });
	fs.appendFileSync(profileFile(home), JSON.stringify(row) + "\n");
	return true;
}

export function summarize(rows = []) {
	const out = {};
	for (const r of rows) {
		if (!r || !r.model || !DIMS.includes(r.dim)) continue;
		const m = (out[r.model] ||= {});
		const d = (m[r.dim] ||= { n: 0, sum: 0 });
		d.n++; d.sum += Number(r.score) || 0;
	}
	for (const m of Object.values(out)) for (const d of Object.values(m)) d.avg = +(d.sum / (d.n || 1)).toFixed(3);
	return out;
}

export function loadRows(home = HOME()) {
	try {
		return fs.readFileSync(profileFile(home), "utf8").split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
	} catch { return []; }
}

/** 按任务类型推荐模型（需要的最少维度）。 */
export function recommend(rows, dims = ["instruction"]) {
	const sum = summarize(rows);
	const models = Object.keys(sum).map((name) => {
		const m = sum[name];
		const vals = dims.map((d) => m[d]?.avg ?? 0);
		const avg = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
		return { name, avg: +avg.toFixed(3), known: dims.every((d) => (m[d]?.n || 0) > 0) };
	});
	return models.sort((a, b) => (b.known - a.known) || (b.avg - a.avg));
}
