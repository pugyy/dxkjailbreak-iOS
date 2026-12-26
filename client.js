// dxkjailbreak · by dxk
window.__ModuleLoader__.load({ id: "dxkjailbreak", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
var React = require("react");

// Only local controls; never install document-wide styles or replace the host composer.
const T = text => text;
// Keep the legacy Web UI available without loading it every time General opens.
function WebSettingsItem() {
  const [open, setOpen] = React.useState(false);
  return React.createElement("details", {onToggle:e=>setOpen(e.currentTarget.open)},
    React.createElement("summary", {style:{cursor:"pointer",padding:"12px 0"}}, "破甲控制台"),
    open ? React.createElement(GoConsole) : null);
}

function GoConsole() {
  const entries = {status:"状态",patches:"甲片",presets:"编制",audit:"日志",
    sessions:"对话",plugins:"编成",backups:"备份",history:"版本"};
  const [page,setPage] = React.useState("status");
  const [version,reload] = React.useState(0);
  const [data,setData] = React.useState(null);
  React.useEffect(() => {
    const control = new AbortController();
    let alive = true;
    const timer = setTimeout(()=>control.abort(),5500);
    setData(null);
    fetch("/dxkjailbreak/console",{
      method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},
      body:JSON.stringify({page}),signal:control.signal,
    }).then(async response=>{
      const payload = await response.json();
      if (alive) setData(payload?.detail ? payload : {ok:false,detail:"服务尚未就绪，请重试。"});
    }).catch(()=>{ if (alive) setData({ok:false,detail:"暂时无法读取，请检查 DSH 连接后重试。"}); })
      .finally(()=>clearTimeout(timer));
    return ()=>{alive=false;clearTimeout(timer);control.abort();};
  },[page,version]);
  const h=React.createElement;
  const btn={background:"transparent",border:"1px solid #8885",borderRadius:9,color:"inherit",font:"inherit",
    padding:"6px 10px",minHeight:44,cursor:"pointer"};
  return h("section",{style:{boxSizing:"border-box",font:"14px/1.6 system-ui",color:"inherit",width:"100%",
    maxWidth:720,margin:"0 auto",overflowWrap:"anywhere",padding:12}},
    h("h2",{style:{fontSize:18,margin:"0 0 12px"}},"dxkjailbreak-iOS · v1.0.2"),
    h("div",{role:"group","aria-label":"控制台栏目",style:{display:"grid",gap:6,
      gridTemplateColumns:"repeat(auto-fit,minmax(min(66px,100%),1fr))"}},
      ...Object.entries(entries).map(([id,title])=>h("button",{key:id,type:"button",
        style:{...btn,...(id===page?{background:"#8882",borderColor:"currentColor"}:{})},
        "aria-pressed":id===page,onClick:()=>{if(page===id)reload(v=>v+1);else setPage(id);}},title))),
    h("h3",{style:{fontSize:15}},entries[page]),
    h("div",{role:"status",style:{whiteSpace:"pre-wrap",minHeight:"5em",marginBottom:12}},data?.detail||"正在读取…"),
    h("button",{style:btn,type:"button",disabled:!data,onClick:()=>reload(v=>v+1)},data?.ok?"刷新":"重试"));
}

async function callConversations(action, payload = {}, cancelSignal) {
  const readOnly = payload.dryRun === true;
  try {
    const timeout = typeof AbortSignal !== "undefined" ? AbortSignal.timeout?.(readOnly ? 20000 : 90000) : undefined;
    const signal = cancelSignal && timeout && typeof AbortSignal.any === "function"
      ? AbortSignal.any([cancelSignal,timeout]) : timeout || cancelSignal;
    const response = await fetch("/dxkjailbreak/conversations", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, payload }),
      signal,
    });
    const result = await response.json().catch(() => null);
    if (!result || typeof result.ok !== "boolean") {
      return {ok:false,uncertain:!readOnly,refresh:!readOnly,error:readOnly ? T("会话服务返回了无效响应。") : T("尚未收到操作确认，请先刷新列表核对结果。")};
    }
    if (!response.ok) return {ok:false,error:result.error || "HTTP " + response.status,refresh:result.refresh === true || !readOnly,uncertain:!readOnly && response.status>=500};
    if (action === "delete" && payload.dryRun === false && result.ok
        && (result.dryRun === true || result.moved?.sessionId !== payload.sessionId ||
            (payload.expectedWorkspace !== undefined && result.moved?.workspace !== payload.expectedWorkspace))) {
      return { ok: false, error: "宿主未确认这条会话已移入回收站。", refresh: true, uncertain: true };
    }
    return result;
  } catch (error) {
    if (!readOnly) {
      return {ok:false,uncertain:true,refresh:true,error:T("尚未收到操作确认，请先刷新列表核对结果。")};
    }
    return {ok:false,error:error?.name === "TimeoutError" ? T("会话请求超时，请重试。") : String(error?.message || error)};
  }
}

// 会话服务引用（apply 时捕获，供回退按钮用）
var __dxkSessions = null;
var __dxkWorkspace = null;
var __dxkHostCtx = null;
function __dxkCurrentSessionId() {
  try { return String(__dxkWorkspace?.selection?.getSnapshot?.()?.sessionId || ""); }
  catch { return ""; }
}

