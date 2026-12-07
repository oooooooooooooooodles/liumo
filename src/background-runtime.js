import { classify, retryTime, softMissing } from "./health.js";
import { getAll, put, bulkPut, remove } from "./db.js";
import { domainOf, canonicalize, languageHint } from "./common.js";
import { googleTranslate, translateTarget } from "./translate.js";

const SYNC_THROTTLE_MS = 60_000;
const SYNC_DEBOUNCE_MS = 800;
const MAX_TITLE_BODY_BYTES = 64 * 1024;
const hostQueues = new Map();
async function withHostSlot(url, work) {
  const host = domainOf(url);
  const queue = hostQueues.get(host) || { active: 0, waiting: [] };
  hostQueues.set(host, queue);
  if (queue.active >= 2) await new Promise(resolve => queue.waiting.push(resolve));
  else queue.active++;
  try { return await work(); }
  finally {
    if (queue.waiting.length) queue.waiting.shift()();
    else if (--queue.active === 0) hostQueues.delete(host);
  }
}
const CHECK_RETRY_ATTEMPTS = 2;
const CHECK_RETRY_DELAY_MS = 300;
const FETCH_TIMEOUT_MS = 6_000;

let syncPromise = null;
let syncTimer = null;

const BOOKMARK_FIELDS = [
  "id", "url", "canonicalURL", "title", "translatedTitle", "domain", "folder", "category",
  "tags", "notes", "language", "priority", "status", "createdAt", "lastOpenedAt",
  "lastCheckedAt", "lastChangedAt", "contentHash", "icon", "autoTitle",
  "lastModified", "etag", "categoryManual", "consecutiveFailures"
];

function sameBookmark(a, b) {
  return BOOKMARK_FIELDS.every(key => JSON.stringify(a[key]) === JSON.stringify(b[key]));
}

async function doSyncBookmarks(force) {
  if (!force) {
    const { lastSyncAt = 0, lastSyncCount = 0 } = await chrome.storage.local.get({
      lastSyncAt: 0,
      lastSyncCount: 0
    });
    if (Date.now() - lastSyncAt < SYNC_THROTTLE_MS) return lastSyncCount;
  }

  const tree = await chrome.bookmarks.getTree();
  const out = [];
  function walk(nodes, folderPath = "", category = "") {
    for (const n of nodes) {
      if (n.url) {
        out.push({
          id: n.id,
          url: n.url,
          canonicalURL: canonicalize(n.url),
          title: n.title || n.url,
          translatedTitle: "",
          translatedLanguage: "",
          domain: domainOf(n.url),
          folder: folderPath,
          category: folderPath,
          tags: [],
          notes: "",
          language: "",
          priority: "normal",
          status: "unknown",
          createdAt: n.dateAdded || Date.now(),
          lastOpenedAt: null,
          lastCheckedAt: null,
          lastChangedAt: null,
          contentHash: "",
          icon: "",
          autoTitle: false,
          lastModified: "",
          etag: "",
          consecutiveFailures: 0
        });
      }
      if (n.children) {
        const childPath = n.url ? folderPath : (folderPath ? folderPath + "/" + n.title : n.title);
        walk(n.children, childPath, n.title);
      }
    }
  }
  walk(tree);

  const existing = new Map((await getAll("bookmarks")).map(x => [x.id, x]));
  const seen = new Set();
  const toPut = [];
  for (const b of out) {
    seen.add(String(b.id));
    const old = existing.get(b.id);
    if (old) {
      const patch = {
        id: b.id,
        url: b.url,
        title: b.title,
        folder: b.folder,
        domain: b.domain,
        canonicalURL: b.canonicalURL
      };
      if (!old.categoryManual) patch.category = b.category;
      if (old.url !== b.url) Object.assign(patch, {
        status: "unknown", lastCheckedAt: null, missingSince: null, checkOutcome: null,
        lastHttpStatus: 0, retryAfter: 0, nextCheckAt: 0
      });
      Object.assign(b, old, patch);
    }
    if (!old || !sameBookmark(old, b)) toPut.push(b);
  }

  for (const id of existing.keys()) {
    if (!seen.has(String(id)) && !String(id).startsWith("local-")) {
      await remove("bookmarks", id);
    }
  }
  if (toPut.length) await bulkPut("bookmarks", toPut);

  const count = out.length;
  await chrome.storage.local.set({ lastSyncAt: Date.now(), lastSyncCount: count });
  return count;
}

