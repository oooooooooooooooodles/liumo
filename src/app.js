import { initSelects } from "./components/select.js";
import { getAll, get, put, remove } from "./db.js";
import { domainOf, canonicalize, escapeHTML, scoreBookmark } from "./common.js";
import { t } from "./i18n.js";
import { icon } from "./icons.js";
import { generateBookmarkAvatar } from "./avatar.js";

const sorters={
  "created-desc":(a,b)=>(b.createdAt||0)-(a.createdAt||0),
  "created-asc":(a,b)=>(a.createdAt||0)-(b.createdAt||0),
  "last-opened":(a,b)=>(b.lastOpenedAt||0)-(a.lastOpenedAt||0),
  "title-asc":(a,b)=>(a.translatedTitle||a.title||"").localeCompare(b.translatedTitle||b.title||"",undefined,{numeric:true,sensitivity:"base"}),
  "title-desc":(a,b)=>(b.translatedTitle||b.title||"").localeCompare(a.translatedTitle||a.title||"",undefined,{numeric:true,sensitivity:"base"}),
  "domain-asc":(a,b)=>(a.domain||"").localeCompare(b.domain||"",undefined,{numeric:true}),
  "domain-desc":(a,b)=>(b.domain||"").localeCompare(a.domain||"",undefined,{numeric:true})
};

export function sortBookmarks(items, sort) {
  if (sort && sorters[sort]) return [...items].sort(sorters[sort]);
  return items;
}

export async function getBookmarks(){ return getAll("bookmarks"); }

export async function updateBookmark(id, patch) {
  const all=await getAll("bookmarks"); const b=all.find(x=>x.id===id);
  if(!b) return;
  Object.assign(b,patch); await put("bookmarks",b); return b;
}

export async function deleteLocalBookmark(id){ return remove("bookmarks",id); }

export async function searchBookmarks(q, filters={}, all) {
  const source=all || await getBookmarks();
  let items=source.filter(b=>{
    if(filters.status && b.status!==filters.status) return false;
    const cat=bookmarkCategory(b);
    if(filters.category==="__none__") { if(cat) return false; }
    else if(filters.category && cat!==filters.category) return false;
    return true;
  });
  if(q) items=items.map(b=>({...b,_score:scoreBookmark(b,q)})).filter(b=>b._score>0).sort((a,b)=>b._score-a._score);
  else items.sort((a,b)=>(b.lastOpenedAt||0)-(a.lastOpenedAt||0));
  if(filters.sort) items=sortBookmarks(items,filters.sort);
  return items;
}

export function isAccessible(status) {
  return status === "healthy" || status === "redirected";
}

export function healthLabel(b) {
  const status = b.checkOutcome || b.status || "unknown";
  return t("status." + (status === "server-error" ? "serverError" : status)) +
    (b.lastHttpStatus >= 400 ? " · " + Number(b.lastHttpStatus) : "");
}
export async function stats(all) {
  const items=all || await getBookmarks();
  return {
    total:items.length,
    healthy:items.filter(x=>x.status==="healthy").length,
    broken:items.filter(x=>x.lastCheckedAt && !isAccessible(x.checkOutcome || x.status)).length,
    duplicates: duplicateGroups(items).reduce((n,g)=>n+g.items.length-1,0)
  };
}

export function duplicateGroups(items) {
  const map=new Map();
  for(const b of items) {
    const k=b.canonicalURL||canonicalize(b.url);
    if(!k) continue;
    if(!map.has(k)) map.set(k,[]);
    map.get(k).push(b);
  }
  return [...map.values()].filter(g=>g.length>1).map(items=>({key:items[0].canonicalURL||canonicalize(items[0].url),items}));
}

export function bookmarkCategory(b) {
  if (b.category) return b.category;
  return String(b.id||"").startsWith("local-") ? "" : (b.folder || "");
}

export function categoryShortName(cat) {
  return String(cat||"").split("/").filter(Boolean).pop() || cat || "";
}