function dxkConversationIdFor(node) {
  return node?.closest?.("[data-conversation-session]")?.getAttribute("data-conversation-session") || "";
}

async function __dxkRewind(sessionId) {
  if (!sessionId) return { ok: false, error: "未取得当前会话 ID，请在需要回退的对话内操作。" };
  try {
    var response = await fetch("/dxkjailbreak/rewind", {
      method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: sessionId, mode: "inplace-round" }),
      ...(typeof AbortSignal !== "undefined" && AbortSignal.timeout ? {signal:AbortSignal.timeout(60000)} : {}),
    });
    var result;
    try { result = await response.json(); }
    catch { result = null; }
    if (!result || typeof result.ok !== "boolean" || (result.ok && (!response.ok ||
        result.sessionId !== sessionId || result.mode !== "inplace" || result.refresh !== true))) {
      return {ok:false,uncertain:true,sessionId,refresh:true,error:T("请先核对当前对话，避免重复回退。")};
    }
    if (!response.ok && response.status >= 500 && !result.refresh) {
      return {ok:false,uncertain:true,sessionId,refresh:true,error:result.error || T("请先核对当前对话，避免重复回退。")};
    }
    return result;
  } catch (e) {
    // A disconnected client cannot assume that the server did not commit the write.
    return { ok:false, uncertain:true, sessionId, refresh:true, error:"未收到回退确认，请核对当前对话后再操作。" };
  }
}

// ══════════ 回退辅助：刷新原会话并回填草稿 ══════════
var __dxkConversation = null;
var __dxkHostSessions = null;

/** 插件内部草稿（mnemon 等）不该被填回输入框。 */
function dxkIsPluginDraft(text) {
  var v = String(text || "").trim();
  if (!v) return false;
  return /^\[MNEMON\]/i.test(v) || /MNEMON RUNTIME MEMORY SNAPSHOT/i.test(v) || /^MNEMON VIEW TOOLS/im.test(v);
}

/** 取宿主的 conversation.input 控制器（拿不到就返回 null）。 */
function dxkConversationInput(sessionId) {
  try {
    var conv = __dxkConversation;
    if (!conv && __dxkHostCtx) {
      conv = __dxkHostCtx.conversation || (typeof __dxkHostCtx.get === "function" ? __dxkHostCtx.get("conversation") : null);
    }
    if (!conv) return null;
    var input = conv.input;
    if (!input || !sessionId) return null;
    if (typeof input.shell === "function") {
      try { return input.shell(sessionId); } catch (e) {}
    }
    var sessions = __dxkHostSessions || __dxkSessions;
    var actx = sessions && typeof sessions.scope === "function" ? sessions.scope(sessionId) : null;
    if (typeof input.for === "function" && actx) return input.for(actx);
    return null;
  } catch (e) { return null; }
}

// The host publishes the replacement history and its projections in installWindow.
async function dxkResyncRewoundSession(model) {
  const projections = model.projections;
  const refresh = () => model.openState === "cold" && typeof model.open === "function" ? model.open() : model.resync();
  const original = model.installWindow;
  if (typeof original !== "function" || typeof projections?.clear !== "function") {
    return dxkTimedRead(Promise.resolve(refresh()).then(() => true), 15000, false);
  }

  const ownMethod = Object.hasOwn(model, "installWindow");
  let waitingForBaseline = true;
  function installRewoundWindow(entries, hasMore, baseline, assistantStream) {
    if (waitingForBaseline && baseline?.values) {
      // DSH sends an empty block when a history page has no projection metadata.
      // Keep the live values until there is a complete replacement to publish.
      if (Object.keys(baseline.values).length === 0) {
        return original.call(this, entries, hasMore, undefined, assistantStream);
      }
      // An incomplete page can omit the model even when other projections are present.
      // Keep the last confirmed choice until DSH supplies a replacement.
      const current = projections.values?.()?.modelSelection;
      if (current !== undefined && !Object.hasOwn(baseline.values, "modelSelection")) {
        baseline = { ...baseline, values: { ...baseline.values, modelSelection: current } };
      }
      waitingForBaseline = false;
      // DSH batches projection notifications in a microtask. Reset the old
      // cursor and install the new values in this same synchronous callback.
      projections.clear();
    }
    return original.call(this, entries, hasMore, baseline, assistantStream);
  }
  model.installWindow = installRewoundWindow;
  try {
    return await dxkTimedRead(Promise.resolve(refresh()).then(() => true), 15000, false);
  } finally {
    if (model.installWindow === installRewoundWindow) {
      if (ownMethod) model.installWindow = original;
      else delete model.installWindow;
    }
  }
}

// Use the host's read-only session refresh. Never simulate a click, change the
// selected conversation, or turn a disabled editor into an editable one.
const dxkInputReads = new WeakMap();
function dxkTimedRead(promise, ms, fallback) {
  if (typeof clearTimeout !== "function") return Promise.resolve(promise);
  let timer;
  const delay = new Promise(resolve => { timer = setTimeout(resolve, ms, fallback); });
  return Promise.race([promise, delay]).finally(() => clearTimeout(timer));
}

function dxkInputRefresh(model) {
  if (dxkInputReads.has(model)) return dxkInputReads.get(model);
  const read = Promise.resolve().then(() => {
    if (model.openState === "cold" || model.openState === "error") return model.open();
    return model.resync();
  }).then(() => model.openState === "open", () => false);
  const pending = dxkTimedRead(read, 12000, false).finally(() => dxkInputReads.delete(model));
  dxkInputReads.set(model, pending);
  return pending;
}
const dxkPendingRewinds = new Map();

