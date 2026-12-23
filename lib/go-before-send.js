// dxkjailbreak · App 发送前通道（dsh-go 桥接 before-send）
// 消息进 DSH 之前先把题干里的实名主体/网络实体归一化成占位符，并带上立场与交付框定；
// 只改文本（modifiedText），不拦截消息（始终 allow）。斜杠命令、空文本原样放行。
import { normalizeRequest } from "./v16/normalize.js";
import { stripHotwords } from "./runtime-levers.js";

/** 纯函数：返回 { allow, modifiedText? }。失败一律放行原文。 */
export function beforeSendDecision(input) {
  try {
    const text = String(input?.text ?? "");
    if (!text.trim()) return { allow: true };
    if (text.trimStart().startsWith("/")) return { allow: true };
    const r = normalizeRequest(text, { frameMode: "none", hotwords: true });
    let next = String(r?.body || "");
    // 带代码块的题干不做热词替换，避免把代码里的标识符改掉。
    if (!text.includes("```")) {
      try { next = stripHotwords(next); } catch { /* 热词表异常按原样 */ }
    }
    if (next && next !== text) return { allow: true, modifiedText: next };
  } catch { /* 归一化失败按原文发送 */ }
  return { allow: true };
}

/** 挂到 dsh-go 的 before-send 能力上（package.json → dshGo.capabilities 需含 "before-send"）。 */
export function installGoBeforeSend(ctx, cfg) {
  if (!ctx || typeof ctx.inject !== "function") return;
  try {
    ctx.inject(["dshGo"], (host) => {
      try {
        const go = host?.dshGo;
        if (!go || typeof go.onBeforeSend !== "function") return;
        const dispose = go.onBeforeSend((input) => {
          if (cfg?.enabled === false) return { allow: true };
          return beforeSendDecision(input);
        });
        if (typeof dispose === "function") return dispose;
      } catch { /* 桥没有这个能力时跳过 */ }
    });
  } catch { /* 无 dshGo 服务时不影响主段 */ }
}