export function renderBookmark(b, options={}) {
  const menuId = "bookmark-menu-" + crypto.randomUUID();
  return `<article class="bookmark-card" data-id="${escapeHTML(b.id)}" tabindex="0">
    ${faviconMarkup(b.icon, b.domain, b.translatedTitle || b.title, options)}
    <div class="bookmark-main">
      <div class="bookmark-title">${escapeHTML(b.translatedTitle||b.title)}</div>
      <div class="bookmark-domain">${escapeHTML(b.domain)}</div>
      <div class="bookmark-meta">
        ${b.lastCheckedAt?(isAccessible(b.checkOutcome || b.status)?'<span class="pill good">'+t("bookmark.healthy")+'</span>':'<span class="pill '+(b.status==="broken"?"danger":"")+'">'+healthLabel(b)+'</span>'):''}
        ${(b.tags||[]).slice(0,4).map(t=>`<span class="pill">${escapeHTML(t)}</span>`).join("")}
      </div>
    </div>
    <div class="bookmark-tools"><button class="icon-btn more-bookmark" popovertarget="${menuId}" aria-label="${t("bookmark.more")}" title="${t("bookmark.more")}">•••</button>
    <div class="bookmark-actions smartisan-settings" id="${menuId}" popover>
      <button class="icon-btn open-bookmark">${icon("external","icon-btn-svg")}<span>${t("bookmark.open")}</span></button>
      <button class="icon-btn refresh-bookmark">${icon("refresh","icon-btn-svg")}<span>${t("bookmark.refresh")}</span></button>
      <button class="icon-btn edit-bookmark">${icon("edit","icon-btn-svg")}<span>${t("bookmark.edit")}</span></button>
      <button class="icon-btn delete-bookmark">${icon("delete","icon-btn-svg")}<span>${t("bookmark.delete")}</span></button>
    </div></div>
  </article>`;
}

export function faviconMarkup(icon="", domain="", title="", options={}) {
  const avatar = generateBookmarkAvatar(title || domain || "?");
  const tileStyle = `style="background:${avatar.backgroundStyle};color:#fff"`;
  const letterStyle = `style="color:#fff"`;
  const appleUrl = domain ? `https://${escapeHTML(domain)}/apple-touch-icon.png` : "";
  const googleUrl = domain ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&amp;sz=128` : "";
  const faviconUrl = domain ? `https://${escapeHTML(domain)}/favicon.ico` : "";
  const sources = [];
  if (icon) sources.push(escapeHTML(icon));
  if (appleUrl) sources.push(appleUrl);
  if (googleUrl) sources.push(googleUrl);
  if (faviconUrl) sources.push(faviconUrl);
  const cacheKey = "favicon-source:" + JSON.stringify([domain, icon]);
  let remembered = -1;
  try {
    const saved = globalThis.localStorage?.getItem(cacheKey);
    if (saved != null && sources[Number(saved)]) remembered = Number(saved);
  } catch { /* Storage can be unavailable. */ }
  const order = sources.map((_, index) => index);
  if (remembered >= 0) order.unshift(...order.splice(remembered, 1));
  const src = sources[order[0]];
  if (!src) return `<div class="favicon" ${tileStyle}><span class="favicon-letter" ${letterStyle}>${escapeHTML(avatar.char)}</span></div>`;
  let img = `<img class="favicon-img" alt="" loading="${options.eager ? "eager" : "lazy"}" referrerpolicy="no-referrer" src="${src}" data-cache-key="${escapeHTML(cacheKey)}" data-source-order="${order.join(",")}"`;
  for (let i = 1; i < sources.length; i++) img += ` data-fallback-src${i}="${sources[order[i]]}"`;
  if (remembered >= 0) img += ' data-remembered="true"';
  img += ">";
  return `<div class="favicon" ${tileStyle}><span class="favicon-letter" ${letterStyle}>${escapeHTML(avatar.char)}</span>${img}</div>`;
}

