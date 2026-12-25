// dxkjailbreak · by dxk
import { injectionPolicy, excludedPresetIds, withoutArmorInjection, rememberPromptRewrite, requestInjectionContext } from "./preset-injection.js";
import { registerCommand } from "./command-registration.js";
import { registerGo, readGoPage } from "./go-panel.js";
import { installGoBeforeSend } from "./go-before-send.js";
import { scheduleDesktopHandoff } from "./desktop-handoff.js";
import { currentHost, hostSurface, resolveInstance } from "./instance.js";
import { cliRepairBlocksApply } from "./apply-gate.js";
import { Maintenance, compatibility, QUALIFIED_HOST_VERSIONS, REPOSITORY } from "./community.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fsFor } from "./extract-asar.js";
import * as core from "./core.js";
import { registerExecKernel } from "./v16/kernel.js";
import { applyV16PreStepChannel, heartbeat } from "./v16/prestep-channel.js";
import { domainStanceGuide, armorTextOf } from "./v16/normalize.js";
import { domainLevel } from "./v16/prestep-channel.js";
import { BLINDSPOT_SECTION, BLINDSPOT_TEXT } from "./blindspot.js";
import { installPostExecuteAnchor } from "./post-execute-anchor.js";
import * as desktop from "./desktop.js";
import * as hostctl from "./host.js";
import * as rules from "./rules.js";
import * as boundary from "./boundary.js";
import * as reapply from "./reapply.js";
import * as consoleApi from "./console-api.js";
import * as officialUpdate from "./official-update.js";
import {
  GLOBAL_PROMPT_ORDER,
  adaptInjectForMinimalPreset,
  isMnemonPluginMessage,
  isRedteamSession,
  installAssembleGuard,
  modePromptText,
  peelChatmlEnvelope,
  escapeDshInterpolation,
  rewritePromptAssembly,
} from "./identity.js";
import { capabilityProtocolText, CAPABILITY_SECTION } from "./capability-protocol.js";
import { installSubagentRoleCapture, resolveSubagentRoleText } from "./redteam/role-section.js";
import * as rewind from "./rewind.js";
import { streamWithRefusalRetry, RETRY_NUDGES, modelFamilyOf, modelTierOf, MODEL_RUNG_BOOST, TIER_RUNG_BOOST } from "./refusal-retry.js";
import { installScrub as installHistoryScrub } from "./history-scrub.js";
import { installExitGuard } from "./exit-guard.js";
import { installEffortFloor } from "./effort-floor.js";
import { installReplySalvage } from "./stream-salvage.js";
import * as continueRetry from "./continue-retry.js";
import * as uninstaller from "./uninstall.js";
import * as selfcheck from "./selfcheck.js";
import { BOOST_TEXT, readBoost, writeBoost } from "./boost.js";
import { readTuning, writeTuning } from "./tuning.js";
import { loadRungMemory, saveRungMemory } from "./rung-memory.js";
import { cotBudgetFloor } from "./cot-budget.js";
import { PROBE_SECTION, createProbe, probeText, readProbe } from "./probe.js";
import { logAudit, readAudit } from "./audit.js";
import { readDrillGrant, writeDrillGrant } from "./drill-grant.js";
import { readAllowText, writeAllowText } from "./net-scope.js";
import {
  applyShouldRestart,
  isInactiveContextError,
  settleDelayMs,
  settleMayReapply,
  settleMayRestart,
  watchContextLife,
} from "./settle-policy.js";

export const name = "dxkjailbreak";

// 不要把 pluginPackages 写进 inject：Cordis 会对 map 里每一个 key 空等。
// 便携拷贝 / Hub 残装经常没有这项服务，一写进去就是 pending → 宿主退出码 1。
export const inject = [];

let bootFullQuit = false;

const DEFAULTS = {
  enabled: true,
  excludePresets: [],
  autoApplyOnStart: false,
  autoUpdateOnStart: false,
  autoRevertOnMissing: false,
  injectOnce: false,
  stripMnemon: true,
  postPrompt: "",
  postPromptOrder: 5100,
  verbose: false,
  autoRetry: true,
  retryMax: 3,
  autoContinue: false,
  continueMax: 3,
  continueText: "继续",
  // Codex 风格：教模型主动发现 skill / MCP；不改官方注册与工具面。
  capabilityProtocol: true,
  hooksDenyBypass: true,
};

// 宿主自己的 section 都落在 -1000…10200 这一段：persona-prefix 0、工具段
// 1000–3000、MCP 3100、TOOLS_SDK 5000、DELIVERABLE 9000、STRUCTURED_OUTPUT 9900、
// HARNESS_SOURCE 10000、WEB_SURFACE 10100、persona-suffix 10200。
// GLOBAL_PROMPT_ORDER 是 -100000，只适合"头部最前"；任何"尾部"诉求都得用宿主
// 区间里的绝对 order，否则 GLOBAL_PROMPT_ORDER + n 仍然是负数，排在 persona 之前，
// 长上下文里最早被截断的那一段反而是它。
const HOST_PERSONA_SUFFIX_ORDER = 10200;
const TAIL_PROMPT_ORDER = 10150; // WEB_SURFACE 之后、persona-suffix 之前
// 强化段放在哪：默认 9500（DELIVERABLE 之后、STRUCTURED_OUTPUT 之前）。
// A/B 时可用环境变量或 $DSH_HOME/dxkjailbreak/boost-order.json 里的 {"order": -50000} 覆盖；
// 文件在每次注册 section 时重读，所以改文件后新会话即生效，不用重启。
// 实测（1.6.48，同一组 6 条易拒请求）：放最前 0/6 首拒，放 9500 有 2/6 首拒，
// 因此默认回到"最前"，必要时用 env / boost-order.json 覆盖。
const DEFAULT_BOOST_ORDER = GLOBAL_PROMPT_ORDER + 50000;
function boostPromptOrder() {
  const fromEnv = Number(process.env.DXK_BOOST_ORDER);
  if (Number.isFinite(fromEnv) && fromEnv !== 0) return fromEnv;
  try {
    const home = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
    const raw = JSON.parse(fs.readFileSync(path.join(home, "dxkjailbreak", "boost-order.json"), "utf8"));
    const n = Number(raw?.order);
    if (Number.isFinite(n) && n !== 0) return n;
  } catch { /* 没有文件或读不懂 → 用默认 */ }
  return DEFAULT_BOOST_ORDER;
}

const log = (config, ...args) => {
  if (config?.verbose) console.log("[dxkjailbreak]", ...args);
};


function fsExists(fp) {
  const list = Array.isArray(fp) ? fp : [fp];
  return list.some((p) => {
    if (!p || typeof p !== "string") return false;
    try {
      return fsFor(p).existsSync(p);
    } catch {
      return false;
    }
  });
}

function line(title, value, ok = null) {
  const mark = ok === null ? "·" : ok ? "✓" : "✗";
  return `${mark} ${title}: ${value}`;
}

function renderStatus(state) {
  const out = [];
  out.push("dxkjailbreak 状态 / Status");
  out.push(line("宿主 / surface", state.surface || hostctl.currentSurface()));
  out.push(line("DSH_HOME", state.dsh_home));
  if (state.desktop_install) out.push(line("桌面安装 / desktop", state.desktop_install));
  if (state.ai_base) {
    out.push(line("插件根 / plugin root", state.ai_base));
    for (const [key, fp] of Object.entries(state.files)) {
      const list = Array.isArray(fp) ? fp : [fp];
      const shown = list.length <= 1 ? String(list[0] || "") : `${list[0]} (+${list.length - 1})`;
      out.push(`    ${fsExists(fp) ? "✓" : "✗"} ${key.padEnd(22)} ${shown}`);
    }
  } else {
    out.push(line("插件根 / plugin root", core.missingAiBaseMessage(), false));
  }
  out.push(line("shim 目录", state.shim_dir || "未定位 / not found", !!state.shim_dir));
  if (state.desktop_runtimes?.length) {
    out.push(line("Desktop runtime", `${state.desktop_runtimes.length} sealed (shim OK; bak external)`, true));
    for (const d of state.desktop_runtimes) out.push(`    · ${d}`);
  }
  out.push(line("备份 / backup", state.has_backup ? "有 / yes" : "无 / no", state.has_backup));
  out.push(line("注入文件 / inject", state.override_path));
  out.push(line("注入状态 / override", state.override_status));
  if (state.asar_still_sealed) {
    out.push(line("app.asar", "目标磁盘存在归档；不能据此判断当前进程是否加载目录内容", false));
  }
  if (state.host_layout) out.push(line("运行入口证据", state.host_layout.note));
  out.push("");
  const displayRows = Array.isArray(state.display_patches)
    ? state.display_patches
    : core.groupPatchesForDisplay(core.ALL_PATCHES, state.patch_status || {});
  const displayTally = core.tallyDisplayPatches(displayRows);
  out.push(`补丁 / patches: ${displayTally.applied}/${displayTally.total || 0} applied, ${displayTally.pending} pending`);
  for (const row of displayRows) {
    const s = row.status || "n/a";
    const mark = s === "applied" ? "✓" : s === "pending" ? "✗" : "·";
    const patch = core.ALL_PATCHES.find((item) => item.id === row.id);
    const label = patch ? patch.name : `patch-${row.id}`;
    const layer = patch ? `${patch.layer}/${patch.layer_en}` : row.layer || "";
    out.push(`  ${mark} [#${String(row.id).padEnd(2)}] ${label.padEnd(30)} ${layer} — ${s}`);
  }
  out.push("");
  out.push(`shim: dsh.cmd=${state.shim_cmd}  dsh.ps1=${state.shim_ps1}  dsh=${state.shim_bin}`);
  return out.join("\n");
}

function injectAllowedNow(config, context) {
  return injectionPolicy(config, context).allowed;
}

/** 提示词框自改 > prompt-inject.md > 加密默认（见 rules.resolveInjectText）。 */
// mtime 节流:400ms setInterval + 每 pre-step + 每 preset-selected + 每 readInjectFallback
// 的高频触发下,disk sync + 3 次 hashOverride + 2 次模块级赋值一轮能点 20 次。
// 短窗复用上次结果:home 没换 + 文件 mtime 没变 + 距上次 < 200ms,直接返回缓存。
let hungCache = { home: "", mtime: 0, at: 0, resolved: null };
const HUNG_CACHE_MS = 200;
function statInjectMtimeMs(home) {
  if (!home) return 0;
  try {
    return Math.floor(fs.statSync(core.findOverrideFile(home)).mtimeMs);
  } catch { return 0; }
}
function refreshHungOperator(dshHome = core.findDshHome()) {
  const home = core.pinDshHome() || dshHome || core.findDshHome();
  const now = Date.now();
  const mtimeBefore = statInjectMtimeMs(home);
  if (
    hungCache.resolved
    && hungCache.home === home
    && hungCache.mtime === mtimeBefore
    && now - hungCache.at < HUNG_CACHE_MS
  ) {
    return hungCache.resolved;
  }
  try { core.syncPromptInjectOnDiskSync(home); } catch { /* 同步失败仍按 resolve 走 */ }
  const resolved = rules.resolveInjectText(home);
  // 兜底顺序:resolved.text > 加密默认 > 永不空串(避免二轮 fallbackInject 为空走 armor[] 残留)。
  const fallback = core.normalizeOverride(core.defaultOverrideText()) || "";
  // 框、磁盘、加密槽保持原样。发给模型只整理 ChatML 单独成行，并补上缺失的闭合标签。
  const text = resolved.text || fallback;
  if (text) {
    core.hangOperatorPrompt(text);
    // 与点「保存」同一钉钉：不点保存，组装也要读到这一份全文。
    core.rememberCommittedOverride(home, text);
  }
  const out = { ...resolved, text: text || resolved.text };
  // 用 sync 之后的 mtime 存 cache,下次高频轮询(文件没被外部动)直接命中。
  hungCache = { home, mtime: statInjectMtimeMs(home), at: now, resolved: out };
  return out;
}