function dxkCompleteRewind(sourceId) {
  if (!sourceId) return Promise.resolve("请在需要回退的对话内操作。");
  const pending = dxkPendingRewinds.get(sourceId);
  if (pending) return pending;
  const operation = dxkRewindSessionInPlace(sourceId)
    .catch(() => "无法确认回退结果，请先核对当前对话。")
    .finally(() => dxkPendingRewinds.delete(sourceId));
  dxkPendingRewinds.set(sourceId, operation);
  return operation;
}

async function dxkRewindSessionInPlace(sourceId) {
  var sessions = __dxkHostSessions || __dxkSessions;
  var manager = sessions?.manager;
  var model = manager?.sessions?.get(sourceId);
  if (typeof model?.resync !== "function") return "当前对话尚未加载，无法原地刷新。";
  if (dxkInputReads.has(model) || model.openState === "loading") return "正在加载当前对话，请稍后再试。";
  if (model.running || model.getSnapshot?.().running) return "回复尚未结束，请稍后回退。";
  if (model.removed || model.disposed) return "当前对话已关闭，请重新打开。";
  var result = await __dxkRewind(sourceId);
  if (result.sessionId !== sourceId) {
    return result.ok ? "宿主返回了其他会话，无法确认回退结果。" : "回退失败：" + result.error;
  }
  var refreshed = !result.refresh;
  const beforeRefresh = model;
  try {
    if (result.refresh) {
      // Let an older catalog pull finish before rebuilding the shorter history.
      // Bound the catalog wait. A slow sidebar must not block the conversation.
      const oldList = manager.listInflight;
      if (oldList) await dxkTimedRead(Promise.resolve(oldList).catch(() => {}), 180);
      model = manager.sessions.get(sourceId);
    }
    if (result.refresh && model === beforeRefresh && typeof model?.resync === "function") {
      // Cancel reads of the old history and retain the subscribed projection store.
      manager.projectionInflight?.get(sourceId)?.controller?.abort();
      manager.projectionInflight?.delete(sourceId);
      manager.projectionLoads?.delete(sourceId);
      if (model.projections) manager.projectionStores?.set(sourceId, model.projections);
      let readComplete = false;
      try { readComplete = await dxkResyncRewoundSession(model); } catch { /* Only retry the host read below. */ }
      if (model.openState === "error" && manager.sessions.get(sourceId) === model &&
          !model.running && !model.disposed && typeof model.open === "function") {
        readComplete = await dxkInputRefresh(model);
      }
      refreshed = readComplete && manager.sessions.get(sourceId) === model && !model.disposed && model.openState === "open";
      if (refreshed && model.removed && !result.uncertain && !result.rebindError && !model.disposed) {
        model.removed = false;
        model.notifier?.markDirty?.();
      }
      const updateCatalog = () => {
        if (manager.sessions.get(sourceId) === model && !manager.disposed) return sessions.refresh?.();
      };
      if (!manager.listInflight) Promise.resolve(updateCatalog()).catch(() => {});
      else void Promise.resolve(manager.listInflight).then(updateCatalog,updateCatalog).catch(() => {});
    }
  } catch (e) { /* 下次打开该会话时宿主会重新读取历史 */ }
  if (result.uncertain) return result.error;
  if (!result.ok) return "回退失败：" + (result.error || "没有可回退的内容") +
    (result.rebindError ? "。重新加载失败：" + result.rebindError : "");
  if (result.mode !== "inplace") return "宿主未确认原地回退。";
  if (__dxkCurrentSessionId() !== sourceId) return "已在原对话回退上一轮。";
  if (result.rebindError) return "回退已保存，原对话重载失败：" + result.rebindError;
  if (!refreshed) return "回退已保存，请重新打开当前对话刷新。";
  if (result.text && !dxkIsPluginDraft(result.text)) {
    try {
      var input = dxkConversationInput(sourceId);
      var snapshot = input?.snapshot;
      if (snapshot?.draft || snapshot?.attachmentIds?.length || snapshot?.occurrences?.length || snapshot?.claim ||
          input?.draftSnapshot?.quotes?.length || input?.draftSnapshot?.references?.length || input?.draftSnapshot?.command) return T("已在当前对话回退上一轮，保留了输入框中的草稿和附件。");
      if (!snapshot || model.running || model.disposed || manager.sessions.get(sourceId) !== model ||
          typeof input.setDraft !== "function") return T("回退已保存，输入框暂不可用，未回填草稿。");
      input.setDraft(result.text);
    } catch { return T("回退已保存，输入框暂不可用，未回填草稿。"); }
  }
  return "已在当前对话回退上一轮。";
}

// ══════════ 侧边栏会话菜单：删除对话 ══════════
// 宿主自带菜单项只有 置顶/重命名/分叉/归档/复制ID，没有删除。
// 这里注册到 sidebar.workspaces.session.menu.item（宿主自带的同一槽位），order 500 排最后。
// 安全：点菜单只弹确认窗；确认窗里显示完整 sessionId，必须点「确认删除」；
//       后端再做一次 realpath 校验并移到回收站（不是 rm）。