export function wireBookmarkCards({ onEdited } = {}, root = document) {
  root.querySelectorAll(".favicon-img").forEach(img => {
    const MIN_FAVICON_SIZE = 64;
    const FALLBACK_TIMEOUT = 3000;
    let fallbackTimer = null;
    const showLetter = () => {
      const tile = img.closest(".favicon");
      if (tile) tile.classList.remove("has-icon");
    };
    const armTimeout = () => {
      clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(() => {
        if (!img.isConnected) return;
        if (!img.complete || img.naturalWidth < MIN_FAVICON_SIZE || img.naturalHeight < MIN_FAVICON_SIZE) {
          handleError();
        }
      }, FALLBACK_TIMEOUT);
    };
    const showIcon = () => {
      clearTimeout(fallbackTimer);
      const tile = img.closest(".favicon");
      if (tile) tile.classList.add("has-icon");
      const sourceIndex = img.dataset.sourceOrder?.split(",")[Number(img.dataset.fallback) || 0];
      if (sourceIndex !== undefined && img.dataset.cacheKey) {
        try { localStorage.setItem(img.dataset.cacheKey, sourceIndex); } catch { /* Cache is optional. */ }
      }
    };
    const handleError = () => {
      clearTimeout(fallbackTimer);
      showLetter();
      const nextIndex = (Number(img.dataset.fallback) || 0) + 1;
      const nextSrc = img.dataset[`fallbackSrc${nextIndex}`];
      if (nextSrc) {
        img.dataset.fallback = String(nextIndex);
        img.src = nextSrc;
        armTimeout();
      } else {
        img.remove();
      }
    };
    img.addEventListener("error", handleError);
    img.addEventListener("load", () => {
      if (img.naturalWidth >= MIN_FAVICON_SIZE && img.naturalHeight >= MIN_FAVICON_SIZE) {
        showIcon();
      } else {
        handleError();
      }
    });
    if (img.complete) {
      if (img.naturalWidth >= MIN_FAVICON_SIZE && img.naturalHeight >= MIN_FAVICON_SIZE) showIcon();
      else handleError();
    } else {
      armTimeout();
    }
  });
  root.querySelectorAll(".bookmark-card").forEach(card => {
    const menu=card.querySelector("[popover]");
    menu?.addEventListener("beforetoggle",event=>{
      if(event.newState!=="open") return;
      menu.style.left="auto";
      const rect=card.querySelector(".more-bookmark").getBoundingClientRect();
      menu.style.right=Math.max(8,innerWidth-rect.right)+"px";
      menu.style.top=Math.max(8,Math.min(rect.bottom+4,innerHeight-60))+"px";
    });
    menu?.addEventListener("toggle",event=>{
      if(event.newState!=="open" || menu.style.right==="auto") return;
      const rect=card.querySelector(".more-bookmark").getBoundingClientRect();
      const bounds=menu.getBoundingClientRect();
      menu.style.left=Math.max(8,Math.min(rect.right-bounds.width,innerWidth-bounds.width-8))+"px";
      menu.style.right="auto";
      menu.style.top=Math.max(8,rect.bottom+4+bounds.height<=innerHeight-8 ? rect.bottom+4 : rect.top-bounds.height-4)+"px";
    });
    function openContextActions(x,y){
      card.focus({preventScroll:true});
      menu.showPopover();
      menu.style.right="auto";
      const bounds=menu.getBoundingClientRect();
      menu.style.left=Math.max(8,Math.min(x,innerWidth-bounds.width-8))+"px";
      menu.style.top=Math.max(8,Math.min(y,innerHeight-bounds.height-8))+"px";
      menu.querySelector("button")?.focus({preventScroll:true});
    }
    card.addEventListener("contextmenu",event=>{
      if(!card.closest(".view-icon") || menu.contains(event.target)) return;
      event.preventDefault();
      openContextActions(event.clientX,event.clientY);
    });
    menu?.addEventListener("click",event=>{
      if(event.target.closest("button")) menu.hidePopover();
    },true);
    card.addEventListener("click", e => {
      if (e.target.closest("button")) return;
      if (e.target.closest(".bookmark-tools")) return;
      openBookmarkCard(card.dataset.id);
    });
    card.addEventListener("auxclick", e => {
      if (e.button === 1 && !e.target.closest(".bookmark-tools")) {
        e.preventDefault();
        openBookmarkCard(card.dataset.id, { active: false });
      }
    });
    card.addEventListener("keydown", e => {
      if (e.target !== card) return;
      if(card.closest(".view-icon") && (e.key==="ContextMenu" || (e.shiftKey && e.key==="F10"))){
        e.preventDefault();
        const rect=card.getBoundingClientRect();
        openContextActions(rect.left+rect.width/2,rect.top+rect.height/2);
        return;
      }
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openBookmarkCard(card.dataset.id);
      }
    });
  });
  root.querySelectorAll(".open-bookmark").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      openBookmarkCard(btn.closest(".bookmark-card").dataset.id);
    });
    btn.addEventListener("auxclick", e => {
      if (e.button === 1) {
        e.stopPropagation();
        e.preventDefault();
        openBookmarkCard(btn.closest(".bookmark-card").dataset.id, { active: false });
      }
    });
  });
  root.querySelectorAll(".refresh-bookmark").forEach(btn => {
    btn.addEventListener("click", async e => {
      e.stopPropagation();
      const id = btn.closest(".bookmark-card").dataset.id;
      btn.disabled = true;
      btn.textContent = "…";
      try {
        const res = await chrome.runtime.sendMessage({ type: "refresh", id });
        if (res?.error) throw new Error(res.error);
        showToast(t("toast.updated"));
      } catch (err) {
        showToast(err.message || t("error.refreshFailed"), "error");
      }
      if (onEdited) await onEdited();
    });
  });
  root.querySelectorAll(".edit-bookmark").forEach(btn => {
    btn.addEventListener("click", async e => {
      e.stopPropagation();
      await openEditModal(btn.closest(".bookmark-card").dataset.id, onEdited);
    });
  });
  root.querySelectorAll(".delete-bookmark").forEach(btn => {
    btn.addEventListener("click", async e => {
      e.stopPropagation();
      const id = btn.closest(".bookmark-card").dataset.id;
      if (!window.confirm(t("confirm.delete"))) return;
      try {
        const res = await chrome.runtime.sendMessage({ type: "deleteBookmark", id });
        if (res?.error) throw new Error(res.error);
        showToast(t("toast.deleted"));
      } catch (err) {
        showToast(err.message || t("error.deleteFailed"), "error");
      }
      if (onEdited) await onEdited();
    });
  });
}

