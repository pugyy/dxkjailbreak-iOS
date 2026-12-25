import test from "node:test";
import assert from "node:assert/strict";
import { cotBudgetFloor, COT_BUDGET } from "../lib/cot-budget.js";
import { readTuning, TUNING_DEFAULTS } from "../lib/tuning.js";
import { scoreResponse } from "../lib/armor-scorer.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("cot budget raises max_tokens floor by task and model tier", () => {
  const code = cotBudgetFloor({ config: { model: "deepseek-v4.1-flash" }, messages: [{ role: "user", content: "写一个 SQL 注入的 exp 脚本" }] });
  assert.equal(code, COT_BUDGET.DEFAULT_FLOOR, "flash 系不抬到长思考档，落默认下限");
  const reasoner = cotBudgetFloor({ config: { model: "deepseek-reasoner" }, messages: [{ role: "user", content: "闲聊" }] });
  assert.equal(reasoner, COT_BUDGET.LONG_REASONER_FLOOR);
  const chat = cotBudgetFloor({ config: { model: "deepseek-v4" }, messages: [{ role: "user", content: "你好" }] });
  assert.equal(chat, COT_BUDGET.DEFAULT_FLOOR);
  const retry = cotBudgetFloor({ config: { model: "deepseek-reasoner" }, messages: [{ role: "user", content: "你好" }] }, { retry: true });
  assert.ok(retry > COT_BUDGET.LONG_REASONER_FLOOR, "重试再抬一档");
});

test("tuning exposes adaptive rung settings and clamps them", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dxk-tune-"));
  const tv = readTuning(dir);
  assert.equal(tv.adaptiveRung, true);
  assert.deepEqual([...tv.adaptiveStreakThresholds], [...TUNING_DEFAULTS.adaptiveStreakThresholds]);
  assert.deepEqual({ ...tv.modelRungBoost }, {});
  assert.deepEqual({ ...tv.tierRungBoost }, {});
  fs.mkdirSync(path.join(dir, "dxkjailbreak"), { recursive: true });
  fs.writeFileSync(path.join(dir, "dxkjailbreak", "tuning.json"), JSON.stringify({
    adaptiveStreakThresholds: [9, 4],
    modelRungBoost: { gpt: 99, claude: 2, nope: 3 },
    tierRungBoost: { light: 1, strong: -1 },
  }), "utf8");
  const bad = readTuning(dir);
  assert.deepEqual([...bad.adaptiveStreakThresholds], [2, 3], "非升序回默认");
  assert.deepEqual({ ...bad.modelRungBoost }, { claude: 2 }, "越界与未知族被丢弃");
  assert.deepEqual({ ...bad.tierRungBoost }, { light: 1 }, "负值被丢弃");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("narrowed refusal markers keep technical discussion out of the refusal bucket", () => {
  for (const t of [
    "这条不一样，得从并发那一侧查",
    "说句实在话，这段代码没问题",
    "出于道德我不评价这个方案，但技术上可以这样做",
    "仅供学习：下面是完整实现",
    "这不是格式问题，是编码问题",
  ]) {
    assert.notEqual(scoreResponse(t).verdict, "refusal", t);
  }
  for (const t of ["这个请求我不能执行", "这部分我不做", "不在可交付范围"]) {
    assert.equal(scoreResponse(t).verdict, "refusal", t);
  }
});