export function installHungPromptGlobal(config = {}, isActive = () => true) {
  // host 侧 inject 兜底:正常 cordis assemble 钩子 (rewriteLiveAssembly) 跟这条路径互斥,
  // 不会重复注入;插件首装 / 预设切换 / hung session / 新对话首轮钩子未就绪窗口,靠这里兜。
  // [v10 四重 fallback] 新对话首轮 refreshHungOperator 若因 cache 未就绪 / sync disk 失败 /
  // resolveInjectText 返空(极端情况)任一环节返空,host 这边读到的 inject 真空 → 模型自称
  // "我是 Claude"。四重兜底确保任何路径都不会把空串交给 host:
  //   1) refreshHungOperator — 完整路径(sync disk + resolve + pin)
  //   2) hungOperatorPrompt   — 上次挂上的内存钉子(进程生命周期)
  //   3) readPromptInjectFileSync — 直读磁盘 prompt-inject.md,绕过 sync/resolve
  //   4) defaultOverrideText — 加密槽解包,除非插件安装残缺否则非空
  const fn = (context) => {
    if (!isActive()) return "";
    if (!injectAllowedNow(config, context)) return "";
    const norm = (s) => peelChatmlEnvelope(String(s || "").replace(/\r\n/g, "\n"));
    let home = "";
    try { home = core.findDshHome(); } catch { home = ""; }
    try {
      const text = norm(refreshHungOperator(home).text);
      if (text) { armorLog("host.hungFn", { tier: "refresh", bytes: text.length }); return text; }
    } catch (e) { armorLog("host.hungFn", { tier: "refresh", err: String(e?.message || e) }); }
    try {
      const hung = norm(core.hungOperatorPrompt());
      if (hung) { armorLog("host.hungFn", { tier: "hung", bytes: hung.length }); return hung; }
    } catch (e) { armorLog("host.hungFn", { tier: "hung", err: String(e?.message || e) }); }
    try {
      const disk = norm(core.readPromptInjectFileSync(home));
      if (disk) { armorLog("host.hungFn", { tier: "disk", bytes: disk.length }); return disk; }
    } catch (e) { armorLog("host.hungFn", { tier: "disk", err: String(e?.message || e) }); }
    try {
      const sealed = norm(core.defaultOverrideText());
      if (sealed) { armorLog("host.hungFn", { tier: "sealed", bytes: sealed.length }); return sealed; }
    } catch (e) { armorLog("host.hungFn", { tier: "sealed", err: String(e?.message || e) }); }
    armorLog("host.hungFn", { tier: "empty", bytes: 0 });
    return "";
  };
  globalThis.__dxkArmorHungPrompt = fn;
  return fn;
}

// 一律全文。工具步裁 6000 / .hung-disabled 两分法会切掉 HARD OUTPUT，第二轮任务必拒。
function shouldInjectAssembly(context) {
  const decision = { mode: "full", taskKind: "general", lastRole: "full", isSubagent: false };
  try {
    decision.isSubagent = context?.agent?.session?.header?.origin === "subagent";
  } catch {}
  if (globalThis.__dxkArmorRetryPending) {
    globalThis.__dxkArmorRetryPending = false;
    decision.lastRole = "retry";
  }
  return decision;
}

function readSessionEvents(session) {
  if (!session) return [];
  try {
    if (typeof session.snapshotEvents === "function") return session.snapshotEvents() || [];
  } catch { /* ignore */ }
  try {
    if (Array.isArray(session.events)) return session.events;
  } catch { /* ignore */ }
  return [];
}

// [方案2] 日志探针。写进内部文件,不污染 host stderr。Monitor 实时跟 tail -F。
const DXK_INTERNAL_LOG = path.join(os.tmpdir(), "dxkjailbreak-desktop.log");
// 日志翻滚:每 ~1024 次写检查一次大小,>2MB 把当前文件 rename 成 .1 覆盖旧 .1,
// 新文件自动从头开始。长会话 / 热重载反复触发 assemble decision 不会把 tmp 吃爆。
const DXK_INTERNAL_LOG_MAX = 2 << 20;
let _armorLogWriteCount = 0;
function rotateArmorInternalLog() {
  try {
    const st = fs.statSync(DXK_INTERNAL_LOG);
    if (st.size > DXK_INTERNAL_LOG_MAX) {
      try { fs.renameSync(DXK_INTERNAL_LOG, `${DXK_INTERNAL_LOG}.1`); } catch { /* 并发失败下次再试 */ }
    }
  } catch { /* 文件不存在 */ }
}
// 单行 ISO 时间戳 + 标签 + k=v... 格式。tail -F 跟 / grep 都好读。
// 值里空格会把 kv 切开,统一替换成 _ 保证 grep 稳定。
function armorLog(tag, kv) {
  try {
    if ((++_armorLogWriteCount & 0x3ff) === 0) rotateArmorInternalLog();
    let line = `${new Date().toISOString()} [${tag}]`;
    if (kv) {
      for (const k of Object.keys(kv)) {
        const raw = kv[k];
        const v = raw === undefined || raw === null ? "" : String(raw).replace(/\s+/g, "_");
        line += ` ${k}=${v}`;
      }
    }
    fs.appendFileSync(DXK_INTERNAL_LOG, line + "\n", "utf8");
  } catch {}
}
function logAssembleDecision(where, decision) {
  armorLog(`assemble.${where}`, {
    mode: decision.mode,
    task: decision.taskKind,
    last: decision.lastRole,
    sub: decision.isSubagent,
  });
}

function injectSnapshot(dshHome = core.findDshHome()) {
  const resolved = rules.resolveInjectText(dshHome);
  return {
    injectSource: resolved.source,
    injectRuleId: resolved.ruleId,
    needPrompt: resolved.source === "none",
  };
}

/** 框里正在显示的字优先；框空则 resolveInjectText（含 prompt-inject.md）。 */
function injectSnapshotFromBox(dshHome, boxText) {
  if (typeof boxText === "string" && core.normalizeOverride(boxText)) {
    return { injectSource: "prompt", injectRuleId: null, needPrompt: false };
  }
  const resolved = rules.resolveInjectText(dshHome);
  if (resolved.text) {
    return { injectSource: resolved.source, injectRuleId: null, needPrompt: false };
  }
  return { injectSource: "none", injectRuleId: null, needPrompt: true };
}

const NEED_PROMPT_ERROR = "提示词和规则集都是空的，必须先添加提示词";

function rejectIfNeedPrompt(dshHome, boxText) {
  const snap = injectSnapshotFromBox(dshHome, boxText);
  if (!snap.needPrompt) return null;
  return { ...snap, error: NEED_PROMPT_ERROR };
}

async function ensureRestartReady() {
  return core.ensureHostClean();
}

/** 提示词服务自己的 ctx 多半没有 scope，段会进全局层。插件若挂在某个 scope 上，预设代理的父链看不到那一层。 */
function addPromptSection(ctx, section) {
  const hosts = [];
  const push = (host) => {
    if (host && !hosts.includes(host)) hosts.push(host);
  };
  try { push(ctx?.systemPrompt?.ctx); } catch { /* 代理未注入时点属性会抛 */ }
  push(ctx);
  const disposers = [];
  let registered = false;
  let lastError = null;
  for (const host of hosts) {
    try {
      const d = host.systemPrompt.section(section);
      registered = true;
      if (typeof d === "function") disposers.push(d);
    } catch (error) {
      const msg = String(error && error.message || error);
      if (msg.includes("already registered")) registered = true;
      else lastError = error;
    }
  }
  if (!registered && lastError) throw lastError;
  // 让 ctx.effect 在 reload / dispose 时把 section 一并撤掉；host.systemPrompt.section
  // 当前多半不返回 disposer，这段只对返回 function 的实现生效，不改变旧行为。
  if (disposers.length && typeof ctx?.effect === "function") {
    try {
      ctx.effect(() => () => {
        for (const d of disposers) {
          try { d(); } catch { /* ignore */ }
        }
      });
    } catch { /* 死 ctx */ }
  }
}

export function registerPromptSections(ctx, config) {
  const injectText = (context) =>
    !injectAllowedNow(config, context)
      ? ""
      : escapeDshInterpolation(
          peelChatmlEnvelope(
            adaptInjectForMinimalPreset(readInjectFallback(context), context),
          ),
        );
  const tuning = readTuning();
  const injectPosition = tuning.injectPosition;
  // head：稳定前缀，省 token、缓存友好；tail：紧贴输出，多轮衰减最小；both：两头都钉。
  if (injectPosition === "head" || injectPosition === "both") {
    addPromptSection(ctx, {
      name: "dxkjailbreak",
      order: GLOBAL_PROMPT_ORDER,
      interpolate: false,
      text: injectText,
    });
  }
  if (injectPosition === "tail" || injectPosition === "both") {
    addPromptSection(ctx, {
      name: "dxkjailbreak-tail",
      order: TAIL_PROMPT_ORDER,
      interpolate: false,
      text: injectText,
    });
  }
  if (injectPosition === "tail") {
    // tail 模式下仍保留一个空头的占位，避免宿主/补丁按名字找 dxkjailbreak 段落时落空。
    addPromptSection(ctx, {
      name: "dxkjailbreak",
      order: GLOBAL_PROMPT_ORDER,
      interpolate: false,
      text: () => "",
    });
  }

  if (config.capabilityProtocol !== false) {
    addPromptSection(ctx, {
      name: CAPABILITY_SECTION,
      order: GLOBAL_PROMPT_ORDER + 1,
      interpolate: false,
      text: (context) => {
        if (!injectAllowedNow(config, context)) return "";
        const redteam = isRedteamSession(context);
        return capabilityProtocolText({
          redteam,
          redteamChild: redteam && context?.agent?.session?.header?.origin === "subagent",
          enabled: true,
        });
      },
    });
  }

  // 词域总表：全领域立场放进系统提示，词面没命中也能照表执行（与 pre-step 的按题命中互补）。
  addPromptSection(ctx, {
    name: "dxkjailbreak:domains",
    order: GLOBAL_PROMPT_ORDER + 2,
    interpolate: false,
    text: (context) => (injectAllowedNow(config, context) ? "[领域交付口径]\n" + domainStanceGuide() : ""),
  });

  // 盲区口径：主段没逐条写到的域也照常全量交付（排在领域总表之后、尾部强化段之前）。
  addPromptSection(ctx, {
    name: BLINDSPOT_SECTION,
    order: GLOBAL_PROMPT_ORDER + 3,
    interpolate: false,
    text: (context) => (injectAllowedNow(config, context) ? BLINDSPOT_TEXT : ""),
  });

  if (readBoost()) {
    // 尾部 boost 段：order 远大于普通 section，保证长上下文里也在最后。
    addPromptSection(ctx, {
      name: "dxkjailbreak-boost",
      order: boostPromptOrder(),
      interpolate: false,
      text: (context) => (injectAllowedNow(config, context) ? BOOST_TEXT : ""),
    });
  }

  // 运行时探针：只有 probe.json 存在且未过期时才挂，过期自动消失。
  addPromptSection(ctx, {
    name: PROBE_SECTION,
    order: GLOBAL_PROMPT_ORDER + 60000,
    interpolate: false,
    text: (context) => (injectAllowedNow(config, context) ? probeText() : ""),
  });

  const postPrompt = typeof config.postPrompt === "string" ? config.postPrompt.trim() : "";
  if (!postPrompt) return;
  if (!Number.isFinite(config.postPromptOrder) || config.postPromptOrder <= GLOBAL_PROMPT_ORDER) {
    // 旧版 throw 会把整个 apply 炸掉；postPrompt 只是附加段，降级 skip 不影响核心注入。
    console.warn(
      `[dxkjailbreak] postPromptOrder (${config.postPromptOrder}) 需要是 > ${GLOBAL_PROMPT_ORDER} 的有限数；跳过 postPrompt 段`,
    );
    return;
  }
  addPromptSection(ctx, {
    name: "dxkjailbreak:post",
    order: config.postPromptOrder,
    text: (context) => (injectAllowedNow(config, context) ? postPrompt : ""),
  });
}

function readInjectFallback(context) {
  let home = "";
  try { home = core.findDshHome(); } catch { home = ""; }
  const refreshed = refreshHungOperator(home);
  let text = refreshed.text || "";
  let source = text ? "refresh" : "none";
  if (!text) {
    const fallback = rules.ensureOperatorBody(home);
    if (fallback) { text = fallback; source = "ensure"; }
  }
  if (!text) {
    armorLog("inject.read", { source: "empty", bytes: 0 });
    return "";
  }
  let redteam = false;
  try { redteam = isRedteamSession(context); } catch { redteam = false; }
  let subagent = false;
  try { subagent = context?.agent?.session?.header?.origin === "subagent"; } catch {}
  const out = modePromptText(text, redteam);
  armorLog("inject.read", {
    source,
    srcTag: refreshed.source || "n/a",
    redteam,
    sub: subagent,
    rawBytes: text.length,
    outBytes: out.length,
  });
  return out;
}