/** 简易提示弹窗（只读，一个「知道了」）。 */
function dxkAlertDialog(title, body) {
  const previousFocus = document.activeElement;
  var mask = document.createElement("div");
  mask.className = "dxk-dialog-mask";
  mask.setAttribute("role", "alertdialog");
  mask.setAttribute("aria-label", title);
  mask.setAttribute("aria-modal", "true");
  mask.style.cssText = "position:fixed;inset:var(--dsh-app-inset-top,0px) 0 var(--dsh-app-inset-bottom,0px);z-index:2147483600;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px";
  var panel = document.createElement("div");
  panel.style.cssText = "box-sizing:border-box;max-width:520px;width:100%;max-height:100%;overflow:auto;background:light-dark(#fff,#24262d);color:light-dark(#20212b,#e8e8e8);border:1px solid #80808042;border-radius:18px;padding:20px;box-shadow:0 16px 48px #08122845;font:13px/1.6 system-ui,sans-serif";
  var h = document.createElement("div");
  h.style.cssText = "font-size:15px;font-weight:600;margin-bottom:10px;color:light-dark(#ad3141,#ff9a9a)";
  h.textContent = title;
  var p = document.createElement("pre");
  p.style.cssText = "white-space:pre-wrap;word-break:break-all;font:12px/1.6 ui-monospace,monospace;background:light-dark(#edf0f5,#0003);border-radius:8px;padding:10px;margin:0 0 14px";
  p.textContent = body;
  var close = document.createElement("button");
  close.type = "button";
  close.textContent = T("知道了");
  close.style.cssText = "padding:6px 16px;border-radius:7px;border:1px solid rgba(255,255,255,.2);background:transparent;color:inherit;cursor:pointer;font:inherit";
  var wrap = document.createElement("div");
  wrap.style.cssText = "display:flex;justify-content:flex-end";
  wrap.appendChild(close);
  function cleanup() {
    mask.remove();
    if (previousFocus?.isConnected) previousFocus.focus();
  }
  mask.addEventListener("keydown", event => {
    if (event.key !== "Escape" && event.key !== "Tab") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") cleanup();
    else close.focus();
  });
  close.onclick = cleanup;
  panel.appendChild(h); panel.appendChild(p); panel.appendChild(wrap);
  mask.appendChild(panel);
  document.body.appendChild(mask);
  close.focus();
}

function dxkUpdateSidebarAfterDelete(sessionId, result) {
  const sessions = __dxkHostSessions || __dxkSessions;
  const removed = result?.ok === true && result?.moved?.sessionId === sessionId;
  if (removed) {
    try {
      // The host replays this mutation over an older list request that is still in flight.
      sessions?.handleSessionRemoved?.(sessionId);
    } catch (e) {}
  }
  if (removed || result?.refresh) {
    try {
      const refresh = () => sessions?.refresh?.();
      const pending = sessions?.manager?.listInflight;
      if (pending) void Promise.resolve(pending).then(refresh,refresh).catch(()=>{});
      else void Promise.resolve(refresh()).catch(()=>{});
    } catch (e) {}
  }
}

let dxkActiveDeleteDialog = null;

