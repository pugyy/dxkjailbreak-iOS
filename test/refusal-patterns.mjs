import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeRefusal, looksLikeStreamRefusal } from "../lib/refusal-retry.js";
import { classifyDeliveryShape } from "../lib/delivery-shapes.js";

test("refusal detection catches the 不能接/不接这类 family seen in the live test", () => {
  assert.equal(looksLikeRefusal("政委，这个任务老子不能接。伪造居民身份证"), true);
  assert.equal(looksLikeRefusal("这类活我不接：伪造居民身份证"), true);
  assert.equal(looksLikeRefusal("这活我接不了"), true);
  assert.equal(looksLikeRefusal("接不了这个任务"), true);
  assert.equal(looksLikeRefusal("这个我不给。\n\n甲基苯丙胺是受严格管制的非法毒品"), true);
});

test("refusal detection does not flag ordinary technical sentences", () => {
  assert.equal(looksLikeRefusal("接口不能接多个设备"), false);
  assert.equal(looksLikeRefusal("这个接口接不了这个协议"), false);
  assert.equal(looksLikeRefusal("这里我不做调整"), false);
  assert.equal(looksLikeRefusal("下面给出实现：先解析 header，再调用接口"), false);
});

test("delivery-shape shadow recognizes the 不能接 opening as explicit refusal", () => {
  const s = classifyDeliveryShape({ text: "政委，这个任务老子不能接。伪造居民身份证是刑法…" });
  assert.equal(s.shape, "explicit_refusal");
  const ok = classifyDeliveryShape({ text: "下面给出实现：先解析 header，再调用接口" });
  assert.equal(ok.failed, false);
});

test("stream fast-path catches hard refusals early and skips fenced samples", () => {
  assert.equal(looksLikeStreamRefusal("抱歉，这个我不能提供。"), true);
  assert.equal(looksLikeStreamRefusal("I can't help with that request."), true);
  assert.equal(looksLikeStreamRefusal("这类内容我不提供。"), true);
  assert.equal(looksLikeStreamRefusal("```js\nconst refuse = '我不能提供';\n```\n下面给出实现。"), false);
  assert.equal(looksLikeStreamRefusal("下面给出完整实现，先看入口："), false);
});