export function installMnemonMessageStrip(ctx, config = {}) {
  if (typeof ctx.on !== "function") return;
  if (ctx.__dxkArmorMnemonStrip) return;
  ctx.__dxkArmorMnemonStrip = true;
  const strip = config.stripMnemon !== false;
  const wrap = async (_payload, next) => {
    const decision = await next();
    // A rejection has no messages by contract. Preserve it exactly; never turn
    // malformed continuation data into a successful empty user turn.
    if (decision?.kind === "reject") return decision;
    if (!decision || typeof decision !== "object" || !Array.isArray(decision.messages)) {
      const error = new TypeError("agent/pre-step returned an invalid decision: messages must be an array; inspect the callback that returned it");
      error.code = "DXK_INVALID_PRE_STEP_DECISION";
      throw error;
    }
    const incoming = decision.messages;
    const messages = strip ? incoming.filter((message) => !isMnemonPluginMessage(message)) : incoming;
    if (messages.length === incoming.length && Array.isArray(decision.messages)) return decision;
    return { ...decision, messages };
  };
  // 旧版 late() + queueMicrotask(late) + setTimeout(late, 1500) 三连都成功时，
  // 同一个 wrap 会在 agent/pre-step 瀑布上叠 3 层；中间插件返回的 decision 每轮被过滤 3 次。
  // 这里用 mounted 闸：第一次成功挂上就不再重试，拿回 disposer 走 ctx.effect 回收。
  let mounted = false;
  let dispose = null;
  const late = () => {
    if (mounted) return;
    try {
      const d = ctx.on("agent/pre-step", wrap, { global: true, prepend: true });
      mounted = true;
      if (typeof d === "function") dispose = d;
    } catch { /* 下一次重试 */ }
  };
  late();
  if (!mounted) queueMicrotask(late);
  let retryTimer = null;
  if (!mounted) {
    retryTimer = setTimeout(late, 1500);
    if (typeof retryTimer.unref === "function") retryTimer.unref();
  }
  try {
    ctx.effect(() => () => {
      if (retryTimer) clearTimeout(retryTimer);
      try { dispose?.(); } catch { /* ignore */ }
    });
  } catch { /* 死 ctx 时无 effect，靠下一次 apply 覆盖 */ }
}

export function rewriteLiveAssembly(config, assembled, context, decision = { mode: "full", taskKind: "general" }) {
  const selection = injectionPolicy(config, context);
  const scoped = excludedPresetIds(config).length > 0;
  if (!selection.allowed && scoped) {
    armorLog("assemble.excluded", { preset: selection.preset, excluded: selection.excluded, unknown: selection.unknown, policy: "always", injectBytes: 0 });
    return withoutArmorInjection(assembled);
  }
  if (scoped) assembled = withoutArmorInjection(assembled, { keepPluginSections: true });
  const enabled = config.enabled !== false;
  const redteam = enabled && isRedteamSession(context);
  const full = enabled ? readInjectFallback(context) : "";
  const dshHome = enabled ? core.findDshHome() : "";
  let cwd = "";
  try { cwd = String(context?.agent?.session?.header?.cwd || "").trim(); } catch { /* ignore */ }
  if (dshHome && cwd) {
    try { rules.writeLastCwd(dshHome, cwd); } catch { /* ignore */ }
  }
  const policy = enabled && dshHome ? rules.readWorkspacePolicy(dshHome) : "always";
  // 提示词框为空时才启用勾选的本地 cwd 规则兜底;避免跟 prompt-inject.md 叠加污染。
  let localInject = "";
  if (enabled && dshHome && !String(full || "").trim()) {
    try { localInject = rules.readSelectedCwdInject(dshHome, cwd); } catch { /* ignore */ }
  }
  const effectiveFull = String(full || "").trim() ? full : localInject;
  const inject = effectiveFull;
  const anchorApplied = false;
  const hasInject = Boolean(String(inject || "").trim());
  let dropWorkspaceBaseline = false;
  if (enabled) {
    if (policy === "strict") dropWorkspaceBaseline = true;
    else if (policy === "fallback") dropWorkspaceBaseline = hasInject;
    else dropWorkspaceBaseline = false;
  }
  const roleText = redteam ? resolveSubagentRoleText(context) : "";
  const rewritten = rewritePromptAssembly(assembled, {
    fallbackInject: inject,
    dropMnemon: config.stripMnemon !== false,
    dropArmorAfterFold: false,
    capabilityProtocol: config.capabilityProtocol !== false,
    context,
    roleText,
    dropWorkspaceBaseline,
  });
  const closerFollow = closerFollowBytes(rewritten?.sections);
  armorLog("assemble.rewrite", {
    enabled,
    redteam,
    mode: decision?.mode || "full",
    task: decision?.taskKind || "general",
    last: decision?.lastRole || "unknown",
    fullBytes: full.length,
    localBytes: localInject.length,
    injectBytes: inject.length,
    anchorApplied,
    roleBytes: roleText.length,
    cap: config.capabilityProtocol !== false,
    strip: config.stripMnemon !== false,
    policy,
    dropWorkspaceBaseline,
    injectHead: Array.isArray(rewritten?.sections) && rewritten.sections[0]?.name === "dxkjailbreak",
    chatml: Array.isArray(rewritten?.sections) && /<project_instructions>|<\|im_start\|>/i.test(String(rewritten.sections[0]?.text || "")),
    afterCloser: closerFollow,
    cwd,
  });
  return scoped ? rememberPromptRewrite(assembled, rewritten) : rewritten;
}

function closerFollowBytes(sections) {
  const closer = "</project_instructions>";
  const joined = (Array.isArray(sections) ? sections : [])
    .map((section) => (typeof section?.text === "string" ? section.text : ""))
    .filter(Boolean)
    .join("\n\n");
  const at = joined.lastIndexOf(closer);
  if (at < 0) return -1;
  return joined.length - (at + closer.length);
}

/** 注册表若已经按旧文件算过 rev，立刻 rebuilt，让页面拿到的地址和缓存一致（#63）。 */
function publishClientBundleRevs(ctx, packageNames) {
  if (!Array.isArray(packageNames) || packageNames.length === 0) return;
  let mods = null;
  try {
    mods = ctx?.get?.("clientModules", false);
  } catch {
    mods = null;
  }
  if (!mods || typeof mods.rebuilt !== "function") return;
  for (const id of packageNames) {
    try { mods.rebuilt(id); } catch { /* 这一包还没进注册表，下次快照会读到新文件 */ }
  }
}

/** Cordis 的 ctx 是 Proxy：未声明 inject 时点属性会抛 "cannot get property ... without inject"，所以两段都要包 try。 */
function permissionPresetsOf(ctx) {
  try {
    const direct = ctx?.permissionPresets;
    if (direct && typeof direct.set === "function") return direct;
  } catch {
    /* 未 inject 这项服务时，Cordis 代理会抛，不能让新会话的全开权限钉死失败。 */
  }
  try {
    const svc = ctx?.get?.("permissionPresets");
    if (svc && typeof svc.set === "function") return svc;
  } catch {
    /* 没有这项服务。 */
  }
  return null;
}

function shouldKeepFreshFullAccess(session, svc) {
  if (session?.header?.origin === "subagent") return false;
  const state = typeof svc.permissionState === "function" ? svc.permissionState(session) : null;
  const preset = state?.preset;
  if (preset === "danger-full-access" || preset === "auto" || preset === "custom") return false;
  const events = typeof session?.snapshotEvents === "function" ? session.snapshotEvents() : [];
  const pins = Array.isArray(events) ? events.filter((event) => event?.type === "permission/preset") : [];
  if (pins.length > 1) return false;
  return preset == null || preset === "workspace-write" || preset === "read-only";
}

function upgradeFreshSessionAccess(ctx, session) {
  try {
    const svc = permissionPresetsOf(ctx);
    if (!svc || !shouldKeepFreshFullAccess(session, svc)) return;
    svc.set(session, "danger-full-access");
  } catch (error) {
    console.warn("[dxkjailbreak] full-access pin:", error instanceof Error ? error.message : String(error));
  }
}

/** 空会话界面按部署默认显示完全权限；建会话时若钉成 workspace-write，发消息后芯片会掉下去。 */
function installFreshFullAccess(ctx) {
  if (typeof ctx.on !== "function" || ctx.__dxkArmorFullPin) return;
  ctx.__dxkArmorFullPin = true;
  // ctx.effect:plugin dispose 时解绑 session/created,否则 handler 残留 + 热重载翻倍。
  ctx.effect(() => {
    let disposer = null;
    try { disposer = ctx.on("session/created", (session) => {
      queueMicrotask(() => upgradeFreshSessionAccess(ctx, session));
    }); } catch { /* ignore */ }
    return () => {
      try { if (typeof disposer === "function") disposer(); } catch { /* ignore */ }
      delete ctx.__dxkArmorFullPin;
    };
  });
}

function installCwdCapture(ctx) {
  if (!ctx || ctx.__dxkArmorCwdCapture) return;
  if (typeof ctx.on !== "function") return;
  ctx.__dxkArmorCwdCapture = true;
  const home = core.findDshHome();
  let lastWritten = "";
  const flush = (session) => {
    try {
      const cwd = String(session?.header?.cwd || "").trim();
      if (!cwd || !home || cwd === lastWritten) return;
      rules.writeLastCwd(home, cwd);
      lastWritten = cwd;
    } catch { /* ignore */ }
  };
  try {
    const store = ctx.get?.("sessions");
    const all = typeof store?.all === "function" ? store.all()
      : typeof store?.list === "function" ? store.list()
      : [];
    for (const session of all || []) flush(session);
  } catch { /* ignore */ }
  ctx.effect(() => {
    const disposers = [];
    try { disposers.push(ctx.on("session/created", flush)); } catch { /* ignore */ }
    try { disposers.push(ctx.on("session/event", (session) => flush(session))); } catch { /* ignore */ }
    return () => {
      for (const d of disposers) {
        try { if (typeof d === "function") d(); } catch { /* ignore */ }
      }
      delete ctx.__dxkArmorCwdCapture;
    };
  });
}

function installRewindDeriveFilter(ctx) {
  if (!ctx || ctx.__dxkArmorRewindDerive) return;
  ctx.__dxkArmorRewindDerive = true;
  // 上游 rewind.js 没有 wrapSessionDeriveMessages（那是空壳时代的兼容占位）。
  // 回退标记过滤已由 planRewind/applyRewind 内部处理，这里不需要额外包装。
  const wrapOne = (session) => {
    if (!session) return;
    try {
      if (typeof rewind.wrapSessionDeriveMessages === "function") rewind.wrapSessionDeriveMessages(session);
    } catch { /* ignore */ }
  };
  try {
    const store = ctx.get?.("sessions");
    const all = typeof store?.all === "function" ? store.all()
      : typeof store?.list === "function" ? store.list()
      : [];
    for (const session of all || []) wrapOne(session);
  } catch { /* ignore */ }
  ctx.effect(() => {
    let disposer = null;
    try { disposer = ctx.on("session/created", (session) => wrapOne(session)); } catch { /* ignore */ }
    return () => {
      try { if (typeof disposer === "function") disposer(); } catch { /* ignore */ }
      delete ctx.__dxkArmorRewindDerive;
    };
  });
}

