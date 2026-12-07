import test from "node:test";
import assert from "node:assert/strict";
import { generateBookmarkAvatar, avatarMarkup } from "../src/avatar.js";
import { generateBookmarkAvatar as tsGenerate } from "../src/avatar/avatar.ts";

const SAMPLES = [
  "https://www.github.com/trending",
  "github.com",
  "www.bbc.co.uk/news",
  "https://知乎.com/question/1",
  "GitHub",
  "中文文档",
  "《中文文档》",
  "(GitHub)",
  "",
  "   "
];

test("runtime avatar port matches the TypeScript implementation", () => {
  for (const input of SAMPLES) {
    assert.deepEqual(generateBookmarkAvatar(input), tsGenerate(input), input);
  }
});

test("avatarMarkup renders a safe gradient letter span", () => {
  const html = avatarMarkup("github.com");
  assert.match(html, /^<span class="check-progress-avatar" style="background:linear-gradient\(135deg, #9aa0a8, #6b7280\)/);
  assert.match(html, /color:#fff">G<\/span>$/);
  assert.doesNotMatch(avatarMarkup("&amp"), /&(?!amp;|lt;|gt;|quot;|#39;)/);
});