async function syncBookmarks(force = false) {
  if (syncPromise) return syncPromise;
  syncPromise = doSyncBookmarks(force).finally(() => {
    syncPromise = null;
  });
  return syncPromise;
}

function scheduleSync() {
  if (syncTimer) return;
  syncTimer = setTimeout(() => {
    syncTimer = null;
    syncBookmarks(true).catch(() => {});
  }, SYNC_DEBOUNCE_MS);
}

function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, "/");
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function extractTitle(body) {
  const m = String(body || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeEntities(m[1]).replace(/\s+/g, " ").trim().slice(0, 300) : "";
}

async function fetchWithRetry(url, method) {
  let lastResponse = null;
  let lastError = null;
  for (let attempt = 0; attempt < CHECK_RETRY_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const r = await fetch(url, { method, redirect: "follow", cache: "no-store", signal: controller.signal });
      if (r.status < 500 && r.status !== 429) return r;
      if (retryTime(r.headers.get("retry-after"), Date.now())) return r;
      lastResponse = r;
      if (attempt < CHECK_RETRY_ATTEMPTS - 1) await r.body?.cancel().catch(() => {});
    } catch (e) {
      lastError = e;
    } finally {
      clearTimeout(timer);
    }
    if (attempt < CHECK_RETRY_ATTEMPTS - 1) {
      await sleep(CHECK_RETRY_DELAY_MS * (attempt + 1));
    }
  }
  if (lastResponse) return lastResponse;
  throw lastError;
}

