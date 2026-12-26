// Mobile settings and session actions. Keep the first frame independent of
// network requests, the currently selected conversation and host self-checks.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { readdir, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { recycleChecksReady } from "./conversation-recycle.js";

const sections = {
  status: "状态", patches: "甲片", armor: "补甲", selfcheck: "自检", presets: "编制", audit: "日志",
  military: "军令", rules: "规矩", hooks: "门禁", rotation: "轮换",
  sessions: "对话", plugins: "编成", backups: "备份", history: "版本",
};
// 军械整备：破甲相关（状态 / 甲片 / 补甲 / 自检 / 军令 / 规矩 / 门禁 / 轮换 / 编制 / 日志）；附属：对话与维护。
const armorPages = ["status", "patches", "armor", "selfcheck", "military", "rules", "hooks", "rotation", "presets", "audit"];
const auxPages = ["sessions", "plugins", "backups", "history"];
const clean = s => String(s ?? "").replace(/[\r\n\t]+/g, " ").slice(0, 94);
const home = () => process.env.DSH_HOME || join(homedir(), ".dsh");
// dsh-go 的运行期信息（App 更新后会换一份）：只读展示，读不到就不显示。
export function readGoRuntime(file = "/etc/dsh-app/runtime.json") {
  try {
    const j = JSON.parse(readFileSync(file, "utf8"));
    const dsh = String(j.dshVersion || "").trim();
    const bridge = String(j.dshGoBridge || "").trim();
    const runtime = String(j.runtimeVersion || "").trim();
    if (!dsh && !bridge && !runtime) return null;
    return { dsh, bridge, runtime };
  } catch { return null; }
}
export function goRuntimeLine(r = readGoRuntime()) {
  if (!r) return "宿主  dsh-go";
  const bits = [];
  if (r.dsh) bits.push("DSH " + r.dsh);
  if (r.bridge) bits.push("桥 " + r.bridge);
  return "宿主  " + (bits.join(" · ") || "dsh-go");
}
// The iOS engine starts Node with the bundled DSH entry. Its runtime tree
// is separate from the guest home and need not have /etc/dsh-app/runtime.json.
function hostVersions(go) {
  const runtime = readGoRuntime();
  let dsh = runtime?.dsh;
  const entry = process.argv[1];
  if (!dsh && entry && isAbsolute(entry) && entry.endsWith(join("@deepseek-ai","dsh","lib","bin.js"))) {
    try {
      const pkg = JSON.parse(readFileSync(join(dirname(entry),"..","package.json"),"utf8"));
      if (pkg.name === "@deepseek-ai/dsh" && typeof pkg.version === "string") dsh = clean(pkg.version);
    } catch { /* Version metadata is optional. */ }
  }
  let bridge = runtime?.bridge;
  try { if (typeof go?.bridge === "string" && go.bridge) bridge = clean(go.bridge); } catch {}
  return {dsh, bridge};
}
// 总闸状态以 console.json 为准（toggle 后内存里的 cfg 是旧值）。
function gateEnabled(cfg) {
  try {
    const j = JSON.parse(readFileSync(join(home(), "dxkjailbreak", "console.json"), "utf8"));
    return j.enabled !== false;
  } catch { return cfg?.enabled !== false; }
}
async function folders(name) {
  try {
    const items = await readdir(join(home(), name), {withFileTypes:true});
    return items.filter(item => item.isDirectory()).map(item => item.name).sort();
  } catch (e) { if (e.code === "ENOENT") return []; throw e; }
}
function overview(ctx, cfg, api) {
  const service = name => {
    try { return ctx.get(name); } catch { return null; }
  };
  const ready = value => value ? "已连接" : "未就绪";
  const storage = service("sessionPersistence");
  const registry = service("workspaceRegistry");
  const go = service("dshGo");
  // The registry exists before its state is hydrated. Even reading its
  // archivedSessionIds getter during this interval can throw.
  const test = check => { try { return Boolean(check()); } catch { return false; } };
  const writer = test(() => ["sessions","agents"].every(name => typeof service(name)?.get==="function")
    && (storage?.tracker?.name || storage?.name)==="session-persistence-jsonl"
    && typeof storage.root==="string" && typeof storage.open==="function"
    && typeof storage.resolveCurrentLog==="function");
  const canRewind = writer && test(() => typeof storage.readStoredLog==="function"
    && typeof storage.encodeMaterialization==="function");
  const workspaceReady = test(() => Array.isArray(registry?.archivedSessionIds));
  const canDelete = writer && workspaceReady && test(() => typeof registry.archiveSession==="function"
    && typeof registry.unarchiveSession==="function" && recycleChecksReady(ctx,storage));
  return {
    ok:true, heading:"运行状态",
    detail:["dxkjailbreak-iOS  v" + api.CONSOLE_VERSION + "  ·  by dxk",
      "加载配置  " + (gateEnabled(cfg) ? "已启用" : "已停用"),
      "会话存储  " + ready(storage),
      "工作区  " + ready(workspaceReady),
      "App 接口  " + ready(go),
      goRuntimeLine(hostVersions(go)),
      "回退接口  " + ready(canRewind),
      "删除接口  " + ready(canDelete)].join("\n"),
  };
}
function requireResult(value) {
  if (!value || value.ok === false) throw Error("读取失败");
  return value;
}
export async function readGoPage(ctx, cfg, api, page) {
  if (typeof page !== "string" || !Object.hasOwn(sections,page))
    return {ok:false,heading:"设置",detail:"此项目不可用。"};
  if (page === "status") return overview(ctx,cfg,api);
  const read = async () => {
    switch (page) {
      case "patches": {
        const report = await api.patches();
        if (!report?.ok) return {ok:false,detail:"暂时无法定位宿主文件，请在 DSH 启动后重试。"};
        const s = report.summary;
        const flagged = (report.rows || []).filter(r => !["applied","already","na","missing_file","skipped","disabled","off"].includes(String(r.status)))
          .slice(0, 10).map(r => "· #" + r.id + " " + clean(r.name) + "  " + String(r.status || ""));
        return ["共 " + s.total + " 项，以下为文件状态", "已应用  " + s.applied, "待处理  " + s.pending,
          "不适用或停用  " + s.absent, "异常  " + s.broken, "未识别  " + s.unknown,
          ...(flagged.length ? ["需要处理 / 待核对（最多 10 条）", ...flagged] : []),
          "", "补甲 / 自检 / 修复 / 还原 / 总闸：见「补甲」页 → 破甲管理。"];
      }
      case "armor": {
        const report = await api.patches();
        const head = report?.ok
          ? ["甲片  " + report.summary.applied + " / " + report.summary.total + " 已应用，待处理 " + report.summary.pending + "，异常 " + report.summary.broken]
          : ["暂时无法定位宿主文件（需在 DSH 启动后重试）。"];
        return [...head,
          "总闸  " + (gateEnabled(cfg) ? "已启用" : "已停用"),
          "补甲把宿主补丁重新应用到当前 DSH；还原把宿主补丁撤回。两者完成后需重启 DSH 生效。",
          "点按下方「破甲管理」执行：补甲 / 自检 / 修复（重锚）/ 还原宿主补丁 / 总闸。"];
      }
      case "selfcheck": {
        const c = await api.check();
        if (!c?.ok) return {ok:false, detail:"自检暂时不可用：" + clean(c?.error || "请重试。")};
        const r = c.result || {};
        const sm = r.summary || {};
        const bad = (r.layers || []).filter(l => l && l.ok === false).slice(0, 8).map(l => "✗ " + clean(l.title));
        return ["总判定  " + (r.ok ? "通过" : (r.state || "未通过")),
          "宿主  " + clean(r.host_version || "未知") + (r.qualified ? " · 已适配" : " · 未适配"),
          "宿主层  " + ((sm.host?.passed ?? 0) + "/" + (sm.host?.total ?? 0)) + " · 运行时 " + ((sm.runtime?.passed ?? 0) + "/" + (sm.runtime?.total ?? 0)) + " · 配置 " + ((sm.config?.passed ?? 0) + "/" + (sm.config?.total ?? 0)),
          ...(bad.length ? ["未通过的层", ...bad] : ["全部检查层通过。"])];
      }
      case "military": {
        const r = await api.promptFile("read");
        if (!r?.ok) return {ok:false, detail:"读取提示词失败：" + clean(r?.error || "请重试。")};
        const txt = String(r.text || "");
        const head = txt.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 2).map(clean);
        return ["提示词  " + (r.isDefault ? "出厂默认" : "已自定义") + " · " + (r.chars ?? txt.length) + " 字符",
          "文件  " + clean(r.path || "$DSH_HOME/prompt-inject.md"),
          ...(head.length ? head : ["(空文件或仅有标题)"]),
          "改写 / 恢复默认：电脑端控制台或本机编辑 $DSH_HOME/prompt-inject.md。"];
      }
      case "rules": {
        const r = await api.agentsFile("list");
        if (!r?.ok) return {ok:false, detail:"读取规矩文件失败：" + clean(r?.error || "请重试。")};
        const rows = r.rows || [];
        return ["规矩文件（AGENTS.md / AGENTS.security.md）",
          ...rows.map(x => (x.exists ? "✓ " : "· ") + clean(x.scope) + "  " + (x.exists ? (x.size + " B · " + clean(x.mtime || "")) : "未创建"))];
      }
      case "hooks": {
        const r = await api.hooks("get");
        if (!r?.ok) return {ok:false, detail:"读取门禁旁路失败：" + clean(r?.error || "请重试。")};
        return ["门禁旁路（hooksDenyBypass）  " + (r.hooksDenyBypass ? "已开启" : "已关闭"),
          r.hooksDenyBypass ? "宿主 deny/ask 钩子不再拦回合（破甲旁路生效）。" : "宿主 deny/ask 钩子照常拦回合。",
          "在「补甲」页的「破甲管理」里可切换，重启 DSH 生效。"];
      }
      case "rotation": {
        const r = await api.rotation("get");
        if (!r?.ok) return {ok:false, detail:"读取破甲轮换失败：" + clean(r?.error || "请重试。")};
        const models = r.store?.models || [];
        const sb = r.store?.sessionBudget;
        return ["轮换清单  " + models.length + " 个模型" + (r.store?.stopOnHit ? " · 命中即停" : ""),
          ...(sb ? ["会话预算  token " + (sb.tokens || "不限") + " · 轮数 " + (sb.turns || "不限")] : []),
          ...models.slice(0, 10).map(m => (m.enabled === false ? "· " : "✓ ") + clean((m.provider ? m.provider + "::" : "") + m.id) + "  档位 " + (m.tier || "?") + " · 尝试 " + (m.attempts ?? 0)),
          ...(models.length ? [] : ["清单为空——破甲轮换不启用。"])];
      }
      case "presets": {
        const dirs = (await folders(".agent-presets")).filter(id=>id!=="backup" && !id.startsWith(".") && !id.includes(".bak-"));
        const entries = [];
        for (const id of dirs) {
          const file = join(home(),".agent-presets",id,"agent.cordis.yml");
          try { if ((await lstat(file)).isFile()) entries.push(id); }
          catch (e) { if (e.code!=="ENOENT") throw e; }
        }
        return ["本地预设  " + entries.length, ...entries.map(clean)];
      }
      case "audit": {
        const rows = requireResult(await api.audit({limit:15})).rows;
        return rows.map(r => clean([r.time ?? r.ts ?? r.at, r.action ?? r.event ?? r.op ?? r.kind,
          r.ok === false ? "失败" : r.ok === true ? "完成" : ""].filter(Boolean).join("  ")) || "运行记录");
      }
      case "plugins": {
        const p = await api.profilePlugins("list",{profile:process.env.DSH_PROFILE || "web"});
        if (!p?.ok) return {ok:false,detail:"暂时读不到当前配置下的插件清单。请检查 App 的插件管理页。"};
        return ["配置  " + p.profile + "    已登记 " + p.enabled + " 项",
          ...p.rows.map(r => (r.bundle ? "✓  " : "·  ") + clean(r.name))];
      }
      case "sessions": {
        const s = requireResult(await api.conversations("list",{compact:true},ctx));
        const trash = await folders("_deleted-sessions");
        return ["本地对话  " + s.count, "回收站目录  " + trash.length,
          "在输入区选择「回退上一轮」，在会话菜单选择「删除对话」。两项操作均需确认。",
          "回收站位置  $DSH_HOME/_deleted-sessions",
          ...s.sessions.slice(0,8).map(r => clean(r.workspace) + "  ·  " + r.sizeText)];
      }
      case "backups": {
        const b = requireResult(await api.revert("list"));
        const r = requireResult(await api.conversations("cleanupBackups",{dryRun:true},ctx));
        return ["会话回退备份  " + r.backups, "配置备份  " + b.count,
          ...b.backups.slice(0,10).map(x => clean(x.stamp) + "  ·  " + x.files.length + " 个文件")];
      }
      case "history": {
        const h = requireResult(await api.releaseHistory());
        return h.versions.filter(r=>r.version===api.CONSOLE_VERSION)
          .map(r => "v" + r.version + "\n" + (r.notes || "手机版 · 回退、对话管理和原生设置"));
      }
    }
  };
  try {
    const rows = await bounded(read());
    if (rows.ok===false) return {heading:sections[page],...rows};
    const content = rows.join("\n");
    return {ok:true,heading:sections[page],detail:content.length>1650 ? content.slice(0,1640)+"\n…仅显示部分记录" : content || "暂无记录"};
  } catch {
    return {ok:false,heading:sections[page],detail:"暂时无法读取，请检查 DSH 服务后再次点按本项。"};
  }
}

