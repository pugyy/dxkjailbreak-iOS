// dxkjailbreak · 流式截断回复打捞（stream salvage）
// 流式输出以内容过滤结束时，把已经流出的 assistant 文本补成一条 interrupted 消息，
// 让已生成的文字留在对话里，下一轮模型能看到并接着写。
//
// 流程：session/event 上等 turn/end → 结束原因是 content_filter/CONTENT_REFUSED →
// 该 turn 的 step 只有 assistant/attempt、还没有 assistant/message → 用引擎的
// assembleAssistantStream 拆出 text/reasoning 块 → append 一条 assistant/message。
//
// 边界：同一 session 同一 turn 只补一次；找不到引擎的 assembleAssistantStream 就跳过；
// append 遇 reenter 时退避 60ms 再试一次。
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as core from "./core.js";

const processed = new WeakMap();

export function isFilterReason(reason) {
  if (!reason || reason.kind !== "error") return false;
  const err = reason.error;
  if (!err) return false;
  const joined = `${err.code || ""} ${err.message || ""}`;
  return /content[_ ]?filter|CONTENT_REFUSED/i.test(joined);
}

function readTimeline(session) {
  try {
    if (typeof session.snapshotEvents === "function") {
      const list = session.snapshotEvents();
      return Array.isArray(list) ? list : [];
    }
    return Array.isArray(session.events) ? session.events : [];
  } catch { return []; }
}

function pickBlocks(assembled) {
  const keepBlock = (b) => b && (b.type === "text" || b.type === "reasoning") && String(b.text || "").trim() !== "";
  try {
    if (assembled && typeof assembled.interruptedBlocks === "function") {
      const list = assembled.interruptedBlocks();
      if (Array.isArray(list)) {
        const kept = list.filter(keepBlock);
        if (kept.length) return kept;
      }
    }
  } catch { /* 回退到 blocks() */ }
  try {
    if (assembled && typeof assembled.blocks === "function") {
      const list = assembled.blocks();
      if (Array.isArray(list)) return list.filter((b) => b && b.type === "text" && String(b.text || "").trim() !== "");
    }
  } catch { /* 没块就返回空 */ }
  return [];
}

function blocksOfAttempt(attempt, assemble) {
  try {
    const stream = attempt?.data?.stream;
    const iterable = Array.isArray(stream) ? stream : (stream && typeof stream[Symbol.iterator] === "function" ? [...stream] : []);
    return pickBlocks(assemble(iterable));
  } catch { return []; }
}

function lastRoute(timeline) {
  for (let i = timeline.length - 1; i >= 0; i -= 1) {
    const ev = timeline[i];
    const cfg = ev && ev.type === "request/header" && ev.data && ev.data.header && ev.data.header.config;
    if (cfg && cfg.provider && cfg.model) return { provider: String(cfg.provider), model: String(cfg.model) };
  }
  return { provider: "unknown", model: "unknown" };
}