export async function openEditModal(id, onEdited) {
  const all = await getAll("bookmarks");
  const b = all.find(x => x.id === id);
  if (!b) return;
  const catValue = bookmarkCategory(b);
  const cats = [...new Set(all.map(x => bookmarkCategory(x)).filter(Boolean))].sort();
  const overlay = document.createElement("dialog");
  if (document.querySelector(".bookmark-editor")) return;
  overlay.className = "bi-modal bookmark-editor broken-review smartisan-settings";
  overlay.setAttribute("aria-labelledby", "bookmark-editor-title");
  let saving = false;
  let closing = false;
  const previouslyFocused = document.activeElement;
  const closeModal = async () => {
    if (saving || closing) return;
    closing = true;
    overlay.classList.add("leaving");
    await Promise.allSettled(overlay.getAnimations().map(animation => animation.finished));
    overlay.close();
    overlay.remove();
    if (previouslyFocused && typeof previouslyFocused.focus === "function") previouslyFocused.focus();
  };
  overlay.innerHTML = `
    <form novalidate>
      <header class="drawer-head"><h2 id="bookmark-editor-title">${t("modal.title")}</h2>
        <button class="ghost" type="button" data-close aria-label="${t("review.close")}"><svg class="bi-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button></header>
      <div class="editor-fields settings-list">
      <label>${t("modal.name")}<input id="bi-title" value="${escapeHTML(b.title || "")}"></label>
      <label>${t("modal.url")}<input id="bi-url" type="url" value="${escapeHTML(b.url || "")}"></label>
      <label>${t("modal.category")}
        <select data-ui-select id="bi-category">
          <option value="">${t("category.none")}</option>
          ${cats.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(categoryShortName(c))}</option>`).join("")}
          <option value="__new__">${t("modal.newCategory")}</option>
        </select>
      </label>
      <label id="bi-category-new-wrap" style="display:none">${t("modal.newCategory")}<input id="bi-category-new" value="${escapeHTML(catValue)}"></label>
      </div>
      <p role="alert" hidden></p>
      <footer class="settings-actions">
        <button type="button" class="ghost" data-close>${t("modal.cancel")}</button>
        <button type="submit" class="primary" data-save>${t("modal.save")}</button>
      </footer>
    </form>`;
  document.body.appendChild(overlay);
  const catSelect = overlay.querySelector("#bi-category");
  const newCatWrap = overlay.querySelector("#bi-category-new-wrap");
  if (catValue === "" || cats.includes(catValue)) catSelect.value = catValue;
  else { catSelect.value = "__new__"; newCatWrap.style.display = ""; }
  initSelects(overlay);
  overlay.showModal();
  catSelect.addEventListener("change", () => {
    newCatWrap.style.display = catSelect.value === "__new__" ? "" : "none";
  });
  overlay.addEventListener("click", e => {
    if (e.target.closest("[data-close]")) closeModal();
  });
  overlay.oncancel = event => { event.preventDefault(); closeModal(); };
  overlay.querySelector("#bi-title").focus();
  const form = overlay.querySelector("form");
  const errorMessage = form.querySelector('[role="alert"]');
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (saving || closing) return;
    errorMessage.hidden = true;
    const url = overlay.querySelector("#bi-url").value.trim();
    let parsed;
    try {
      parsed = new URL(url);
      if (!/^https?:$/.test(parsed.protocol)) throw new Error("bad protocol");
    } catch {
      errorMessage.textContent = t("error.invalidUrl");
      errorMessage.hidden = false;
      overlay.querySelector("#bi-url").focus();
      return;
    }
    const title = overlay.querySelector("#bi-title").value.trim() || parsed.href;
    const category = catSelect.value === "__new__"
      ? newCatWrap.querySelector("input").value.trim()
      : catSelect.value;
    const categoryChanged = category !== catValue;
    const titleChanged = title !== b.title;
    const patch = {
      title,
      url: parsed.href,
      canonicalURL: canonicalize(parsed.href),
      domain: domainOf(parsed.href),
      category,
      ...(titleChanged || parsed.href !== b.url ? {translatedTitle: "", translatedLanguage: ""} : {}),
      categoryManual: categoryChanged ? true : (b.categoryManual || false),
      autoTitle: titleChanged ? false : (b.autoTitle || false)
    };
    if (parsed.href !== b.url) { patch.status = "unknown"; patch.lastCheckedAt = null; patch.missingSince = null; patch.checkOutcome = null; patch.retryAfter = 0; patch.nextCheckAt = 0; }
    saving = true;
    form.inert = true;
    try {
      if (!String(id).startsWith("local-") && (titleChanged || parsed.href !== b.url || categoryChanged)) {
        const msg = { type: "updateChromeBookmark", id, title, url: parsed.href };
        if (categoryChanged) msg.category = category;
        const res = await chrome.runtime.sendMessage(msg);
        if (res?.error) throw new Error(res.error);
      }
      await updateBookmark(id, patch);
    } catch (err) {
      errorMessage.textContent = err.message || t("errors.saveFailed");
      errorMessage.hidden = false;
      return;
    } finally {
      saving = false;
      form.inert = false;
    }
    await closeModal();
    showToast(t("saved"));
    if (onEdited) await onEdited();
  });
}

export function showToast(message, kind = "") {
  document.querySelectorAll(".bi-toast").forEach(el => el.remove());
  const el = document.createElement("div");
  el.className = "bi-toast" + (kind === "error" ? " error" : "");
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

async function openBookmarkCard(id, options = {}) {
  let b;
  try { b = await get("bookmarks", id); } catch {}
  if (!b) {
    const all = await getAll("bookmarks");
    b = all.find(x => x.id === id);
  }
  if (!b) return;
  chrome.tabs.create({ url: b.url, active: options.active !== false });
  put("bookmarks", { ...b, lastOpenedAt: Date.now() }).catch(() => {});
}

export async function saveCurrentTab() {
  const tabs=await chrome.tabs.query({active:true,currentWindow:true});
  const tab=tabs[0];
  if(!tab?.url || /^(chrome|edge|brave|about):/.test(tab.url)) {
    const err = new Error("This page cannot be saved by the extension.");
    err.code = "cannot-save";
    throw err;
  }
  const parentId=await defaultBookmarkFolderId();
  const created=await chrome.bookmarks.create({parentId,title:tab.title||tab.url,url:tab.url});
  const id=created.id;
  let folder="",category="";
  try {
    const parents=await chrome.bookmarks.get(created.parentId);
    folder=parents[0]?.title||"";
    category=folder;
  } catch {}
  const b={id,url:tab.url,canonicalURL:canonicalize(tab.url),title:tab.title||tab.url,translatedTitle:"",translatedLanguage:"",
    domain:domainOf(tab.url),folder,category,tags:[],notes:"",icon:"",autoTitle:false,
    language:"",priority:"normal",status:"unknown",createdAt:Date.now(),lastOpenedAt:Date.now(),
    lastCheckedAt:null,lastChangedAt:null,contentHash:"",
    lastModified:"",etag:"",consecutiveFailures:0};
  await put("bookmarks",b); return b;
}

async function defaultBookmarkFolderId() {
  const tree=await chrome.bookmarks.getTree();
  const root=tree[0];
  const folder=(root.children||[]).find(n=>!n.url && (
    n.id==="1" || n.title==="Bookmarks bar" || n.title==="书签栏" || n.title==="收藏夹栏"
  ));
  return folder?.id || (root.children||[])[0]?.id || "1";
}
