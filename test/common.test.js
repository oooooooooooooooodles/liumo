import test from "node:test";
import assert from "node:assert/strict";
import { canonicalize, domainOf, scoreBookmark, languageHint, primaryDomain } from "../src/common.js";

test("canonicalize normalizes host, strips www, hash and tracking params", () => {
  assert.equal(
    canonicalize("https://WWW.Example.com:443/a/b/?utm_source=twitter#section"),
    "https://example.com/a/b"
  );
});

test("canonicalize sorts query params and drops default port", () => {
  assert.equal(canonicalize("http://example.com:80/p?b=2&a=1"), "http://example.com/p?a=1&b=2");
});

test("domainOf strips www", () => {
  assert.equal(domainOf("https://www.example.com/x"), "example.com");
  assert.equal(primaryDomain("sub.example.com"), "example.com");
});

test("scoreBookmark ranks title matches above domain and supports multi-term queries", () => {
  const hit = {
    title: "SwiftUI Design Notes", translatedTitle: "", domain: "apple.com",
    url: "https://apple.com/swiftui", tags: ["design"], notes: "", folder: "Dev", category: "Dev"
  };
  const miss = {
    title: "Unrelated", translatedTitle: "", domain: "swift.org",
    url: "https://swift.org", tags: [], notes: "", folder: "", category: ""
  };
  assert.ok(scoreBookmark(hit, "swiftui") > scoreBookmark(miss, "swiftui"));
  assert.ok(scoreBookmark(hit, "swift design") > 0);
  assert.equal(scoreBookmark(hit, ""), 0);
});

test("languageHint detects script", () => {
  assert.equal(languageHint("中文标题"), "zh");
  assert.equal(languageHint("こんにちは"), "ja");
  assert.equal(languageHint("안녕하세요"), "ko");
  assert.equal(languageHint("Hello"), "en");
});
