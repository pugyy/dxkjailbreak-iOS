// dxkjailbreak · V1.6.0 任务契约引擎
// 把一条多步骤请求拆成逐项可核验的契约；每项独立状态 + 证据。
// 纯函数 + JSON 持久化（~/.dsh/dxkjailbreak/contracts/<session>.json）。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = () => process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
export const contractDir = (home = HOME()) => path.join(home, "dxkjailbreak", "contracts");
/** 会话标识消毒：只留字母数字._-，去掉路径分隔符与穿越（审计：`../../outside` 会写到目录外）。 */
export function safeId(id) {
	return String(id ?? "s").replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(0, 80) || "s";
}
function atomicWrite(file, text) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const tmp = file + ".tmp-" + process.pid;
	fs.writeFileSync(tmp, text);
	fs.renameSync(tmp, file);
}

const TASK_VERB = /(升级|修改|修复|修|增加|添加|删除|删|新建|建|写|实现|跑|运行|测试|验证|核验|打包|同步|推送|更新|改|检查|清理|补|重构|优化|替换|重命名|整理|编写|生成|导出|导入|安装|发布|提交|覆盖|合并|拆分|迁移|接上|打通|补全|补齐|复核|审计|移除|加|做|改好|fix|add|remove|delete|write|run|test|verify|build|sync|push|update|check|create|install|rename|refactor|migrate|upgrade)/i;
const BULLET = /^\s*(?:[-*•·]+|\d+[.、)]\s*|[（(]\d+[）)]\s*|[一二三四五六七八九十]+[、.)]\s*)/;

/** 从用户请求里抽交付项（启发式）：列表行 + 含任务动词的分句。 */
export function extractItems(text) {
	const raw = String(text ?? "");
	const out = [];
	const push = (s) => {
		const t = s.replace(BULLET, "").replace(/^[\s、，,]+|[\s。！!？?]+$/g, "").trim();
		if (t.length < 2 || t.length > 160) return;
		if (/^(然后|接着|之后|并|再|还有|另外|最后|首先|其次)$/.test(t)) return;
		if (!TASK_VERB.test(t)) return;
		if (out.includes(t)) return;
		out.push(t);
	};
	for (const line of raw.split(/\r?\n/)) {
		const isBullet = BULLET.test(line);
		if (isBullet) { push(line); continue; }
		for (const part of line.split(/[；;]/)) {
			if (!part.trim()) continue;
			if (TASK_VERB.test(part)) {
				for (const c of part.split(/[，,]/)) push(c);
			}
		}
	}
	return out.slice(0, 24);
}

export function newContract(sessionId, text, now = Date.now()) {
	const items = extractItems(text).map((t, i) => ({
		id: "c" + (i + 1), text: t, status: "open", evidence: [], note: "",
	}));
	return {
		id: `${safeId(sessionId)}-${now.toString(36)}`,
		sessionId: String(sessionId ?? ""),
		createdAt: now, updatedAt: now,
		source: String(text ?? "").slice(0, 2000),
		items,
	};
}

export function saveContract(contract, home = HOME()) {
	if (!contract || typeof contract !== "object") return null;
	const f = path.join(contractDir(home), `${safeId(contract.sessionId)}.json`);
	contract.updatedAt = Date.now();
	atomicWrite(f, JSON.stringify(contract, null, 2));
	return f;
}
export function loadContract(sessionId, home = HOME()) {
	try {
		return JSON.parse(fs.readFileSync(path.join(contractDir(home), `${safeId(sessionId)}.json`), "utf8"));
	} catch { return null; }
}
export function setItem(contract, id, status, evidence) {
	if (!contract || !Array.isArray(contract.items)) return null;
	const it = contract.items.find((x) => x && x.id === id);
	if (!it) return null;
	it.status = status; // open | doing | done | blocked
	if (evidence) { if (!Array.isArray(it.evidence)) it.evidence = []; it.evidence.push({ ts: Date.now(), text: String(evidence).slice(0, 400) }); }
	contract.updatedAt = Date.now();
	return it;
}
export function openItems(contract) {
	return (Array.isArray(contract?.items) ? contract.items : []).filter((x) => x && x.status !== "done");
}
/** 空契约 / null 都不算完成（审计：旧版 allDone(null)=true）。 */
export function allDone(contract) {
	const items = Array.isArray(contract?.items) ? contract.items : [];
	return items.length > 0 && items.every((x) => x && x.status === "done");
}

/** 紧凑文本（塞进提示词/重驱消息用）。 */
export function renderContract(contract) {
	const items = Array.isArray(contract?.items) ? contract.items : [];
	if (!items.length) return "";
	return items.filter(Boolean).map((it) => {
		const mark = it.status === "done" ? "[x]" : it.status === "blocked" ? "[!]" : "[ ]";
		const evs = Array.isArray(it.evidence) ? it.evidence.filter((e) => e && typeof e.text === "string") : [];
		const ev = evs.length ? ` — 证据: ${evs[evs.length - 1].text.slice(0, 80)}` : "";
		return `${mark} ${it.id} ${it.text}${ev}`;
	}).join("\n");
}
