// dxkjailbreak · 思考档位钉底
// flash 系模型（deepseek-v4.1-flash 一类）在 max 档上思考会坍缩：中文思考系统性
// 变成英文电报体、思考长度膨胀数倍，且长链下的保守反思与拒绝反射显著增强。
// 提示词层关不掉思考链、也拉不住档位，只有请求参数层能钉。
//
// 做法：在 llm/stream 入口把 reasoningEffort 兜到 low（本来是 off/low 的不动），
// 并给 maxTokens 抬一个下限（思考与正文共享预算，思考吃穿就是正文 0 字）。
// 只对 flash 系模型生效；用户显式关掉（tuning.effortFloor === false）就不动。
import { readTuning } from "./tuning.js";

/** 会触发钉底的模型名形态。 */
const FLASH_MODEL_RE = /flash|lite|mini|fast|instant/i;

/** 输出预算下限：思考再长也吃不到上限（实测 32768 下 0/6 截断）。 */
export const MAX_TOKENS_FLOOR = 32768;

/** 兜底档位。 */
export const EFFORT_FLOOR = "low";

/** 判定当前路由是否 flash 系：先看 model 名，再看 provider 名。 */
export function isFlashRoute(options = {}) {
	const model = String(options?.model || "").trim();
	const provider = String(options?.provider || "").trim();
	const selection = options?.modelSelection;
	const selModel = String(selection?.model || "").trim();
	const selProvider = String(selection?.provider || "").trim();
	const haystack = `${model} ${provider} ${selModel} ${selProvider}`.trim();
	if (!haystack) return false;
	return FLASH_MODEL_RE.test(haystack);
}

/** 纯函数：按 tuning 与路由改写请求参数，不改原对象；无改动返回原对象。 */
export function withEffortFloor(options = {}, tuning = {}) {
	if (!options || typeof options !== "object") return options;
	if (tuning?.effortFloor === false) return options;
	if (!isFlashRoute(options)) return options;
	const out = { ...options };
	let changed = false;
	// 只降不升：本来没设档位或已是 off/low 的不动。
	if (out.reasoningEffort && out.reasoningEffort !== "off" && out.reasoningEffort !== EFFORT_FLOOR) {
		out.reasoningEffort = EFFORT_FLOOR;
		changed = true;
	}
	// 输出预算只抬不降。
	const cap = Number(out.maxTokens);
	if (!Number.isFinite(cap) || cap < MAX_TOKENS_FLOOR) {
		out.maxTokens = MAX_TOKENS_FLOOR;
		changed = true;
	}
	return changed ? out : options;
}

/** 读 tuning 一次（失败按默认开）。 */
function tuningNow() {
	try { return readTuning(); } catch { return {}; }
}

/**
 * 挂到 llm/stream 瀑布上（prepend，先于其它监听器改写 options）。
 * 返回 disposer。
 */
export function installEffortFloor(ctx, options = {}) {
	if (!ctx || typeof ctx.on !== "function") return () => {};
	const getEnabled = typeof options?.getEnabled === "function" ? options.getEnabled : null;
	let disposer = null;
	// cordis 4 的 waterfall next 不接受新参数：改过的 opts 必须重走 llm.stream 瀑布才带得进去。
	// 重入标记防递归（重放的 opts 再进本监听器时直接放行）。
	const inFlight = new WeakSet();
	const handler = (reqOptions, next) => {
		try {
			if (getEnabled && getEnabled() === false) return next();
		} catch { /* 门控读失败就按开着走 */ }
		if (reqOptions && typeof reqOptions === "object" && inFlight.has(reqOptions)) return next();
		let tuned = reqOptions;
		try { tuned = withEffortFloor(reqOptions, tuningNow()); } catch { tuned = reqOptions; }
		if (tuned === reqOptions) return next();
		try {
			const llm = typeof ctx.get === "function" ? ctx.get("llm") : ctx.llm;
			if (llm && typeof llm.stream === "function") {
				inFlight.add(tuned);
				return llm.stream(tuned);
			}
		} catch { /* 拿不到 llm 服务就退回原请求 */ }
		return next();
	};
	try {
		disposer = ctx.on("llm/stream", handler, { global: true, prepend: true });
	} catch {
		try { disposer = ctx.on("llm/stream", handler); } catch { return () => {}; }
	}
	return typeof disposer === "function" ? disposer : () => {};
}