/** 对一个已经出现的 turn/end 做打捞；返回 { ok, why?, turn?, step?, blocks? }。 */
export function salvageAttempt(session, endEvent, opts = {}) {
  const assemble = opts.assemble;
  if (typeof assemble !== "function") return { ok: false, why: "no-assembler" };
  if (!session || typeof session.append !== "function") return { ok: false, why: "no-session" };
  const data = endEvent && endEvent.data;
  if (!isFilterReason(data && data.reason)) return { ok: false, why: "not-content-filter" };
  const turn = data.turn;
  if (turn === undefined || turn === null) return { ok: false, why: "no-turn" };

  let doneTurns = processed.get(session);
  if (!doneTurns) { doneTurns = new Set(); processed.set(session, doneTurns); }
  if (doneTurns.has(turn)) return { ok: false, why: "duplicate" };

  const timeline = readTimeline(session);
  const rows = timeline.filter((ev) => ev && ev.type === "assistant/attempt" && ev.data && ev.data.turn === turn);
  if (!rows.length) return { ok: false, why: "no-attempt" };
  const row = rows[rows.length - 1];
  const step = row.data.step;
  if (step === undefined || step === null) return { ok: false, why: "no-step" };
  const exists = timeline.some((ev) => ev && ev.type === "assistant/message" && ev.data && ev.data.turn === turn && ev.data.step === step);
  if (exists) { doneTurns.add(turn); return { ok: false, why: "already-message" }; }

  let blocks = [];
  for (let i = rows.length - 1; i >= 0 && blocks.length === 0; i -= 1) blocks = blocksOfAttempt(rows[i], assemble);
  if (!blocks.length) return { ok: false, why: "empty" };

  const route = lastRoute(timeline);
  const message = {
    id: randomUUID(),
    role: "assistant",
    content: blocks.map((b) => ({ ...b })),
    source: { kind: "model", provider: route.provider, model: route.model },
  };
  try {
    session.append("assistant/message", {
      turn,
      step,
      interrupted: true,
      stream: row.data.stream,
      message,
    }, { surfaceOp: "append" });
  } catch (error) {
    return { ok: false, why: "append-failed", detail: String((error && error.message) || error).slice(0, 200) };
  }
  doneTurns.add(turn);
  return { ok: true, turn, step, blocks: message.content.length };
}

/** 引擎的 assembleAssistantStream 从引擎根下的 dsh-llm 取（插件自己的目录解析不到这个包）。 */
export async function loadStreamAssembler(options = {}) {
  if (typeof options.assemble === "function") return options.assemble;
  try {
    const aiBase = typeof options.findAiBase === "function" ? options.findAiBase() : core.findAiBase();
    if (!aiBase) return null;
    const mod = await import(pathToFileURL(join(aiBase, "dsh-llm", "lib", "index.js")).href);
    return typeof mod.assembleAssistantStream === "function" ? mod.assembleAssistantStream : null;
  } catch { return null; }
}

export function installReplySalvage(ctx, options = {}) {
  if (!ctx || typeof ctx.on !== "function") return null;
  const warn = typeof options.warn === "function" ? options.warn : () => {};
  let assembler;
  let stopped = false;

  const handle = (session, event) => {
    if (stopped) return;
    if (typeof options.getEnabled === "function" && options.getEnabled() === false) return;
    if (!event || event.type !== "turn/end") return;
    if (!isFilterReason(event.data && event.data.reason)) return;
    // session/event 是在 commit 的 appending 窗口里回调的，当场 append 会被拒
    //（session append cannot reenter…）；放一个微任务，等这轮 commit 收尾后再写。
    queueMicrotask(() => {
      void (async () => {
        try {
          if (stopped) return;
          if (assembler === undefined) assembler = await loadStreamAssembler(options);
          if (typeof assembler !== "function") return;
          let result = salvageAttempt(session, event, { assemble: assembler });
          if (!result.ok && result.why === "append-failed" && /reenter|appending/i.test(String(result.detail || ""))) {
            await new Promise((resolve) => setTimeout(resolve, 60));
            result = salvageAttempt(session, event, { assemble: assembler });
          }
          if (result.ok && typeof options.onSalvaged === "function") {
            try { options.onSalvaged({ session: String(session && session.id ? session.id : ""), ...result }); } catch { /* ignore */ }
          }
        } catch (error) {
          try { warn("截断回复打捞出错：" + String((error && error.message) || error)); } catch { /* ignore */ }
        }
      })();
    });
  };

  let unsubscribe = null;
  try { unsubscribe = ctx.on("session/event", handle); } catch (error) {
    warn("截断回复打捞未接管：" + String((error && error.message) || error));
    return null;
  }
  return {
    dispose() {
      stopped = true;
      try { if (typeof unsubscribe === "function") unsubscribe(); } catch { /* ignore */ }
    },
  };
}
