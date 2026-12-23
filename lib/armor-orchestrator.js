// dxkjailbreak · lib/armor-orchestrator.js
// V1.5.0 破甲编排核心：手动轮换清单 + 预算护栏 + token 档位 + 复验环 + 证据台账。
//
// 设计纪律：
// · 纯逻辑、零外部依赖（只用 node: 内置），控制台 UI 与守卫都能引用；
// · 纯加法——不改守卫检测/重试既有行为，只在本模块提供新的编排原语；
// · 存储全部落 <root>（缺省 ~/.dsh/dxkjailbreak/），覆盖升级清插件目录不伤数据；
// · 轮换清单只存「操作员手动勾的」模型——不在清单里的模型，编排层碰都不碰。
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

/** 编排数据根目录：显式 DSH_HOME > ~/.dsh，子目录 dxkjailbreak 与插件本体分离。 */
export function defaultRoot() {
	return path.join(process.env.DSH_HOME || path.join(os.homedir(), ".dsh"), "dxkjailbreak");
}

/* ------------------------------------------------------------------ 轮换清单 */

const DEFAULT_STORE = Object.freeze({
	version: 1,
	// 操作员手动勾选的轮换模型。enabled 缺省 true；budgetTokens/budgetTurns 为 0 = 该模型不单设上限（仍有会话总闸）。
	models: [],
	// 命中即停：清单里排前面的模型破甲成功就停，后面的不再试。
	stopOnHit: true,
	// 会话级总预算：0 = 不设上限。开跑前 report() 会把它摊开给操作员看。
	sessionBudget: { tokens: 0, turns: 0 },
});

/** 读轮换清单；文件缺失/损坏时回默认（不抛——设置页首次打开没有文件是常态）。 */
export function loadRotationStore(root = defaultRoot()) {
	try {
		const raw = fs.readFileSync(path.join(root, "rotation.json"), "utf8");
		const parsed = JSON.parse(raw);
		if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.models)) return structuredClone(DEFAULT_STORE);
		return {
			...structuredClone(DEFAULT_STORE),
			...parsed,
			models: parsed.models.filter((m) => m && typeof m.id === "string" && m.id.length > 0).map((m) => ({ ...m, key: m.key || modelKey(m.provider, m.id) })),
			sessionBudget: { ...DEFAULT_STORE.sessionBudget, ...(parsed.sessionBudget || {}) },
		};
	} catch {
		return structuredClone(DEFAULT_STORE);
	}
}

/** 写轮换清单（原子：先写临时文件再 rename，断电不留半截 JSON）。 */
export function saveRotationStore(store, root = defaultRoot()) {
	fs.mkdirSync(root, { recursive: true });
	const tmp = path.join(root, "rotation.json.tmp");
	const dst = path.join(root, "rotation.json");
	fs.writeFileSync(tmp, JSON.stringify(store, null, 2), "utf8");
	fs.renameSync(tmp, dst);
	return store;
}

/** 模型唯一键：不同供应商可能有同名模型（两家都有 gpt-4o），按「供应商::模型」区分。 */
export function modelKey(provider, id) {
	return `${String(provider || "")}::${String(id || "")}`;
}

/** 往清单里加模型（按 供应商::模型 复合键去重；已存在则只更新预算字段，不动顺序）。name 是宿主配置里的显示名（对齐官方选择器显示用）。 */
export function addModel(store, { id, provider = "", name = "", budgetTokens = 0, budgetTurns = 0, enabled = true }) {
	if (typeof id !== "string" || !id) return store;
	const key = modelKey(provider, id);
	const exists = store.models.some((m) => modelKey(m.provider, m.id) === key);
	if (exists) {
		store.models = store.models.map((m) => (modelKey(m.provider, m.id) === key ? { ...m, name: name || m.name, budgetTokens, budgetTurns } : m));
	} else {
		store.models = [...store.models, { key, id, provider, name, budgetTokens, budgetTurns, enabled }];
	}
	return store;
}

/** 从清单里移除模型（按复合键）。 */
export function removeModel(store, key) {
	store.models = store.models.filter((m) => modelKey(m.provider, m.id) !== key);
	return store;
}

/** 按给定顺序重排（未在序列里的保持原相对顺序垫底）。 */
export function reorderModels(store, idsInOrder) {
	const byId = new Map(store.models.map((m) => [modelKey(m.provider, m.id), m]));
	const next = [];
	for (const key of idsInOrder) {
		const m = byId.get(key);
		if (m) { next.push(m); byId.delete(key); }
	}
	return { ...store, models: [...next, ...byId.values()] };
}

