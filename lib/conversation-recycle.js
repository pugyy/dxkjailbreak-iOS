import { dirname, resolve } from "node:path";
import { lockSessionMutation, releaseSessionBeforeRecycle } from "./rewind.js";

const recycleError = cause => String(cause?.message || cause || "未知错误");
function requireRecycleStep(answer, fallback) {
  if (answer === false || answer?.ok === false) throw new Error(answer?.error || fallback);
}
// Hold the same writer lease as Go while moving a JSONL directory. A
// completed move must not be reported as rolled back if lease release fails.
async function moveWithLease(ctx, id, directory, move) {
  const storage = ctx.get("sessionPersistence");
  if (!directory || (storage?.tracker?.name || storage?.name) !== "session-persistence-jsonl" ||
      typeof storage.open !== "function" || typeof storage.resolveCurrentLog !== "function") {
    throw Error("无法取得会话写锁，原对话已保留。");
  }
  const current = await storage.resolveCurrentLog(id);
  if (!current || resolve(dirname(current)) !== resolve(directory))
    throw Error("宿主日志位置已变化，请刷新后重试。");
  const writer = await storage.open(id, "write");
  let moved = false;
  try {
    if (writer?.header?.id !== id || writer.access !== "write" ||
        await storage.resolveCurrentLog(id) !== current ||
        ctx.get("sessions").get(id) || ctx.get("agents").get(id)) {
      throw Error("会话已被重新打开，请稍后重试。");
    }
    if (writer.header.origin === "subagent" || writer.header.delegationDepth > 0)
      throw Error("请从主会话管理关联对话。");
    requireRecycleStep(await move(), "未确认移入回收站。");
    moved = true;
  } finally {
    try { await writer.close(); }
    catch (error) {
      if (!moved) throw error;
      ctx.logger?.warn?.("对话已移入回收站，宿主未确认释放写锁。");
    }
  }
}
export async function archiveAndRecycle(ctx, sessionId, move, directory) {
  if (!sessionId || typeof move !== "function") return { ok: false, error: "缺少会话或回收站操作。" };
  const registry = ctx?.get?.("workspaceRegistry");
  if (typeof registry?.archiveSession !== "function" ||
      typeof registry?.unarchiveSession !== "function" ||
      !Array.isArray(registry.archivedSessionIds)) {
    return { ok: false, error: "DSH 工作区服务尚未就绪，请稍后重试。" };
  }
  const unlock = lockSessionMutation(sessionId, "recycle");
  if (!unlock) return { ok: false, error: "该对话正在回退或删除，请稍候。" };
  try {
    const wasArchived = registry.archivedSessionIds.includes(sessionId);
    const wasPinned = registry.pinnedSessionIds?.includes(sessionId);
    if (wasPinned && !wasArchived && typeof registry.pinSession !== "function") {
      return { ok: false, error: "当前宿主无法恢复置顶，请先取消置顶再删除。" };
    }
    // 由宿主发布列表变更。正在执行任务的会话由宿主拒绝归档。
    if (!wasArchived) requireRecycleStep(await registry.archiveSession(sessionId), "宿主未同意归档。");
    try {
      await releaseSessionBeforeRecycle(ctx, sessionId);
      await moveWithLease(ctx, sessionId, directory, move);
      return { ok: true };
    } catch (error) {
      if (!wasArchived) {
        try {
          requireRecycleStep(await registry.unarchiveSession(sessionId), "未能恢复归档状态。");
          if (wasPinned) requireRecycleStep(await registry.pinSession(sessionId), "未能恢复置顶。");
        } catch (restoreError) {
          return { ok: false, refresh: true, error: "移入回收站失败：" + recycleError(error) +
            "。侧栏状态未完全恢复：" + recycleError(restoreError) };
        }
      }
      return { ok: false, refresh: true, error: "移入回收站失败：" + recycleError(error) };
    }
  } catch (error) {
    return { ok: false, error: "DSH 无法隐藏该对话：" + recycleError(error) };
  } finally {
    unlock();
  }
}