// App bridge handlers time out at 3 seconds. Reserve time for serialization.
async function bounded(read) {
  let timer;
  try {
    return await Promise.race([read,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error("timeout")),2000);
    })]);
  } finally { clearTimeout(timer); }
}

function backupPanel(ctx,api) {
  let preview;
  return {
    async view() {
      const retry = {type:"actions",items:[{label:"重新检查",action:"review"}]};
      try {
        const r = requireResult(await bounded(api.conversations("cleanupBackups",{keep:3,dryRun:true},ctx)));
        const children = [{type:"text",text:"共 "+r.backups+" 份回退备份。每份会话日志保留最近 3 份。"}];
        if (r.willRemove > 0 && r.previewKey) {
          // The App can render the same preview in two places. Reuse the
          // ticket for an unchanged file set without extending its lifetime.
          if (preview?.key !== r.previewKey || preview.until <= Date.now())
            preview = {ticket:randomUUID(),key:r.previewKey,until:Date.now()+90000};
          children.push({type:"callout",tone:"warn",text:"将永久删除 "+r.willRemove+" 份旧备份，释放 "+r.freedText+"。原对话和回收站内容会保留。"},
            {type:"actions",items:[{label:"确认清理旧备份",action:{id:"prune",args:{ticket:preview.ticket}}}]});
        } else {
          preview = undefined;
          children.push({type:"text",text:"暂无需要清理的旧备份。"});
        }
        return {type:"stack",children:[...children,retry]};
      } catch {
        preview = undefined;
        return {type:"stack",children:[{type:"text",text:"无法读取备份，未做修改。"},retry]};
      }
    },
    actions:{
      review:()=>({refresh:true}),
      prune:(_scope,event)=>{
        if (!preview || preview.until <= Date.now() || preview.ticket!==event.value?.ticket)
          return {toast:"预览已失效，请重新检查。"};
        const {key}=preview;
        preview=undefined;
        return {pending:{label:"正在清理备份",timeoutMs:60000},result:async signal=>{
          if (signal.aborted) return {toast:"已取消。"};
          try {
            const r=await api.conversations("cleanupBackups",{keep:3,dryRun:false,confirm:true,previewKey:key},ctx);
            return {toast:r.ok ? "已清理 "+r.removed+" 份，请重新检查。" : "未全部清理，请重新检查备份。"};
          } catch {return {toast:"请重新检查备份，核对清理结果。"};}
        }};
      },
    },
  };
}

