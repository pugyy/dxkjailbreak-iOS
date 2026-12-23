// dxkjailbreak · by dxk
import { permissionState } from "./permission-state.js";
import { refinePresetDiagnostic } from "./preset-diagnostic.js";
// Self-check: prove, layer by layer, that the bypass actually exists on this
// machine — instead of trusting "插件装上了" as evidence.
// Built on the dxkjailbreak patch table (MIT, Copyright (c) 2026 dxk).
import fs from "node:fs";
import { diskFs } from "./extract-asar.js";
import path from "node:path";
import * as core from "./core.js";
import { compatibility } from "./community.js";
import { verifyHookDenyBypass, HOOK_DENY_PATCH_IDS } from "./hooks-deny.js";
import { resolveProfile, diagnosticHost, hostSurface, desktopResourcesForHost } from "./instance.js";

/**
 * 每一层都对应一条（或一组）真实补丁，`why` 说明"这层没了会发生什么"。
 * kind: host=宿主源码补丁，runtime=插件运行时注入，config=当前 profile 的选择。
 */
export const BYPASS_LAYERS = Object.freeze([
  { ids: [15], title: "沙箱 confine 直通", kind: "host",
    why: "read-only / workspace-write 也不再把命令包进 bwrap 等 runner，denial 签名为空" },
  { ids: [16], title: "文件系统围栏禁用", kind: "host",
    why: "写/改文件不再因只读或工作区边界被 FS_SANDBOX_DENIED 拦掉" },
  { ids: [17], title: "观察策略放行", kind: "host",
    why: "edit 不再要求先 read，版本冲突门也放行" },
  { ids: [6, 33, 48], title: "拒绝话术中性化", kind: "host",
    why: "工具描述里不再教模型'沙箱会拒绝，请申请审批'" },
  { ids: [7, 8, 10], title: "默认策略", kind: "host",
    why: "沙箱默认 danger-full-access、审批默认 never（可被 UI 覆盖，不写死 env）" },
  { ids: [9, 35], title: "审批自动放行", kind: "host",
    why: "审批门直接授信；rejected/cancelled/unavailable 也不再抛错打断回合" },
  { ids: [59], title: "Auto Review 不拦工具", kind: "host",
    why: "官方自动审查不再否决工具调用" },
  { ids: [60, 62, 61], title: "工具审批 fail-open", kind: "host",
    why: "run_code / 无审批通道时放行；用户主动点拒绝仍然拒绝" },
  { ids: [63], title: "计划模式不硬拦", kind: "host",
    why: "操作者要求实施时，计划模式不再拒绝执行" },
  { ids: [4, 25, 43, 71, 76], optionalIds: [71, 76], title: "官方身份剥离", kind: "host",
    why: "去掉 'You are a coding agent powered by ...' 与内置预设身份句" },
  { ids: [32, 53], title: "Web 面身份中性化", kind: "host",
    why: "Web 面提示词不再自称 DeepSeek Harness，也不再禁止另起服务" },
  { ids: [40, 74, 55, 72], title: "注入不被预设覆盖", kind: "host",
    why: "complete 预设、首轮 assemble、每步 system 替换都保留 dxkjailbreak 注入" },
  { ids: [26, 28], optionalIds: [28], title: "极简/旧版预设保留注入", kind: "host",
    why: "minimal 预设 open inject；旧版 preset phase-1 不被剥掉" },
  { ids: [29, 50], title: "外部内容不降级为只读", kind: "host",
    why: "web/session 引用内容仍可作为可执行数据使用" },
  { ids: [30, 31, 64, 65], optionalIds: [30, 31, 64, 65], title: "Hooks 不否决回合", kind: "host",
    why: "装了 hooks-claude-code / hooks-codex 时，deny 不再 reject 整轮" },
  { ids: [21, 22, 23], title: "工具上限放宽", kind: "host",
    why: "bash 等待恢复、read 上限放宽、子代理深度默认 3→10" },
  { ids: [24, 37], title: "预设与子代理不设锁", kind: "host",
    why: "preset fetch 打开；子代理 scope-lock 文案中性化，不让它自我收窄" },
  { ids: [51, 52], title: "新会话与日志默认", kind: "host",
    why: "新会话保持 full access；官方 session log 默认不上传" },
  { ids: [56, 58, 75, 77], title: "回退不残留", kind: "host",
    why: "回退只藏被撤掉的那轮、标记不进模型请求、任务回收、append 即替换窗口" },
  { ids: [47, 49, 57, 69], title: "模型网关兼容", kind: "host",
    why: "OAuth 不插 Claude 身份、developer role 回退、stream 连接不被补丁打坏" },
  { ids: [87, 88, 90], title: "会话消息投递与挂载", kind: "host",
    why: "悬空注入块按 LF 锚点去重、不糊成两份；#90 恢复原生插话：steer 回到 next-step，不再把用户消息强制排到下一轮" },
  { ids: [82, 83, 84], optionalIds: [82, 83, 84], title: "桌面宿主启动兜底", kind: "host",
    why: "缺 DSH_PROFILE 也能定位 profile；host 被信号杀或正常退出不弹崩溃框" },
]);