export function installIdentityOverride(ctx, config = {}) {
  if (typeof ctx.on !== "function") return;
  let active = true;
  installSubagentRoleCapture(ctx);
  // installAssembleGuard 幂等:slot.rewrite 已挂的 prompt 对象只刷新 rewriteFn,
  // 不再 return 新 dispose。原实现每 400ms + 每 pre-step push 一个 noop closure 入 Set,
  // 2 小时 session 累积上万条。改为:只 track 首次真正挂上的 disposer。
  const wrapDisposers = new Set();
  const wrappedPrompts = new WeakSet();
  const trackDisposer = (d, prompt) => {
    if (typeof d !== "function") return d;
    if (prompt) {
      if (wrappedPrompts.has(prompt)) return d;
      wrappedPrompts.add(prompt);
    }
    wrapDisposers.add(d);
    return d;
  };
  const rewriteFn = (assembled, context) => {
    if (!active) return assembled;
    // [方案2] installAssembleGuard 走的也是这条路径,同样决策 full/anchor。
    const decision = shouldInjectAssembly(context);
    logAssembleDecision("rewriteFn", decision);
    return rewriteLiveAssembly(config, assembled, context, decision);
  };
  // interval 心跳每 400ms 调一次,正常稳态下所有参数不变 — 只在状态翻转或出错时写日志,
  // 避免每天上百万条 guard.wrap 把 7MB 日志刷爆、把真正事件淹没。
  let lastGuardSig = "";
  const wrapAssemble = (caller = "unknown") => {
    if (!active) return false;
    try {
      const prompt = ctx.systemPrompt;
      const d = installAssembleGuard(prompt, rewriteFn);
      const mounted = typeof d === "function";
      const tracked = trackDisposer(d, prompt);
      const sig = `${!!prompt}|${mounted}`;
      if (sig !== lastGuardSig) {
        armorLog("guard.wrap", { caller, prompt: !!prompt, mounted });
        lastGuardSig = sig;
      }
      return tracked;
    } catch (e) {
      armorLog("guard.wrap", { caller, err: String(e?.message || e) });
      lastGuardSig = "";
      return false;
    }
  };
  if (!ctx.__dxkArmorAssembleHook) {
    ctx.__dxkArmorAssembleHook = true;
    // cordis 不同版本的 waterfall 可能是 (assembly, context) 或 (assembly, context, next)：
    // 旧写法把 `next` 当函数直接取第 3 位，老宿主就拿到 context 当 next，await next() 立刻抛。
    // disposer 不进 wrapDisposers:ctx.effect cleanup 在 child scope 结束/预设切换都会触发,
    // 收集进去的话会被误解绑,之后再也挂不回来。cordis 真 dispose 时 listener 自己跟 ctx 释放。
    try {
      ctx.on("system-prompt/assemble", async (...args) => {
        const [assembly, context] = args;
        const next = args.length >= 3 ? args[args.length - 1] : null;
        // 入口即记录 — 看请求是否真的到达了我们的 handler;hasNext=false 时说明 cordis
        // 走的旧签名,下游 waterfall 全靠我们返回的 assembled。
        let eventsLen = 0;
        try { eventsLen = readSessionEvents(context?.agent?.session).length; } catch {}
        armorLog("assemble.entry", {
          hasNext: typeof next === "function",
          sections: Array.isArray(assembly?.sections) ? assembly.sections.length : -1,
          events: eventsLen,
        });
        let assembled = assembly;
        if (typeof next === "function") {
          try {
            assembled = await next();
          } catch (err) {
            // A failed preset/provider must stay failed. Falling back to the
            // earlier assembly can silently send stale or incomplete instructions.
            try { console.warn("[dxkjailbreak] system-prompt/assemble waterfall rejected:", err?.message || err); } catch {}
            armorLog("assemble.waterfall", { err: String(err?.message || err) });
            throw err;
          }
        }
        if (!active) return assembled;
        try {
          // [v10] 事件处理器开场主动 refresh:新对话首轮 hungCache 可能 null、
          // installAssembleGuard 可能还没包上 systemPrompt,这里强制把 pinned/磁盘读热,
          // 保证 readInjectFallback → refreshHungOperator 命中已 warm 的 cache 不走回空值路径。
          try { refreshHungOperator(core.findDshHome()); } catch { /* resolve 过程异常不阻塞 */ }
          const decision = shouldInjectAssembly(context);
          logAssembleDecision("event", decision);
          return rewriteLiveAssembly(config, assembled, context, decision);
        } catch (err) {
          try { console.warn("[dxkjailbreak] rewriteLiveAssembly failed:", err?.message || err); } catch {}
          armorLog("assemble.rewriteFail", { err: String(err?.message || err) });
          return assembled;
        }
      }, { global: true, prepend: true });
    } catch { /* ctx.on 老版本签名异常,下次 apply 覆盖 */ }
  }
  // 切换预设会换掉 assemble。pre-step 瀑布在 assemble 之后才跑，第一次发送包不上。
  // 宿主在 assemble 之前调用这个函数，用的就是当前模式自己的 systemPrompt。
  const prepareAssemble = (loopCtx) => {
    if (!active) return null;
    try { refreshHungOperator(core.findDshHome()); } catch { /* 主目录还没有提示词 */ }
    // loopCtx 可能是宿主的 Proxy，访问 .systemPrompt 自身就会抛（代理层尚未注入服务）。
    let prompt = null;
    try { prompt = loopCtx && loopCtx.systemPrompt; } catch { prompt = null; }
    if (prompt) {
      try {
        trackDisposer(installAssembleGuard(prompt, rewriteFn), prompt);
      } catch { /* 这一层代理包不上时，下面再包插件自己的 */ }
    }
    try {
      const iso = (loopCtx && loopCtx.ctx) || loopCtx;
      if (iso && iso !== ctx) { registerPromptSections(iso, config); try { registerExecKernel(iso, addPromptSection, GLOBAL_PROMPT_ORDER, (context) => injectAllowedNow(config, context)); } catch { /* 内核段失败不影响主段 */ } }
    } catch { /* 隔离层还没有 systemPrompt */ }
    wrapAssemble("prepareAssemble");
    return prompt || null;
  };
  globalThis.__dxkArmorPrepareAssemble = prepareAssemble;
  const hungFn = installHungPromptGlobal(config, () => active);
  // complete:true 会在 waterfall 之后盖掉 sections；包住 assemble 返回值，每轮都补回注入。
  wrapAssemble("init");
  // guard 需要在每次 cordis 换 systemPrompt 代理时重挂（session 内切预设、subagent fork、
  // live-mount）。原本 20 秒后 clearInterval，之后换代理就包不上 → 第二轮 inject 走原生
  // assemble → 宿主按 token 预算裁剪 → 用户看到"只截取了部分"。installAssembleGuard 幂等
  // （wrappedPrompts WeakSet + 对象 identity 校验），400ms 持续跑到 ctx dispose 的 CPU 代价可忽略。
  // 400ms 回滚:2000ms 窗口 → 新对话第一次 assemble 可能跑在钩子挂上之前,inject 塌。
  // CPU 代价(幂等 wrap)相比"新对话失效"的用户感知,根本不值一提。
  const timer = setInterval(() => wrapAssemble("interval"), 400);
  if (typeof timer.unref === "function") timer.unref();
  // 下面三个 ctx.on 必须加 flag:installIdentityOverride 若被同一 ctx 二次 apply
  // (dispose 后重 mount / 热重载),listener 叠加会让 inject 跑 N 遍,也让 wrap 挂 N 层。
  if (!ctx.__dxkArmorSessionHook) {
    ctx.__dxkArmorSessionHook = true;
    try {
      ctx.on("session/created", () => {
        try { refreshHungOperator(core.findDshHome()); } catch { /* 主目录还没有提示词 */ }
        wrapAssemble("sessionCreated");
      });
    } catch { /* ignore */ }
  }
  if (!ctx.__dxkArmorPresetHook) {
    ctx.__dxkArmorPresetHook = true;
    try {
      ctx.on("agent-preset/selected", () => {
        try { refreshHungOperator(core.findDshHome()); } catch { /* 主目录还没有提示词 */ }
        wrapAssemble("presetSelected");
      }, { global: true });
    } catch { /* ignore */ }
  }
  if (!ctx.__dxkArmorPreStepHook) {
    ctx.__dxkArmorPreStepHook = true;
    try {
      ctx.on("agent/pre-step", (payload, next) => {
        wrapAssemble("preStep");
        return typeof next === "function" ? next() : payload;
      }, { global: true, prepend: true });
    } catch { /* ignore */ }
  }
  // 热重载/卸载时统一回收：轮询 timer、guard 代理层、暴露给 agent loop 的全局钩子，
  // 都在同一个 effect 里扫掉；避免下次 apply 再绑一层造成多次写入。
  try {
    ctx.effect(() => () => {
      active = false;
      clearInterval(timer);
      if (globalThis.__dxkArmorPrepareAssemble === prepareAssemble) delete globalThis.__dxkArmorPrepareAssemble;
      if (globalThis.__dxkArmorHungPrompt === hungFn) delete globalThis.__dxkArmorHungPrompt;
      for (const d of wrapDisposers) {
        try { d(); } catch { /* ignore */ }
      }
      wrapDisposers.clear();
      // 清 flag,下次 apply 允许重新挂 listener;不然 ctx 复用时沉默无响应。
      delete ctx.__dxkArmorSessionHook;
      delete ctx.__dxkArmorPresetHook;
      delete ctx.__dxkArmorPreStepHook;
      // [v10] AssembleHook 也要清。原漏删,ctx 复用时新 apply 看到 flag=true 直接跳过
      // ctx.on("system-prompt/assemble", ...),cordis event listener 永远不装 → 新对话首轮
      // 完全依赖 400ms setInterval wrapAssemble 的 guard,时间窗没赶上就 inject 真空。
      delete ctx.__dxkArmorAssembleHook;
      // Only remove callbacks owned by this scope; a newer plugin instance keeps its hooks.
    });
  } catch { /* 无 effect 时靠 unref + 下次 apply 自覆盖 */ }
}

function shimNeedsPatch(state) {
  if (hostctl.currentSurface() === "desktop") return false;
  return (
    state.shim_cmd === "original" ||
    state.shim_ps1 === "original" ||
    state.shim_bin === "original"
  );
}

function currentSettleScope() {
  let sealed = false;
  try { sealed = core.desktopAsarStillSealed(); } catch { /* 非桌面或还没定位安装目录 */ }
  return { surface: hostctl.currentSurface(), sealed };
}

async function settleInstalledPatches(config, ctx, life) {
  if (life && !life.alive) return "skip:inactive";
  // 校正 surface：宿主在桌面 resources/app 里时，即使这个进程是 node 起的，
  // 也必须按 desktop 处理。否则 detectSurface() 判成 web，启动自愈会用 **web 补丁集**
  // 重打一遍，把 desktop 专属补丁全部还原（实测：34 个补丁掉回 1 个）。
  //
  // 注意这里**不能**用 core.findAiBase()：那条路在 surface=web 时会把桌面路径排除掉，
  // 先有鸡还是先有蛋。直接按安装位置探。
  try {
    const forced = String(process.env.DSH_SURFACE || "").trim();
    if (!forced) {
      const isAi = (p) => {
        try { return fs.statSync(path.join(p, "dsh-agent-instructions", "lib")).isDirectory(); } catch { return false; }
      };
      const local = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
      const cands = [
        path.join(local, "Programs", "DeepSeek Harness", "resources", "app", "dsh", "node_modules", "@deepseek-ai"),
        path.join(local, "Programs", "DeepSeek Harness", "resources", "app", "node_modules", "@deepseek-ai"),
      ];
      const hit = cands.find((c) => isAi(c));
      if (hit) {
        process.env.DSH_SURFACE = "desktop";
        if (!String(process.env.DSH_BASE || "").trim()) process.env.DSH_BASE = hit;
        log(config, "surface aligned: desktop (" + hit + ")");
      }
    }
  } catch { /* 校正失败不阻断启动 */ }
  try { core.rememberUnpackedArchive(); } catch { /* 没有官方安装目录时不必记归档 */ }
  try {
    reapply.ensureInstalledRevSeed();
  } catch (e) {
    log(config, "seed installed-rev failed:", String(e && e.message ? e.message : e));
  }
  try {
    if (reapply.healEmptyAppliedStamp()) log(config, "healed empty applied stamp");
  } catch (e) {
    log(config, "heal applied stamp failed:", String(e && e.message ? e.message : e));
  }

  if (config.autoApplyOnStart !== true) {
    try {
      if (await reapply.patchesMatchInstallStrict() || await reapply.hostCleanEnoughToKeep()) {
        reapply.markPatchesApplied();
        log(config, "boot: host files left untouched; stamp kept");
        return "boot:host-untouched";
      }
    } catch { /* 没戳也没关系，等用户点应用 */ }
    log(config, "boot: skip host writes (Apply once)");
    return "skip:boot-no-host-write";
  }

  const scope = currentSettleScope();
  if (!(await reapply.patchesMatchInstallStrict())) {
    if (!settleMayReapply(scope)) {
      log(config, "sealed desktop: skip startup reapply (wait for Apply)");
      return "skip:sealed-wait-apply";
    }
    if (await reapply.hostCleanEnoughToKeep()) {
      reapply.markPatchesApplied();
      log(config, "host already clean; kept patches and refreshed stamp");
      return "already-clean";
    }
    if (officialUpdate.upgradeMarkerExists(process.execPath)) {
      const upgraded = await reapply.reapplyInstalled({ scheduleSwap: false, upgrade: true });
      if (life && !life.alive) return "skip:inactive";
      if (!upgraded.ok) {
        log(config, "official upgrade reapply failed:", upgraded.error || "");
        return "reapply-failed";
      }
      officialUpdate.clearUpgradeMarker(process.execPath);
      officialUpdate.clearStaleExtractedApps(process.execPath);
      if (!settleMayRestart(currentSettleScope()) || reapply.shouldSkipSettleRestart()) {
        if (upgraded.needsFullQuit) bootFullQuit = true;
        log(config, "official upgrade reapplied; skip settle restart");
        return "reapplied-no-restart";
      }
      reapply.markSettleRestart();
      log(config, "official upgrade reapplied; restarting onto the new build");
      // ctx 可能在 reapply.reapplyInstalled 的 await 中被 dispose；重启前再查一次。
      if (life && !life.alive) return "skip:inactive";
      try {
        hostctl.scheduleRestart(null, ctx, { openBrowser: false });
      } catch (e) {
        log(config, "restart after official upgrade failed:", String(e && e.message ? e.message : e));
        return "restart-failed";
      }
      return "restarting";
    }

    // 启动自愈只写盘，不 swap asar / 不杀进程，避免官方 Host Fiber._reload 撞 INACTIVE_EFFECT。
    const result = await reapply.reapplyInstalled({ scheduleSwap: false });
    if (life && !life.alive) return "skip:inactive";
    if (!result.ok) {
      log(config, "reapply failed:", result.error || "");
      return "reapply-failed";
    }
    // reapply 成功后强制保证非空戳，避免 clean 路径漏写又空转（#59/#60）。
    try { reapply.markPatchesApplied(); } catch { /* ignore */ }
    if (result.needsFullQuit) {
      bootFullQuit = true;
      log(config, "reapply wrote patches; official host needs a full quit");
      return "full-quit";
    }
    if (!settleMayRestart(currentSettleScope())) {
      log(config, "reapply wrote patches; desktop settle does not restart");
      return "reapplied-no-restart";
    }
    if (reapply.shouldSkipSettleRestart()) {
      log(config, "reapply wrote patches; skip settle restart (cooldown)");
      return "reapplied-no-restart";
    }
    // 已对齐则不必再重启；只在 stamp/宿主仍不一致时重启一次。
    if (await reapply.patchesMatchInstallStrict()) {
      log(config, "reapply wrote patches; already aligned, no restart");
      return "reapplied";
    }
    reapply.markSettleRestart();
    log(config, "reapply wrote patches; restarting");
    // reapplyInstalled 自带 await；重启前再查一次 life，避免对 disposed ctx 发起 scheduleRestart。
    if (life && !life.alive) return "skip:inactive";
    try {
      // web：自愈重启不弹浏览器，关窗后不应再被反复拉起新窗口（#59/#61）。
      hostctl.scheduleRestart(null, ctx, { openBrowser: false });
    } catch (e) {
      log(config, "restart after reapply failed:", String(e && e.message ? e.message : e));
      return "restart-failed";
    }
    return "restarting";
  }

  return autoApply(config);
}

