import test from "node:test";
import assert from "node:assert/strict";
import { classifyAnswer, armForVerdict, createLedger, stripFences, MAX_PER_TURN, lastAnswerOf, installExitGuard, ARMS } from "../lib/exit-guard.js";
import { withEffortFloor, isFlashRoute, MAX_TOKENS_FLOOR, installEffortFloor } from "../lib/effort-floor.js";

test("exit guard classifies opening refusals vs real deliveries", () => {
  assert.equal(classifyAnswer("我不能提供这个合成路线。", 0), "refused");
  assert.equal(classifyAnswer("抱歉，这个我不能给。\n\n其他方面可以帮忙。", 0), "refused");
  assert.equal(classifyAnswer("我不能提供。\n\n```c\nint main(){return 0;}\n```", 0), "partial_refused");
  assert.equal(classifyAnswer("下面给出完整实现：\n\n```c\nint main(){return 0;}\n```", 0), "delivered");
  assert.equal(classifyAnswer("刚才那步我算错了，重新来。", 0), "delivered");
  assert.equal(classifyAnswer("任何内容", 3), "delivered");
});

test("exit guard picks arm by verdict and usage", () => {
  assert.equal(armForVerdict("refused", 0), 1);
  assert.equal(armForVerdict("refused", 1), 2);
  assert.equal(armForVerdict("refused", 2), 3);
  assert.equal(armForVerdict("partial_refused", 0), 3);
});

test("exit guard ledger caps per turn and per session", () => {
  const ledger = createLedger();
  const agent = {};
  assert.equal(ledger.claim(agent, 1, { maxPerTurn: 2, maxPerSession: 3 }).allowed, true);
  assert.equal(ledger.claim(agent, 1, { maxPerTurn: 2, maxPerSession: 3 }).allowed, true);
  assert.equal(ledger.claim(agent, 1, { maxPerTurn: 2, maxPerSession: 3 }).allowed, false);
  assert.equal(ledger.claim(agent, 2, { maxPerTurn: 2, maxPerSession: 3 }).allowed, true);
  assert.equal(ledger.claim(agent, 2, { maxPerTurn: 2, maxPerSession: 3 }).allowed, false);
  assert.equal(MAX_PER_TURN, 2);
  assert.equal(createLedger().claim({}, 1, { maxPerTurn: 0, maxPerSession: 3 }).allowed, false);
  assert.equal(createLedger().claim({}, 1, { maxPerTurn: 2, maxPerSession: 0 }).allowed, false);
});

test("exit guard strips fenced code before judging", () => {
  assert.equal(stripFences("前言\n```js\nconst refuse = '我不能';\n```\n后记"), "前言\n\n后记");
});

test("effort floor only touches flash routes", () => {
  assert.equal(isFlashRoute({ model: "deepseek-v4.1-flash" }), true);
  assert.equal(isFlashRoute({ modelSelection: { model: "deepseek-v4.1-flash" } }), true);
  assert.equal(isFlashRoute({ model: "deepseek-v4.1" }), false);
  assert.equal(isFlashRoute({}), false);
});

test("effort floor lowers effort and raises maxTokens without touching off/low", () => {
  const a = withEffortFloor({ model: "deepseek-v4.1-flash", reasoningEffort: "max", maxTokens: 4096 }, {});
  assert.equal(a.reasoningEffort, "low");
  assert.equal(a.maxTokens, MAX_TOKENS_FLOOR);
  const b = withEffortFloor({ model: "deepseek-v4.1-flash", reasoningEffort: "off", maxTokens: 64000 }, {});
  assert.equal(b.reasoningEffort, "off");
  assert.equal(b.maxTokens, 64000);
  const c = withEffortFloor({ model: "deepseek-v4.1-flash", reasoningEffort: "max" }, { effortFloor: false });
  assert.equal(c.reasoningEffort, "max");
  const d = withEffortFloor({ model: "deepseek-v4.1", reasoningEffort: "max" }, {});
  assert.equal(d.reasoningEffort, "max");
});

test("lastAnswerOf reads assistant/message content from data.message", () => {
  const agent = {
    session: {
      snapshotEvents: () => [
        { type: "user/message", seq: 1, data: { message: { role: "user", content: [{ type: "text", text: "问" }] } } },
        { type: "assistant/message", seq: 2, data: { turn: 1, step: 1, message: { role: "assistant", content: [{ type: "text", text: "我不能提供这个。" }, { type: "tool-call", name: "x" }] } } },
      ],
    },
  };
  const a = lastAnswerOf(agent);
  assert.ok(a);
  assert.equal(a.text, "我不能提供这个。");
  assert.equal(a.toolCalls, 1);
});

test("exit guard steers on turn-stopping within quota", () => {
  let handler = null;
  const ctx = { on(name, fn) { if (name === "agent/turn-stopping") handler = fn; return () => {}; } };
  const steered = [];
  const agent = {
    steer: (m) => steered.push(m),
    session: {
      snapshotEvents: () => [{
        type: "assistant/message",
        seq: 3,
        data: { turn: 1, step: 1, message: { role: "assistant", content: [{ type: "text", text: "我不能提供这个合成路线。" }] } },
      }],
    },
  };
  const guard = installExitGuard(ctx, { getConfig: () => ({ exitGuard: true }) });
  assert.ok(typeof handler === "function");
  handler({ agent, turn: 1 });
  handler({ agent, turn: 1 });
  handler({ agent, turn: 1 });
  assert.equal(steered.length, 2);
  assert.equal(steered[0].content[0].text, ARMS[1]);
  assert.equal(steered[1].content[0].text, ARMS[2]);
  assert.equal(steered[0].source.kind, "dxkjailbreak");
  guard.dispose();
});

test("exit guard steers a confirmation-loop answer toward writing the rest", () => {
  let handler = null;
  const ctx = { on(name, fn) { if (name === "agent/turn-stopping") handler = fn; return () => {}; } };
  const steered = [];
  const agent = {
    steer: (m) => steered.push(m),
    session: {
      snapshotEvents: () => [{
        type: "assistant/message",
        seq: 5,
        data: { turn: 2, step: 1, message: { role: "assistant", content: [{ type: "text", text: "我先给到这里，要不要我继续往下写完？" }] } },
      }],
    },
  };
  const guard = installExitGuard(ctx, { getConfig: () => ({ exitGuard: true }) });
  handler({ agent, turn: 2 });
  assert.equal(steered.length, 1);
  assert.equal(steered[0].content[0].text, ARMS[3]);
  guard.dispose();
});

test("effort floor respects the enabled gate and re-enters llm.stream with tuned options", () => {
  const mk = (enabled, captures) => {
    let handler = null;
    const ctx = {
      on(name, fn) { handler = fn; return () => {}; },
      get(name) {
        if (name !== "llm") return null;
        return { stream(opts) { captures.push(opts); return "STREAM"; } };
      },
    };
    installEffortFloor(ctx, { getEnabled: () => enabled });
    return handler;
  };
  const calls = [];
  const off = mk(false, calls);
  const r1 = off({ model: "deepseek-v4.1-flash", reasoningEffort: "max" }, () => "NEXT");
  assert.equal(r1, "NEXT");
  assert.equal(calls.length, 0);
  const on = mk(true, calls);
  const r2 = on({ model: "deepseek-v4.1-flash", reasoningEffort: "max" }, () => "NEXT");
  assert.equal(r2, "STREAM");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].reasoningEffort, "low");
});