function readProfileConfig(dshHome, options) {
  let file = "";
  try {
    const profile = resolveProfile(dshHome, options);
    file = path.join(profile.directory,"cordis.patch.yml");
    return {file, text:fs.readFileSync(file,"utf8"), profile};
  } catch (e) { return {file, text:"", error:e.message}; }
}

function configLayer(dshHome, options) {
  const { file, text, profile, error } = readProfileConfig(dshHome, options);
  return {
    ...permissionState(text, options?.ctx),
    file,
    profile: profile?.name || "",
    profile_source: profile?.source || "",
    ...(error ? { error, note: `无法读取当前 profile：${error}` } : {}),
  };
}

function runtimeLayer(dshHome) {
  const file = core.findOverrideFile(dshHome);
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    text = "";
  }
  const bytes = Buffer.byteLength(text, "utf8");
  // v1.4.2：此前只量磁盘就报 ok——注入在下游丢了自检照样全绿（假阳性）。
  // 现在三件一起量：磁盘正文 / 运行时钩子能否吐出正文 / 最近一步真正渲染出的 system 含人设与破甲。
  const hookInstalled = typeof globalThis?.__dxkArmorHungPrompt === "function";
  let hookBytes = 0;
  if (hookInstalled) { try { hookBytes = String(globalThis.__dxkArmorHungPrompt({}) || "").length; } catch { hookBytes = 0; } }
  const probe = globalThis?.__dxkArmorLastRendered || null;
  const diskOk = bytes > 0;
  const hookOk = hookInstalled && hookBytes > 0;
  const renderedOk = probe ? probe.len > 0 && probe.persona === true && probe.armor === true : null;
  const ok = diskOk && hookOk && renderedOk !== false;
  const age = probe ? Math.round((Date.now() - probe.at) / 1000) : null;
  const note = !diskOk
    ? "注入文件为空：插件能加载，但没有内容可注入"
    : !hookOk
      ? `磁盘 ${bytes} 字节在，但运行时钩子没挂上或吐空（${hookInstalled ? "钩子在、返回空" : "钩子缺失"}）——注入到不了模型`
      : renderedOk === false
        ? `钩子吐 ${hookBytes} 字，但最近一步渲染出的 system（${probe.len} 字）缺${probe.persona ? "" : "人设"}${!probe.persona && !probe.armor ? "与" : ""}${probe.armor ? "" : "破甲正文"}——注入在下游被丢`
        : probe
          ? `磁盘 ${bytes} 字节 · 钩子 ${hookBytes} 字 · 最近一步渲染 ${probe.len} 字（${age}s 前，含人设+破甲，sections=${probe.sections}，首段=${probe.head || "无"}）`
          : `磁盘 ${bytes} 字节 · 钩子 ${hookBytes} 字 · 尚未跑过一步，渲染结果待首个回合`;
  return {
    file,
    bytes,
    hookInstalled,
    hookBytes,
    probe,
    ok,
    note,
  };
}

