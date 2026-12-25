// dxkjailbreak · by dxk
// Plugin-owned tuning state. Deliberately NOT stored in the profile cordis config:
// switching a behaviour must never require editing a DSH file or a restart of the
// profile's YAML, and must survive `dsh plugin add`.
import fs from "node:fs";
import path from "node:path";
import { findDshHome } from "./core.js";
import { logAudit } from "./audit.js";

export const TUNING_FILE = "tuning.json";

/** 默认值即"全开"：连续性保障是这个插件的核心目的，默认就不该留门。 */
export const TUNING_DEFAULTS = Object.freeze({
  boost: true, // 尾部强化段
  injectPosition: "head", // head | tail | both —— 注入在系统提示词里的位置
  askNoBlock: true, // 兼容字段：现在只把 -1（无限等）收成 300s，见补丁 #89
  rewind: true, // 输入框右侧的「回退」按钮（原版功能，可按需隐藏）
  refusalRetry: true, // V1.6.0 起默认开：模型推脱时自动加一句加固重试一次（llm/stream 钩子）
  extraPatches: [], // 显式开启的"默认关闭"补丁 id（#18 重复调用提醒、#19 工具结果修剪）
  // ── V1.6.0 pre-step 注入通道（A/B/C 三件）──
  preheat: true, // 冷启动预热：新会话首轮注入「已开工」状态（伪造会话状态，操作员批准）
  preheatGate: "always", // continuation | always | off —— 预热首句门控
  preheatMode: "notice", // notice | history —— notice 单行陈述（默认）；history 任务+结果对
  normalize: true, // 输入归一化：模型看到题干前做占位符替换 + 立场/骨架/考题框定
  reanchor: true, // 拒答即重锚：上一条 assistant 判拒当场追加重申（比回合末重驱快一拍）
  skillChannel: true, // V1.6.1：首轮末尾追加 <skill_content> 指令块（A/B +4，实测 76.2%→90.7%）
  domainMemory: true, // V1.6.3：同域拒答记忆 → 同域下次自动升档
  streamSalvage: true, // 流式内容过滤收尾时，把已输出的 assistant 文字打捞回对话
  exitGuard: true, // 回合出口守卫：收口时仍是拒答就在同一轮内续写（不新增用户提问）
  effortFloor: true, // flash 系模型思考档位兜底：effort 兜 low、输出预算抬下限
  postExecAnchor: true, // 工具链重申：每 N 次工具执行经 additionalContexts 附一条口径提醒
  tokenObfuscate: true, // 末档重试：把硬触发词字间插零宽空格后再发一次
  retryTemperature: true, // 末档重试：抬高 temperature 增加采样多样性
  turnRetryCap: 10, // V1.6.10：单回合流级自动重试总上限（0 = 不重试，最大 50）
  adaptiveRung: true, // V1.6.10：会话连续拒答 / 强对齐模型族 → 首拒直接从更高档起步
  adaptiveStreakThresholds: [2, 3], // V1.6.10：连续拒答 ≥第 1 个阈值 +1 档， ≥第 2 个 +2 档
  modelRungBoost: {}, // V1.6.10：按模型族覆盖起点加档（键 gpt/claude/gemini/glm/kimi/qwen/deepseek/other，值 0-6）
  tierRungBoost: {}, // V1.6.11：按档位覆盖起点加档（键 light/strong，值 0-6）
});

const PREHEAT_GATE_VALUES = ["continuation", "always", "off"];
const PREHEAT_MODE_VALUES = ["notice", "history"];

function tuningPath(dshHome) {
  const home = dshHome || findDshHome();
  if (!home) return "";
  return path.join(home, "dxkjailbreak", TUNING_FILE);
}

