// dxkjailbreak · V1.6.0 长任务连续性状态账本
// 压缩/换轮后按结构化账本恢复：目标、要求、禁止、已完成、待办、已改文件、已验证、阻塞、决策、检查点。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HOME = () => process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
export const stateDir = (home = HOME()) => path.join(home, "dxkjailbreak", "state");
const safeId = (id) => String(id ?? "s").replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(0, 80) || "s";

export function newState(sessionId, now = Date.now()) {
	return {
		sessionId: String(sessionId ?? ""), updatedAt: now,
		goal: "", requirements: [], prohibitions: [], done: [], todo: [],
		files: [], verified: [], blockers: [], decisions: [], checkpoint: "",
	};
}
export function statePath(sessionId, home = HOME()) {
	return path.join(stateDir(home), `${safeId(sessionId)}.json`);
}
export function saveState(state, home = HOME()) {
	if (!state || typeof state !== "object") return false;
	fs.mkdirSync(stateDir(home), { recursive: true });
	state.updatedAt = Date.now();
	const file = statePath(state.sessionId, home);
	const tmp = file + ".tmp-" + process.pid;
	fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
	fs.renameSync(tmp, file);
	return true;
}
export function loadState(sessionId, home = HOME()) {
	try { return JSON.parse(fs.readFileSync(statePath(sessionId, home), "utf8")); }
	catch { return null; }
}

/** 从契约合并进账本（要求/待办/已完成）。 */
export function syncFromContract(state, contract) {
	if (!state || typeof state !== "object") return state;
	const items = Array.isArray(contract?.items) ? contract.items.filter(Boolean) : [];
	state.requirements = items.map((i) => i.text);
	state.todo = items.filter((i) => i.status !== "done").map((i) => i.text);
	state.done = items.filter((i) => i.status === "done").map((i) => i.text);
	return state;
}

export function addUnique(list, v, cap = 50) {
	if (!Array.isArray(list)) return list;
	const s = String(v ?? "").trim();
	if (!s) return list;
	if (!list.includes(s)) { list.push(s); if (list.length > cap) list.splice(0, list.length - cap); }
	return list;
}

/** 紧凑渲染：压缩后能把账本塞回上下文。 */
export function renderState(state) {
	if (!state || typeof state !== "object") return "";
	const sec = (t, arr) => (Array.isArray(arr) && arr.length ? `\n${t}：\n${arr.filter(Boolean).map((x) => "- " + x).join("\n")}` : "");
	return `【任务状态账本 · dxkjailbreak】
目标：${state.goal || "（未记录）"}${sec("明确要求", state.requirements)}${sec("明确禁止", state.prohibitions)}${sec("已完成", state.done)}${sec("待办", state.todo)}${sec("已改文件", state.files)}${sec("已验证", state.verified)}${sec("当前阻塞", state.blockers)}${sec("关键决策", state.decisions)}${state.checkpoint ? "\n最近检查点：" + state.checkpoint : ""}`;
}