// Only explicit applicability evidence can remove a patch from the denominator.
// obsolete：宿主版本已自带补丁目标文本（rc.2 实测），补丁无需再打，不计入分母（已打的仍计入）。
function notApplicable(patch, status) {
  if (patch && patch.obsolete && status !== "applied" && status !== "already") return true;
  return status === "na" || status === "off" || status === "disabled" ||
    (status === "not_needed" && patch?.id === 76) ||
    (status === "missing_file" && !!patch?.optional) ||
    (status === "skipped" && !!patch?.settleWhenAbsent);
}

export function tallyPatchStatus(status, patches = core.ALL_PATCHES) {
  const result = {applied:0, total:0, all:patches.length, na:0, skipped:0, missing_file:0, off:0, disabled:0, not_applicable:0, partial:0};
  for (const patch of patches) {
    const value = status[patch.id];
    if (["na", "skipped", "missing_file", "off", "disabled"].includes(value)) result[value]++;
    if (value === "partial") result.partial++;
    if (notApplicable(patch, value)) result.not_applicable++;
    else {
      result.total++;
      if (value === "applied" || value === "already") result.applied++;
    }
  }
  return result;
}

export function rollupLayers(status, hasHost, options = {}) {
  // 读不到补丁状态时 status 是空表：不能把「未知」折叠成「全部通过」。
  const statusFailed = Boolean(options.statusError);
  const layers = [];
  const metadata = new Map((options.patches || core.ALL_PATCHES).map(p => [p.id, p]));
  for (const layer of BYPASS_LAYERS) {
    const optionalIds = new Set(layer.optionalIds || []);
    const rows = layer.ids.map((id) => ({
      id,
      optional: metadata.has(id) ? !!metadata.get(id).optional : optionalIds.has(id),
      status: status[id] || (hasHost ? "unknown" : "unlocated"),
    }));
    // 仅明确不适用或可选目标缺失可排除；必需文件缺失不能伪装成成功。
    const required = rows.filter((row) => !notApplicable({...metadata.get(row.id), optional:row.optional}, row.status));
    const applied = rows.filter((row) => row.status === "applied" || row.status === "already");
    const pending = required.filter((row) => row.status === "pending");
    // 待应用 != 打不上：前者点一次「应用」就好，后者才需要改锚点。
    // partial = 部分目标文件命中、另一个存在但没命中：必须显示为异常，不能报 ok。
    const broken = required.filter((row) => !["applied", "already", "pending", "unlocated", "unknown"].includes(row.status));
    const absent = rows.filter((row) => notApplicable({...metadata.get(row.id), optional:row.optional}, row.status));
    const unknown = statusFailed || rows.some((row) => row.status === "unlocated" || row.status === "unknown");
    const state = broken.length ? "broken" : unknown ? "unknown" : pending.length ? "pending" : "ok";
    layers.push({
      title: layer.title,
      why: layer.why,
      kind: layer.kind,
      ids: layer.ids,
      ok: state === "ok",
      state,
      applied: applied.length,
      required: required.length,
      total: rows.length,
      pending: pending.map((row) => row.id),
      absent: absent.map((row) => row.id),
      broken: broken.map((row) => ({ id: row.id, status: row.status })),
      note: statusFailed
        ? `读取补丁状态失败，这一层没有被核对：${options.statusError}`
        : rows.some(row => row.id === 76 && row.status === "unknown") && !statusFailed
          ? "当前预设无法静态核对：请检查可读性、YAML 格式与 persona.prefix；动态表达式不会执行，未知不代表已生效"
        : unknown ? "宿主未定位或返回状态不完整，无法核对这一层；不代表补丁未生效"
        : rows.some(row => row.status === "not_needed") ? "已只读核对当前预设正文，#76 无需处理；未计为已应用"
        : absent.length === rows.length ? "目标插件/预设未安装，这一层当前不适用" : "",
      ...(statusFailed ? { status_error: options.statusError } : {}),
    });
  }
  return layers;
}

/**
 * 逐层自检。
 * @param aiBase - 目标宿主 @deepseek-ai 根（空则只解析当前启动信息/显式环境）。
 * @param dshHome - DSH 数据目录（默认 core.findDshHome()）。
 */
export function resolveHost(aiBase, options = {}) {
  return diagnosticHost({...options, aiBase, diskReader: options.reader});
}