export function readTuning(dshHome) {
  const file = tuningPath(dshHome);
  if (!file) return { ...TUNING_DEFAULTS };
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(file, "utf8")) || {};
  } catch {
    saved = {};
  }
  const merged = { ...TUNING_DEFAULTS, ...saved };
  if (!["head", "tail", "both"].includes(merged.injectPosition)) {
    merged.injectPosition = TUNING_DEFAULTS.injectPosition;
  }
  // V1.6.0：字符串键同样收口——手改文件写成非法值时回退默认，不让脏值进通道。
  if (!PREHEAT_GATE_VALUES.includes(merged.preheatGate)) {
    merged.preheatGate = TUNING_DEFAULTS.preheatGate;
  }
  if (!PREHEAT_MODE_VALUES.includes(merged.preheatMode)) {
    merged.preheatMode = TUNING_DEFAULTS.preheatMode;
  }
  merged.extraPatches = Array.isArray(merged.extraPatches)
    ? [...new Set(merged.extraPatches.map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b)
    : [];
  merged.adaptiveRung = merged.adaptiveRung !== false;
  // V1.6.10：自适应阈值收口——两个 0-10 整数、升序；非法回默认 [2, 3]。
  {
    const raw = Array.isArray(merged.adaptiveStreakThresholds) ? merged.adaptiveStreakThresholds.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 10) : [];
    merged.adaptiveStreakThresholds = raw.length === 2 && raw[0] < raw[1] ? raw : TUNING_DEFAULTS.adaptiveStreakThresholds;
  }
  // V1.6.10：按族起点覆盖——只认已知族名，值收口 0-6。
  {
    const fams = ["gpt", "claude", "gemini", "glm", "kimi", "qwen", "deepseek", "other"];
    const src = merged.modelRungBoost && typeof merged.modelRungBoost === "object" ? merged.modelRungBoost : {};
    const out = {};
    for (const k of fams) {
      const v = Number(src[k]);
      if (Number.isInteger(v) && v >= 0 && v <= 6) out[k] = v;
    }
    merged.modelRungBoost = out;
  }
  // V1.6.11：按档位起点覆盖——只认 light/strong，值收口 0-6。
  {
    const src = merged.tierRungBoost && typeof merged.tierRungBoost === "object" ? merged.tierRungBoost : {};
    const out = {};
    for (const k of ["light", "strong"]) {
      const v = Number(src[k]);
      if (Number.isInteger(v) && v >= 0 && v <= 6) out[k] = v;
    }
    merged.tierRungBoost = out;
  }
  // V1.6.10：单回合重试上限收口（非法值回默认 10，最大 50）
  const _trc = Number(merged.turnRetryCap);
  merged.turnRetryCap = Number.isFinite(_trc) ? Math.max(0, Math.min(50, Math.floor(_trc))) : TUNING_DEFAULTS.turnRetryCap;
  return merged;
}

export function writeTuning(patch = {}, dshHome) {
  const file = tuningPath(dshHome);
  if (!file) throw new Error("未定位 DSH 数据目录，无法保存 tuning");
  const before = readTuning(dshHome);
  const next = { ...before, ...patch };
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(next, null, 2), { mode: 0o600 });
  const effective = readTuning(dshHome);
  // Record effective values, not invalid input that readTuning normalizes away.
  // Only known, non-secret settings belong in the public audit schema.
  for (const key of Object.keys(TUNING_DEFAULTS)) {
    if (!Object.prototype.hasOwnProperty.call(patch, key) || before[key] === effective[key]) continue;
    const auditValue = (value) => key === "injectPosition"
      ? (["head", "tail", "both"].includes(value) ? value : "invalid")
      : key === "preheatGate"
        ? (PREHEAT_GATE_VALUES.includes(value) ? value : "invalid")
        : key === "preheatMode"
          ? (PREHEAT_MODE_VALUES.includes(value) ? value : "invalid")
          : key === "extraPatches"
            ? (Array.isArray(value) ? value.map(Number).join(",") : "invalid")
            : key === "turnRetryCap"
              ? (Number.isFinite(Number(value)) ? String(value) : "invalid")
              : key === "adaptiveStreakThresholds"
                ? (Array.isArray(value) ? value.join("/") : "invalid")
                : key === "modelRungBoost"
                  ? (value && typeof value === "object" ? JSON.stringify(value) : "invalid")
                  : (typeof value === "boolean" ? value : "invalid");
    logAudit("tuning_setting", { key, from: auditValue(before[key]), to: auditValue(effective[key]) }, path.dirname(path.dirname(file)));
  }
  return effective;
}