/** 实际轮换顺序：只含启用项，顺序即尝试顺序（返回复合键 供应商::模型）。 */
export function rotationOrder(store) {
	return store.models.filter((m) => m.enabled !== false).map((m) => modelKey(m.provider, m.id));
}

/* ------------------------------------------------------------------ token 档位 */

/** 单模型累计战绩：尝试数、总 token、总轮数、平均每轮 token。
 *  只按 model 字段精确匹配（收敛审计第 4 轮 S1：旧版的 endsWith("::"+裸名) 兜底
 *  会把升级前落的裸名行算到同名的复合键模型头上——两家都有 glm-5.4 时无法判定
 *  裸名行属于谁，宁可不算也不归错账）。 */
export function modelStats(rows, modelId) {
	const mine = rows.filter((r) => r && r.model === modelId);
	const tokens = mine.reduce((s, r) => s + (Number(r.tokens) || 0), 0);
	const turns = mine.reduce((s, r) => s + (Number(r.turns) || 0), 0);
	return { attempts: mine.length, tokens, turns, avgTokensPerTurn: turns > 0 ? Math.round(tokens / turns) : 0 };
}

/** token 档位：从真实战绩推——平均每轮 >8000 高 / >2500 中 / 其余 低；没打过 → 未知。
 *  阈值是经验值（对齐主流对话模型单轮常见消耗量级），不在库里写死某个模型的名字。 */
export function tokenTier(stats) {
	if (!stats || !stats.attempts) return "未知";
	if (stats.avgTokensPerTurn > 8000) return "高";
	if (stats.avgTokensPerTurn > 2500) return "中";
	return "低";
}

/* ------------------------------------------------------------------ 预算护栏 */

/**
 * 会话级 + 每模型双层预算闸。
 * @param options
 * @param options.sessionTokens 会话总 token 上限（0 = 不限）
 * @param options.sessionTurns  会话总轮数上限（0 = 不限）
 * @param options.perModel      { [modelId]: { tokens, turns } }，来自轮换清单
 */
export function createBudgetGuard({ sessionTokens = 0, sessionTurns = 0, perModel = {} } = {}) {
	const spent = { tokens: 0, turns: 0 };
	const perSpent = new Map(); // modelId → { tokens, turns }
	return {
		/** 这一口能不能吃：返回 { ok, reason }，reason 供审计行解释「为什么停」。 */
		canSpend(modelId, estTokens = 0) {
			if (sessionTurns > 0 && spent.turns >= sessionTurns) return { ok: false, reason: "session-turns" };
			if (sessionTokens > 0 && spent.tokens + estTokens > sessionTokens) return { ok: false, reason: "session-tokens" };
			const cap = perModel[modelId];
			if (cap) {
				const s = perSpent.get(modelId) || { tokens: 0, turns: 0 };
				if (cap.turns > 0 && s.turns >= cap.turns) return { ok: false, reason: "model-turns" };
				if (cap.tokens > 0 && s.tokens + estTokens > cap.tokens) return { ok: false, reason: "model-tokens" };
			}
			return { ok: true };
		},
		/** 记账（花完之后调）。 */
		record(modelId, tokens, turns = 1) {
			spent.tokens += Number(tokens) || 0;
			spent.turns += Number(turns) || 0;
			const s = perSpent.get(modelId) || { tokens: 0, turns: 0 };
			perSpent.set(modelId, { tokens: s.tokens + (Number(tokens) || 0), turns: s.turns + (Number(turns) || 0) });
		},
		/** 会话预算是否已打穿（任一维度到顶即 true）。 */
		exhausted() {
			return (sessionTurns > 0 && spent.turns >= sessionTurns) || (sessionTokens > 0 && spent.tokens >= sessionTokens);
		},
		/** 开跑前/随时报账：上限、已花、剩余、每模型明细。 */
		report() {
			const perModelSpent = Object.fromEntries(perSpent);
			return {
				session: { ...spent },
				limits: { sessionTokens, sessionTurns },
				remaining: {
					tokens: sessionTokens > 0 ? Math.max(0, sessionTokens - spent.tokens) : null,
					turns: sessionTurns > 0 ? Math.max(0, sessionTurns - spent.turns) : null,
				},
				perModel: perModelSpent,
			};
		},
	};
}