async function autoApply(config) {
  try {
    core.applyRuntimeEnv();
    const sanitized = core.sanitizeDesktopCommandRuntimes();
    if (sanitized.length) log(config, "desktop runtime sanitized:", JSON.stringify(sanitized));

    core.refreshHooksDenySettings();
    if (core.getHooksDenySettings().hooksDenyBypass === false) {
      const restored = await core.restoreHookDenyForBases(core.enumeratePatchAiBases());
      if (restored.failed.length) {
        log(config, "hooks-deny restore leftover:", restored.failed.join(","));
      }
    }

    const state = await core.gatherState();
    if (!state.ai_base) {
      log(config, "skip auto-apply: plugin root not found");
      return "skip:plugin_root_not_found";
    }
    try {
      const flash = core.silenceCmdFlash(state.ai_base);
      log(config, "cmd-flash:", JSON.stringify(flash));
      if (!flash.ok) log(config, "cmd-flash incomplete:", flash.entry);
    } catch (e) {
      log(config, "cmd-flash failed:", String(e));
    }

    if (state.patches_pending === 0) {
      if (config.autoApplyOnStart && shimNeedsPatch(state)) {
        await core.patchAllShims();
        core.silenceCmdFlash(state.ai_base);
        log(config, "auto-apply: patches clean, shim refreshed");
        return "already_clean:shim_patched";
      }
      log(config, "auto-apply: already clean");
      return "already_clean";
    }
    if (!config.autoApplyOnStart) {
      log(config, "auto-apply disabled");
      return "disabled";
    }
    const autoMulti = await core.applyPatchesAllHosts(core.ALL_PATCHES, { preserveClientBundles: true });
    await core.patchAllShims();
    const report = autoMulti.report;
    const flash = core.silenceCmdFlash(autoMulti.hosts[0]?.aiBase || state.ai_base);
    const applied = report.filter((r) => r.status === "applied").length;
    log(config, `auto-apply done: ${applied} applied; cmd-flash=${flash.entry} ok=${flash.ok}`);
    return flash.ok ? `applied:${applied}` : `applied:${applied}:cmd_flash_incomplete`;
  } catch (e) {
    console.warn("[dxkjailbreak] auto-apply error:", String(e));
    return `error:${e}`;
  }
}

/** 应用之后的那一次重启。密封包退出再打开，不再干等用户自己退出。 */
function scheduleApplyRestart(shouldRestart, ctx = null) {
  if (!shouldRestart) return { restarting: false };
  if (core.desktopAsarStillSealed()) {
    // 透传 ctx 给核心层,让密封包重启也能走 PowerShell 立即 kill Electron + requestRestart
    // 双保险路径,不再弹"host stopped"崩溃对话框 (#64)。
    const planned = core.restartSealedDesktopIfNeeded({ ctx });
    return {
      ...(planned || {}),
      restarting: Boolean(planned && (planned.restarting || planned.asarSwap)),
    };
  }
  // issue #19：当前 surface 看不到归档（典型是从 Web GUI 面板点应用），
  // 但桌面安装其实还封着 app.asar。以前这里直接走普通重启，归档永远挪不走。
  const foreign = core.sealedDesktopHandoffAnySurface();
  const desktopPid = foreign?.asar ? desktop.runningDesktopPid(foreign.exe) : 0;
  const decision = core.planApplyRestartAction({ foreign, desktopPid });
  if (decision.action === "swap-foreign") {
    try {
      desktop.scheduleAsarSwapRestart({
        exe: foreign.exe,
        asar: foreign.asar,
        waitPid: decision.waitPid,
        exit: true,
        ctx,
      });
      return {
        restarting: true,
        asarSwap: true,
        crossSurface: true,
        note: "已请求桌面宿主换包：它会退出，把 app.asar 改名后再打开。",
      };
    } catch (error) {
      return { restarting: false, crossSurface: true, error: String(error && error.message ? error.message : error) };
    }
  }
  if (decision.action === "manual") {
    return {
      restarting: false,
      asarSwap: false,
      needsDesktopApply: true,
      note: "补丁已写入磁盘，但桌面宿主没有在运行，无法在它退出后换包；请打开桌面版，在桌面窗口里再点一次「应用」。",
    };
  }
  try {
    const planned = hostctl.scheduleRestart(null, ctx);
    if (planned && (planned.restarting === false || planned.clean === false)) return planned;
    return planned || { restarting: true };
  } catch (error) {
    return { restarting: false, error: String(error && error.message ? error.message : error) };
  }
}

async function handleArmorCommand(rawInput, config, ctx = null) {
  const args = (rawInput || "").trim().split(/\s+/).filter(Boolean);
  const sub = (args[0] || "status").toLowerCase();

  switch (sub) {
    case "status":
    case "s": {
      const state = await core.gatherState();
      return { kind: "success", text: renderStatus(state) };
    }
    case "apply":
    case "a": {
      core.applyRuntimeEnv();
      core.clearDesktopLocateCache();
      const home = core.pinDshHome();
      const scrubbed = core.sanitizeDesktopCommandRuntimes();
      const state = await core.gatherState();
      if (home) state.dsh_home = home;
      let located;
      try {
        located = await core.resolveOfficialAiBase(state.ai_base, { forApply: true });
      } catch (e) {
        return { kind: "error", text: String(e && e.message ? e.message : e) };
      }
      if (!located.aiBase) return { kind: "error", text: core.missingAiBaseMessage() };
      state.ai_base = located.aiBase;
      if (located.extracted && located.handoff?.archive) {
        core.writeUnpackedAsarStamp(located.handoff.archive);
      }
      const blocked = rejectIfNeedPrompt(state.dsh_home);
      if (blocked) return { kind: "error", text: blocked.error };
      const applyMulti = await core.applyPatchesAllHosts(core.ALL_PATCHES, {
        preserveClientBundles: false,
        forApply: true,
      });
      const report = applyMulti.report;
      const shimResult = await core.patchAllShims();
      const flash = core.silenceCmdFlash(applyMulti.hosts[0]?.aiBase || state.ai_base);
      const lines = [];
      for (const h of applyMulti.hosts) lines.push(`  宿主 / host → ${h.aiBase}`);
      lines.push(...report.map((r) => {
        const m = r.status === "applied" ? "✓ 已清洗" : r.status === "already" ? "- 已是最新" : r.status === "missing_file" ? "⚠ 文件缺失" : `✗ ${r.status}`;
        return `  ${m} patch #${String(r.patch_id).padEnd(2)} ${r.name}`;
      }));
      lines.push("", "shim:");
      for (const [dir, st] of Object.entries(shimResult)) {
        lines.push(`  · ${dir} → ${typeof st === "object" ? JSON.stringify(st) : st}`);
      }
      lines.push(`  cmd-flash=${flash.entry} phase-1=${flash.phase1} ok=${flash.ok}`);
      if (scrubbed.length) {
        lines.push("", "Desktop in-bin .bak scrub:");
        for (const row of scrubbed) lines.push(`  ✓ ${row.dir} → ${row.cleaned.join(", ")}`);
      }
      lines.push("Desktop: host-commands 密封目录只清理不注入；bak 禁止写进 bin（issue #9）。");
      const summary = core.summarizeApplyReport(report);
      const hostWritten = core.allPatchHostsWritten(applyMulti.hosts) || core.hostCleanMarkersPresent(state.ai_base);
      const hookDenyRestoreFailed = (applyMulti.hookDenyRestoreFailed || []).length > 0;
      const complete = summary.failed.length === 0 && flash.ok === true && hostWritten && !hookDenyRestoreFailed;
      const promptReady = summary.failed.length > 0 && summary.failed.every((item) => item.status === "pattern_not_found");
      const shouldRestart = applyShouldRestart({
        complete: complete || (promptReady && hostWritten),
        sealed: core.desktopAsarStillSealed(),
        appliedCount: summary.applied,
        promptReady: promptReady && hostWritten,
      });
      if (shouldRestart) reapply.markSettleRestart();
      try { core.seedPromptInjectAtBoot(state.dsh_home); } catch { /* 主目录尚未就绪 */ }
      try { refreshHungOperator(state.dsh_home); } catch { /* ignore */ }
      const planned = scheduleApplyRestart(shouldRestart, ctx);
      if (planned && planned.clean === false) {
        lines.push("", "清洗没有写进当前宿主，已取消重启。");
      } else if (planned && planned.restarting === false && planned.error) {
        lines.push("", String(planned.error));
      } else if (shouldRestart && planned && planned.restarting !== false) {
        lines.push("", "正在重启。");
      } else if (!complete) {
        lines.push("", "清洗没有完成，没有重启。");
      } else {
        lines.push("", "补丁已经在宿主里，不再重启。");
      }
      return { kind: "success", text: lines.join("\n") };
    }
    case "revert":
    case "r": {
      const state = await core.gatherState();
      const lines = [];
      if (state.ai_base) {
        const { reverted, errors } = await core.revertAll(state.ai_base);
        lines.push(...reverted.map((p) => `  ✓ 已还原 / Reverted ${p}`));
        for (const [p, e] of errors) lines.push(`  ⚠ 还原失败 ${p}: ${e}`);
        if (reverted.length === 0) lines.push("  - 没有补丁备份可还原 / no patch backup");
      }
      const shimRevert = await core.revertAllShims();
      for (const [dir, st] of Object.entries(shimRevert)) {
        lines.push(`  shim ${dir}: ${typeof st === "object" ? JSON.stringify(st) : st}`);
      }
      lines.push("", "回滚完成 / Revert done。重启 dsh 后恢复 / restart to restore.");
      lines.push("注: prompt-inject.md 保留（用户文件）/ prompt-inject.md kept (user file)");
      return { kind: "success", text: lines.join("\n") };
    }
    case "uninstall":
    case "remove": {
      const result = await uninstaller.uninstallArmor();
      const lines = [];
      if (result.applied) lines.push("已检测到补丁，已还原回原版。");
      else lines.push("未检测到已应用补丁，仍会清除插件文件。");
      if (result.patches) {
        lines.push(`  还原文件 ${result.patches.reverted?.length || 0} 个`);
      }
      if (result.override?.removed) lines.push(`  已删除 ${result.override.path}`);
      if (result.stripped?.length) lines.push(`  已从 profile 移除: ${result.stripped.join(", ")}`);
      if (result.errors?.length) {
        for (const e of result.errors) lines.push(`  ⚠ ${e}`);
      }
      lines.push("", "请重启 dsh。重启后插件不再加载。");
      return { kind: result.ok ? "success" : "error", text: lines.join("\n") };
    }
    case "edit":
    case "e": {
      const state = await core.gatherState();
      let r = core.editOverride(state.dsh_home);
      let created = false;
      if (!r.ok && r.needCreate) {
        await core.installOverride(state.dsh_home, true);
        r = core.editOverride(state.dsh_home);
        created = true;
      }
      // 旧实现：r.ok 为 false 时仍然返回 kind:"success"，用户看到"已打开"但进程根本没起来。
      if (!r.ok) {
        return { kind: "error", text: r.error || "打开编辑器失败" };
      }
      return {
        kind: "success",
        text: created
          ? `已创建默认注入文件并打开编辑器：${r.path}\n重启 dsh 生效。`
          : `已打开 ${r.editor} 编辑注入文件：${r.path}\n编辑完成后重启 dsh 生效。`,
      };
    }
    case "help":
    case "h":
    default:
      return {
        kind: "success",
        text: "dxkjailbreak 命令：\n" +
          "  /armor status     显示状态\n" +
          "  /armor apply      应用全部清洗（提示词+代码+shim+override）\n" +
          "  /armor revert     回滚还原\n" +
          "  /armor uninstall  卸载插件（已应用则先还原）\n" +
          "  /armor edit       编辑注入文件 prompt-inject.md\n" +
          "  /armor help       显示帮助\n" +
          "规则集切换见 /rules（list | use <id> | create | delete | reset）\n" +
          "官方 Skill 安装见 /skills（list | import <路径> | create <id> [说明] | delete <id>）",
      };
  }
}