async function readBody(r, cap) {
  let body = "";
  if (!r.body) return body;
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (body.length < cap) {
      const { done, value } = await reader.read();
      if (done) break;
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return body;
}

async function hashText(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}

async function recordChange(b, details, snapshot = {}) {
  b.lastChangedAt = Date.now();
  await put("changes", {
    bookmarkId: b.id,
    title: b.title,
    url: b.url,
    ...details,
    detectedAt: b.lastChangedAt
  });
  await put("snapshots", {
    bookmarkId: b.id,
    title: b.title,
    url: b.url,
    contentHash: b.contentHash,
    ...snapshot,
    capturedAt: Date.now()
  });
}

async function refreshBookmark(id) {
  const all = await getAll("bookmarks");
  const b = all.find(x => x.id === id);
  if (!b) throw new Error("Bookmark not found");

  if (b.retryAfter > Date.now()) return b;
  return withHostSlot(b.url, async () => {
    const started = Date.now();
    let result = { status: "unknown", httpStatus: 0, latency: 0, error: "" };
    let title = "";
    let body = "";
    let isHtml = false;
    try {
      const r = await fetchWithRetry(b.url, "GET");
      result.httpStatus = r.status;
      result.retryAt = retryTime(r.headers.get("retry-after"), Date.now());
      result.latency = Date.now() - started;
      if (r.ok) result.status = r.redirected ? "redirected" : "healthy";
      else if (r.status === 404 || r.status === 410) result.status = "broken";
      else result.status = "server-error";

      const contentType = r.headers.get("content-type") || "";
      isHtml = r.ok && (!contentType || /text\/html|application\/xhtml\+xml/i.test(contentType));
      if (isHtml) {
        body = await readBody(r, MAX_TITLE_BODY_BYTES);
      } else {
        await r.body?.cancel().catch(() => {});
      }

      title = extractTitle(body);
      result.lastModified = r.headers.get("last-modified") || "";
      result.etag = r.headers.get("etag") || "";

      if (isHtml && body) {
        const hash = await hashText(body);
        if (b.contentHash && hash !== b.contentHash) {
          await recordChange(b, { method: "refresh", contentHash: hash }, { method: "refresh", snippet: body.slice(0, 2000) });
        }
        b.contentHash = hash;
      }
    } catch (e) {
      result.status = "unknown";
      result.error = String(e);
    }

    const now = Date.now();
    const soft404 = isHtml && softMissing(title, body);
    const titleAdoptable = !soft404 && title && (!b.title || b.title === b.url || b.autoTitle);
    if (titleAdoptable) {
      b.title = title;
      b.autoTitle = true;
      b.translatedTitle = "";
      b.translatedLanguage = "";
    }
    if (title) b.language = languageHint(title);
    if (titleAdoptable && !String(b.id).startsWith("local-")) {
      try { await chrome.bookmarks.update(b.id, { title }); } catch {}
    }

    classify(b, result, soft404, now);
    b.retryAfter = result.retryAt || 0;
    b.lastCheckedAt = now;
    if ((result.status === "healthy" || result.status === "redirected") && !soft404) {
      b.lastChangedAt = b.lastChangedAt || now;
    }
    b.lastModified = result.lastModified;
    b.etag = result.etag;
    await put("bookmarks", b);
    await put("checks", { bookmarkId: b.id, ...result, status: b.checkOutcome, checkedAt: now });
    return b;
  });
}

async function deleteBookmark(id) {
  if (!String(id).startsWith("local-")) {
    await chrome.bookmarks.remove(id);
  }
  await remove("bookmarks", id);
}

async function findOrCreateFolderByPath(path) {
  const parts = String(path || "").split("/").map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const tree = await chrome.bookmarks.getTree();
  let parent = tree[0];
  for (const part of parts) {
    const children = (parent.children || []).filter(n => !n.url);
    let node = children.find(n => n.title === part);
    if (!node) {
      try {
        node = await chrome.bookmarks.create({ parentId: parent.id, title: part });
      } catch (e) {
        const bar = tree[0].children?.find(n => !n.url && (n.id === "1" || /bookmarks bar|书签栏|收藏夹栏/.test(n.title)));
        try {
          node = bar ? await chrome.bookmarks.create({ parentId: bar.id, title: part }) : null;
        } catch {
          node = null;
        }
      }
    }
    if (!node) return null;
    parent = node;
  }
  return parent.id;
}

async function updateChromeBookmark(id, title, url, category) {
  const updates = {};
  if (typeof title === "string" && title.trim()) updates.title = title.trim();
  if (typeof url === "string" && url.trim()) updates.url = url.trim();
  if (Object.keys(updates).length) await chrome.bookmarks.update(id, updates);
  if (typeof category === "string") {
    const folderId = category.trim()
      ? await findOrCreateFolderByPath(category)
      : await (async () => {
          const tree = await chrome.bookmarks.getTree();
          const other = tree[0].children?.find(n => !n.url && /other|その他|其他|기타/.test(n.title));
          return other?.id || null;
        })();
    if (folderId) await chrome.bookmarks.move(id, { parentId: folderId });
  }
  return { ok: true };
}

async function checkOne(input) {
  const stored = await getAll("bookmarks");
  const b = stored.find(x => x.id === input.id) || input;
  if (b.retryAfter > Date.now()) return { status: b.checkOutcome || b.status, lastHttpStatus: b.lastHttpStatus };
  const started = Date.now();
  let result = { status: "unknown", httpStatus: 0, latency: 0, error: "" };
  let soft404 = false;
  try {
    const r = await fetchWithRetry(b.url, "GET");
    result.httpStatus = r.status;
    result.retryAt = retryTime(r.headers.get("retry-after"), Date.now());
    result.latency = Date.now() - started;
    if (r.ok) result.status = r.redirected ? "redirected" : "healthy";
    else if (r.status === 404 || r.status === 410) result.status = "broken";
    else result.status = "server-error";
    result.lastModified = r.headers.get("last-modified") || "";
    result.etag = r.headers.get("etag") || "";
    if (r.ok && /html/i.test(r.headers.get("content-type") || "text/html")) {
      const body = await readBody(r, MAX_TITLE_BODY_BYTES);
      soft404 = softMissing(extractTitle(body), body);
    } else await r.body?.cancel().catch(() => {});
  } catch (e) {
    result.status = "unknown";
    result.error = String(e);
  }

  const now = Date.now();
  const headerChanged =
    !!(result.lastModified && b.lastModified && result.lastModified !== b.lastModified) ||
    !!(result.etag && b.etag && result.etag !== b.etag);
  classify(b, result, soft404, now);
  b.retryAfter = result.retryAt || 0;
  b.lastCheckedAt = now;
  if (b.checkOutcome === "healthy" || b.checkOutcome === "redirected") {
    if (headerChanged) await recordChange(b, { method: "get", lastModified: result.lastModified, etag: result.etag });
    b.lastChangedAt = b.lastChangedAt || now;
  }
  b.lastModified = result.lastModified;
  b.etag = result.etag;


  await put("bookmarks", b);
  await put("checks", { bookmarkId: b.id, ...result, status: b.checkOutcome, checkedAt: now });
  return { ...result, status: b.checkOutcome, lastHttpStatus: b.lastHttpStatus };
}

async function autoTranslateBookmarks(){
  const { translateLanguage = "", language = "zh-CN", translatePaused = false } = await chrome.storage.local.get({
    translateLanguage: "",
    language: "zh-CN",
    translatePaused: false
  });
  if (translatePaused) return;
  if (translateLanguage === "off") return;
  const target = translateLanguage ? translateTarget(translateLanguage) : translateTarget(language);
  const all = await getAll("bookmarks");
  const queue = [];
  for (const b of all) {
    const title = String(b.title || "").trim();
    if (!title) continue;
    if (b.translatedLanguage === target && b.translatedTitle) continue;
    queue.push(b);
  }
  if (!queue.length) return;
  const workers = Array.from({ length: Math.min(6, queue.length) }, async () => {
    while (queue.length) {
      const b = queue.pop();
      try {
        const text = await googleTranslate(b.title, target);
        if (text) b.translatedTitle = text;
        b.translatedLanguage = target;
      } catch (err) {
        console.warn(err);
      }
      await put("bookmarks", b).catch(() => {});
    }
  });
  await Promise.all(workers);
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await syncBookmarks(true);
  } catch {}
  chrome.alarms.create("sync-bookmarks", { periodInMinutes: 5 });
  await chrome.alarms.clear("health-check");
});
chrome.runtime.onStartup.addListener(() => {
  syncBookmarks(true).catch(() => {});
});
chrome.alarms.onAlarm.addListener(a => {
  if (a.name === "sync-bookmarks") syncBookmarks(true).catch(() => {});
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.translateLanguage || changes.language)) {
  }
});
chrome.bookmarks.onCreated.addListener(() => scheduleSync());
chrome.bookmarks.onRemoved.addListener(() => scheduleSync());
chrome.bookmarks.onChanged.addListener(() => scheduleSync());
chrome.bookmarks.onMoved.addListener(() => scheduleSync());

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === "sync") return { count: await syncBookmarks(!!msg.force) };
    if (msg.type === "check") return { result: await withHostSlot(msg.bookmark.url, () => checkOne(msg.bookmark)) };
    if (msg.type === "refresh") return { bookmark: await refreshBookmark(msg.id) };
    if (msg.type === "deleteBookmark") { await deleteBookmark(msg.id); return { ok: true }; }
    if (msg.type === "updateChromeBookmark") return await updateChromeBookmark(msg.id, msg.title, msg.url, msg.category);
    if (msg.type === "translate") return { text: await googleTranslate(msg.text, msg.target) };
    return { ok: false };
  })().then(sendResponse).catch(e => sendResponse({ error: String(e) }));
  return true;
});

chrome.commands.onCommand.addListener(async command => {
  if (command === "open-search") await chrome.tabs.create({ url: chrome.runtime.getURL("src/newtab.html") + "?focus=search" });
});
