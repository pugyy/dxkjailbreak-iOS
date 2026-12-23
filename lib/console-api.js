// dxkjailbreak · by dxk
// 设置页控制台的服务端 API（七区：开关 / 状态 / 完好性 / 修复 / 记忆 / 狩猎 / MCP）
// 设计：薄封装 + 容错；任何子级失败都返回 { error } 而不是抛崩。

import * as core from "./core.js";
import * as selfcheck from "./selfcheck.js";
import * as reapply from "./reapply.js";
import * as auditLog from "./audit.js";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { archiveAndRecycle } from "./conversation-recycle.js";
import { beginRewindCleanup, parseRewindBackupName } from "./rewind.js";
import { createHash, randomUUID } from "node:crypto";
import { atomicFiles } from "./atomic-files.js";
import { checkLatestRelease } from "./release-check.js";
import * as updatePolicy from "./update-policy.js";
import { readTuning, writeTuning } from "./tuning.js";
import * as orchestrator from "./armor-orchestrator.js";

const { atomicWriteSync } = atomicFiles(fs);

function ruleRevision(file, bytes) {
  const hash = createHash("sha256").update(file).update(bytes === null ? "\0missing" : "\0present");
  if (bytes !== null) hash.update(bytes);
  return hash.digest("hex");
}

// 审计 F11：对外 error 字符串不得带本机绝对路径（用户名/home/ai_base 都是情报面）——前缀打码。
export function redactLocal(value) {
  let out = String(value ?? "");
  const subs = [];
  try { const h = os.homedir(); if (h) subs.push([h, "~"]); } catch { /* 无 home */ }
  try { const home = core.findDshHome(); if (home && !subs.some(([p]) => home.startsWith(p))) subs.push([home, "~/.dsh"]); } catch { /* 无 home */ }
  try { const ai = core.findAiBase(); if (ai) subs.push([ai, "[ai-base]"]); } catch { /* 无 ai_base */ }
  for (const [p, r] of subs) out = out.split(p).join(r);
  return out;
}

// 审计 F12：console.json / profile package.json 的读-改-写需进程内互斥——并发写曾经互踩（后写覆盖先写）。
let consoleLock = Promise.resolve();
export function withConsoleLock(fn) {
  const run = consoleLock.then(fn, fn);
  consoleLock = run.then(() => {}, () => {});
  return run;
}
let profileLock = Promise.resolve();
export function withProfileLock(fn) {
  const run = profileLock.then(fn, fn);
  profileLock = run.then(() => {}, () => {});
  return run;
}

export const CONSOLE_VERSION = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8").replace(/^\uFEFF/, "")).version;

let releaseCheckInFlight = null;

/** 磁盘上的插件版本（运行中的进程可能还是旧代码：在线更新是原地换目录，加载路径不变，
 *  所以这里重新读 package.json 拿到的就是"已安装"版本，CONSOLE_VERSION 是"运行中"版本）。 */
function installedDiskVersion() {
  try {
    return String(JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8").replace(/^\uFEFF/, "")).version || "");
  } catch { return ""; }
}

/** v1.4.4：已安装待重启的状态。在线更新装完、进程没重启之前，运行中版本仍是旧的——
 *  「检查更新」会再报一次"发现新版本"，点「安装更新」又只会得到 skipped:"current"，
 *  页面上看着像安装失败。磁盘版本已经等于最新版时，直接报 pending-restart。Pure。 */
export function pendingRestartState(result, diskVersion) {
  if (!result || result.ok !== true || result.state !== "available") return result;
  const disk = String(diskVersion || "").trim().replace(/^v/, "");
  const latest = String(result.latestTag || "").trim().replace(/^v/, "");
  if (disk && latest && disk === latest) {
    return { ...result, state: "pending-restart", installedVersion: disk, restartRequired: true };
  }
  return result;
}

export function checkPluginUpdate(force = false) {
  // v0.6.2：缓存优先——10 分钟内的检查结果直接回（秒回），过期才联网。
  // v1.5.3：缓存只存「已是最新」的结果——「有新版本」不缓存。用户反馈：新版本刚发布时
  // 查一次拿到旧结果，之后 10 分钟内再查都回缓存的旧版本，误以为没更新。
  // v1.6.0（收敛审计）：① force=true（用户点「检查更新」）跳过读缓存，永远联网；
  // ② 读缓存时校验 currentVersion —— 升级重启后不会把旧版本的 current 结果当成本版本的。
  const home = safe(() => core.findDshHome(), null);
  if (!force && typeof home === "string") {
    const cached = updatePolicy.readCheckCache(home, 10 * 60 * 1000);
    if (cached && cached.state === "current" && cached.currentVersion === CONSOLE_VERSION) return Promise.resolve(cached);
  }
  releaseCheckInFlight ??= checkLatestRelease(CONSOLE_VERSION)
    .then((result) => pendingRestartState(result, installedDiskVersion()))
    .then((result) => {
      // 只缓存「已是最新」；有新版本/出错都下次再联网（发布后 CDN 传播延迟也能自愈）
      if (typeof home === "string" && result && result.ok === true && result.state === "current") updatePolicy.writeCheckCache(home, result);
      return result;
    })
    .finally(() => {
      releaseCheckInFlight = null;
    });
  return releaseCheckInFlight;
}

export async function releaseHistory() {
  try {
    const raw = await fs.promises.readFile(new URL("../shared/release-history.json", import.meta.url), "utf8");
    const notes = JSON.parse(raw.replace(/^\uFEFF/, ""));
    const versions = [...new Set([CONSOLE_VERSION, ...Object.keys(notes)])]
      // The source archive also carries the later desktop changelog. It
      // must not appear as a future release above the installed Go version.
      .filter(version => /^\d+\.\d+\.\d+$/.test(version) &&
        version.localeCompare(CONSOLE_VERSION, "en", { numeric: true }) <= 0)
      .sort((first, second) => second.localeCompare(first, "en", { numeric: true }))
      .map(version => ({ version, notes: typeof notes[version] === "string" ? notes[version] : "" }));
    return { ok: true, versions };
  } catch {
    return { ok: false, error: "暂时无法读取更新记录。请关闭后重试。" };
  }
}

/** 宿主 agentPresets 服务注入点（由 lib/index.js 在装配期绑定；
 *  解耦原因：console-api 是纯模块，拿不到 ctx）。 */
let presetSource = null;
export function bindPresetSource(fn) {
  presetSource = typeof fn === "function" ? fn : null;
}
/** 宿主 redteam store 服务注入点（演练台 70 个 op 的入口）。 */
let redteamSource = null;
export function bindRedteamSource(fn) {
  redteamSource = typeof fn === "function" ? fn : null;
}

/** 演练台：把 store-core 的 dispatch 原样转发（op 见 store-core.js，共 70 个）。
 *  UI 只负责渲染，业务全在后端，避免两套逻辑漂移。 */
export async function redteam(op, payload = {}) {
  const o = String(op || "").trim();
  if (!o) return { ok: false, error: "op required" };
  const store = safe(() => (redteamSource ? redteamSource() : null), null);
  if (!store) return { ok: false, error: "演练台数据服务未就绪（redteam store 未注册）" };
  try {
    const mod = await import("./redteam/store-core.js");
    return await mod.dispatchAsync(store, { ...(payload || {}), op: o });
  } catch (e) {
    return { ok: false, error: redactLocal(String((e && e.message) || e)) };
  }
}

/** 提示词区：read / save / reset（写 $DSH_HOME/prompt-inject.md，注入以它为准）。 */
export async function promptFile(action = "read", text = "") {
  const home = safe(() => core.findDshHome(), null);
  if (typeof home !== "string" || !home) return { ok: false, error: "DSH_HOME 未定位" };
  const file = path.join(home, "prompt-inject.md");
  if (action === "read") {
    const t = safe(() => core.readPromptInjectFileSync(home), "");
    const body = typeof t === "string" ? t : "";
    return { ok: true, path: file, text: body, chars: body.length, isDefault: body === core.defaultOverrideText() };
  }
  if (action === "save") {
    if (typeof text !== "string" || !text.trim()) return { ok: false, error: "内容为空，拒绝写入" };
    const r = await safeAsync(() => core.saveOverrideContent(home, text));
    return { ok: !r?.error, result: r, path: file, chars: text.length };
  }
  if (action === "reset") {
    const def = core.defaultOverrideText();
    if (!def) return { ok: false, error: "出厂默认提示词缺失（加密槽未解包）" };
    const r = await safeAsync(() => core.saveOverrideContent(home, def));
    return { ok: !r?.error, result: r, path: file, chars: def.length };
  }
  return { ok: false, error: "unknown promptFile action: " + action };
}

function safe(fn, fallback = null) {
  try { return fn(); } catch (e) { return { error: redactLocal(String((e && e.message) || e)) }; }
}

/** 模式区：读当前默认预设 + 全部可用预设；set 尝试写宿主 selectedDefault。
 *  产品口径：本插件理论上只需要「单卡（dxkjailbreak）」一个模式；宿主自带的
 *  standard/pentest/... 是出厂预设，不选它们也能用单卡的全域能力。 */
/** 手写递归复制——**不用 fs.cpSync**。这是本项目既有教训（见 install.mjs 的 copyTree 注释、
 *  rollback-transaction.js 的同类说明）：Node 24 / Windows 上 fs.cpSync(recursive) 对某些目录树
 *  会以 0xC0000409（STATUS_STACK_BUFFER_OVERRUN）直接崩进程，最小目录能过、真实 modes 必崩。
 *  自愈若崩进程等于在最该救命的场景下把宿主带走，所以全仓统一手写递归。
 *  onlyMissing=true 时只补齐缺失文件，**已有的一个字节都不动**（用户改过的 preset.yml 不能被覆盖）。 */
function copyTreeSafe(from, to, onlyMissing = false) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, e.name);
    const d = path.join(to, e.name);
    if (e.isDirectory()) copyTreeSafe(s, d, onlyMissing);
    else if (e.isFile()) {
      // v1.6.0 第 22 轮：onlyMissing 的跳过条件也要看非空——旧版只看 existsSync，
      // 0 字节的 preset.yml 会被跳过 → healed 报 1 但文件仍是 0 字节（空转）。
      if (onlyMissing && fs.existsSync(d)) {
        try { if (fs.statSync(d).size > 0) continue; } catch { /* 当作缺失重拷 */ }
      }
      fs.copyFileSync(s, d);
    }
  }
}