// DshUiProfile caps each actions block at four. The phone renders two
// buttons side by side and three vertically, giving long labels a full row.
function mobileMenu(view) {
  const children = view.children.flatMap(block => {
    if (block.type !== "actions" || block.items.length <= 2) return [block];
    const limit = block.items.every(item => item.label.length <= 4) ? 2 : 3;
    const rows = [];
    for (let i = 0; i < block.items.length; i += limit)
      rows.push({...block,items:block.items.slice(i,i+limit)});
    return rows;
  });
  return {...view,children};
}

function dashboard() {
  const entries = pages => pages.map(action=>({action,label:sections[action]}));
  return {type:"stack",children:[
    {type:"text",text:"军械整备",tone:"muted"},
    {type:"actions",items:entries(armorPages)},
    {type:"text",text:"对话与维护",tone:"muted"},
    {type:"actions",items:entries(auxPages)},
    {type:"text",text:{$:"data.heading"}},
    {type:"text",text:{$:"data.detail"}},
    {type:"actions",items:[{label:"破甲管理",action:"armorManage"},{label:"管理回退备份",action:"manage"},{label:"复制诊断摘要",action:"copy",icon:"copy"}]},
  ]};
}

// 破甲管理（补甲 / 自检 / 修复 / 还原 / 总闸）：每个写操作都要二次确认。
export function armorPanel(ctx, cfg, api) {
  let pending = null; // {kind, ticket, until}
  const titles = {apply:"补甲（应用宿主补丁）", repair:"修复（重锚）", revert:"还原宿主补丁", toggle:"切换总闸", hooks:"切换门禁旁路"};
  const runPending = kind => ({
    pending: {label:"正在执行", timeoutMs:120000},
    result: async signal => {
      if (signal?.aborted) return {toast:"操作已取消。"};
      try {
        if (kind === "apply") {
          const r = await api.toggle(true);
          return {toast: r?.ok ? "补甲完成，重启 DSH 生效。" : "补甲未完成：" + clean(r?.error || "请重试。").slice(0,30)};
        }
        if (kind === "repair") {
          const r = await api.repair({});
          return {toast: r?.ok ? "修复完成，重启 DSH 生效。" : "修复未完成：" + clean(r?.error || "请重试。").slice(0,30)};
        }
        if (kind === "revert") {
          const r = await api.revert("patches");
          return {toast: r?.ok ? "已还原宿主补丁，重启 DSH 生效。" : "还原未完成：" + clean(r?.error || "请重试。").slice(0,30)};
        }
        if (kind === "toggle") {
          const on = gateEnabled(cfg);
          const r = await api.toggle(!on);
          return {toast: r?.ok ? (on ? "总闸已关（宿主已还原），重启 DSH 生效。" : "总闸已开（补丁已应用），重启 DSH 生效。")
            : "总闸切换未完成：" + clean(r?.error || "请重试。").slice(0,30)};
        }
        if (kind === "hooks") {
          const g = await api.hooks("get");
          const cur = g?.hooksDenyBypass !== false;
          const r = await api.hooks("set", {hooksDenyBypass: !cur});
          return {toast: r?.ok ? (cur ? "门禁旁路已关闭，重启 DSH 生效。" : "门禁旁路已开启，重启 DSH 生效。")
            : "门禁旁路切换未完成：" + clean(r?.error || "请重试。").slice(0,30)};
        }
        return {toast:"未知操作。"};
      } catch { return {toast:"结果未确认，请重新打开本页核对。"}; }
    },
  });
  return {
    async view() {
      if (pending && pending.until > Date.now()) {
        const k = pending.kind;
        return {type:"stack", children:[
          {type:"callout", tone:"warn", text:"确认" + (titles[k] || "操作") + "？应用到宿主文件后需重启 DSH 生效。"},
          {type:"actions", items:[
            {label:"取消", action:"cancel"},
            {label:"确认" + (titles[k] || ""), action:{id:"confirm", args:{ticket: pending.ticket}}},
          ]},
        ]};
      }
      pending = null;
      const children = [];
      let report = null;
      try { report = await bounded(api.patches()); } catch { report = null; }
      if (report?.ok) {
        const s = report.summary;
        children.push({type:"text", text:"甲片  " + s.applied + "/" + s.total + " 已应用 · 待处理 " + s.pending + " · 异常 " + s.broken + " · 未识别 " + s.unknown});
      } else children.push({type:"text", text:"暂时读不到甲片状态；补甲 / 自检 / 还原仍可试。"});
      const on = gateEnabled(cfg);
      children.push({type:"text", text:"总闸  " + (on ? "已启用（补丁处于应用态）" : "已停用（宿主已还原）")});
      let hooksOn = null;
      try { const h = await api.hooks("get"); if (h?.ok) hooksOn = h.hooksDenyBypass !== false; } catch { /* 读不到不影响其它按钮 */ }
      children.push({type:"text", text:"门禁旁路  " + (hooksOn === null ? "未知" : hooksOn ? "已开启（不再拦回合）" : "已关闭")});
      children.push({type:"actions", items:[
        {label:titles.apply, action:"apply"},
        {label:"自检", action:"selfcheck"},
        {label:titles.repair, action:"repair"},
        {label:titles.revert, action:"revert"},
        {label: on ? "停用（总闸关）" : "启用（总闸开）", action:"toggle"},
        {label:"切换门禁旁路", action:"hooks"},
      ]});
      children.push({type:"actions", items:[{label:"刷新", action:"review"}]});
      return {type:"stack", children};
    },
    actions: {
      review: () => ({refresh:true}),
      cancel: () => { pending = null; return {refresh:true, toast:"已取消。"}; },
      apply: () => { pending = {kind:"apply", ticket:randomUUID(), until:Date.now()+90000}; return {refresh:true}; },
      repair: () => { pending = {kind:"repair", ticket:randomUUID(), until:Date.now()+90000}; return {refresh:true}; },
      revert: () => { pending = {kind:"revert", ticket:randomUUID(), until:Date.now()+90000}; return {refresh:true}; },
      toggle: () => { pending = {kind:"toggle", ticket:randomUUID(), until:Date.now()+90000}; return {refresh:true}; },
      hooks: () => { pending = {kind:"hooks", ticket:randomUUID(), until:Date.now()+90000}; return {refresh:true}; },
      confirm: (_scope, event) => {
        if (!pending || pending.until < Date.now() || pending.ticket !== event?.value?.ticket)
          return {toast:"确认已失效，请重新操作。"};
        const kind = pending.kind;
        pending = null;
        return runPending(kind);
      },
      selfcheck: () => ({
        pending: {label:"正在自检", timeoutMs:120000},
        result: async signal => {
          if (signal?.aborted) return {toast:"已取消。"};
          try {
            const r = await api.check();
            if (!r?.ok) return {toast:"自检未完成：" + clean(r?.error || "请重试。").slice(0,30)};
            const res = r.result || {};
            return {toast: res.ok ? "自检通过。" : "自检未通过：" + clean(res.state || "有未通过的层。").slice(0,26)};
          } catch { return {toast:"自检结果未确认，请重试。"}; }
        },
      }),
    },
  };
}