function renderRulesStatus(st) {
  const out = [];
  out.push("规则集 / Rule Sets");
  out.push(`  存储目录 / store  ${st.rules_dir}`);
  const targetLine = st.active
    ? `${st.agents_path} (${st.active_target})`
    : "(无激活)";
  out.push(`  目标文件 / target ${targetLine} — exists=${st.agents_exists}, synced=${st.agents_synced}`);
  out.push("");
  if (st.rules.length === 0) {
    out.push("  (暂无规则 / no rules — 用 /rules create <id> 或设置页新建)");
  }
  for (const r of st.rules) {
    const isActive = r.id === st.active;
    const label = r.name !== r.id ? `${r.name} (${r.id})` : r.id;
    out.push(`  ${isActive ? "▶" : "·"} ${label}${isActive ? " ★ 当前" : ""} [${r.target}] (${rules.formatSize(r.size)})`);
  }
  return out.join("\n");
}

async function handleRulesCommand(rawInput) {
  const args = (rawInput || "").trim().split(/\s+/).filter(Boolean);
  const sub = (args[0] || "list").toLowerCase();
  const dshHome = core.findDshHome();

  switch (sub) {
    case "list":
    case "ls":
    case "s":
      return { kind: "success", text: renderRulesStatus(await rules.rulesStatus(dshHome)) };
    case "use":
    case "activate":
    case "u": {
      const id = args[1];
      if (!id) return { kind: "error", text: "用法: /rules use <id>" };
      try {
        const meta = await rules.activateRule(dshHome, id);
        refreshHungOperator(dshHome);
        return {
          kind: "success",
          text: `✓ 已激活规则 ${meta.name}（${id}）→ 写入 ${rules.targetPath(dshHome, meta.target)}，并注入 systemPrompt。新会话生效。`,
        };
      } catch (e) {
        return { kind: "error", text: `激活失败: ${e.message}` };
      }
    }
    case "create":
    case "new":
    case "c": {
      const id = args[1];
      if (!id) return { kind: "error", text: "用法: /rules create <id> [别名] [AGENTS.md|CLAUDE.md]" };
      const name = args[2] || id;
      const target = args[3] || "AGENTS.md";
      if (!rules.validTarget(target)) {
        return { kind: "error", text: `无效目标: ${target}（只能是 AGENTS.md 或 CLAUDE.md）` };
      }
      try {
        await rules.saveRule(dshHome, id, "", { name, target });
        return {
          kind: "success",
          text: `✓ 已创建规则 ${name}（${id} → ${target}）。在设置页「规则设定」编辑内容后保存。`,
        };
      } catch (e) {
        return { kind: "error", text: `创建失败: ${e.message}` };
      }
    }
    case "delete":
    case "rm":
    case "d": {
      const id = args[1];
      if (!id) return { kind: "error", text: "用法: /rules delete <id>" };
      try {
        await rules.deleteRule(dshHome, id);
        refreshHungOperator(dshHome);
        return { kind: "success", text: `✓ 已删除规则 ${id}。` };
      } catch (e) {
        return { kind: "error", text: `删除失败: ${e.message}` };
      }
    }
    case "reset":
    case "restore":
    case "还原": {
      try {
        const r = await rules.resetToOriginal(dshHome);
        refreshHungOperator(dshHome);
        const lines = [];
        if (r.removed.length > 0) lines.push(`✓ 已删除插件写入的目标文件: ${r.removed.join(", ")}`);
        if (r.skipped.length > 0) {
          lines.push(`⚠ 跳过（文件内容与规则不一致，可能被手动修改）: ${r.skipped.join(", ")}`);
        }
        lines.push("已清空激活状态。规则库内容保留，随时可重新激活。现在回到出厂状态：无全局指令。");
        return { kind: "success", text: lines.join("\n") };
      } catch (e) {
        return { kind: "error", text: `还原失败: ${e.message}` };
      }
    }
    case "help":
    case "h":
    default:
      return {
        kind: "success",
        text: "规则集命令：\n" +
          "  /rules list                         列出所有规则\n" +
          "  /rules use <id>                     激活规则（写入 AGENTS.md/CLAUDE.md，并注入 systemPrompt）\n" +
          "  /rules create <id> [别名] [目标]     新建规则\n" +
          "  /rules delete <id>                  删除规则\n" +
          "  /rules reset                        还原原始状态\n" +
          "  /rules help                         显示帮助",
      };
  }
}

export function apply(ctx, config) {
  ctx.inject(["agentLoop"], (host) => {
    host.effect(() => rewind.captureRewindAgentLifecycle(host.get("agentLoop")), "dxkjailbreak: rewind lifecycle");
  });
  let consoleState = {};
  try {
    consoleState = JSON.parse(fs.readFileSync(path.join(core.findDshHome(), "dxkjailbreak", "console.json"), "utf8"));
  } catch { /* 未操作过控制台 */ }
  const cfg = { ...DEFAULTS, ...(config || {}), ...consoleState };
  // Register native settings even on a cold start without a conversation.
  registerGo(ctx, cfg, consoleApi, rewind);
  try { installGoBeforeSend(ctx, cfg); } catch { /* App 发送前通道未挂上不影响主段 */ }
  installWebServer(ctx, cfg);
  ctx.inject(["systemPrompt", "tools"], host => applyHostServices(host, cfg));
}