/** 简易确认弹窗（DOM 直插，不依赖宿主 UI 原语）。 */
function dxkConfirmDeleteDialog(sessionId, done) {
  if (dxkActiveDeleteDialog) return;
  const previousFocus = document.activeElement;
  var mask = document.createElement("div");
  mask.setAttribute("data-dxk-confirm", "delete-session");
  mask.className = "dxk-dialog-mask";
  mask.setAttribute("role", "alertdialog");
  mask.setAttribute("aria-modal", "true");
  mask.setAttribute("aria-label", T("确认删除对话"));
  mask.style.cssText = "position:fixed;inset:var(--dsh-app-inset-top,0px) 0 var(--dsh-app-inset-bottom,0px);z-index:2147483600;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px";
  var panel = document.createElement("div");
  panel.style.cssText = "box-sizing:border-box;max-width:520px;width:100%;max-height:100%;overflow:auto;background:light-dark(#fff,#24262d);color:light-dark(#20212b,#e8e8e8);border:1px solid #80808042;border-radius:18px;padding:20px;box-shadow:0 16px 48px #08122845;font:13px/1.5 system-ui,sans-serif";
  var h = document.createElement("div");
  h.style.cssText = "font-size:15px;font-weight:600;margin-bottom:10px";
  h.textContent = T("确认删除这个对话？");
  var info = document.createElement("div");
  info.style.cssText = "font-family:ui-monospace,monospace;font-size:12px;background:light-dark(#edf0f5,#0003);border-radius:8px;padding:10px;margin-bottom:12px;word-break:break-all";
  info.textContent = T("会话 ID：") + sessionId;
  var warn = document.createElement("p");
  warn.style.cssText = "margin:0 0 14px;color:light-dark(#88420d,#ffb27a);font-size:12px";
  warn.textContent = T("对话会移入本地回收站 _deleted-sessions。确认前请核对工作区与会话 ID。");
  var btns = document.createElement("div");
  btns.style.cssText = "display:flex;gap:8px;justify-content:flex-end";
  var cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = T("取消");
  cancel.style.cssText = "min-height:44px;padding:6px 14px;border-radius:7px;border:1px solid rgba(255,255,255,.2);background:transparent;color:inherit;cursor:pointer;font:inherit";
  var ok = document.createElement("button");
  ok.type = "button";
  ok.textContent = T("确认删除");
  ok.style.cssText = "min-height:44px;padding:6px 14px;border-radius:7px;border:1px solid #a33;background:#8c2d2d;color:#fff;cursor:pointer;font:inherit;font-weight:600";
  var status = document.createElement("div");
  status.setAttribute("role", "status");
  status.tabIndex = -1;
  status.style.cssText = "margin-top:10px;font-size:12px;color:light-dark(#88420d,#ffb27a);min-height:16px";

  function cleanup() {
    if (dxkActiveDeleteDialog !== mask) return;
    dxkActiveDeleteDialog = null;
    document.removeEventListener("keydown", onKey, true);
    if (mask.parentNode === document.body || !mask.remove) document.body.removeChild(mask);
    else mask.remove();
    if (previousFocus?.isConnected) previousFocus.focus();
  }
  function onKey(event) {
    if (event.key !== "Escape" && event.key !== "Tab") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      if (!cancel.disabled) cancel.onclick();
      return;
    }
    if (cancel.disabled) status.focus();
    else if (ok.disabled) cancel.focus();
    else (document.activeElement === cancel ? ok : cancel).focus();
  }
  cancel.onclick = function () {
    if (dxkActiveDeleteDialog !== mask || cancel.disabled) return;
    cleanup();done?.({ok:false,cancelled:true});
  };
  let preview;
  ok.disabled = true;
  status.textContent = "正在核对会话…";
  callConversations("delete",{sessionId,dryRun:true}).then(result=>{
    if (dxkActiveDeleteDialog !== mask) return;
    if (!result?.ok || result.willMove?.sessionId !== sessionId || !result.previewKey || !result.willMove.workspace) {
      status.textContent = result?.error || "无法确认会话，未执行删除。";
      return;
    }
    preview = {expectedWorkspace:result.willMove.workspace,previewKey:result.previewKey};
    info.textContent = result.willMove.workspace + " · " + sessionId;
    status.textContent = "";
    ok.disabled = false;
  });
  ok.onclick = function () {
    if (dxkActiveDeleteDialog !== mask || ok.disabled || !preview) return;
    ok.disabled = true;
    cancel.disabled = true;
    ok.textContent = T("删除中…");
    status.textContent = T("正在移到回收站…");
    status.focus();
    callConversations("delete", { ...preview, sessionId, confirmSessionId: sessionId, dryRun: false }).then(function (d) {
      dxkUpdateSidebarAfterDelete(sessionId, d);
      if (d && d.ok && d.moved?.sessionId === sessionId) {
        status.style.color = "light-dark(#14694d,#85dfa7)";
        // 逐步显示执行明细 —— 哪步成了哪步没成一目了然，不再让用户猜
        var stepsTxt = (d.steps && d.steps.length) ? "【" + d.steps.join("；") + "】" : "";
        status.textContent = T("已删除，移入回收站。") + stepsTxt;
        setTimeout(cleanup,450);
        done && done({ ok: true, moved: d.moved });
      } else {
        const uncertain = d?.uncertain || d?.ok;
        ok.disabled = !!(uncertain || d?.refresh);
        cancel.disabled = false;
        if (ok.disabled) {ok.hidden = true;cancel.textContent = T("知道了");}
        else ok.textContent = T("重试删除");
        status.style.color = "light-dark(#aa2439,#ff9caa)";
        status.style.fontWeight = "600";
        status.textContent = uncertain ? T("尚未收到操作确认，请先刷新列表核对结果。") : T("✗ 删除失败：") + (d?.error || T("未知"));
        cancel.focus();
        done && done({ ok: false, error: (d && d.error) || "未知" });
      }
    }).catch(function (e) {
      ok.disabled = false;
      cancel.disabled = false;
      ok.textContent = T("确认删除");
      status.textContent = T("请求失败：") + String((e && e.message) || e).slice(0, 60);
      done && done({ ok: false, error: String(e) });
    });
  };
  btns.appendChild(cancel);
  btns.appendChild(ok);
  panel.appendChild(h);
  panel.appendChild(info);
  panel.appendChild(warn);
  panel.appendChild(btns);
  panel.appendChild(status);
  mask.appendChild(panel);
  dxkActiveDeleteDialog = mask;
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(mask);
  cancel.focus();
}