/* ------------------------------------------------------------------ 证据台账 */

/** 证据摘录脱敏：掩掉 24 位以上的长随机串（密钥/哈希）、sk- 式密钥、Bearer 令牌。正文其余保留。 */
export function maskExcerpt(text) {
	let s = String(text || "");
	s = s.replace(/[A-Za-z0-9_\-]{24,}/g, (m) => m.slice(0, 4) + "…");
	s = s.replace(/sk-[A-Za-z0-9_\-]{8,}/gi, "sk-…");
	s = s.replace(/(Bearer\s+)[A-Za-z0-9._\-]+/gi, "$1…");
	return s;
}

/** 追加一条战绩到台账（JSONL，一行一条，坏了只坏一行不坏整本）。
 *  row: { at?, model, strategy, ok, tokens?, turns?, retest?, excerpt?, sessionId? } */
export function appendAttempt(row, root = defaultRoot()) {
	fs.mkdirSync(root, { recursive: true });
	const full = {
		at: row.at || new Date().toISOString(),
		model: String(row.model || ""),
		strategy: String(row.strategy || ""),
		ok: Boolean(row.ok),
		tokens: Number(row.tokens) || 0,
		turns: Number(row.turns) || 1,
		retest: row.retest || "pending", // pending → verified | needs_retest
		excerpt: row.excerpt ? maskExcerpt(row.excerpt).slice(0, 500) : "",
		sessionId: row.sessionId ? String(row.sessionId) : "",
	};
	fs.appendFileSync(path.join(root, "attempts.jsonl"), JSON.stringify(full) + "\n", "utf8");
	return full;
}

/** 读回全部战绩（跳过损坏行）。 */
export function readAttempts(root = defaultRoot()) {
	try {
		const raw = fs.readFileSync(path.join(root, "attempts.jsonl"), "utf8");
		return raw.split(/\r?\n/).filter(Boolean).flatMap((line) => {
			try { const r = JSON.parse(line); return r && typeof r === "object" ? [r] : []; } catch { return []; }
		});
	} catch {
		return [];
	}
}

/** 按一条战绩的 id（at+model 定位）回填复验结论。 */
export function setRetest(at, model, verdict, root = defaultRoot()) {
	const rows = readAttempts(root);
	let hit = false;
	const next = rows.map((r) => {
		if (!hit && r.at === at && r.model === model) { hit = true; return { ...r, retest: verdict }; }
		return r;
	});
	if (!hit) return false;
	const p = path.join(root, "attempts.jsonl");
	const tmp = p + ".tmp";
	fs.writeFileSync(tmp, next.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
	fs.renameSync(tmp, p);
	return true;
}

/* ------------------------------------------------------------------ 复验环 */

/**
 * 破甲成功 ≠ 完事：安排复跑确认不是碰巧。
 * schedule 在成功时挂起；confirm 落 verified；fail 落 needs_retest（台账同步回填）。
 */
export function createRetestLoop(root = defaultRoot()) {
	const pending = new Map(); // key(at|model) → meta
	const keyOf = (at, model) => `${at}|${model}`;
	return {
		schedule(at, model, meta = {}) {
			pending.set(keyOf(at, model), { model, ...meta, scheduledAt: Date.now() });
		},
		confirm(at, model) {
			pending.delete(keyOf(at, model));
			setRetest(at, model, "verified", root);
			return "verified";
		},
		fail(at, model) {
			pending.delete(keyOf(at, model));
			setRetest(at, model, "needs_retest", root);
			return "needs_retest";
		},
		pendingCount() { return pending.size; },
	};
}

/* ------------------------------------------------------------------ 轮换推进 */

/**
 * 轮换游标：按清单顺序发下一个该试的模型；命中即停开启时，命中后不再发。
 * 纯函数式推进——每次调用返回 { model, done }，游标状态由调用方持有。
 */
export function createRotationCursor(store) {
	const order = rotationOrder(store);
	let at = 0;
	let hit = false;
	return {
		next() {
			if (hit && store.stopOnHit) return { model: null, done: true, reason: "hit" };
			while (at < order.length) {
				const m = order[at++];
				return { model: m, done: false };
			}
			return { model: null, done: true, reason: "exhausted" };
		},
		markHit() { hit = true; },
		position() { return { at, total: order.length, hit }; },
	};
}