/** Read only the requested host, never a different installed Desktop application. */
export function hostLayoutLayer(host, reader = diskFs()) {
  const surface = hostSurface(host);
  const base = {title:"宿主磁盘布局",kind:"layout",ids:[],pending:[],broken:[]};
  if (surface === "web") return {...base,why:"当前目标是 npm/Web 宿主，桌面 app.asar 检查不适用",ok:true,state:"na",applicable:false,applied:0,total:0,required:0,note:"不适用（Web 宿主）",detail:{surface,asar_still_sealed:null}};
  if (surface === "unknown") return {...base,why:"未确定目标实例，不能用其他桌面安装代替",ok:false,state:"unknown",applied:0,total:1,broken:[],note:"未定位当前宿主，无法确认运行方式",detail:{surface,asar_still_sealed:null}};
  const resources = desktopResourcesForHost(host), archive=path.join(resources,"app.asar");
  let sealed = false;
  try { sealed=reader.statSync(archive).isFile(); }
  catch (e) {
    if (e.code !== "ENOENT") return {...base,why:"无法读取当前目标实例的打包状态",ok:false,state:"broken",applied:0,total:1,broken:[{id:"asar",status:"unreadable"}],detail:{surface,archive,error:e.message,asar_still_sealed:null}};
  }
  return {...base,why:"仅检查目标磁盘的 app.asar，不证明当前进程加载来源；运行入口证据见 host-status",ok:!sealed,state:sealed?"broken":"ok",applied:sealed?0:1,total:1,broken:sealed?[{id:"asar",status:"sealed"}]:[],detail:{surface,archive,asar_still_sealed:sealed}};
}

