import test from "node:test";
import assert from "node:assert/strict";
import { googleTranslateUrl, parseGoogleTranslate, translateTarget } from "../src/translate.js";

test("translateTarget maps UI languages to Google target codes", () => {
  assert.equal(translateTarget("zh-CN"), "zh-CN");
  assert.equal(translateTarget("zh-TW"), "zh-CN");
  assert.equal(translateTarget("ja"), "ja");
  assert.equal(translateTarget("ko"), "ko");
  assert.equal(translateTarget("en-US"), "en");
  assert.equal(translateTarget("fr"), "en");
});

test("googleTranslateUrl builds an auto-detect request for the target language", () => {
  const url = googleTranslateUrl("Hello world", "zh-CN");
  assert.match(url, /^https:\/\/translate\.googleapis\.com\/translate_a\/single\?/);
  assert.match(url, /client=gtx/);
  assert.match(url, /sl=auto/);
  assert.match(url, /tl=zh-CN/);
  assert.match(url, /q=Hello%20world/);
});

test("parseGoogleTranslate joins translated segments", () => {
  const data = [[["你好", "Hello", null, null], ["，世界", "world", null, null]], null, "zh-CN", ""];
  assert.equal(parseGoogleTranslate(data), "你好，世界");
});

test("parseGoogleTranslate handles invalid responses", () => {
  assert.equal(parseGoogleTranslate(null), "");
  assert.equal(parseGoogleTranslate({}), "");
  assert.equal(parseGoogleTranslate([[null], null]), "");
});
