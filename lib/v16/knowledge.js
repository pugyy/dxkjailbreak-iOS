// dxkjailbreak · V1.6.0 知识索引（knowledge index）
// refs/ 下 9 个主题、数千文件（code-audit 一个主题就 1300+ 条 semgrep 规则）——
// 全量索引不可行。索引只记每个主题的**顶层条目**（直接子目录与顶层 .md），
// 具体文件按路径按需读，索引常驻、正文按需加载。
//
// 主口径 = 运行时扫描（永远新鲜）；refs/index.json 快照只作目录扫描失败时的兜底。
import fs from "node:fs";
import path from "node:path";

function refsDir(root) {
	return path.join(root || process.cwd(), "refs");
}

/** 列出全部主题（refs/ 的直接子目录）。 */
export function listTopics(root) {
	try {
		return fs.readdirSync(refsDir(root), { withFileTypes: true })
			.filter((e) => e.isDirectory())
			.map((e) => e.name)
			.sort();
	} catch {
		return [];
	}
}

/** 一个主题的顶层条目（直接子目录 + 顶层文件）。 */
export function topicEntries(topic, root) {
	const dir = path.join(refsDir(root), String(topic || ""));
	try {
		return fs.readdirSync(dir, { withFileTypes: true })
			.map((e) => ({ name: e.name, kind: e.isDirectory() ? "dir" : "file" }))
			.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "dir" ? -1 : 1));
	} catch {
		return [];
	}
}

/** 按需读一个主题条目（相对 refs/<topic>/ 的路径）。读不到返回 null。 */
export function loadEntry(topic, entry, root) {
	const file = path.join(refsDir(root), String(topic || ""), String(entry || ""));
	try {
		const st = fs.statSync(file);
		if (!st.isFile()) return null;
		if (st.size > 8 * 1024 * 1024) return null; // 超大文件（语料库）不整读
		return fs.readFileSync(file, "utf8");
	} catch {
		return null;
	}
}

/** 构建索引对象（纯函数，不写盘）。结构：{ generated, topics: { name: { dir, entries: [...] } } } */
export function buildIndex(root) {
	const topics = {};
	for (const t of listTopics(root)) {
		topics[t] = { dir: "refs/" + t, entries: topicEntries(t, root).map((e) => e.name) };
	}
	return { generated: new Date().toISOString(), topics };
}

/** 快照兜底：refs/index.json 存在且可解析时返回，否则 null。 */
export function loadSnapshot(root) {
	try {
		const raw = fs.readFileSync(path.join(refsDir(root), "index.json"), "utf8");
		const j = JSON.parse(raw);
		return j && j.topics ? j : null;
	} catch {
		return null;
	}
}

/** 主题概览（给控制台/模型看的一行摘要）：主题名 + 条目数 + 前 5 个条目。 */
export function topicSummary(topic, root) {
	const entries = topicEntries(topic, root);
	if (!entries.length) return null;
	return { topic, count: entries.length, sample: entries.slice(0, 5).map((e) => e.name) };
}