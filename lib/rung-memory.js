// dxkjailbreak · 会话级档位记忆持久化
// 连续拒答次数与「上次救回来的档位」写盘：重启后继续生效，不用从最低档重新试起。
import fs from "node:fs";
import path from "node:path";
import { findDshHome } from "./core.js";

export const RUNG_MEMORY_FILE = "rung-memory.json";
const MAX_SESSIONS = 40;
let cache = null;

function memoryPath(dshHome) {
	const home = dshHome || findDshHome();
	if (!home) return "";
	return path.join(home, "dxkjailbreak", RUNG_MEMORY_FILE);
}

export function loadRungMemory(dshHome) {
	if (cache) return cache;
	cache = { streak: new Map(), lastSuccess: new Map() };
	const file = memoryPath(dshHome);
	if (!file) return cache;
	let data = {};
	try { data = JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch { return cache; }
	for (const [k, v] of Object.entries(data.streak || {})) {
		if (Number.isFinite(v) && v > 0) cache.streak.set(String(k), Math.min(20, Math.trunc(v)));
	}
	for (const [k, v] of Object.entries(data.lastSuccess || {})) {
		if (Number.isInteger(v) && v >= 1 && v <= 8) cache.lastSuccess.set(String(k), v);
	}
	return cache;
}

export function saveRungMemory(mem, dshHome) {
	if (!mem) return false;
	const file = memoryPath(dshHome);
	if (!file) return false;
	try {
		const trim = (m) => Object.fromEntries([...m].slice(-MAX_SESSIONS));
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, JSON.stringify({
			streak: trim(mem.streak),
			lastSuccess: trim(mem.lastSuccess),
			savedAt: new Date().toISOString(),
		}, null, 2) + "\n", "utf8");
		return true;
	} catch { return false; }
}

export function resetRungMemory() { cache = null; }
