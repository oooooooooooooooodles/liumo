import test from "node:test";
import assert from "node:assert/strict";
import { generateBookmarkAvatar } from "../src/avatar/avatar.ts";

test("generateBookmarkAvatar extracts the registrable name from a full URL", () => {
  const avatar = generateBookmarkAvatar("https://www.github.com/trending");
  assert.equal(avatar.char, "G");
  assert.equal(avatar.backgroundStyle, "linear-gradient(135deg, #9aa0a8, #6b7280)");
});

test("generateBookmarkAvatar accepts a bare domain", () => {
  assert.equal(generateBookmarkAvatar("github.com").char, "G");
  assert.equal(generateBookmarkAvatar("www.example.org").char, "E");
});

test("generateBookmarkAvatar accepts plain text titles", () => {
  assert.equal(generateBookmarkAvatar("GitHub").char, "G");
  assert.equal(generateBookmarkAvatar("   react docs   ").char, "R");
});

test("generateBookmarkAvatar supports Chinese characters", () => {
  assert.equal(generateBookmarkAvatar("中文文档").char, "中");
  assert.equal(generateBookmarkAvatar("https://知乎.com/question/1").char, "知");
});

test("generateBookmarkAvatar strips punctuation from the fallback letter", () => {
  assert.equal(generateBookmarkAvatar("《中文文档》").char, "中");
  assert.equal(generateBookmarkAvatar("(GitHub)").char, "G");
  assert.equal(generateBookmarkAvatar("Hello, world!").char, "H");
  assert.equal(generateBookmarkAvatar("12345").char, "1");
  assert.equal(generateBookmarkAvatar("!!!(((").char, "?");
});

test("generateBookmarkAvatar falls back to ? for empty or invalid input", () => {
  assert.equal(generateBookmarkAvatar("").char, "?");
  assert.equal(generateBookmarkAvatar("   ").char, "?");
});

test("generateBookmarkAvatar prefers the meaningful label for multi-part TLDs", () => {
  assert.equal(generateBookmarkAvatar("https://www.bbc.co.uk/news").char, "B");
  assert.equal(generateBookmarkAvatar("https://sub.example.com/path").char, "E");
});

test("generateBookmarkAvatar produces a stable gray gradient", () => {
  const first = generateBookmarkAvatar("https://www.github.com/trending");
  const second = generateBookmarkAvatar("https://www.github.com/trending");
  assert.equal(first.char, second.char);
  assert.equal(first.backgroundStyle, second.backgroundStyle);
});

test("generateBookmarkAvatar always uses the neutral gray gradient", () => {
  for (const input of ["github.com", "google.com", "维基百科", "localhost", "not a url"]) {
    assert.equal(generateBookmarkAvatar(input).backgroundStyle, "linear-gradient(135deg, #9aa0a8, #6b7280)");
  }
});