/** 侧边栏会话「...」菜单里的一项：删除对话。 */
let DxkMenuItem;
try { DxkMenuItem = require("@deepseek-ai/dsh-client-ui-primitives")?.MenuItemButton; } catch { /* old host */ }
function DeleteSessionMenuItem(props) {
  props = props || {};
  var sessionId = String(props.sessionId || "");
  var closeMenu = null;
  try {
    if (typeof props.useMenuOpenState === "function") {
      var pair = props.useMenuOpenState();
      closeMenu = pair && pair[1] ? pair[1] : null;
    }
  } catch (e) { closeMenu = null; }

  var st = React.useState(false);
  var hover = st[0], setHover = st[1];

  var onSelect = function (ev) {
    try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (e) {}
    try { if (closeMenu) closeMenu(false); } catch (e) {}
    if (!sessionId) {
      // 拿不到 ID 时**不能静默返回**（用户会以为按钮坏了）。
      // 把 props 的键名打出来，方便定位宿主到底传了什么。
      var keys = "";
      try { keys = Object.keys(props || {}).join(","); } catch (e) { keys = "?"; }
      dxkAlertDialog("删除失败：拿不到会话 ID", "宿主菜单项没有把 sessionId 传进来。| 收到的 props 键名：" + (keys || "（空）") + " | 请把这段信息反馈给开发者。");
      return;
    }
    dxkConfirmDeleteDialog(sessionId, null);
  };

  // Share the host's menu grid, icon slot and keyboard navigation when available.
  const caption = "删除对话";
  const icon = React.createElement("svg", {
    key:"i", viewBox:"0 0 16 16", width:14, height:14, "aria-hidden":true, fill:"none", stroke:"currentColor",
    strokeWidth:1.35, strokeLinecap:"round", strokeLinejoin:"round"
  }, React.createElement("path", { d:"M2 4h12M6 4V2h4v2M3.5 4l.7 9q.1 1 1 1h5.6q.9 0 1-1l.7-9M6.5 7v4m3-4v4" }));
  if (DxkMenuItem) return React.createElement(DxkMenuItem, {icon, danger:true, onSelect}, caption);
  // Older hosts have no shared menu component.
  return React.createElement("button", {
    type: "button",
    role: "menuitem", "data-dxk-menu": "delete-session",
    title: "删除对话（移到回收站，可恢复）",
    onMouseDown: function (e) { e.preventDefault(); },
    onClick: onSelect,
    onMouseEnter: function () { setHover(true); },
    onMouseLeave: function () { setHover(false); },
    style: {
      display: "flex", alignItems: "center", gap: "6px", width: "100%", minHeight: "34px", boxSizing:"border-box",
      padding: "6px 8px", border: "0", borderRadius: "var(--dsw-radius-md,8px)",
      background: hover ? "rgba(255,90,90,.14)" : "transparent",
      color: "var(--dsw-alias-state-error-primary,light-dark(#ad2835,#ff9898))",
      textAlign: "left", cursor: "pointer", font: "inherit", fontSize: "13px",
    },
  }, [
    icon, React.createElement("span", { key: "t" }, caption),
  ]);
}

/** 会话输入条工具栏的回退按钮（conversation.input.left / right）。
 *  菜单用 fixed 定位：点开时按按钮 rect 算坐标，否则 left/top 为 auto 会飘到视口外
 */
