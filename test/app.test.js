import test from "node:test";
import assert from "node:assert/strict";
import { duplicateGroups, searchBookmarks, bookmarkCategory, sortBookmarks, faviconMarkup } from "../src/app.js";

function base(over = {}) {
  return {
    id: "1", url: "https://example.com/a", canonicalURL: "https://example.com/a", title: "Alpha",
    translatedTitle: "", domain: "example.com", folder: "Dev", category: "Dev", tags: [], notes: "",
    language: "", priority: "normal", status: "healthy", createdAt: 1000, lastOpenedAt: 2000,
    lastCheckedAt: null, lastChangedAt: null, contentHash: "",
    ...over
  };
}

test("duplicateGroups merges www and bare host", () => {
  const a = base({ id: "1" });
  const b = base({ id: "2", url: "https://www.example.com/a" });
  const groups = duplicateGroups([a, b]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 2);
  assert.equal(groups[0].key, "https://example.com/a");
});

test("duplicateGroups groups URLs sharing the same canonical form", () => {
  const a = base({ id: "1", canonicalURL: undefined, url: "https://example.com/a?utm_source=x" });
  const b = base({ id: "2", canonicalURL: undefined, url: "https://example.com/a" });
  const groups = duplicateGroups([a, b]);
  assert.equal(groups.length, 1);
});

test("searchBookmarks ranks relevance when no sort is requested", async () => {
  const a = base({ id: "1", title: "SwiftUI Crash Course" });
  const b = base({ id: "2", title: "Nothing", domain: "swift.org", url: "https://swift.org" });
  const items = await searchBookmarks("swift", {}, [a, b]);
  assert.equal(items[0].id, "1");
});

test("searchBookmarks applies explicit sort after relevance", async () => {
  const a = base({ id: "1", title: "Zeta SwiftUI", lastOpenedAt: 100 });
  const b = base({ id: "2", title: "Alpha SwiftUI", lastOpenedAt: 200 });
  const items = await searchBookmarks("swift", { sort: "title-asc" }, [a, b]);
  assert.equal(items[0].id, "2");
});

test("searchBookmarks filters status and category", async () => {
  const items = [
    base({ id: "1", status: "broken", category: "Dev" }),
    base({ id: "2", status: "healthy", category: "Design" })
  ];
  const broken = await searchBookmarks("", { status: "broken" }, items);
  assert.equal(broken.length, 1);
  assert.equal(broken[0].id, "1");
  const design = await searchBookmarks("", { category: "Design" }, items);
  assert.equal(design.length, 1);
});

test("bookmarkCategory falls back to folder for Chrome bookmarks", () => {
  assert.equal(bookmarkCategory({ id: "5", folder: "Work" }), "Work");
  assert.equal(bookmarkCategory({ id: "local-1", folder: "Work" }), "");
  assert.equal(bookmarkCategory({ id: "5", category: "Manual", folder: "Work" }), "Manual");
});

test("sortBookmarks sorts by title", () => {
  const sorted = sortBookmarks([
    base({ id: "1", title: "Zeta" }),
    base({ id: "2", title: "Alpha" })
  ], "title-asc");
  assert.equal(sorted[0].id, "2");
});

test("faviconMarkup renders a gradient fallback avatar behind the favicon", () => {
  const html = faviconMarkup("", "github.com", "GitHub");
  assert.match(html, /<div class="favicon" style="background:linear-gradient\(135deg, #9aa0a8, #6b7280\)/);
  assert.match(html, /<span class="favicon-letter" style="color:#fff">G<\/span>/);
  assert.match(html, /<img class="favicon-img"/);
  assert.match(html, /src="https:\/\/github\.com\/apple-touch-icon\.png"/);
  assert.match(html, /data-fallback-src1="https:\/\/www\.google\.com\/s2\/favicons\?domain=github\.com&amp;sz=128"/);
  assert.match(html, /data-fallback-src2="https:\/\/github\.com\/favicon\.ico"/);
});

test("faviconMarkup prefers the title for the fallback letter", () => {
  const html = faviconMarkup("", "github.com", "OpenAI Docs");
  assert.match(html, /<span class="favicon-letter" style="color:#fff">O<\/span>/);
});

test("faviconMarkup puts the custom icon first in the fallback chain", () => {
  const html = faviconMarkup("https://example.com/icon.png", "github.com", "GitHub");
  assert.match(html, /src="https:\/\/example\.com\/icon\.png"/);
  assert.match(html, /data-fallback-src1="https:\/\/github\.com\/apple-touch-icon\.png"/);
  assert.match(html, /data-fallback-src2="https:\/\/www\.google\.com\/s2\/favicons\?domain=github\.com&amp;sz=128"/);
  assert.match(html, /data-fallback-src3="https:\/\/github\.com\/favicon\.ico"/);
});