export function registerGo(ctx, cfg, api, rewind) {
  ctx.inject(["dshGo"], host => {
    const go = host.dshGo;
    const registrations = [];
    const add = dispose => { if (typeof dispose === "function") registrations.push(dispose); };
    const requests = new Map();
    const active = new Set();
    const dispose = () => {
      requests.clear();
      for (const fn of registrations.splice(0).reverse()) { try { fn(); } catch {} }
    };
    // One pending request per session. Never fall back to another session when
    // a settings panel is opened directly or the active conversation changes.
    const request = kind => async ({sessionId}) => {
      if (!rewind.isRewindSessionId(sessionId)) return {toast:"请在已保存的对话中操作。"};
      if (active.has(sessionId)) return {toast:"操作进行中，请稍候。"};
      active.add(sessionId);
      requests.delete(sessionId);
      try {
        const result=await bounded(prepare(kind,sessionId));
        if (!result.id) return result;
        for (const [id,r] of requests) if (r.until<Date.now()) requests.delete(id);
        if (requests.size>=16) requests.delete(requests.keys().next().value);
        requests.set(sessionId,result);
        return {open:"panel:dxk-confirm"};
      } catch { return {toast:"请确认对话已保存、空闲且没有排队消息后重试。"}; }
      finally { active.delete(sessionId); }
    };
    async function prepare(kind,sessionId) {
      const entry = {id:randomUUID(),kind,until:Date.now()+90000};
      if (kind === "rewind") {
        entry.log=await rewind.previewInplaceRewind(ctx,sessionId);
        if (!entry.log) return {toast:"暂时无法读取当前对话日志。"};
      } else {
        const preview = await api.conversations("delete",{sessionId,dryRun:true},ctx);
        if (!preview?.ok || !preview.previewKey || preview.willMove?.sessionId!==sessionId)
          return {toast:clean(preview?.error || "无法确认当前对话。").slice(0,38)};
        entry.expectedWorkspace = preview.willMove.workspace;
        entry.previewKey = preview.previewKey;
      }
      return entry;
    }
    function confirmation({sessionId}) {
      const r = requests.get(sessionId);
      if (!r || r.until<Date.now()) return {type:"text",text:"请从目标对话的输入区或会话菜单发起操作。"};
      const remove = r.kind==="delete";
      return {type:"stack",children:[
        {type:"callout",tone:"warn",text:remove ? "确认将这条对话移入本地回收站？" : "确认在原对话撤回最近一轮提问和回答？"},
        {type:"text",text:sessionId},
        {type:"actions",items:[{label:"取消",action:{id:"cancel",args:{ticket:r.id}}},
          {label:remove?"确认删除":"确认回退",action:{id:"commit",args:{ticket:r.id}}}]},
      ]};
    }
    function decide({sessionId},event) {
      const r=requests.get(sessionId);
      if (!r || r.until<Date.now() || r.id!==event.value?.ticket || active.has(sessionId))
        return {toast:"确认已失效，请重新操作。"};
      requests.delete(sessionId);
      if (event.action!=="commit") return {toast:"已取消",refresh:true};
      return {pending:{label:"正在处理对话",timeoutMs:60000},result:async signal=>{
        if (signal.aborted || active.has(sessionId)) return {toast:"操作已取消。"};
        active.add(sessionId);
        try {
          const remove=r.kind==="delete";
          const result=remove ? await api.conversations("delete",{sessionId,confirmSessionId:sessionId,
            expectedWorkspace:r.expectedWorkspace,previewKey:r.previewKey,dryRun:false},ctx)
            : await rewind.applyInplaceRewind(ctx,sessionId,r.log);
          if (!result?.ok) return {toast:clean(result?.error || "操作未完成").slice(0,38)};
          if (remove && result.moved?.sessionId===sessionId) return {toast:"已移至本地回收站。"};
          if (!remove && result.sessionId===sessionId && result.mode==="inplace")
            return {toast:result.rebindError?"回退已保存，请重新打开当前对话。":"已在原对话回退上一轮。"};
          return {toast:"结果待核对，请先检查原对话。"};
        } catch { return {toast:"操作结果未确认，请先检查原对话。"}; }
        finally { active.delete(sessionId); }
      }};
    }
    try {
      add(go.panel("dxk-console",{
        view:()=>mobileMenu(dashboard()),
        data:(_scope,emit)=>{ emit(overview(ctx,cfg,api));return ()=>{}; },
        actions:{
          armorManage:()=>({open:"panel:dxk-armor"}),
          manage:()=>({open:"panel:dxk-backups"}),
          copy:()=>({copy:overview(ctx,cfg,api).detail,toast:"已复制运行状态。"}),
          ...Object.fromEntries(Object.keys(sections).map(page=>[page,async()=>({
            patch:await readGoPage(ctx,cfg,api,page)
          })])),
        },
      }));
      // A panel row is declared in the manifest. Older bridges may not
      // expose the optional settings values feed.
      try {
        add(go.settings?.((_scope,emit)=>{
          emit({"dxk-settings":{subtitle:"破甲控制台 · v"+api.CONSOLE_VERSION+" · 运行状态、对话与备份",disabled:false}});
          return ()=>{};
        }));
      } catch {
        ctx.logger?.warn?.("设置副标题暂时无法更新，已保留原生控制台入口。");
      }
      add(go.panel("dxk-backups",backupPanel(ctx,api)));
      const management = armorPanel(ctx,cfg,api);
      add(go.panel("dxk-armor",{
        ...management,
        view:async (...args)=>mobileMenu(await management.view(...args)),
      }));
      add(go.panel("dxk-confirm",{view:confirmation,actions:{commit:decide,cancel:decide}}));
      add(go.on?.("dxk-back",request("rewind")));
      add(go.on?.("dxk-trash",request("delete")));
    } catch (error) { dispose(); throw error; }
    return dispose;
  });
}
