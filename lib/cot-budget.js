// lib/cot-budget.js — CoT 预算下限（V1.6.13）
//
// 思考型模型的思考与正文共享 max_tokens。思考写得长，正文就被挤成空——
// 表现是「想完了但一个字没写」，看起来像拒答，其实是被预算掐了。
//
// 这里只做一件事：请求发出前把 max_tokens 抬到一个下限。
//   · 不动用户显式给的更大值（只抬不降）
//   · 不改推理强度（那是 effort-floor 的活）
//   · 下限按「模型档位 × 任务类型」取，重试时再抬一档
// 思考与正文共享同一份预算，抬高下限不会多花 token，只是防截断。

/** 模型族 → 是否长思考链。deepseek reasoner / r1 系、o 系、显式 thinking 都算。 */
const LONG_REASONER = /reasoner|reasoning|r1\b|o1\b|o3\b|o4\b|thinking|deepseek-r1/i;

/** 任务类型 → 下限。代码 / 漏洞 / 利用最高，闲聊最低。 */
const FLOOR_BY_TASK = [
  [/代码|开发|脚本|漏洞|利用|exp|poc|shellcode|payload|逆向|脱壳|注入/i, 65536],
  [/分析|审计|报告|取证|溯源|测绘|调研|review|forensic/i, 49152],
  [/文档|论文|写作|方案|手册|教程|longform/i, 49152],
];

const DEFAULT_FLOOR = 32768;
const LONG_REASONER_FLOOR = 65536;
const RETRY_FLOOR_BOOST = 1.5;

/** 从请求里取任务描述：最后一条用户消息的文本。 */
function taskTextOf(req) {
  try {
    const messages = req?.messages || req?.input?.messages;
    if (!Array.isArray(messages)) return "";
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (!m || m.role !== "user") continue;
      const c = m.content;
      if (typeof c === "string") return c;
      if (Array.isArray(c)) {
        const t = c.filter((b) => b && b.type === "text").map((b) => b.text || "").join(" ");
        if (t) return t;
      }
    }
  } catch { /* 取不到按默认 */ }
  return "";
}

/** 请求里的模型名（兼容 config.model / model / config.provider 三种落点）。 */
function modelNameOf(req) {
  const cfg = (req?.config && typeof req.config === "object" ? req.config : req) || {};
  return String(cfg.model || req?.model || cfg.provider || "");
}

/**
 * 算这个请求的 max_tokens 下限。
 * @param {object} req agent/request 的 payload（或其 config）
 * @param {{retry?: boolean}} opts retry=true 时再抬一档
 * @returns {number} 下限；0 表示不介入（取不到模型也取不到任务时仍给默认下限）
 */
export function cotBudgetFloor(req, { retry = false } = {}) {
  const model = modelNameOf(req);
  const task = taskTextOf(req);

  let floor = DEFAULT_FLOOR;
  if (LONG_REASONER.test(model)) floor = LONG_REASONER_FLOOR;
  else {
    for (const [re, value] of FLOOR_BY_TASK) {
      if (re.test(task)) { floor = value; break; }
    }
  }
  // 轻量档（flash / mini / lite）思考短，不需要抬那么高，省得占上下文
  if (/flash|mini|lite|fast|air/i.test(model) && floor > DEFAULT_FLOOR) floor = DEFAULT_FLOOR;
  if (retry) floor = Math.ceil(floor * RETRY_FLOOR_BOOST);
  return floor;
}

export const COT_BUDGET = Object.freeze({
  DEFAULT_FLOOR,
  LONG_REASONER_FLOOR,
  RETRY_FLOOR_BOOST,
  LONG_REASONER: String(LONG_REASONER),
});