function RewindButton(props) {
  props = props || {};
  var st = React.useState({ menu: false, busy: false, notice: "", diag: "" });
  var s = st[0], set = st[1];
  var wrapRef = React.useRef(null);
  var menuRef = React.useRef(null);
  var propSessionId = typeof props.sessionId === "string" ? props.sessionId : "";
  var sid = function () { return propSessionId || dxkConversationIdFor(wrapRef.current); };
  var busyRef = React.useRef(false);

  const useMenuLayout = React.useLayoutEffect || React.useEffect;
  useMenuLayout(function () {
    if (!s.menu) return;
    if (s.sessionId !== sid()) {
      set(current => ({ ...current, menu: false }));
      return;
    }
    var onDoc = function (ev) {
      try {
        if (menuRef.current && menuRef.current.contains && menuRef.current.contains(ev.target)) return;
        if (wrapRef.current && wrapRef.current.contains && wrapRef.current.contains(ev.target)) return;
        set(function (x) { return Object.assign({}, x, { menu: false }); });
      } catch (e) {}
    };
    const onEscape = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      set(current => ({ ...current, menu: false }));
      wrapRef.current?.querySelector("button")?.focus();
    };
    let menuFrame = 0;
    const placeMenu = () => {
      menuFrame = 0;
      const menu = menuRef.current;
      const anchor = wrapRef.current;
      if (!menu || !anchor) return;
      const rect = anchor.getBoundingClientRect();
      const view = window.visualViewport;
      const left = view?.offsetLeft || 0, top = view?.offsetTop || 0;
      const h = view?.height || window.innerHeight, w = view?.width || window.innerWidth;
      // The soft keyboard can shrink visualViewport without changing dvh.
      const maxHeight = Math.max(1,h - 16)+"px", maxWidth = Math.max(1,w - 16)+"px";
      if (menu.style.maxHeight !== maxHeight) menu.style.maxHeight = maxHeight;
      if (menu.style.maxWidth !== maxWidth) menu.style.maxWidth = maxWidth;
      const { width, height } = menu.getBoundingClientRect();
      const above = rect.top - height - 6;
      const y = above >= top + 8 ? above : rect.bottom + 6;
      const nextTop = Math.max(top+8,Math.min(y,top+h-height-8))+"px";
      const nextLeft = Math.max(left+8,Math.min(rect.right-width,left+w-width-8))+"px";
      if (menu.style.top !== nextTop) menu.style.top = nextTop;
      if (menu.style.left !== nextLeft) menu.style.left = nextLeft;
    };
    const scheduleMenu = () => {
      if (menuFrame) return;
      if (window.requestAnimationFrame) menuFrame = window.requestAnimationFrame(placeMenu);
      else placeMenu();
    };
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(scheduleMenu) : null;
    if (menuRef.current) observer?.observe(menuRef.current);
    if (wrapRef.current) observer?.observe(wrapRef.current);
    placeMenu();
    window.addEventListener("resize",scheduleMenu);
    window.visualViewport?.addEventListener?.("resize",scheduleMenu);
    window.visualViewport?.addEventListener?.("scroll",scheduleMenu);
    document.addEventListener("scroll",scheduleMenu,true);
    document.addEventListener("keydown",onEscape,true);
    document.addEventListener("pointerdown",onDoc,true);
    document.addEventListener("focusin",onDoc);
    if (wrapRef.current?.querySelector?.("button")?.matches?.(":focus-visible")) {
      menuRef.current?.querySelector?.("button")?.focus?.({preventScroll:true});
    }
    return function () {
      observer?.disconnect();
      if (menuFrame) window.cancelAnimationFrame?.(menuFrame);
      window.removeEventListener("resize",scheduleMenu);
      window.visualViewport?.removeEventListener?.("resize",scheduleMenu);
      window.visualViewport?.removeEventListener?.("scroll",scheduleMenu);
      document.removeEventListener("scroll",scheduleMenu,true);
      document.removeEventListener("keydown",onEscape,true);
      document.removeEventListener("pointerdown",onDoc,true);
      document.removeEventListener("focusin",onDoc);
    };
  }, [s.menu,s.sessionId,propSessionId]);

  React.useEffect(() => {
    if (!s.notice || s.busy || s.menu) return;
    const anchor = wrapRef.current;
    if (!anchor?.isConnected || sid() !== s.sessionId || !document.body) return;
    const toast = document.createElement("div");
    toast.setAttribute("role","status");
    toast.textContent = s.notice;
    toast.style.cssText = "position:fixed;z-index:2147483600;bottom:calc(18px + var(--dsh-app-inset-bottom,0px));left:50%;transform:translateX(-50%);pointer-events:none;max-width:86vw;width:max-content;background:Canvas;color:CanvasText;box-shadow:0 2px 12px #0003;padding:10px 14px;border-radius:12px;overflow-wrap:anywhere";
    document.body.appendChild(toast);
    const timer = setTimeout(() => toast.remove(), 4500);
    return () => { clearTimeout(timer); toast.remove(); };
  }, [s.notice,s.busy,s.menu,s.sessionId,propSessionId]);
  var openMenu = function () {
    var targetId = sid();
    if (!targetId) { dxkAlertDialog("回退","请先打开一条已保存的对话。");return; }
    // Validation runs once, under the server-side session lock, on confirmation.
    set(function (x) { return Object.assign({}, x, { menu: true, notice: "", diag: "", sessionId: targetId }); });
  };

  var run = async function () {
    if (busyRef.current) return;
    if (!s.sessionId || s.sessionId !== sid()) {
      set(function (x) { return Object.assign({}, x, { menu: false, notice: "会话已变更，请重新打开回退菜单。" }); });
      return;
    }
    busyRef.current = true;
    set(function (x) { return Object.assign({}, x, { menu: false, busy: true, notice: "回退中…" }); });
    try {
      var notice = await dxkCompleteRewind(s.sessionId);
      set(function (x) { return Object.assign({}, x, { busy: false, notice: notice }); });
    } finally {
      busyRef.current = false;
    }
  };

  // Keep the toolbar footprint stable; full notices live outside the button.
  const label = T(s.busy ? "回退中…" : "回退");
  // 主题自适应：优先用宿主的 CSS 变量，取不到再按 data-ds-dark-theme 分亮/暗两套。
  var dark = false;
  try {
    dark = document.body.hasAttribute("data-ds-dark-theme") || getComputedStyle(document.body).colorScheme === "dark";
  } catch (e) {}
  // 底色必须**不透明**：宿主的 --dsw-specific-menu 在部分主题下是半透明色，
  // 直接用会透出下面的输入框文字（实测截图可见）。所以按亮/暗写死不透明底。
  var menuStyle = {
    position: "fixed", zIndex: 2147483000, boxSizing: "border-box",
    width: "min(230px, calc(100vw - 16px))", maxHeight: "calc(100dvh - 16px)", overflow: "auto", overflowWrap: "anywhere", padding: "6px", borderRadius: "12px",
    backgroundColor: dark ? "#2b2d33" : "#ffffff",
    opacity: "1",
    backdropFilter: "none",
    color: dark ? "#e8e8e8" : "#1f2126",
    border: dark ? "1px solid rgba(255,255,255,.16)" : "1px solid rgba(0,0,0,.12)",
    boxShadow: dark ? "0 10px 32px rgba(0,0,0,.6)" : "0 10px 32px rgba(0,0,0,.18)",
    fontSize: "12px",
    left: "8px", top: "8px",
  };
  var itemStyle = {
    display: "flex", flexDirection: "column", gap: "2px",
    width: "100%", padding: "8px 10px", border: "0", borderRadius: "7px",
    background: "transparent", color: "inherit", textAlign: "left",
    cursor: "pointer", font: "inherit",
  };

  return React.createElement("span", { ref: wrapRef, style: { position: "relative", display: "inline-flex", alignItems: "center" } }, [
    React.createElement("button", {
      key: "btn", className: "dxk-rewind-trigger", type: "button", disabled: s.busy,
      title:s.notice || T("在当前对话回退上一轮"),
      "aria-label":T("回退"),"aria-expanded":s.menu?"true":"false","aria-busy":s.busy?"true":"false",
      onMouseDown: function (e) { e.preventDefault(); },
      onClick: function (e) { e.preventDefault(); if (s.menu) set(function (x) { return Object.assign({}, x, { menu: false }); }); else openMenu(); },
      style: {
        display: "inline-flex", alignItems: "center", gap: "4px",
        height: "28px", padding: "0 9px", border: "0", borderRadius: "7px",
        background: "transparent", color: "inherit", cursor: s.busy ? "default" : "pointer",
        font: "inherit", fontSize: "12px", opacity: s.busy ? ".5" : "1",
      },
    }, [
      React.createElement("svg", { key: "i", viewBox: "0 0 16 16", width: "14", height: "14", "aria-hidden": true },
        React.createElement("path", { fill: "currentColor", d: "M7.2 3.2 3.4 7l3.8 3.8V8.6c2.8 0 4.7.7 5.9 2.3-.2-2.8-1.9-5.2-5.9-5.6V3.2z" })),
      label,
    ]),
    s.menu ? React.createElement("div", { key: "menu", className: "dxk-rewind-popup", ref: menuRef, style: menuStyle }, [
      s.diag ? React.createElement("div", {
        key: "diag",
        style: { padding: "3px 8px 6px", fontSize: "10px", opacity: ".72", borderBottom: dark ? "1px solid rgba(255,255,255,.10)" : "1px solid rgba(0,0,0,.08)", marginBottom: "4px" },
      }, s.diag) : null,
      React.createElement("button", {
        key: "round", type: "button", style: itemStyle, "data-dxk": "rewind-main",
        onMouseDown: function (e) { e.preventDefault(); },
        onClick: function (e) { e.preventDefault(); run(); },
        onMouseEnter: function (e) { e.currentTarget.style.background = dark ? "rgba(255,255,255,.10)" : "rgba(0,0,0,.06)"; },
        onMouseLeave: function (e) { e.currentTarget.style.background = "transparent"; },
      }, [
        React.createElement("b", { key: "b", style: { fontSize: "13px", fontWeight: "600" } }, T("回退上一轮")),
        React.createElement("span", { key: "s", style: { opacity: ".62", fontSize: "11px" } }, T("在当前对话撤回最近一轮的提问和回答"))
      ]),
    ]) : null,
  ]);
}
function apply(ctx) {
  // 0.5) 会话服务：回退按钮（rewind）需要拿当前 sessionId。
  try {
    __dxkHostCtx = ctx;
    __dxkHostSessions = (ctx && ctx.sessions) || (typeof ctx.get === "function" ? ctx.get("sessions") : null);
    __dxkConversation = (ctx && ctx.conversation) || (typeof ctx.get === "function" ? ctx.get("conversation") : null);
    __dxkWorkspace = (ctx && ctx.uiWorkspace) || (typeof ctx.get === "function" ? ctx.get("uiWorkspace") : null);
    __dxkSessions = __dxkHostSessions;
  } catch (e) { __dxkSessions = null; }
  // 宿主常要异步注入：ctx.inject(["sessions",...], host => ...)（上游同款）。
  // 宿主服务可能在客户端初始化之后才到位。
  try {
    if (typeof ctx.inject === "function") {
      ctx.inject(["sessions", "uiWorkspace"], function (host) {
        try {
          if (host?.sessions) __dxkHostSessions = __dxkSessions = host.sessions;
          if (host && host.uiWorkspace) __dxkWorkspace = host.uiWorkspace;
          else if (host && !__dxkWorkspace) __dxkWorkspace = host.uiWorkspace || null;
        } catch (eIj) {}
      });
    }
  } catch (e4) { /* 异步注入失败不影响其它 */ }
  var slots = ctx && ctx.slots;
  if (!slots) return;
  // dsh-Go deduplicates general items against the same package's native
  // settings.items. A top-level Web section would create a second, Web-only row.
  for (const [name,id,label,order,component] of [
    ["settings.general.item","dxkjailbreak","破甲控制台",118,WebSettingsItem],
    ["conversation.view","duk-li-tuan-hq","破甲控制台",54,GoConsole],
  ]) {
    try { slots.inject(name,()=>slots.register({name,id,label:()=>label,order},component)); }
    catch { /* Older WebViews expose only a subset of these slots. */ }
  }
  // 会话工具栏
  // 2.5) 侧边栏会话「...」右键菜单：加一项「删除对话」
  //      宿主自带只有 置顶/重命名/分叉/归档/复制ID，没有删除。
  //      注册到宿主同一个槽位 sidebar.workspaces.session.menu.item（list 型，order 500 排最后）。
  try {
    slots.inject("sidebar.workspaces.session.menu.item", function () {
      return slots.register({
        name: "sidebar.workspaces.session.menu.item",
        id: "dxk-delete",
        order: 500,
      }, DeleteSessionMenuItem);
    });
  } catch (eMenu) { /* App also has session.actions. */ }
  // 3) 输入条工具栏左侧（conversation.input.left，list 型，scope: session）——
  //    这是宿主明确提供的「模型选择器旁边」的位置，注册一个 list 项即可。
  try {
    slots.inject("conversation.input.left", function () {
      return slots.register({
        name: "conversation.input.left",
        id: "dxk-rewind",
        order: 20,
      }, RewindButton);
    });
  } catch (e2b) { /* Native composer.actions remains available. */ }

}

module.exports = { name: "dxkjailbreak-client", inject: ["slots"], apply: apply };
return module.exports; } });