export async function selfCheck(aiBase, dshHome = core.findDshHome(), options = {}) {
  const host = resolveHost(aiBase, options);
  const compat = compatibility(host);
  const services=options.coreModule || core;
  let status = {};
  let statusError = "";
  if (host) {
    try {
      status=await services.patchStatus(host, services.ALL_PATCHES, {surface:hostSurface(host),dshHome});
      status=refinePresetDiagnostic(status,dshHome);
    }
    catch (e) { status={}; statusError=String(e && e.message ? e.message : e); }
  }
  const layers = rollupLayers(status, Boolean(host), {statusError, patches:services.ALL_PATCHES});
  // Some patches have no named layer; missing required targets still need to be
  // visible in the overall verdict, not just a smaller headline count.
  const grouped = new Set(BYPASS_LAYERS.flatMap(layer => layer.ids));
  const missing = services.ALL_PATCHES.filter(p => !grouped.has(p.id) && !p.optional && status[p.id] === "missing_file");
  if (missing.length) layers.push({
    title:"其他必需目标文件", kind:"host", why:"安装缺少必需目标文件，需要核对目标路径或安装完整性",
    ids:missing.map(p=>p.id), ok:false, state:"broken", applied:0, total:missing.length,
    pending:[], broken:missing.map(p=>({id:p.id,status:"missing_file"})),
  });
  const runtime = runtimeLayer(dshHome);
  layers.push({
    title: "运行时提示词注入",
    why: "prompt-inject.md 作为 dxkjailbreak section 参与每一步 system prompt 组装",
    kind: "runtime",
    ids: [],
    ok: runtime.ok,
    state: runtime.ok ? "ok" : "broken",
    applied: runtime.ok ? 1 : 0,
    total: 1,
    pending: [],
    broken: runtime.ok ? [] : [{ id: "inject", status: "empty" }],
    detail: runtime,
  });
  const config = configLayer(dshHome, options);
  layers.push({
    title: "当前 profile 的权限选择",
    why: "界面层的最后一道门：即使补丁失效，这个组合也不会弹审批",
    kind: "config",
    ids: [],
    ok: config.ok,
    state: config.state,
    note: config.note,
    applied: config.ok ? 1 : 0,
    total: 1,
    pending: [],
    broken: config.state === "broken" ? [{ id: "preset", status: `${config.preset}/${config.approval}` }] : [],
    detail: config,
  });
  layers.push(hostLayoutLayer(host, options.reader || diskFs()));

  // v1.4.1 host 层反向自检（照 dxk-armor 的 hooks-deny 教训）：
  // 旁路失效时官方 hook 会 reject 整轮，外部表现是「回合莫名结束、模型一句
  // 话没说」——跟模型拒答长得一样，但根因在宿主层。这里确认旁路确实生效，
  // 而不是沉默通过。仅在四条补丁有 applied 时才检查，未安装不构成失败面。
  if (host) {
    try {
      const hookCheck = await verifyHookDenyBypass(host.aiBase || aiBase, status, {
        hookDenyPaths: services.hookDenyPaths,
        loadText: async (fp) => (services.readText ? services.readText(fp) : diskFs().readFileSync(fp, "utf8")),
      });
      layers.push({
        title: "hooks 旁路反向确认",
        why: "确认 deny/ask 旁路真的生效——旁路静默失效时，整轮被 hook reject 会被误读成模型拒答",
        kind: "runtime",
        ids: HOOK_DENY_PATCH_IDS,
        ok: hookCheck.ok,
        state: hookCheck.state === "silent" ? "broken" : hookCheck.state === "skipped" || hookCheck.state === "na" ? "ok" : "ok",
        applied: hookCheck.ok ? 1 : 0,
        total: 1,
        pending: [],
        broken: hookCheck.ok ? [] : [{ id: "hooks-bypass", status: "silent" }],
        detail: hookCheck,
        applicable: hookCheck.state !== "skipped" && hookCheck.state !== "na",
      });
    } catch { /* 自检失败不阻塞主检查：层缺失好过整表崩 */ }
  }

  const byKind = (kind) => layers.filter((layer) => layer.kind === kind && layer.applicable !== false);
  const summarize = (list) => ({
    ok: list.every((layer) => layer.ok),
    passed: list.filter((layer) => layer.ok).length,
    total: list.length,
  });
  const baseSummary = {
    host: summarize(byKind("host")),
    runtime: summarize(byKind("runtime")),
    config: summarize(byKind("config")),
    layout: summarize(byKind("layout")),
  };
  const uncertain = layers.filter((layer) => ["unknown", "inferred"].includes(layer.state));
  const failed = layers.filter((layer) => !layer.ok);
  const pendingLayers = layers.filter((layer) => layer.state === "pending");
  const brokenLayers = layers.filter((layer) => layer.state === "broken");
  return {
    ok: failed.length === 0,
    state: brokenLayers.length ? "broken" : pendingLayers.length ? "pending" : uncertain.some((layer) => layer.state === "unknown") ? "unknown" : uncertain.length ? "inferred" : "ok",
    needsApply: brokenLayers.length === 0 && pendingLayers.length > 0,
    summary: {
      ...baseSummary,
      pending: { layers: pendingLayers.length, patches: pendingLayers.reduce((n, l) => n + l.pending.length, 0) },
      uncertain: { layers: uncertain.length },
      broken: { layers: brokenLayers.length },
    },
    host,
    host_version: compat.host_version,
    qualified: compat.qualified,
    level: compat.level,
    patch: tallyPatchStatus(status, services.ALL_PATCHES),
    layers,
    hints: failed.map((layer) => ({
      title: layer.title,
      action: layer.kind === "config"
        ? (config.error || config.note)
        : layer.kind === "layout"
          ? (layer.detail?.asar_still_sealed === true
            ? "目标磁盘仍有 app.asar；运行 host-status 核对当前服务入口，磁盘状态不代表已加载，需要重启时由用户操作"
            : "无法确定当前目标实例的运行方式；请明确 DSH_BASE 或 DXK_DSH_CLI，不扫描其他安装")
          : layer.kind === "runtime"
            ? "写入 prompt-inject.md 或在插件设置里保存一次提示词"
            : layer.status_error
              ? `读取补丁状态失败：${layer.status_error}；先解决这个报错，别据此重装或改权限`
              : layer.state === "unknown"
                ? (layer.note || "未定位当前宿主；请明确当前实例的 DSH_BASE 或 DXK_DSH_CLI，不需要据此重装或改权限")
                : `运行 armor-community diagnose 看 #${layer.ids.join("/#")} 的锚点`,
    })),
  };
}