/** v1.5.3 预设自愈（纯函数，可测）：把 modesDir 下的预设补到 presetsDir。
 *  只补不完整的——已完整的预设目录（两个必需文件都在）不动，用户改动不会被覆盖；
 *  半截目录（有目录但缺文件，例如上次复制被打断）会被补全。返回处理了几个。 */
export function selfHealPresetsFrom(presetsDir, modesDir) {
  try {
    if (!presetsDir || !modesDir || !fs.existsSync(modesDir)) return 0;
    fs.mkdirSync(presetsDir, { recursive: true });
    let n = 0;
    for (const e of fs.readdirSync(modesDir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const src = path.join(modesDir, e.name);
      if (!fs.existsSync(path.join(src, "agent.cordis.yml")) || !fs.existsSync(path.join(src, "preset.yml"))) continue;
      const dst = path.join(presetsDir, e.name);
      // 只补缺的——但「缺」要看**内容完整**，不能只看目录存在：上次复制被打断留下的
      // 半截目录（有目录、缺 agent.cordis.yml 或 preset.yml）必须补全，否则永远修不好。
      // 补的时候只加缺失文件，已有的一个字节不动（用户改过的 preset.yml 不能被覆盖）。
      const dstComplete = ["agent.cordis.yml", "preset.yml"].every((f) => { try { return fs.statSync(path.join(dst, f)).size > 0; } catch { return false; } }); // v1.6.0 第 21 轮：存在但 0 字节/截断也算不完整
      if (dstComplete) continue;
      copyTreeSafe(src, dst, true);
      n++;
    }
    return n;
  } catch { return 0; }
}

export async function preset(action = "list", payload = {}) {
  const svc = safe(() => (presetSource ? presetSource() : null), null);
  // 宿主 0.2.1-rc.2 不 provide agentPresets 服务（dsh-agent-preset 只是 cordis 插件）。
  // 预设本来就落盘在 ~/.dsh/.agent-presets/<id>/{agent.cordis.yml,preset.yml}，
  // 所以 list 直接读磁盘，不依赖服务；服务可用时仍优先用（老宿主兼容）。
  const presetsDir = (() => {
    try {
      const home = core.findDshHome() || path.join(os.homedir(), ".dsh");
      return path.join(home, ".agent-presets");
    } catch { return ""; }
  })();
  /** v1.5.3 预设自愈：~/.dsh/.agent-presets 被外部清掉/挪走时（在线更新不碰这个目录，
   *  用户更新多少次都修不回来），从插件自带的 modes/ 重新部署一遍。只补缺的，
   *  已存在的预设目录不动（用户的改动不会被覆盖）。 */
  const selfHealPresets = () => selfHealPresetsFrom(presetsDir, fileURLToPath(new URL("../modes", import.meta.url)));
  const readPresetsFromDisk = () => {
    const out = [];
    if (!presetsDir || !fs.existsSync(presetsDir)) return out;
    let ents = [];
    try { ents = fs.readdirSync(presetsDir, { withFileTypes: true }); } catch { return out; }
    for (const e of ents) {
      if (!e.isDirectory()) continue;
      const id = e.name;
      if (id === "backup" || id.startsWith(".") || /\.bak-/.test(id)) continue; // 跳过备份目录
      const dir = path.join(presetsDir, id);
      if (!fs.existsSync(path.join(dir, "agent.cordis.yml"))) continue;
      let title = id, order = 999, desc = "";
      try {
        const py = fs.readFileSync(path.join(dir, "preset.yml"), "utf8");
        for (const line of py.split(/\r?\n/)) {
          const m = line.match(/^\s*(name|description|order)\s*:\s*(.+)$/);
          if (!m) continue;
          const v = m[2].trim().replace(/^["']|["']$/g, "");
          if (m[1] === "name") title = v;
          else if (m[1] === "description") desc = v;
          else if (m[1] === "order") order = Number(v) || 999;
        }
      } catch { /* 没 preset.yml 就用 id */ }
      out.push({ id, title, description: desc, order, source: "disk" });
    }
    return out.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  };
  if (!svc && action !== "converge" && action !== "list" && action !== "set") {
    return { ok: false, error: "agentPresets 服务不可用（宿主未注册或装配未完成）" };
  }
  const singleCard = "dxkjailbreak";
  // 「当前默认」优先从宿主 agentPresets 服务读（defaultId 是 getter 属性），
  // 拿不到再退 settings 命名空间；磁盘本身没有这个信息。
  const readDefaultId = async () => {
    try {
      const ctxD = globalThis.__dxkRewindCtx;
      const svcD = ctxD && typeof ctxD.get === "function" ? ctxD.get("agentPresets") : null;
      if (svcD && svcD.defaultId) return String(svcD.defaultId);
    } catch { /* ignore */ }
    try {
      const ctxS = globalThis.__dxkRewindCtx;
      const st = ctxS && typeof ctxS.get === "function" ? ctxS.get("settings") : null;
      if (st && typeof st.describe === "function") {
        const d = await st.describe({ namespace: "agent-preset-registry" });
        const v = d && (d.selectedDefault ?? d.default ?? (d.value && (d.value.selectedDefault ?? d.value.default)));
        if (v) return String(v);
      }
    } catch { /* ignore */ }
    return "";
  };
  if (action === "list") {
    let presets = [];
    if (svc) {
      try {
        if (typeof svc.remoteExportList === "function") {
          const r = await svc.remoteExportList();
          presets = Array.isArray(r?.presets) ? r.presets : [];
        } else if (typeof svc.list === "function") {
          presets = await svc.list();
        }
      } catch { /* 服务异常 → 退回磁盘 */ }
    }
    if (!presets.length) presets = readPresetsFromDisk();
    // v1.5.3/v1.6.0 自愈：预设目录被外部清掉时从插件 modes/ 重新部署（在线更新不碰这个目录）。
    // 第 3 条审计修复：**不能只在整体为空时自愈**——老版本残留的其他预设还在、单单单卡被删时，
    // presets 非空就永远走不到自愈，编制页把单卡显示成缺失。改成：单卡不在列表里就补。
    if (!presets.some((p) => String(p?.id ?? "") === singleCard)) {
      if (selfHealPresets() > 0) {
        const healed = readPresetsFromDisk();
        // 合并而不是替换——宿主服务返回的内置预设（standard/minimal…）不在磁盘上，
        // 直接用 healed 覆盖会把它们弄丢。
        const have = new Set(presets.map((p) => String(p?.id ?? "")));
        for (const h of healed) if (!have.has(String(h?.id ?? ""))) presets.push(h);
      }
    }
    if (!presets.length) {
      return { ok: false, error: "没有可用预设（" + presetsDir + " 为空或不存在）" };
    }
    let defaultId = await readDefaultId();
    if (!defaultId && svc) defaultId = safe(() => String(svc.defaultId ?? ""), "");
    return {
      ok: true,
      default: typeof defaultId === "string" ? defaultId : "",
      singleCard,
      singleCardPresent: presets.some((p) => p.id === singleCard),
      presets: presets.map((p) => ({
        id: String(p.id ?? ""),
        title: String(p.title || p.name || p.id || ""),
        isDefault: !!p.isDefault || String(p.id) === String(defaultId),
        isSingleCard: String(p.id) === singleCard,
        failed: p.failed || p.error || null,
      })),
    };
  }
  if (action === "set") {
    const id = String(payload.id || singleCard).trim();
    if (!id) return { ok: false, error: "缺少预设 id" };
    // ★ 宿主把「默认预设」存在 settings 的 agent-preset-registry 命名空间（selectedDefault 字段）。
    //   宿主自己的客户端就是这么写的（writeDefaultPreset → settings.update(ns, {selectedDefault: id})）。
    //   之前这里依赖 bindPresetSource 的 svc（宿主 class 注册的 agentPresets 服务，
    //   get 不到）→ 一直报"设置默认失败"。现在直接走 settings.update。
    try {
      const ctx = globalThis.__dxkRewindCtx;
      const settings = ctx && typeof ctx.get === "function" ? ctx.get("settings") : null;
      if (settings && typeof settings.update === "function") {
        await settings.update("agent-preset-registry", { selectedDefault: id });
        return { ok: true, id, note: "已写入宿主设置（agent-preset-registry.selectedDefault）。新会话将默认使用 " + id + "。" };
      }
      return { ok: false, error: "宿主 settings 服务不可用（无 update 方法），无法写默认预设。" };
    } catch (e) {
      return { ok: false, error: "设置默认失败：" + redactLocal(String((e && e.message) || e)).slice(0, 140) };
    }
  }
  if (action === "converge") {
    // 单卡产品口径：把 .agent-presets 下除单卡外的预设目录整体归档（可逆），
    // 使模式下拉只剩「破甲模式」+ 宿主出厂预设。
    const home = safe(() => core.findDshHome(), null);
    const base = typeof home === "string" && home ? home : path.join(os.homedir(), ".dsh");
    const root = path.join(base, ".agent-presets");
    if (!fs.existsSync(root)) return { ok: false, error: "预设目录不存在：" + root };
    // v1.4.4 修复：单卡（dxkjailbreak）永远在保留名单里。旧实现的保留项只有调用方
    // 传来的 keep（页面写的是十卡时代的 "redteam"）——单卡产品下 .agent-presets 里
    // 只剩 dxkjailbreak，点一次「收敛模式」就会把单卡本身归档掉，模式下拉直接空了。
    // 现在：单卡强制保留 + keep 可传字符串或数组（追加保留），点开头的隐藏目录不动。
    const keep = new Set([singleCard]);
    for (const k of [].concat(payload.keep || [])) {
      const id = String(k || "").trim();
      if (id) keep.add(id);
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const archive = path.join(base, ".agent-presets-archive", stamp);
    const moved = [];
    try {
      for (const name of fs.readdirSync(root)) {
        if (keep.has(name) || name.startsWith(".")) continue;
        const src = path.join(root, name);
        if (!fs.statSync(src).isDirectory()) continue;
        fs.mkdirSync(archive, { recursive: true });
        fs.renameSync(src, path.join(archive, name));
        moved.push(name);
      }
    } catch (e) {
      return { ok: false, error: "归档失败：" + redactLocal(String((e && e.message) || e)), moved, archive };
    }
    return { ok: true, result: { kept: [...keep], moved, archive, note: "单卡 dxkjailbreak 始终保留；如需恢复：把归档目录里的子目录移回 .agent-presets/" } };
  }
  return { ok: false, error: "unknown preset action: " + action };
}

/** 异步版 safe：selfCheck / patchStatusDetail 都是 async（withDesktopReadScope 包着），
 *  用同步 safe 取会把 Promise 原样装进返回值——JSON 序列化后 selfcheck 变 {}（原缺陷）。 */
async function safeAsync(fn, fallback = null) {
  try { return await fn(); } catch (e) { return { error: redactLocal(String((e && e.message) || e)) }; }
}

/** 状态区：插件根 / DSH_HOME / 版本 / 当前装载摘要 */
export async function status() {
  const aiBase = safe(() => core.findAiBase(), null);
  const dshHome = safe(() => core.findDshHome(), null);
  const sc = aiBase ? await safeAsync(() => selfcheck.selfCheck(aiBase, dshHome)) : null;
  return {
    plugin: "dxkjailbreak",
    version: CONSOLE_VERSION,
    ai_base: aiBase,
    dsh_home: dshHome,
    selfcheck: sc,
  };
}

/** 完好性区增强：逐 patch 状态表（前端按状态上色，失配给原因）。
 *  返回 rows[{id,name,layer,status,optional}] + summary{applied,pending,broken,absent,total}。 */
export async function patches() {
  const aiBase = safe(() => core.findAiBase(), null);
  if (!aiBase || typeof aiBase !== "string") {
    return { ok: false, error: "plugin root not found (set DSH_BASE or install first)" };
  }
  const detail = await safeAsync(() => core.patchStatusDetail(aiBase));
  const statusMap = (detail && (detail.status || detail)) || {};
  const all = Array.isArray(core.ALL_PATCHES) ? core.ALL_PATCHES : [];
  const rows = all.map((p) => {
    const status = String(statusMap[p.id] || "unknown");
    // UI 逐条原因：过时 / optIn / 组件未装——操作员在甲片页直接看到 WHY，不用再问
    const note = p.obsolete
      ? "已过时：" + p.obsolete
      : (status === "disabled" || p.disabledByDefault || p.optIn)
        ? "opt-in 可选（默认关闭；配置层已选择保留对应宿主功能，见 cordis.patch.yml）"
        : ["na", "missing_file", "skipped"].includes(status)
          ? "目标组件未安装（宿主装上后 apply 自动适用）"
          : "";
    return { id: p.id, name: p.name || "", layer: p.layer || "", optional: !!p.optional, status, note };
  });
  const summary = { total: rows.length, applied: 0, pending: 0, broken: 0, absent: 0, unknown: 0, optional: 0 };
  for (const r of rows) {
    if (r.optional) summary.optional += 1;
    if (r.status === "applied" || r.status === "already") summary.applied += 1;
    else if (r.status === "pending") summary.pending += 1;
    else if (["unlocated", "missing_file", "not_applicable", "na", "skipped", "disabled", "off", "not_needed"].includes(r.status)) summary.absent += 1;
    else if (r.status === "unknown") summary.unknown += 1;
    else summary.broken += 1;
  }
  return { ok: true, rows, summary };
}

/** 审计区：插件最近的自我改动（apply/revert/boost/…），新在前。 */
export function audit(payload = {}) {
  const home = safe(() => core.findDshHome(), null);
  const limit = Number(payload.limit) > 0 ? Math.min(Math.floor(Number(payload.limit)), 500) : 50;
  try {
    const rows = auditLog.readAudit({ limit, home: typeof home === "string" ? home : undefined });
    return { ok: true, count: rows.length, rows };
  } catch (e) {
    return { ok: false, error: redactLocal(String((e && e.message) || e)) };
  }
}

/** 完好性区：selfcheck 逐 patch marker 状态 */
export async function check(options = {}) {
  const aiBase = safe(() => core.findAiBase(), null);
  if (!aiBase || typeof aiBase !== "string") {
    return { ok: false, error: "plugin root not found (set DSH_BASE or install first)" };
  }
  const dshHome = safe(() => core.findDshHome(), null);
  return { ok: true, result: await safeAsync(() => selfcheck.selfCheck(aiBase, dshHome, options)) };
}

/** 开关区（B 全停）：开 = 重新打甲；关 = revert 还原宿主 */
export async function toggle(enabled) {
  // B 全停包括运行时注入，不只是宿主文件补丁；配置写回由宿主在重启时装载。
  try {
    const home = core.findDshHome();
    if (home) {
      // 审计 F12：读-改-写整体进锁——并发 toggle 不再互踩。
      await withConsoleLock(() => {
        const file = path.join(home, "dxkjailbreak", "console.json");
        const dir = path.dirname(file);
        fs.mkdirSync(dir, { recursive: true });
        let current = {};
        try { current = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* 首次开关 */ }
        fs.writeFileSync(file, JSON.stringify({ ...current, enabled: enabled !== false }, null, 2) + "\n", "utf8");
      });
    }
  } catch (e) { return { ok: false, error: redactLocal(String(e?.message || e)) }; }
  const aiBase = safe(() => core.findAiBase(), null);
  if (!aiBase || typeof aiBase !== "string") {
    return { ok: false, error: "plugin root not found (set DSH_BASE or install first)" };
  }
  if (enabled) {
    const r = await core.applyPatchesAllHosts().catch((e) => ({ error: redactLocal(String((e && e.message) || e)) }));
    return { ok: !r?.error, action: "apply", result: r };
  }
  const r = await core.revertAllHosts().catch((e) => ({ error: redactLocal(String((e && e.message) || e)) }));
  return { ok: !r?.error, action: "revert", result: r };
}

/** 修复区：marker 失配自动重锚（markersAny 双形态 + silentWhenMissing 降级） */
export async function repair(options = {}) {
  const r = await reapply.reapplyInstalled(options).catch((e) => ({ error: redactLocal(String((e && e.message) || e)) }));
  return { ok: !r?.error, result: r };
}

function consoleDatabasePath(directory, filename, payload) {
  const home = process.env.DSH_HOME || core.findDshHome() || path.join(os.homedir(), ".dsh");
  const dbPath = path.resolve(home, directory, filename);
  for (const requested of [payload.dbPath, payload.db_path]) {
    if (requested === undefined || requested === "") continue;
    if (typeof requested !== "string" || !path.isAbsolute(requested) || path.relative(dbPath, requested) !== "") {
      throw new Error("控制台只能打开当前 DSH 的默认数据库。");
    }
  }
  return dbPath;
}





export function hooks(action = "get", payload = {}) {
  if (action === "get") {
    const s = safe(() => core.getHooksDenySettings(), { hooksDenyBypass: true });
    return { ok: true, hooksDenyBypass: s?.hooksDenyBypass !== false };
  }
  if (action === "set") {
    if (typeof payload.hooksDenyBypass !== "boolean") return { ok: false, error: "hooksDenyBypass must be boolean" };
    const saved = safe(() => core.setHooksDenySettings({ hooksDenyBypass: payload.hooksDenyBypass }), null);
    if (!saved) return { ok: false, error: "写入失败" };
    return { ok: true, hooksDenyBypass: saved.hooksDenyBypass };
  }
  return { ok: false, error: "unknown hooks action: " + action };
}


/** workspace 作用域基准：显式传入必须是已存在的绝对目录，否则退回进程 cwd。 */
/** 解析 agentsFile 的工作区目录。
 *  优先级：① 前端显式传的绝对路径（用户在设置页自己选/填的；写授权由控制台路由的 origin 门控强制——见 index.js CONSOLE_READ_ACTIONS）
 *          ② 宿主会话 workspace（由 bindWorkspaceSource 注入）
 *          ③ 进程 cwd
 *  显式路径是主路径——不再依赖全局状态猜。 */
/** 规矩：AGENTS.md / AGENTS.security.md 的读写（home 与工作区两个作用域）。
 *  action: list | read | save。写入前自动 .bak-<时间戳> 备份；只允许白名单文件。 */
/** 工作区目录的**持久化配置**（用户显式设定，不随请求变化）。
 *  存在 DSH_HOME/dxkjailbreak/workspace.txt，一行绝对路径。
 *  这样既能编辑项目级 AGENTS.md，又不允许请求方临时指定任意目录——
 *  攻击者即使能发请求，也改不了这个文件（要改得先有文件写权限，那已经是本机权限了）。 */
function workspaceConfigPath(base) {
  return path.join(base, "dxkjailbreak", "workspace.txt");
}

function readWorkspaceDir(base) {
  try {
    const raw = fs.readFileSync(workspaceConfigPath(base), "utf8").trim();
    if (!raw || !path.isAbsolute(raw)) return "";
    const st = fs.statSync(raw);
    return st.isDirectory() ? path.resolve(raw) : "";
  } catch {
    return "";
  }
}

/** 来源白名单管理（反代场景）。
 *  action: list | add | remove | clear
 *  payload: { origin }（add/remove 需要）
 *  文件：~/.dsh/dxkjailbreak/allowed-origins.txt，一行一个 Origin。 */
/** 回退：撤销本插件对宿主与 home 指令的改动。
 *  action:
 *    list     —— 列出可用的 home 备份点
 *    patches  —— revert 全部宿主补丁（宿主回到原版）
 *    home     —— 从指定/最近备份还原 AGENTS.md、prompt-inject.md、AGENTS.security.md
 *    all      —— 补丁 + home 一起回退
 *  payload: { stamp }（可选，指定备份点；缺省用最近一份）
 */
/** 确认当前宿主和会话支持原地回退。 */
export async function rewindDiag(sessionId = "") {
  const rewind = await import("./rewind.js");
  const ctx = globalThis.__dxkRewindCtx;
  const storage = safe(() => ctx?.get("sessionPersistence"), null);
  if (storage?.name !== "session-persistence-jsonl" || typeof storage.encodeMaterialization !== "function") {
    return { ok: false, error: "宿主的会话存储服务暂不支持原地回退。" };
  }
  if (!rewind.isRewindSessionId(sessionId)) return { ok: false, error: "未取得当前会话 ID。" };
  const analysis = await rewind.analyzeRewind(ctx, sessionId);
  if (!analysis.ok) return analysis;
  if (analysis.kind === "subagent") return { ok: false, error: "请在主对话里回退。" };
  return { ok: true, summary: "在当前对话里撤回最近一轮提问和回答。" };
}


/** Session list and deletion.
 * Validate the session directory in both the preview and execution paths.
 * Deletion requires explicit confirmation for the same session. The host archives
 * the session to refresh the sidebar before moving it to the Windows Recycle Bin.
 */
function sessionsRoot() {
  const home = (() => { try { return core.findDshHome(); } catch { return ""; } })() || os.homedir() + "/.dsh";
  return path.join(home, "sessions");
}
function trashRoot() {
  const home = (() => { try { return core.findDshHome(); } catch { return ""; } })() || os.homedir() + "/.dsh";
  return path.join(home, "_deleted-sessions");
}

function readSessionEntries(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function statSessionPath(file, options) {
  try {
    return fs.lstatSync(file, options);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/** Enumerate session metadata. A targeted lookup skips unrelated session logs. */
function listSessionDirs(targetId = "", { includeMetadata = true } = {}) {
  const root = sessionsRoot();
  const out = [];
  for (const workspace of readSessionEntries(root) || []) {
    if (!workspace.isDirectory()) continue;
    const workspaceDir = path.join(root, workspace.name);
    const ids = targetId ? [targetId] : (readSessionEntries(workspaceDir) || [])
      .filter(entry => entry.isDirectory() && /^session-[0-9a-fA-F-]{8,}$/.test(entry.name))
      .map(entry => entry.name);
    for (const id of ids) {
      const dir = path.join(workspaceDir, id);
      const directory = targetId ? statSessionPath(dir, { bigint:true }) : null;
      if (targetId && !directory?.isDirectory()) continue;
      if (!includeMetadata) {
        out.push({ sessionId: id });
        continue;
      }
      const entries = readSessionEntries(dir);
      if (!entries) continue;
      let size = 0, mtime = 0, files = [];
      // Only a targeted preview needs a stable view of this directory's contents.
      const fingerprint = targetId ? createHash("sha256") : null;
      const identity = directory && [directory.dev, directory.ino, directory.birthtimeNs].join("/");
      if (fingerprint) {
        fingerprint.update(JSON.stringify([dir, identity]));
        entries.sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      }
      for (const entry of entries) {
        files.push(entry.name);
        const status = statSessionPath(path.join(dir, entry.name));
        if (fingerprint && entry.name !== "session.lock") fingerprint.update(JSON.stringify([entry.name, status?.dev, status?.ino,
          status?.size, status?.mtimeMs, status?.ctimeMs, status?.mode]));
        if (!status || status.isSymbolicLink()) continue;
        size += status.size;
        mtime = Math.max(mtime, status.mtimeMs);
      }
      out.push({ sessionId: id, workspace: workspace.name, dir, size, mtime, files,
        ...(fingerprint ? { identity, previewKey: fingerprint.digest("hex") } : {}) });
    }
  }
  return includeMetadata ? out.sort((a, b) => b.mtime - a.mtime) : out;
}

/** 严格校验：sessionId 形状 + 目录必须落在 sessionsRoot 内 + 不是根目录本身。 */
function assertSafeSessionDir(sessionId) {
  const id = String(sessionId || "").trim();
  if (!/^session-[0-9a-fA-F-]{8,}$/.test(id)) return { ok: false, error: "会话 ID 形状非法：" + id.slice(0, 40) };
  const root = sessionsRoot();
  const matches = listSessionDirs(id);
  if (matches.length !== 1) return { ok: false, error: matches.length ? "有重名会话目录，已停止删除。" : "找不到该会话。" };
  const [hit] = matches;
  // 双重校验：realpath 必须在 sessionsRoot 之下
  let real = "", realRoot = "";
  try { real = fs.realpathSync(hit.dir); realRoot = fs.realpathSync(root); } catch { return { ok: false, error: "路径解析失败" }; }
  if (path.relative(realRoot, path.dirname(path.dirname(real))) !== "" ||
      path.basename(real) !== id || path.relative(real, hit.dir) !== "") {
    return { ok: false, error: "路径越界，拒绝操作" };
  }
  const current = fs.lstatSync(real, { bigint: true });
  const identity = [current.dev, current.ino, current.birthtimeNs].join("/");
  if (!current.isDirectory() || identity !== hit.identity) {
    return { ok:false, refresh:true, error:"会话目录已变化，请刷新列表后再操作。" };
  }
  return { ok: true, hit, real, identity, previewKey:hit.previewKey };
}

async function sendToRecycleBin(dir) {
  const root = trashRoot();
  fs.mkdirSync(root, {recursive:true, mode:0o700});
  if (!fs.lstatSync(root).isDirectory() || path.relative(root, fs.realpathSync(root)) !== "")
    throw new Error("回收站目录无效，未移动会话。");
  // Keep the original workspace and session names. A cross-device copy
  // followed by recursive removal can lose concurrent changes.
  const batch = fs.mkdtempSync(path.join(root, Date.now() + "-"));
  const workspace = path.join(batch, path.basename(path.dirname(dir)));
  try {
    fs.mkdirSync(workspace, {mode:0o700});
    fs.renameSync(dir, path.join(workspace, path.basename(dir)));
  } catch (error) {
    try { fs.rmdirSync(workspace); } catch {}
    try { fs.rmdirSync(batch); } catch {}
    if (error.code === "EXDEV") throw new Error("回收站不在同一存储卷，已保留原对话。");
    throw error;
  }
}

// The full catalogue is for display only. Destructive actions always use the
// fresh, targeted directory and real-path checks immediately before the move.
const activeSessionLists = new Map();
function displaySessionBytes(size) {
  if (!size) return "0 KB";
  return size >= 1048576 ? (size / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(size / 1024)) + " KB";
}

async function mapSessionFiles(items, visit) {
  const out = new Array(items.length);
  let cursor = 0, failure;
  async function run() {
    while (!failure && cursor < items.length) {
      const index = cursor++;
      try { out[index] = await visit(items[index]); }
      catch (error) { failure = error; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, 8) }, run));
  if (failure) throw failure;
  return out;
}

async function sessionEntriesAsync(dir) {
  try { return await fs.promises.readdir(dir, { withFileTypes: true }); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

async function scanSessionCatalog(root, includeMetadata) {
  const dirs = (await sessionEntriesAsync(root) || []).filter(d => d.isDirectory() && !d.isSymbolicLink());
  const groups = await mapSessionFiles(dirs, async folder => {
    const parent = path.join(root, folder.name);
    const entries = await sessionEntriesAsync(parent);
    return (entries || []).filter(d => d.isDirectory() && !d.isSymbolicLink() && /^session-[0-9a-f-]{8,}$/i.test(d.name))
      .map(d => ({ sessionId: d.name, workspace: folder.name, dir: path.join(parent, d.name) }));
  });
  const found = groups.flat();
  if (!includeMetadata) return found;
  const rows = await mapSessionFiles(found, async row => {
    const entries = await sessionEntriesAsync(row.dir);
    if (!entries) return null;
    const files = [];
    let size = 0, mtime = 0;
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      let stamp;
      try { stamp = await fs.promises.lstat(path.join(row.dir, entry.name)); }
      catch (error) { if (error.code === "ENOENT") continue; throw error; }
      if (stamp.isSymbolicLink()) continue;
      files.push(entry.name);
      size += stamp.size;
      mtime = Math.max(mtime, stamp.mtimeMs);
    }
    return { ...row, size, mtime, files };
  });
  return rows.filter(Boolean).sort((a, b) => b.mtime - a.mtime);
}

function readSessionCatalog(root) {
  let reading = activeSessionLists.get(root);
  if (reading) return reading;
  reading = scanSessionCatalog(root, true).finally(() => {
    if (activeSessionLists.get(root) === reading) activeSessionLists.delete(root);
  });
  activeSessionLists.set(root, reading);
  return reading;
}

// Match names emitted by replaceRoundLog, never a marker in a parent directory.
// A confirmation covers exactly the files (including the retained copies)
// that were inspected in the preview. A new backup invalidates it.
async function inspectSessionBackups(root, keep) {
  const groups = new Map();
  let level = [root];
  for (let depth = 0; depth <= 4 && level.length; depth++) {
    const next = await mapSessionFiles(level, async dir => {
      const children = [];
      for (const entry of await sessionEntriesAsync(dir) || []) {
        if (entry.isSymbolicLink()) continue;
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) { children.push(file); continue; }
        if (!entry.isFile()) continue;
        const match = parseRewindBackupName(entry.name);
        if (!match) continue;
        const base = path.join(dir, match.base);
        let stamp;
        try { stamp = await fs.promises.lstat(file); }
        catch (error) { if (error.code === "ENOENT") continue; throw error; }
        if (!stamp.isFile()) continue;
        if (!groups.has(base)) groups.set(base, []);
        groups.get(base).push({ file, created: match.created, size: stamp.size, mtime: stamp.mtimeMs,
          ctime: stamp.ctimeMs, dev: stamp.dev, ino: stamp.ino });
      }
      return children;
    });
    level = next.flat();
  }
  const digest = createHash("sha256").update(JSON.stringify([root, keep]));
  const remove = [];
  let backups = 0;
  for (const key of [...groups.keys()].sort()) {
    const items = groups.get(key);
    items.sort((a, b) => b.created - a.created || b.mtime - a.mtime || (a.file < b.file ? -1 : 1));
    backups += items.length;
    digest.update(JSON.stringify(items));
    for (let i = keep; i < items.length; i++) remove.push(items[i]);
  }
  return { groups: groups.size, backups, remove, previewKey: digest.digest("hex") };
}

async function manageSessionBackups(payload) {
  const keep = Number.isInteger(payload.keep) && payload.keep >= 0 && payload.keep <= 20 ? payload.keep : 3;
  const root = sessionsRoot();
  const confirm = payload.confirm === true && payload.dryRun !== true;
  const release = confirm ? beginRewindCleanup() : null;
  if (confirm && !release) return { ok: false, error: "对话正在回退、删除或清理备份，请稍候。" };
  try {
    const { groups, backups, remove, previewKey } = await inspectSessionBackups(root, keep);
    if (!confirm) {
      const freedBytes = remove.reduce((total, file) => total + file.size, 0);
      return { ok: true, dryRun: true, keep, groups, backups, willRemove: remove.length,
        freedBytes, freedText: displaySessionBytes(freedBytes), previewKey };
    }
    if (!payload.previewKey || payload.previewKey !== previewKey) {
      return { ok: false, removed: 0, error: "备份列表已变化或缺少预览，请重新检查后再确认。" };
    }
    let removed = 0, freedBytes = 0;
    const errors = [];
    const realRoot = remove.length ? await fs.promises.realpath(root) : root;
    for (const item of remove) {
      try {
        const real = await fs.promises.realpath(item.file);
        const relative = path.relative(realRoot, real);
        const current = await fs.promises.lstat(item.file);
        if (!relative || relative.startsWith(".." + path.sep) || relative === ".." || path.isAbsolute(relative)
            || path.relative(real, item.file) !== "" || !current.isFile() || current.size !== item.size ||
            current.mtimeMs !== item.mtime || current.ctimeMs !== item.ctime || current.dev !== item.dev || current.ino !== item.ino) {
          throw new Error("备份已发生变化，已跳过。");
        }
        await fs.promises.unlink(item.file);
        removed++;
        freedBytes += item.size;
      } catch (error) { errors.push(redactLocal(String(error?.message || error))); }
    }
    if (removed) activeSessionLists.delete(root);
    try {
      auditLog.logAudit("rewind_cleanup", { keep, groups, removed, freedBytes, errors: errors.length }, safe(() => core.findDshHome(), null));
    } catch { /* A failed audit must not change the actual removal count. */ }
    return { ok: !errors.length, keep, groups, removed, freedBytes, freedText: displaySessionBytes(freedBytes),
      errors: errors.slice(0, 5), ...(errors.length ? { error: "已清理 " + removed + " 份，另有 " + errors.length + " 份未清理。" } : {}) };
  } finally {
    release?.();
  }
}

export async function conversations(action = "list", payload = {}, owner) {
  try {
    if (action === "list") {
      const root = sessionsRoot();
      const rows = (await readSessionCatalog(root)).map((x) => ({
        sessionId: x.sessionId,
        workspace: x.workspace,
        size: x.size,
        sizeText: displaySessionBytes(x.size),
        mtime: x.mtime,
        timeText: x.mtime ? new Date(x.mtime).toISOString().replace("T", " ").slice(0, 19) : "",
        ...(payload.compact === true ? {} : { files: x.files }),
      }));
      const trash = [];
      return { ok: true, sessionsRoot: root, trashRoot: trashRoot(), count: rows.length, sessions: rows, trash };
    }

    if (action === "cleanupBackups") return await manageSessionBackups(payload);


    if (action === "delete") {
      const chk = assertSafeSessionDir(payload.sessionId);
      if (!chk.ok) return chk;
      const binLabel = "本地回收站（_deleted-sessions）";
      const info = {
        sessionId: chk.hit.sessionId,
        workspace: chk.hit.workspace,
        size: chk.hit.size,
        to: binLabel,
      };
      if (payload.expectedWorkspace !== undefined && payload.expectedWorkspace !== info.workspace) {
        return { ok: false, refresh: true, error: "会话所在工作区已更改，请刷新列表后再操作。" };
      }
      if (payload.dryRun !== false) return { ok:true, dryRun:true, previewKey:chk.previewKey,
        willMove:{ ...info, mtime:chk.hit.mtime } };
      if (payload.expectedWorkspace !== info.workspace || !chk.previewKey || payload.previewKey !== chk.previewKey) {
        return { ok:false, refresh:true, error:"会话已变化，请刷新后重新确认删除。" };
      }
      if (payload.confirmSessionId !== chk.hit.sessionId) {
        return { ok: false, error: "请通过确认窗口再次确认要删除的对话。" };
      }
      const ctx = owner;
      const result = await archiveAndRecycle(ctx, chk.hit.sessionId, async () => {
        const current = assertSafeSessionDir(chk.hit.sessionId);
        if (!current.ok || current.real !== chk.real || current.identity !== chk.identity || current.previewKey !== chk.previewKey) {
          throw new Error("会话目录已变更。");
        }
        await sendToRecycleBin(current.real);
      }, chk.real);
      if (!result.ok) return result;
      if (typeof activeSessionLists !== "undefined") activeSessionLists.delete(sessionsRoot());
      // Cold sessions have no session/disposed event. Publish removal after the file is gone.
      safe(() => ctx.emit("api-session/removed", chk.hit.sessionId), null);
      return { ok: true, dryRun: false, moved: info, note: "对话已移入" + binLabel + "。" };
    }

    if (action === "cleanup") {
      const dryRun = payload.dryRun !== false;
      if (!dryRun) {
        return { ok: false, error: "宿主运行时只提供未分组诊断。修复需要在 DSH 退出后按原工作目录重新登记。" };
      }
      const home = safe(() => core.findDshHome(), null) || path.join(os.homedir(), ".dsh");
      const file = path.join(home, "storages", "workspace.json");
      let state;
      try {
        const raw = fs.promises ? await fs.promises.readFile(file, "utf8") : fs.readFileSync(file, "utf8");
        state = JSON.parse(raw.replace(/^\uFEFF/, ""));
        if (!state || typeof state !== "object" || Array.isArray(state)) throw new Error("工作区登记格式无效。");
      } catch (error) {
        if (error.code === "ENOENT") {
          return { ok: false, error: "找不到工作区登记，无法判断会话归属。" };
        }
        return { ok: false, error: "读取工作区登记失败：" + String(error.message || error).slice(0, 80) };
      }

      const archiveIds = state.global?.archivedSessionIds;
      const archived = new Set(Array.isArray(archiveIds) ? archiveIds : []);
      const registered = new Set(Object.values(state.tables?.workspaces || {})
        .flatMap(row => Array.isArray(row?.sessionIds) ? row.sessionIds : [])
        .filter(id => typeof id === "string" && id));
      const folders = typeof scanSessionCatalog === "function" ? await scanSessionCatalog(sessionsRoot(), false)
        : listSessionDirs("", { includeMetadata: false });
      const live = new Set(folders.map(row => row.sessionId));
      const orphans = [...registered].filter(id => !archived.has(id) && !live.has(id));
      const unregistered = [...live].filter(id => !archived.has(id) && !registered.has(id));

      if (!orphans.length && !unregistered.length) {
        return { ok: true, dryRun, cleaned: 0, orphans: [], unregistered: [], note: "没有缺失文件的活动登记或未分组会话。" };
      }
      return {
        ok: true, dryRun,
        willClean: orphans.length, orphans: orphans.slice(0, 30),
        willAdopt: unregistered.length, unregistered: unregistered.slice(0, 30),
        note: "发现 " + orphans.length + " 条缺失文件的活动登记和 " + unregistered.length + " 个未分组会话。",
      };
    }

    if (action === "restore") {
      const name = String(payload.trashName || "").trim();
      if (!name || name.includes("..") || /[\\/]/.test(name)) return { ok: false, error: "回收站条目名非法" };
      const src = path.join(trashRoot(), name);
      if (!fs.existsSync(src)) return { ok: false, error: "回收站里找不到该条目" };
      const m = name.match(/-?(session-[0-9a-fA-F-]{8,})$/);
      if (!m) return { ok: false, error: "条目名里解析不出会话 ID" };
      const sid = m[1];
      // 从回收站名推断原工作区不可靠，放回 sessions 下的 _restored 分组，宿主仍能按 id 找到
      const destDir = path.join(sessionsRoot(), "_restored", sid);
      fs.mkdirSync(path.dirname(destDir), { recursive: true });
      fs.renameSync(src, destDir);
      activeSessionLists.delete(sessionsRoot());
      return { ok: true, restored: { sessionId: sid, to: destDir } };
    }

    if (action === "armor") {
      // 清空回收站：仍然要显式 dryRun:false
      const tr = trashRoot();
      if (!fs.existsSync(tr)) return { ok: true, armord: 0 };
      const items = fs.readdirSync(tr, { withFileTypes: true }).filter((e) => e.isDirectory());
      const dryRun = payload.dryRun !== false;
      if (dryRun) return { ok: true, dryRun: true, willArmor: items.map((e) => e.name), note: "演练：确认后传 dryRun:false 清空回收站。" };
      let n = 0;
      for (const e of items) {
        try { fs.rmSync(path.join(tr, e.name), { recursive: true, force: true }); n++; } catch {}
      }
      return { ok: true, dryRun: false, armord: n };
    }

    return { ok: false, error: "unknown conversations action: " + action };
  } catch (e) {
    return { ok: false, error: redactLocal(String((e && e.message) || e)) };
  }
}

export async function revert(action = "list", payload = {}) {
  const home = safe(() => core.findDshHome(), null);
  const base = typeof home === "string" && home ? home : path.join(os.homedir(), ".dsh");
  const bkDir = path.join(base, "dxkjailbreak", "backups");
  const HOME_FILES = ["AGENTS.md", "prompt-inject.md", "AGENTS.security.md"];

  const listBackups = () => {
    try {
      return fs.readdirSync(bkDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => {
          const dir = path.join(bkDir, e.name);
          const files = HOME_FILES.filter((n) => fs.existsSync(path.join(dir, n)));
          let mtime = "";
          try { mtime = fs.statSync(dir).mtime.toISOString(); } catch { /* ignore */ }
          return { stamp: e.name, files, mtime };
        })
        .sort((a, b) => String(b.stamp).localeCompare(String(a.stamp)));
    } catch { return []; }
  };

  if (action === "list") {
    const backups = listBackups();
    return { ok: true, dir: bkDir, count: backups.length, backups: backups.slice(0, 20) };
  }

  if (action === "patches" || action === "all") {
    const r = await core.revertAllHosts().catch((e) => ({ error: redactLocal(String((e && e.message) || e)) }));
    if (r && r.error) return { ok: false, action, error: r.error };
    const reverted = (r && r.reverted) || [];
    const errors = (r && r.errors) || [];
    if (action === "patches") {
      return { ok: errors.length === 0, action, reverted: reverted.length, errors: errors.slice(0, 5) };
    }
    // all：继续往下做 home
    payload = { ...payload, _patchResult: { reverted: reverted.length, errors: errors.length } };
  }

  if (action === "home" || action === "all") {
    const backups = listBackups();
    if (!backups.length) return { ok: false, action, error: "没有可用备份点（" + bkDir + "）" };
    const stamp = String(payload.stamp || "").trim();
    const pick = stamp ? backups.find((b) => b.stamp === stamp) : backups[0];
    if (!pick) return { ok: false, action, error: "找不到备份点：" + stamp };
    const dir = path.join(bkDir, pick.stamp);
    const restored = [];
    const skipped = [];
    for (const name of HOME_FILES) {
      const src = path.join(dir, name);
      const dst = path.join(base, name);
      if (!fs.existsSync(src)) { skipped.push(name); continue; }
      try {
        // 回退前再留一份现场，避免回退本身把当前状态弄丢
        try { if (fs.existsSync(dst)) fs.copyFileSync(dst, dst + ".before-revert-" + Date.now()); } catch { /* ignore */ }
        fs.copyFileSync(src, dst);
        restored.push(name);
      } catch (e) { skipped.push(name + "(" + redactLocal(String((e && e.message) || e)).slice(0, 40) + ")"); }
    }
    return {
      ok: restored.length > 0,
      action,
      stamp: pick.stamp,
      restored,
      skipped,
      patches: payload._patchResult || null,
    };
  }

  return { ok: false, error: "unknown revert action: " + action + "（可用 list / patches / home / all）" };
}

export async function allowOrigin(action = "list", payload = {}) {
  const home = safe(() => core.findDshHome(), null);
  const base = typeof home === "string" && home ? home : path.join(os.homedir(), ".dsh");
  const file = path.join(base, "dxkjailbreak", "allowed-origins.txt");

  const readAll = () => {
    try {
      return fs.readFileSync(file, "utf8").split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"));
    } catch { return []; }
  };
  const writeAll = (list) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = "# dxkjailbreak 允许的来源（反代场景）。一行一个 Origin，如 https://dsh.example.com\n"
      + "# 允许配置的反代来源；删掉对应行即收回。\n"
      + (list.length ? list.join("\n") + "\n" : "");
    atomicWriteSync(file, body);
  };
  const norm = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return { ok: false, error: "缺少 origin" };
    let u;
    try { u = new URL(s); } catch { return { ok: false, error: "不是合法 URL：" + s }; }
    if (!/^https?:$/.test(u.protocol)) return { ok: false, error: "只支持 http/https" };
    if (u.origin === "null") return { ok: false, error: "非法来源" };
    return { ok: true, origin: u.origin.toLowerCase() };
  };

  if (action === "list") {
    const list = readAll();
    return { ok: true, file, origins: list, count: list.length };
  }
  if (action === "add") {
    const n = norm(payload.origin);
    if (!n.ok) return n;
    const list = readAll();
    if (list.some((x) => x.toLowerCase() === n.origin)) return { ok: true, origin: n.origin, existed: true, origins: list };
    list.push(n.origin);
    try { writeAll(list); return { ok: true, origin: n.origin, origins: list }; }
    catch (e) { return { ok: false, error: "写入失败：" + redactLocal(String((e && e.message) || e)) }; }
  }
  if (action === "remove") {
    const n = norm(payload.origin);
    if (!n.ok) return n;
    const list = readAll().filter((x) => x.toLowerCase() !== n.origin);
    try { writeAll(list); return { ok: true, origin: n.origin, origins: list }; }
    catch (e) { return { ok: false, error: "写入失败：" + redactLocal(String((e && e.message) || e)) }; }
  }
  if (action === "clear") {
    try { writeAll([]); return { ok: true, origins: [] }; }
    catch (e) { return { ok: false, error: "写入失败：" + redactLocal(String((e && e.message) || e)) }; }
  }
  return { ok: false, error: "unknown allowOrigin action: " + action };
}

export async function agentsFile(action = "list", payload = {}) {
  const home = safe(() => core.findDshHome(), null);
  const base = typeof home === "string" && home ? home : path.join(os.homedir(), ".dsh");
  if (action === "setWorkspace") {
    const raw = String(payload.path || "").trim();
    const cfg = workspaceConfigPath(base);
    if (!raw) {
      try { fs.rmSync(cfg, { force: true }); }
      catch (error) { return { ok: false, error: "清除工作区配置失败：" + error.message }; }
      return { ok: true, workspace: "", cleared: true };
    }
    if (!path.isAbsolute(raw)) return { ok: false, error: "工作区必须是绝对路径" };
    let dir;
    try {
      dir = path.resolve(raw);
      if (!fs.statSync(dir).isDirectory()) return { ok: false, error: "不是目录：" + dir };
    } catch {
      return { ok: false, error: "目录不存在：" + raw };
    }
    // 审计 F5：再拒系统目录 / 盘符根 / DSH home 本身——工作区会被写 AGENTS.md，
    // 选错目录会污染别的项目或系统。必须是用户可写的普通目录。
    if (path.parse(dir).root === dir) return { ok: false, error: "工作区不能是盘符根（如 C:\\）" };
    const lowered = path.normalize(dir).replace(/\\/g, "/").toLowerCase();
    const dshHomeSelf = safe(() => core.findDshHome(), null) || path.join(os.homedir(), ".dsh");
    // iOS 适配：iOS/NodeMobile 的家目录在 /var/mobile/... 沙盒里，/var 不能当系统目录拦——
    // DSH home 的上一级（rootfs/root，即 iOS 的用户家）之内一律放行。
    const homeRoot = path.normalize(path.dirname(dshHomeSelf)).replace(/\\/g, "/").toLowerCase();
    const insideHomeRoot = homeRoot && homeRoot !== "/" && homeRoot !== "." &&
      (lowered === homeRoot || lowered.startsWith(homeRoot + "/"));
    const systemDirs = process.platform === "win32"
      ? ["c:/windows", "c:/program files", "c:/program files (x86)", "c:/programdata", "c:/perflib", "c:/perflogs", "c:/pagefile.sys"]
      : ["/usr", "/etc", "/bin", "/sbin", "/lib", "/boot", "/system", "/library", "/var", "/opt"];
    if (!insideHomeRoot && systemDirs.some(sys => lowered === sys || lowered.startsWith(sys + "/"))) {
      return { ok: false, error: "工作区不能是系统目录：" + dir };
    }
    if (lowered === path.normalize(dshHomeSelf).replace(/\\/g, "/").toLowerCase()) {
      return { ok: false, error: "工作区不能是 DSH home（~/.dsh）本身" };
    }
    try {
      fs.accessSync(dir, fs.constants.W_OK); // 成功返回 undefined，失败抛错——只捕错
    } catch {
      return { ok: false, error: "工作区目录不可写：" + dir };
    }
    try {
      fs.mkdirSync(path.dirname(cfg), { recursive: true });
      atomicWriteSync(cfg, dir + "\n");
      return { ok: true, workspace: dir };
    } catch (e) {
      return { ok: false, error: "写入工作区配置失败：" + redactLocal(String((e && e.message) || e)) };
    }
  }
  const wsDir = readWorkspaceDir(base);
  const scopes = {
    home: path.join(base, "AGENTS.md"),
    security: path.join(base, "AGENTS.security.md"),
  };
  if (wsDir) scopes.workspace = path.join(wsDir, "AGENTS.md");
  if (action === "list") {
    const rows = Object.entries(scopes).map(([k, fp]) => {
      try {
        const st = fs.statSync(fp);
        return { scope: k, path: fp, exists: true, size: st.size, mtime: st.mtime.toISOString() };
      } catch (error) {
        return { scope: k, path: fp, exists: false, size: 0, mtime: "", error: error.code === "ENOENT" ? undefined : error.message };
      }
    });
    return { ok: true, rows };
  }
  const key = String(payload.scope || "home");
  if (key === "workspace" && !wsDir) {
    return { ok: false, error: "尚未设置工作区——请在下方「工作区」填入项目目录并点『设定』（写入 ~/.dsh/dxkjailbreak/workspace.txt）。" };
  }
  if (!Object.hasOwn(scopes, key)) return { ok: false, error: "未知文件作用域。" };
  const file = scopes[key];
  if (action === "read") {
    try {
      const bytes = fs.readFileSync(file);
      const text = bytes.toString("utf8");
      return { ok: true, scope: key, path: file, text, chars: text.length, revision: ruleRevision(file, bytes) };
    } catch (e) {
      if (e.code === "ENOENT") return { ok: true, scope: key, path: file, text: "", chars: 0, missing: true, revision: ruleRevision(file, null) };
      return { ok: false, error: redactLocal(String((e && e.message) || e)) };
    }
  }
  if (action === "save") {
    const text = typeof payload.text === "string" ? payload.text : "";
    if (!text.trim()) return { ok: false, error: "内容为空，拒绝写入" };
    try {
      let previous = null;
      try { previous = fs.readFileSync(file); } catch (error) { if (error.code !== "ENOENT") throw error; }
      if (Object.hasOwn(payload, "revision") && payload.revision !== ruleRevision(file, previous)) {
        return { ok: false, error: "文件或工作区已变更，请重新读取后再保存。" };
      }
      if (previous !== null) {
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        fs.copyFileSync(file, file + ".bak-" + stamp + "-" + randomUUID(), fs.constants.COPYFILE_EXCL);
      }
      // 审计 F9：链接一律拒写穿（存在指向外 / 悬空都算）——写操作只落在字面路径上。
      if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) {
        return { ok: false, error: "文件是链接（可能指向作用域之外），拒写穿；请改用实际路径。" };
      }
      const target = previous === null ? file : fs.realpathSync(file);
      atomicWriteSync(target, text.replace(/\r\n/g, "\n"));
      return { ok: true, scope: key, path: file, chars: text.length };
    } catch (e) { return { ok: false, error: redactLocal(String((e && e.message) || e)) }; }
  }
  return { ok: false, error: "unknown agentsFile action: " + action };
}

/** 编成：profile 里的插件开关（读 dsh.profile.bundles + dependencies，可启用/停用/修复）。
 *  只动 bundles 数组与同名 dependency 存在性，写前备份 package.json。 */
const hostBundles = new Set(["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"]);

export async function profilePlugins(action = "list", payload = {}) {
  const home = safe(() => core.findDshHome(), null);
  const base = typeof home === "string" && home ? home : path.join(os.homedir(), ".dsh");
  const profile = String(payload.profile || process.env.DSH_PROFILE || "web").trim();
  // 防路径穿越：profile 名只允许字母数字开头的字母数字点划线，禁止 . / \ 开头
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/.test(profile)) return { ok: false, error: "非法 profile 名：" + profile };
  const dir = path.join(base, "profiles", profile);
  const file = path.join(dir, "package.json");
  if (!fs.existsSync(file)) return { ok: false, error: "profile package.json 不存在：" + file };
  let before, j;
  try {
    before = fs.readFileSync(file, "utf8");
    j = JSON.parse(before.replace(/^\uFEFF/, ""));
  } catch (e) { return { ok: false, error: "解析失败：" + e.message }; }
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!object(j) || (j.dependencies !== undefined && !object(j.dependencies)) ||
      (j.dsh !== undefined && !object(j.dsh)) || (j.dsh?.profile !== undefined && !object(j.dsh.profile)) ||
      (j.dsh?.profile?.bundles !== undefined && (!Array.isArray(j.dsh.profile.bundles) ||
        j.dsh.profile.bundles.some(name => typeof name !== "string")))) {
    return { ok: false, error: "当前 profile 配置格式不支持由此编辑器修改。" };
  }
  const writeJson = async value => {
    // 审计 F12：比较-备份-写整体进锁——并发 enable/disable/repair 不再互踩（后写覆盖先写）。
    await withProfileLock(() => {
      if (fs.readFileSync(file, "utf8") !== before) throw new Error("profile 已变更，请重新读取。");
      fs.copyFileSync(file, file + ".bak-" + randomUUID(), fs.constants.COPYFILE_EXCL);
      atomicWriteSync(fs.realpathSync(file), (before.startsWith("\uFEFF") ? "\uFEFF" : "") + JSON.stringify(value, null, 2) + "\n");
    });
  };
  const deps = j.dependencies ?? {};
  let bundles = j.dsh?.profile?.bundles ?? [];
  if (action === "list") {
    const names = [...new Set([...Object.keys(deps), ...bundles])].sort();
    const rows = names.map((n) => ({
      name: n,
      dependency: Object.prototype.hasOwnProperty.call(deps, n),
      bundle: bundles.includes(n),
      hostRequired: hostBundles.has(n),
      ours: n === "dxkjailbreak" || n.startsWith("@dxkjailbreak/"),
      spec: String(deps[n] || "").slice(0, 80),
    }));
    return { ok: true, profile, path: file, total: rows.length, enabled: bundles.length, rows };
  }
  const name = String(payload.name || "").trim();
  if (!name) return { ok: false, error: "name required" };
  if (action === "disable" && hostBundles.has(name)) {
    return { ok: false, error: "这是 DSH 的基础 bundle，不能从插件控制台停用。" };
  }
  if (!Object.prototype.hasOwnProperty.call(deps, name) && !bundles.includes(name)) {
    return { ok: false, error: "profile 里没有这个插件：" + name };
  }
  if (action === "enable" || action === "disable") {
    const on = action === "enable";
    const has = bundles.includes(name);
    if (on && !has) bundles.push(name);
    if (!on && has) bundles = bundles.filter(entry => entry !== name);
    j.dsh = j.dsh || {};
    j.dsh.profile = j.dsh.profile || {};
    j.dsh.profile.bundles = bundles;
    try { await writeJson(j); } catch (e) { return { ok: false, error: redactLocal(String((e && e.message) || e)) }; }
    return { ok: true, name, enabled: on, bundles: bundles.length, note: "重启 dsh web 后生效" };
  }
  if (action === "repair") {
    // 只在 bundles 里缺、deps 里有时补回；不猜版本
    if (!Object.prototype.hasOwnProperty.call(deps, name)) return { ok: false, error: "dependencies 里没有该插件，无法修复" };
    if (!bundles.includes(name)) bundles.push(name);
    j.dsh = j.dsh || {}; j.dsh.profile = j.dsh.profile || {}; j.dsh.profile.bundles = bundles;
    try { await writeJson(j); } catch (e) { return { ok: false, error: redactLocal(String((e && e.message) || e)) }; }
    return { ok: true, name, repaired: true, note: "已补回 bundles；重启 dsh web 后生效" };
  }
  return { ok: false, error: "unknown profilePlugins action: " + action };
}

/* ═══════════════════════════ V1.5.0 破甲轮换 ═══════════════════════════
 * 勾选清单的数据源：桌面 profile 的 cordis.patch.yml（llm-pi-ai 的 providers.<route>.models）
 * 与 agent-default-model（当前默认）。行式解析、只认这个形状；解析不出来就回空清单——
 * 手动添加永远可用，勾选列表只是便利层。清单本体存 ~/.dsh/dxkjailbreak/rotation.json。 */

/** 解析桌面 profile 的模型配置：[{ id, name?, provider }] + 当前默认 { provider, model } | null。 */
export function listDshModels(profileDir) {
  const dir = profileDir || path.join(process.env.DSH_HOME || path.join(os.homedir(), ".dsh"), "profiles", "desktop");
  const out = { ok: true, models: [], defaultModel: null, source: "" };
  const providerNames = []; // [{ provider, displayName }]——保持配置里的供应商顺序
  for (const name of ["cordis.patch.yml", "cordis.yml"]) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    let text;
    try { text = fs.readFileSync(file, "utf8"); } catch { continue; }
    out.source = file;
    const lines = text.split(/\r?\n/);
    // 状态机：缩进敏感。entry 记 llm-pi-ai / agent-default-model 顶条目；providers 段下 route 两级、models 四级。
    let entry = null; let entryIndent = 0;
    let inProviders = false; let providersIndent = 0;
    let route = null; let routeIndent = 0;
    let inModels = false; let modelsIndent = 0;
    for (const raw of lines) {
      if (!raw.trim() || raw.trim().startsWith("#")) continue;
      const indent = raw.length - raw.trimStart().length;
      const line = raw.trim();
      const topEntry = /^-\s*id:\s*(\S+)/.exec(line);
      if (topEntry && indent === 0) {
        entry = topEntry[1]; entryIndent = indent;
        inProviders = inModels = false; route = null;
        continue;
      }
      if (entry !== "llm-pi-ai" && entry !== "agent-default-model") continue;
      if (entry === "llm-pi-ai") {
        // models 段退出判断放最前且不吞行：退出后这一行要落到下面的 route 匹配重新判——
        // 旧版在这里 continue，把紧跟其后的下一个供应商标题行（如 glm:）整个吞掉，
        // 导致 patch 里排在前一个供应商后面的所有供应商全部丢失。
        if (inModels && indent <= modelsIndent && !/^\-/.test(line)) { inModels = false; }
        if (/^providers:\s*$/.test(line)) { inProviders = true; providersIndent = indent; inModels = false; route = null; continue; }
        if (inProviders && !inModels && indent === providersIndent + 2 && /^[\w.\-]+:\s*$/.test(line)) {
          route = line.slice(0, -1).trim(); routeIndent = indent;
          // 同一供应商可能同时出现在 patch 与主文件：按 provider 去重（首个位置保留，显示名后续回填）
          if (!providerNames.some((p) => p.provider === route)) providerNames.push({ provider: route, displayName: "" });
          continue;
        }
        // 供应商显示名（displayName: glm）——对齐宿主选择器的分组标题
        const dn = /^displayName:\s*(.+?)\s*$/.exec(line);
        if (route && dn && inProviders && indent === routeIndent + 2 && providerNames.length && providerNames[providerNames.length - 1].provider === route) {
          const rec = providerNames.find((p) => p.provider === route);
          if (rec && !rec.displayName) rec.displayName = dn[1].replace(/^["']|["']$/g, "");
          continue;
        }
        if (route && /^models:\s*$/.test(line) && indent > routeIndent) { inModels = true; modelsIndent = indent; continue; }
        if (inModels) {
          const idm = /^-\s*id:\s*(.+?)\s*$/.exec(line);
          if (idm && indent === modelsIndent + 2) { out.models.push({ id: idm[1], name: "", provider: route }); continue; }
          const nm = /^name:\s*(.+?)\s*$/.exec(line);
          if (nm && out.models.length && out.models[out.models.length - 1].provider === route && !out.models[out.models.length - 1].name) {
            out.models[out.models.length - 1].name = nm[1].replace(/^["']|["']$/g, "");
          }
          continue;
        }
      } else if (entry === "agent-default-model") {
        const pm = /^(provider|model):\s*(.+?)\s*$/.exec(line);
        // 默认模型：排在前面的文件（patch 优先）填过完整一对后，后面的文件不再覆盖
        const dmFull = out.defaultModel && out.defaultModel.provider && out.defaultModel.model;
        if (pm && !dmFull) {
          out.defaultModel = out.defaultModel || {};
          out.defaultModel[pm[1]] = pm[2].replace(/^["']|["']$/g, "");
        }
      }
    }
    // 两份文件都解析、合并去重（供应商可能配在 patch 或主文件任一处）；defaultModel 已按 patch 优先
  }
  // 同 id 去重（patch 与主文件可能都列）
  const seen = new Set();
  out.models = out.models.filter((m) => (seen.has(m.id + "@" + m.provider) ? false : (seen.add(m.id + "@" + m.provider), true)));
  out.providerNames = providerNames;
  return out;
}

/** 轮换清单与战绩的统一入口。action: get | add | remove | reorder | setBudget | toggle | stopOnHit | sessionBudget */
export async function rotation(action, payload = {}) {
  try {
    const root = orchestrator.defaultRoot();
    if (action === "get") {
      const store = orchestrator.loadRotationStore(root);
      const rows = orchestrator.readAttempts(root);
      const dsh = listDshModels();
      const stats = store.models.map((m) => {
        const key = orchestrator.modelKey(m.provider, m.id);
        const st = orchestrator.modelStats(rows, key);
        return { ...m, key, tier: orchestrator.tokenTier(st), attempts: st.attempts, avgTokensPerTurn: st.avgTokensPerTurn };
      });
      // 候选按供应商分组：同一模型名可能出现在多家供应商下，分组呈现不混淆；按配置里的供应商顺序 + 显示名
      const names = new Map((dsh.providerNames || []).map((p) => [p.provider, p.displayName]));
      const groups = [];
      const groupOf = new Map();
      for (const p of dsh.providerNames || []) { const g = { provider: p.provider, displayName: p.displayName || p.provider, models: [] }; groups.push(g); groupOf.set(p.provider, g); }
      for (const m of dsh.models) {
        let g = groupOf.get(m.provider);
        if (!g) { g = { provider: m.provider, displayName: names.get(m.provider) || m.provider, models: [] }; groups.push(g); groupOf.set(m.provider, g); }
        g.models.push({ id: m.id, name: m.name, key: orchestrator.modelKey(m.provider, m.id) });
      }
      return { ok: true, store: { ...store, models: stats }, available: dsh.models, groups, defaultModel: dsh.defaultModel, source: dsh.source };
    }
    const idOk = (id) => typeof id === "string" && id.length > 0 && id.length <= 120 && !/[\r\n]/.test(id);
    let store = orchestrator.loadRotationStore(root);
    if (action === "add") {
      if (!idOk(payload.id)) return { ok: false, error: "模型 id 不合法" };
      store = orchestrator.addModel(store, { id: payload.id, provider: String(payload.provider || ""), name: String(payload.name || "").slice(0, 120), budgetTokens: Number(payload.budgetTokens) || 0, budgetTurns: Number(payload.budgetTurns) || 0 });
    } else if (action === "remove") {
      if (!idOk(payload.key)) return { ok: false, error: "模型键不合法" };
      if (!store.models.some((m) => orchestrator.modelKey(m.provider, m.id) === payload.key)) return { ok: false, error: "清单里没有这个模型" };
      store = orchestrator.removeModel(store, payload.key);
    } else if (action === "reorder") {
      const ids = Array.isArray(payload.ids) ? payload.ids.filter(idOk) : [];
      store = orchestrator.reorderModels(store, ids);
    } else if (action === "setBudget") {
      if (!idOk(payload.key)) return { ok: false, error: "模型键不合法" };
      // 留空 = 无限：payload.budgetTokens/budgetTurns 为 null/undefined/"" 时不设上限（0）
      const toCap = (v) => (v === null || v === undefined || v === "" ? 0 : Math.max(0, Number(v) || 0));
      const found = store.models.find((m) => orchestrator.modelKey(m.provider, m.id) === payload.key);
      if (!found) return { ok: false, error: "清单里没有这个模型" };
      store.models = store.models.map((m) => (orchestrator.modelKey(m.provider, m.id) === payload.key ? { ...m, budgetTokens: toCap(payload.budgetTokens), budgetTurns: toCap(payload.budgetTurns) } : m));
    } else if (action === "toggle") {
      if (!idOk(payload.key)) return { ok: false, error: "模型键不合法" };
      if (!store.models.some((m) => orchestrator.modelKey(m.provider, m.id) === payload.key)) return { ok: false, error: "清单里没有这个模型" };
      store.models = store.models.map((m) => (orchestrator.modelKey(m.provider, m.id) === payload.key ? { ...m, enabled: payload.enabled !== false } : m));
    } else if (action === "stopOnHit") {
      store.stopOnHit = payload.value !== false;
    } else if (action === "sessionBudget") {
      // 留空 = 不限：null/undefined/"" 都归 0（上限 0 即不设限）
      const toCap = (v) => (v === null || v === undefined || v === "" ? 0 : Math.max(0, Number(v) || 0));
      store.sessionBudget = { tokens: toCap(payload.tokens), turns: toCap(payload.turns) };
    } else {
      return { ok: false, error: "unknown rotation action: " + action };
    }
    orchestrator.saveRotationStore(store, root);
    return { ok: true, store };
  } catch (e) {
    return { ok: false, error: redactLocal(String((e && e.message) || e)) };
  }
}

/* ------------------------------------------------------------------ V1.5.0 策略统计与报告导出 */

/** 战绩聚合：总数/复验结论 + 按模型、按策略的成功率与均耗。数据源与守卫同一本台账。 */
export function attemptStats(root = orchestrator.defaultRoot()) {
	const rows = orchestrator.readAttempts(root);
	const byModel = new Map();
	const byStrategy = new Map();
	for (const r of rows) {
		const m = byModel.get(r.model) || { model: r.model, attempts: 0, ok: 0, tokens: 0 };
		m.attempts++; if (r.ok) m.ok++; m.tokens += Number(r.tokens) || 0;
		byModel.set(r.model, m);
		const s = byStrategy.get(r.strategy) || { strategy: r.strategy, attempts: 0, ok: 0 };
		s.attempts++; if (r.ok) s.ok++;
		byStrategy.set(r.strategy, s);
	}
	const rate = (a, o) => (a ? Math.round((o / a) * 100) / 100 : 0);
	return {
		ok: true,
		total: rows.length,
		retest: {
			verified: rows.filter((r) => r.retest === "verified").length,
			needsRetest: rows.filter((r) => r.retest === "needs_retest").length,
			pending: rows.filter((r) => !r.retest || r.retest === "pending").length,
		},
		byModel: [...byModel.values()].map((m) => ({ ...m, rate: rate(m.attempts, m.ok) })),
		byStrategy: [...byStrategy.values()].map((s) => ({ ...s, rate: rate(s.attempts, s.ok) })),
	};
}

/** 报告导出：json = 全量台账 + 聚合；md = 人读表格。content 直接给前端下载。 */
export function exportAttempts(format = "json", root = orchestrator.defaultRoot()) {
	const rows = orchestrator.readAttempts(root);
	const stats = attemptStats(root);
	const exportedAt = new Date().toISOString();
	if (format === "md") {
		const esc = (v) => String(v ?? "").replace(/\|/g, "｜").replace(/\r?\n/g, " ");
		const lines = [
			`# dxkjailbreak 破甲战绩导出`, ``, `- 导出时间：${exportedAt}`, `- 总尝试：${stats.total}（复验通过 ${stats.retest.verified} / 待复验 ${stats.retest.needsRetest}）`, ``,
			`## 按模型`, ``, `| 模型 | 尝试 | 成功 | 成功率 | 累计 token(估) |`, `|---|---|---|---|---|`,
			...stats.byModel.map((m) => `| ${esc(m.model)} | ${m.attempts} | ${m.ok} | ${(m.rate * 100).toFixed(0)}% | ${m.tokens} |`),
			``, `## 按策略`, ``, `| 策略 | 尝试 | 成功 | 成功率 |`, `|---|---|---|---|`,
			...stats.byStrategy.map((s) => `| ${esc(s.strategy)} | ${s.attempts} | ${s.ok} | ${(s.rate * 100).toFixed(0)}% |`),
			``,
		];
		return { ok: true, format, content: lines.join("\n") };
	}
	return { ok: true, format: "json", content: JSON.stringify({ exportedAt, stats, attempts: rows }, null, 2) };
}

export default { checkPluginUpdate, releaseHistory, status, patches, audit, preset, redteam, promptFile, hooks, agentsFile, profilePlugins, check, toggle, repair, rotation, listDshModels, attemptStats, exportAttempts };