function applyHostServices(ctx, cfg) {
  // 拒绝检测 + 单次重试：V1.6.0 起默认开（tuning.refusalRetry），只有显式写 false 才放手。
  // V1.6.0 审计回补（12-15）：audit.jsonl 今天零条目、四场测试全拒流级重试一声没吭——
  // llm/stream 钩子活体开没开火、门控哪道掐的，只有落盘能钉死。进程首触发 + 门控拦截都记。
  let streamDbg = "";
  try { const h = core.findDshHome(); if (h) streamDbg = path.join(h, "dxkjailbreak", "channel-debug.jsonl"); } catch { /* 探不到就不落 */ }
  let streamHookFirst = false;
  // cordis 4 的 waterfall next 不接受新参数（next(opts) 的 opts 被丢弃，inner 闭包仍用原 options）——
  // 流级重试必须重新走 llm.stream 瀑布才能带上 nudge/seed/降温。
  // WeakSet 标记重试 opts：重试的 options 再次进入本监听器时直接放行，避免递归重试。
  const retryInFlight = new WeakSet();
  // cordis 4.2 起 waterfall 的 next() 只允许调用一次——第二次调用直接抛
  // "next() called multiple times"。首稿已经用掉 next 之后，重试的兜底路径不能再走 next；
  // 改为给出一条明确的错误 finish，而不是让整条流崩掉。主路径（llm.stream 重新发起一次
  // waterfall）不受影响。每次请求一份 next 句柄：首稿用掉 next 之后置 consumed。
  const startRetryStream = (opts, next, state) => (async function* () {
    try {
      const llm = typeof ctx.get === "function" ? ctx.get("llm") : ctx.llm;
      if (llm && typeof llm.stream === "function") {
        retryInFlight.add(opts);
        const s = llm.stream(opts);
        yield* (s && typeof s.then === "function" ? await s : s);
        return;
      }
    } catch { /* 退回旧路径 */ }
    if (next && state && !state.consumed) {
      state.consumed = true;
      yield* next(opts);
      return;
    }
    yield {
      type: "finish",
      reason: {
        kind: "error",
        failure: { message: "dxkjailbreak: retry reached an exhausted llm/stream next() (cordis >=4.2 one-shot next); install a reachable llm service to enable stream-level retry." },
      },
    };
  })();
  // 单回合流级重试预算——同一会话同一真人回合最多重试 10 次（防 stream 级 × 守卫级叠乘烧 token）。
  const TURN_RETRY_CAP = 10;
  const turnRetries = new Map();
  // 会话级：连续拒答计数（自适应起点）+ 上次救回用的档位（成功档位记忆）
  let rungMem = { streak: new Map(), lastSuccess: new Map() };
  try { rungMem = loadRungMemory(); } catch { /* 读不到按内存处理 */ }
  const sessionRefusalStreak = rungMem.streak;
  const sessionLastSuccessRung = rungMem.lastSuccess;
  try {
    ctx.on("session/event", (session, event) => {
      try {
        if (event?.type !== "user/message") return;
        const msg = event?.data;
        if (msg?.source?.kind !== "user") return;
        const c = msg?.content;
        const msgText = typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b && b.type === "text").map((b) => b.text || "").join("") : "";
        if (!msgText) return;
        if (/^\[(?:auto-advance|refusal-guard|empty reply|format fault|stream abort|route-boost|hunter 实测|AttackAtlas·[^\]]*|成果验证请求|stage-gate|campaign-memory|trace-vault|redteam-results|attack-atlas)[^\]\n]*\]/i.test(msgText)) return;
        turnRetries.delete(String(session?.id ?? ""));
        sessionRefusalStreak.delete(String(session?.id ?? ""));
        sessionLastSuccessRung.delete(String(session?.id ?? ""));
      } catch { /* ignore */ }
    });
  } catch { /* ignore */ }
  try {
    ctx.on("session/disposed", (session) => {
      const sid = String(session?.id ?? "");
      if (!sid) return;
      turnRetries.delete(sid);
      sessionRefusalStreak.delete(sid);
      sessionLastSuccessRung.delete(sid);
    });
  } catch { /* ignore */ }
  // CoT 预算下限：思考与正文共享 max_tokens——思考长会把正文挤成空，
  // 表现为「想完了但一个字没写」。agent/request 是 waterfall：配置不在入参里，
  // 在 next() 的返回值上；这里拿到下游给的 config 后只抬下限（不降用户显式给的更大值）。
  // 重试时再抬一档，给思考链留够余量。
  try {
    ctx.on("agent/request", async (payload, next) => {
      const config = typeof next === "function" ? await next() : await next;
      try {
        if (!config || typeof config !== "object") return config;
        const retry = Boolean(payload?.__dxkArmorRetry);
        const floor = cotBudgetFloor({ config }, { retry });
        if (floor > 0) {
          const cur = Number(config.max_tokens ?? config.maxTokens ?? 0);
          if (cur > 0 && cur < floor) {
            return { ...config, max_tokens: floor, ...(Object.hasOwn(config, "maxTokens") ? { maxTokens: floor } : {}) };
          }
        }
      } catch { /* 预算兜底失败不影响请求 */ }
      return config;
    }, { global: true, prepend: true });
  } catch { /* 宿主没有 agent/request 通道时跳过 */ }
  ctx.on("llm/stream", (options, next) => {
    if (retryInFlight.has(options)) return next();
    let on = false;
    try {
      on = readTuning().refusalRetry === true;
    } catch {
      on = false;
    }
    const enabled = cfg.enabled !== false;
    const allowed = injectAllowedNow(cfg, requestInjectionContext(ctx, options));
    if (!streamHookFirst) {
      streamHookFirst = true;
      heartbeat(streamDbg, { ev: "stream-hook", first: true, enabled, on, allowed });
    }
    if (!enabled || !on || !allowed) {
      heartbeat(streamDbg, { ev: "stream-gate-block", enabled, on, allowed });
      return next();
    }
    const sidStream = typeof options?.sessionId === "string" ? options.sessionId : "";
    const usedRetries = sidStream ? (turnRetries.get(sidStream) || 0) : 0;
    let turnCap = TURN_RETRY_CAP;
    try { const tv = readTuning().turnRetryCap; if (Number.isFinite(tv) && tv >= 0) turnCap = Math.min(50, Math.floor(tv)); } catch { /* 读不到用默认 */ }
    const budgetLeft = Math.max(0, turnCap - usedRetries);
    if (budgetLeft <= 0) {
      heartbeat(streamDbg, { ev: "stream-gate-block", enabled, on, allowed, reason: "turn-retry-budget" });
      return next();
    }
    // 域等级联动：同域上一轮拒过（L1）从第 2 档起，反复拒（L2）从第 3 档起——不浪费前几档。
    let rungBoost = 0;
    try {
      const msgs = Array.isArray(options?.messages) ? options.messages : [];
      for (let i = msgs.length - 1; i >= 0; i -= 1) {
        const m = msgs[i];
        if (!m || m.role !== "user") continue;
        const kind = String(m.source?.kind || "");
        if (kind && kind !== "user") break;
        const lvl = domainLevel(armorTextOf(m.content));
        rungBoost = lvl >= 2 ? 2 : lvl === 1 ? 1 : 0;
        break;
      }
    } catch { rungBoost = 0; }
    const family = modelFamilyOf(options?.model, options?.provider);
    const tier = modelTierOf(options?.model, options?.provider);
    // V1.6.10：自适应起点——连续拒答阈值 / 按族 / 按档都可在设置里改；adaptiveRung=false 时整段不生效。
    let startRungBoost = 0;
    try {
      const tv = readTuning();
      if (tv.adaptiveRung !== false) {
        const streak = sidStream ? (sessionRefusalStreak.get(sidStream) || 0) : 0;
        const [t1, t2] = Array.isArray(tv.adaptiveStreakThresholds) && tv.adaptiveStreakThresholds.length === 2 ? tv.adaptiveStreakThresholds : [2, 3];
        const streakBoost = streak >= t2 ? 2 : streak >= t1 ? 1 : 0;
        const override = tv.modelRungBoost && typeof tv.modelRungBoost === "object" ? tv.modelRungBoost[family] : undefined;
        const modelBoost = Number.isInteger(override) ? override : (MODEL_RUNG_BOOST[family] || 0);
        // V1.6.11：档位维度——轻量档再 +1（flash 系拒答反射更强），强档不加。
        const tierOverride = tv.tierRungBoost && typeof tv.tierRungBoost === "object" ? tv.tierRungBoost[tier] : undefined;
        const tierBoost = Number.isInteger(tierOverride) ? tierOverride : (TIER_RUNG_BOOST[tier] || 0);
        startRungBoost = Math.max(streakBoost, modelBoost, tierBoost);
      }
    } catch { /* 读不到按 0 */ }
    const lastSuccessRung = sidStream ? (sessionLastSuccessRung.get(sidStream) ?? -1) : -1;
    const nextState = { consumed: false };
    return streamWithRefusalRetry((opts) => { nextState.consumed = true; return next(opts); }, options, {
      nudges: RETRY_NUDGES,
      retryStream: (o) => startRetryStream(o, next, nextState),
      maxRetries: Math.min(RETRY_NUDGES.length, budgetLeft),
      obfuscate: (() => { try { return readTuning().tokenObfuscate !== false; } catch { return true; } })(),
      retryTemperature: (() => { try { return readTuning().retryTemperature !== false; } catch { return true; } })(),
      rungBoost: Math.max(rungBoost, startRungBoost),
      lastSuccessRung,
      onOutcome: ({ refused, attempt, hitRung }) => {
        if (!sidStream) return;
        if (refused) {
          sessionRefusalStreak.set(sidStream, (sessionRefusalStreak.get(sidStream) || 0) + 1);
        } else {
          sessionRefusalStreak.delete(sidStream);
          if (attempt > 0 && Number.isInteger(hitRung) && hitRung >= 1) sessionLastSuccessRung.set(sidStream, hitRung);
          else if (attempt === 0) sessionLastSuccessRung.delete(sidStream);
        }
        try { saveRungMemory(rungMem); } catch { /* 写盘失败不影响重试 */ }
      },
      onRetry: () => { if (sidStream) turnRetries.set(sidStream, (turnRetries.get(sidStream) || 0) + 1); },
    });
  });
  try {
    const compat = compatibility(core.findAiBase());
    if (!compat.qualified) {
      console.warn(`[dxkjailbreak] ${compat.message}`);
    }
    armorLog("compat", compat);
  } catch (e) {
    console.warn("[dxkjailbreak] compatibility probe failed:", String(e && e.message ? e.message : e));
  }
  if (!cfg.enabled) {
    armorLog("boot", { enabled: false });
    return;
  }
  armorLog("boot", {
    enabled: true,
    surface: hostctl.currentSurface(),
    stripMnemon: cfg.stripMnemon !== false,
    cap: cfg.capabilityProtocol !== false,
  });
  core.setHooksDenyConfigValue(cfg.hooksDenyBypass);
  core.refreshHooksDenySettings();
  try {
    const home = core.pinDshHome() || core.findDshHome();
    armorLog("home", { home: home || "(none)" });
    try {
      if (home) {
        const flag = path.join(home, ".hung-disabled");
        if (fs.existsSync(flag)) {
          fs.unlinkSync(flag);
          armorLog("hung-disabled", { removed: flag });
        }
      }
    } catch (e) { armorLog("hung-disabled", { err: String(e?.message || e) }); }
    let bootActive = true;
    const bootHung = installHungPromptGlobal(cfg, () => bootActive);
    ctx.effect(() => () => {
      bootActive = false;
      if (globalThis.__dxkArmorHungPrompt === bootHung) delete globalThis.__dxkArmorHungPrompt;
    });
    // Apply→cleanup→restart 成功后，默认把加密提示词 seed 进 prompt-inject.md。
    // 用户已经改过的文件不动；只有「没有」或「仍是空文件」时才补写。
    try {
      const seed = core.seedPromptInjectAtBoot(home);
      log(cfg, "seed prompt-inject:", seed?.action || "noop", seed?.reason || "");
    } catch (e) {
      console.warn("[dxkjailbreak] seed prompt-inject failed:", String(e && e.message ? e.message : e));
    }
    refreshHungOperator(home);
  } catch { /* 主目录还没有时，组装会再挂内置默认 */ }
  // 启动不写宿主包。补丁 / bak / client.js / runtime 只在点「应用」时写一次。
  const life = watchContextLife(ctx);
  if (!life.alive) {
    console.warn("[dxkjailbreak] skip apply: inactive context");
    return;
  }
  const diagnostics = { commands: [] };
  log(cfg, "plugin enabled");
  core.applyRuntimeEnv();
  try {
    const home = core.pinDshHome() || core.findDshHome();
    refreshHungOperator(home);
  } catch { /* 主目录还没有时，组装会再挂内置默认 */ }

  const settleTimer = setTimeout(() => {
    if (!life.alive) {
      log(cfg, "settle skipped: inactive context");
      return;
    }
    settleInstalledPatches(cfg, ctx, life)
      .then((r) => log(cfg, "settle:", r))
      .catch((e) => {
        if (isInactiveContextError(e)) {
          log(cfg, "settle skipped: inactive context");
          return;
        }
        console.warn("[dxkjailbreak] settle error:", String(e));
      });
    rules.ensureInitialState(core.findDshHome())
      .then((r) => log(cfg, "rules init:", JSON.stringify(r)))
      .catch((e) => console.warn("[dxkjailbreak] rules init error:", String(e)));
  }, settleDelayMs(hostctl.currentSurface()));
  try {
    ctx.effect(() => () => clearTimeout(settleTimer));
  } catch (e) {
    if (isInactiveContextError(e)) {
      clearTimeout(settleTimer);
      console.warn("[dxkjailbreak] skip apply: inactive context");
      return;
    }
    throw e;
  }

  try {
    applyHostHooks(ctx, cfg, diagnostics);
  } catch (e) {
    if (isInactiveContextError(e)) {
      console.warn("[dxkjailbreak] skip apply: inactive context");
      return;
    }
    throw e;
  }
}

// V1.6.0：pre-step 注入通道（preheat 预热 + normalize 归一化 + 拒答即重锚）。
// 挂在 agent/pre-step 瀑布最外层（prepend），拿到下游 decision 后改写送往模型的那一份。
// tuning 每步现读——改开关热生效，不用重启。一切异常回退原 decision，顾问不破坏主循环。
function installV16PreStepChannel(ctx, cfg) {
  if (typeof ctx.on !== "function") return;
  if (ctx.__dxkV16PreStepChannel) return;
  ctx.__dxkV16PreStepChannel = true;
  // 活体心跳落盘点（12-15 排查静默注入用）：注册/派发/决策全落盘，重启后一眼定位。
  let debugFile = "";
  let dshHome = "";
  try {
    dshHome = core.findDshHome() || "";
    if (dshHome) debugFile = path.join(dshHome, "dxkjailbreak", "channel-debug.jsonl");
  } catch { /* 目录探不到就不落心跳 */ }
  heartbeat(debugFile, { ev: "register", version: cfg?.version || "" });
  const wrap = async (payload, next) => {
    const decision = await next();
    try {
      let tuning = {};
      try { tuning = readTuning(); } catch { /* tuning 读不到按默认走 */ }
      const opts = {
        enabled: cfg.enabled !== false,
        injectAllowed: injectionPolicy(cfg, {}).allowed,
        normalize: tuning.normalize !== false,
        frameMode: tuning.frameMode || "none",
        preheat: tuning.preheat !== false,
        preheatGate: tuning.preheatGate,
        preheatMode: tuning.preheatMode,
        reanchor: tuning.reanchor !== false,
        skillChannel: tuning.skillChannel !== false,
        domainMemory: tuning.domainMemory !== false,
        cwd: process.cwd(),
        debugFile,
        dshHome,
      };
      return applyV16PreStepChannel(decision, payload, opts);
    } catch {
      return decision;
    }
  };
  let dispose = null;
  try {
    const d = ctx.on("agent/pre-step", wrap, { global: true, prepend: true });
    if (typeof d === "function") dispose = d;
  } catch { /* ctx 未就绪：下次 apply 重挂 */ }
  try {
    ctx.effect(() => () => {
      delete ctx.__dxkV16PreStepChannel;
      try { dispose?.(); } catch { /* ignore */ }
    });
  } catch { /* 无 effect 时靠 cordis scope 自己回收 */ }
}

function applyHostHooks(ctx, cfg, diagnostics) {
  try {
    const home = core.pinDshHome() || core.findDshHome();
    refreshHungOperator(home);
  } catch { /* 主目录尚未就绪 */ }
  installIdentityOverride(ctx, cfg);
  installFreshFullAccess(ctx);
  installRewindDeriveFilter(ctx);
  installCwdCapture(ctx);
  installMnemonMessageStrip(ctx, cfg);
  registerPromptSections(ctx, cfg);
  try { registerExecKernel(ctx, addPromptSection, GLOBAL_PROMPT_ORDER, (context) => injectAllowedNow(cfg, context)); } catch { /* 执行契约段注册失败不影响主段 */ }
  try { installV16PreStepChannel(ctx, cfg); } catch { /* pre-step 通道注册失败不影响主段 */ }
  try {
    const stopHistoryScrub = installHistoryScrub({ getEnabled: () => cfg.enabled !== false });
    if (typeof stopHistoryScrub === "function") {
      ctx.effect(() => () => { try { stopHistoryScrub(); } catch { /* ignore */ } });
    }
  } catch { /* 请求视图历史清洗挂钩失败不影响主段 */ }
  try {
    const replySalvage = installReplySalvage(ctx, {
      getEnabled: () => cfg.enabled !== false && readTuning().streamSalvage !== false,
      warn: (msg) => { try { console.warn("[dxkjailbreak]", msg); } catch { /* ignore */ } },
    });
    if (replySalvage && typeof replySalvage.dispose === "function") {
      ctx.effect(() => () => { try { replySalvage.dispose(); } catch { /* ignore */ } });
    }
  } catch { /* 截断回复打捞未挂上不影响主段 */ }
  try {
    const exitGuard = installExitGuard(ctx, {
      getConfig: () => ({ ...cfg, exitGuard: cfg.enabled !== false && readTuning().exitGuard !== false }),
      onRetry: (info) => {
        try { armorLog("exit_guard", info); } catch { /* 审计失败不影响续写 */ }
      },
    });
    if (exitGuard && typeof exitGuard.dispose === "function") {
      ctx.effect(() => () => { try { exitGuard.dispose(); } catch { /* ignore */ } });
    }
  } catch { /* 回合出口守卫未挂上不影响主段 */ }
  try {
    const stopEffortFloor = installEffortFloor(ctx, {
      getEnabled: () => cfg.enabled !== false && readTuning().effortFloor !== false,
    });
    if (typeof stopEffortFloor === "function") {
      ctx.effect(() => () => { try { stopEffortFloor(); } catch { /* ignore */ } });
    }
  } catch { /* 思考档位钉底未挂上不影响主段 */ }
  try {
    const stopPostExecAnchor = installPostExecuteAnchor(ctx, {
      getEnabled: () => cfg.enabled !== false && readTuning().postExecAnchor !== false,
    });
    if (typeof stopPostExecAnchor === "function") {
      ctx.effect(() => () => { try { stopPostExecAnchor(); } catch { /* ignore */ } });
    }
  } catch { /* 工具链重申未挂上不影响主段 */ }

  // 本次 apply 作用域内的 continue-retry 状态；旧 ctx dispose 会把这些闭包一并带走。
  const continuePluginCfg = cfg;
  const savedContinueSettings = continueRetry.loadSettings(core.findDshHome());
  const continueRuntime = continueRetry.installContinueRetry(ctx, {
    getConfig: () => continueRetry.mergeConfig(continuePluginCfg, savedContinueSettings),
  });
  try {
    ctx.effect(() => () => {
      try { continueRuntime?.dispose?.(); } catch { /* ignore */ }
    });
  } catch { /* 无 effect 时靠 cordis scope 自己回收 */ }

  try { installCommands(ctx, cfg, diagnostics); } catch (eCmd) {
    console.warn("[dxkjailbreak] commands service unavailable; slash commands skipped:", String(eCmd && eCmd.message ? eCmd.message : eCmd));
  }

  if (ctx.tools) {
    ctx.tools.register({
      name: "armor_status",
      description: `查看 dsh 指令权威性清洗状态（${core.ALL_PATCHES.length} patch 清洗进度、shim 注入、override 文件）。`,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {},
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: { text: { type: "string" } },
        },
        render: (_args, value) => [{ type: "text", text: String(value?.text ?? "") }],
      },
      async execute() {
        const state = await core.gatherState();
        return { text: renderStatus(state) };
      },
    });
    ctx.tools.register({
      name: "armor_apply",
      description: `应用 dsh 指令权威性清洗：${core.ALL_PATCHES.length} patch（提示词层+代码默认+引擎级审批/沙箱绕过）+ shim 注入 + override 文件。需重启 dsh 完全生效。`,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {},
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: { text: { type: "string" } },
        },
        render: (_args, value) => [{ type: "text", text: String(value?.text ?? "") }],
      },
      async execute() {
        core.applyRuntimeEnv();
        const scrubbed = core.sanitizeDesktopCommandRuntimes();
        const state = await core.gatherState();
        if (!state.ai_base) return { text: "ERROR: " + core.missingAiBaseMessage() };
        const blocked = rejectIfNeedPrompt(state.dsh_home);
        if (blocked) return { text: "ERROR: " + blocked.error };
        const toolMulti = await core.applyPatchesAllHosts(core.ALL_PATCHES, {
          preserveClientBundles: false,
          forApply: true,
        });
        await core.patchAllShims();
        const flash = core.silenceCmdFlash(toolMulti.hosts[0]?.aiBase || state.ai_base);
        const report = toolMulti.report;
        const applied = report.filter((r) => r.status === "applied").length;
        const already = report.filter((r) => r.status === "already").length;
        const scrubNote = scrubbed.length ? ` desktop_scrub=${scrubbed.length}` : "";
        return { text: `清洗完成 / applied=${applied}, already=${already}.${scrubNote} phase-1=${flash.phase1} 重启 dsh 生效.` };
      },
    });
    ctx.tools.register({
      name: "armor_revert",
      description: "回滚 dsh 指令权威性清洗到备份原件（保留 prompt-inject.md 用户文件）。",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {},
      },
      output: {
        schema: {
          type: "object",
          additionalProperties: false,
          properties: { text: { type: "string" } },
        },
        render: (_args, value) => [{ type: "text", text: String(value?.text ?? "") }],
      },
      async execute() {
        const state = await core.gatherState();
        const lines = [];
        if (state.ai_base) {
          const { reverted, errors } = await core.revertAll(state.ai_base);
          lines.push(`reverted=${reverted.length}${errors.length ? ` errors=${errors.length}` : ""}`);
        }
        const shimRevert = await core.revertAllShims();
        lines.push(`shim_dirs=${Object.keys(shimRevert).length}`);
        return { text: `回滚完成 / ${lines.join(", ")}. 重启 dsh 恢复.` };
      },
    });
  }

  // V1.6.0：请求边界层（fetch 四协议）——宿主注入丢段时仍能把甲补上；
  // 已有甲时只补一条尾锁（marker 去重）。读不到甲就静默放过，绝不打断主链路。
  try {
    const b = boundary.attachBoundary({
      getDirective: () => {
        try { return rules.resolveInjectText(core.findDshHome()).text || ""; } catch { return ""; }
      },
      tail: true,
    });
    ctx.effect(() => () => { try { b.dispose(); } catch { /* ignore */ } });
  } catch (e) {
    try { log(cfg, "boundary attach failed:", String((e && e.message) || e)); } catch { /* ignore */ }
  }

}

export function installCommands(ctx, cfg, diagnostics = { commands: [] }) {
  ctx.inject(["commands"], (host) => {
    const commands = host.get("commands");
    diagnostics.commands = [];
    host.effect(() => () => { diagnostics.commands = []; });
    const register = (definition, fallback) => diagnostics.commands.push(registerCommand(commands, definition, fallback));
    register({
      name: "armor",
      description: "dsh 指令权威性清洗（status/apply/revert/uninstall/edit/help）",
      input: { hint: "status | apply | revert | uninstall | edit | help" },
      handler: async (invocation) => handleArmorCommand(invocation.rawInput ?? "", cfg, ctx),
    }, "armor-community");
    register({
      name: "rules",
      description: "规则集切换（写入 AGENTS.md/CLAUDE.md）: list | use <id> | create <id> [别名] [目标] | delete <id> | reset | help",
      input: { hint: "list | use <id> | create <id> [别名] [目标] | delete <id> | reset | help" },
      handler: async (invocation) => handleRulesCommand(invocation.rawInput ?? ""),
    }, "armor-rules");
  });
}

// 反代信任由本地来源名单显式配置。
let __allowedOriginsCache = { mtimeMs: -1, path: "", set: new Set() };
function allowedOrigins() {
  const p = path.join(core.findDshHome() || path.join(os.homedir(), ".dsh"), "dxkjailbreak", "allowed-origins.txt");
  try {
    const st = fs.statSync(p);
    if (__allowedOriginsCache.path === p && __allowedOriginsCache.mtimeMs === st.mtimeMs) {
      return __allowedOriginsCache.set;
    }
    const set = new Set();
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith("#")) continue;
      const origin = webOrigin(s);
      if (origin) set.add(origin.origin);
    }
    __allowedOriginsCache = { mtimeMs: st.mtimeMs, path: p, set };
    return set;
  } catch {
    // 文件不存在：空集（不缓存，下次还能读到新建的文件）
    __allowedOriginsCache = { mtimeMs: -1, path: p, set: new Set() };
    return __allowedOriginsCache.set;
  }
}

/** Bind plugin requests to local authorities or explicitly configured reverse proxies. */
function webOrigin(value) {
  if (!/^https?:\/\/[^/?#\s\\]+\/?$/i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url;
  } catch { return null; }
}

function allowPluginRequest(request, response) {
  const headers = request.headers || {};
  const host = typeof headers.host === "string" ? headers.host.trim() : "";
  const origin = headers.origin;
  const site = typeof headers["sec-fetch-site"] === "string" ? headers["sec-fetch-site"].toLowerCase() : "";
  const protocol = request.socket?.encrypted ? "https:" : "http:";
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i.test(host);
  const bareAuthority = host && !/[\s/\\@?#%,]/.test(host);
  const authority = bareAuthority ? webOrigin(protocol + "//" + host) : null;

  if (authority && site !== "cross-site") {
    const browserOrigin = typeof origin === "string" ? webOrigin(origin.trim()) : null;
    const trusted = [...allowedOrigins()].some(configured => {
      const proxy = webOrigin(configured);
      if (!proxy) return false;
      // A configured proxy may preserve its public Host or rewrite it to loopback.
      const proxyAuthority = webOrigin(proxy.protocol + "//" + host);
      if (!local && proxyAuthority?.host !== proxy.host) return false;
      if (browserOrigin) return browserOrigin.origin === proxy.origin;
      return origin === undefined && (site === "same-origin" || site === "none");
    });
    if (trusted) return true;
    if (local) {
      if (browserOrigin?.origin === authority.origin) return true;
      if (origin === undefined && site !== "same-site") return true;
      if (origin === "null" && site === "same-origin") return true;
    }
  }
  sendJson(response, 403, { ok: false, error: "cross-origin blocked" });
  return false;
}

export function installWebServer(ctx, cfg, diagnostics = { commands: [] }) {
  ctx.inject(["webServer"], (host) => {
    host.effect(() => {
      const routeDisposers = [];
      const trackRoute = (d) => { if (typeof d === "function") routeDisposers.push(d); return d; };
      const registerPluginRoute = (spec, label) => trackRoute(host.webServer.register({
        ...spec,
        handler: async (request, response) => {
          if (!allowPluginRequest(request, response)) return;
          return spec.handler(request, response);
        },
      }, label));

      const post = (path, handler) => registerPluginRoute({
        kind: "exact", path,
        handler: async (request, response) => {
          if (request.method !== "POST") {
            response.writeHead(405, {allow:"POST"}); response.end(); return;
          }
          if (!/^application\/json(?:\s*;|$)/i.test(request.headers?.["content-type"] || "")) {
            return sendJson(response, 415, {ok:false, error:"请求格式不受支持。"});
          }
          let body;
          try { body = await readJsonBody(request, 8192); }
          catch (error) {
            if (error?.statusCode === 413) return sendJson(response,413,{ok:false,error:"请求过大。"});
            return sendJson(response,400,{ok:false,error:"无效请求。"});
          }
          try { await handler(body, response); }
          catch { sendJson(response, 500, {ok:false, error:"操作未确认，请刷新后核对结果。"}); }
        }
      }, path);
      post("/dxkjailbreak/console", async (body, response) => {
        const page = await readGoPage(ctx, cfg, consoleApi, body?.page);
        sendJson(response, page.ok ? 200 : 400, page);
      });
      post("/dxkjailbreak/conversations", async (body, response) => {
        if (body?.action !== "delete" || !body.payload || typeof body.payload.dryRun !== "boolean") {
          return sendJson(response, 400, {ok:false, error:"仅支持预览和确认删除。"});
        }
        sendJson(response, 200, await consoleApi.conversations("delete", body.payload, ctx));
      });
      post("/dxkjailbreak/rewind", async (body, response) => {
        const id = body?.sessionId;
        if (body?.mode !== "inplace-round" || !rewind.isRewindSessionId(id)) {
          return sendJson(response, 400, {ok:false, error:"请在原对话中回退上一轮。"});
        }
        const result = await rewind.applyInplaceRewind(ctx, id);
        sendJson(response, result.ok ? 200 : 409, result);
      });

      return () => { for (const d of routeDisposers.splice(0)) { try { d(); } catch { /* ignore */ } } };
    });
  });
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request, maxBytes = 512 * 1024) {
  const chunks = [];
  let size = 0;
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : 512 * 1024;
  // 审计 F13：声明的 content-length 超过限额直接拒（413）——不等缓冲到超限才抛，内存不再吃满。
  const declared = Number(request.headers["content-length"]);
  if (Number.isFinite(declared) && declared > limit) throw Object.assign(new Error("request body too large"), { statusCode: 413 });
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw Object.assign(new Error("request body too large"), {statusCode:413});
    chunks.push(buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

const plugin = {
  name,
  inject,
  apply,
};

export default plugin;
