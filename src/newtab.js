import { bindBrowserBookmarkSync } from "./browser-bookmark-sync.js";
import { initSelects } from "./components/select.js";
import { openEditModal, searchBookmarks, stats, renderBookmark, duplicateGroups, wireBookmarkCards, bookmarkCategory, categoryShortName, faviconMarkup, healthLabel, isAccessible } from "./app.js";
import { getAll, put } from "./db.js";
import { t, loadLanguage } from "./i18n.js";
import { escapeHTML, primaryDomain, domainOf, canonicalize } from "./common.js";
import { icon } from "./icons.js";
import { avatarMarkup } from "./avatar.js";
import { googleTranslate, translateTarget } from "./translate.js";
import { startBloub } from "./bloub.js";
import { startFlowArc } from "./flowarc.js";

const $=s=>document.querySelector(s);
const results=$("#results"), search=$("#search"), statsEl=$("#stats"), categoriesEl=$("#categories"),
  loadingBar=$("#loadingBar"), sortChipsEl=$("#sortChips");
let currentCategory="";
let currentStatus="";
let currentSort="created-desc";
let activeCollection=null;
let iconGroupMode=true;
let currentView="grid";
let bookmarksCache=null;
let searchTimer=null;
let renderEpoch=0;
let explicitSort=false;
let autoTranslating=false;
let translateStopped=false;
let bloubController=null;
let flowArcController=null;
let startBgMode="arc";
let backgroundVersion=0;
const PAGE_SIZE=200;
const CHECK_CONCURRENCY=12;

function setLoading(on) { loadingBar.hidden = !on; }

function paintResults(parts) {
  const initial = parts.slice(0, PAGE_SIZE);
  results.innerHTML = initial.join("");
  applyViewClass();
  wireBookmarkCards({ onEdited: onBookmarkChanged }, results);
  if (parts.length > PAGE_SIZE) observeMore(parts, PAGE_SIZE);
}

function observeMore(parts, start) {
  const sentinel = document.createElement("div");
  sentinel.className = "load-more-sentinel";
  results.appendChild(sentinel);
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    sentinel.remove();
    const next = parts.slice(start, start + PAGE_SIZE);
    if (!next.length) return;
    const frag = document.createRange().createContextualFragment(next.join(""));
    wireBookmarkCards({ onEdited: onBookmarkChanged }, frag);
    if (currentView === "icon" && iconGroupMode) wireIconGroups(frag);
    results.appendChild(frag);
    if (start + PAGE_SIZE < parts.length) observeMore(parts, start + PAGE_SIZE);
  }, { rootMargin: "800px 0px" });
  observer.observe(sentinel);
}

async function loadViewMode(){
  const v=await chrome.storage.local.get({viewMode:"icon"});
  currentView=["list","icon","grid"].includes(v.viewMode)?v.viewMode:"icon";
}
function renderViewModes(){
  document.querySelectorAll('.radio-inputs input[name="viewMode"]').forEach(input=>{
    input.checked=input.value===currentView;
  });
  const toggle=document.querySelector("#iconGroupToggle");
  if(!toggle) return;
  toggle.hidden=currentView!=="icon";
  toggle.classList.toggle("active",iconGroupMode);
}
function applyViewClass(){
  results.className="results view-"+currentView;
  results.classList.add("smartisan-settings");
}

async function loadBookmarks(force=false){
  if(force || !bookmarksCache) bookmarksCache=await getAll("bookmarks");
  return bookmarksCache;
}
function invalidateBookmarks(){ bookmarksCache=null; }
const onBookmarkChanged=async()=>{ invalidateBookmarks(); await reloadView(); };

async function renderStats(){
  const s=await stats(await loadBookmarks());
  const cards=[
    {key:"broken",label:t("stats.broken"),count:s.broken,icon:"error"}
  ];
  statsEl.innerHTML=cards.map(c=>c.key==="check"
    ? `<button class="stat stat-icon" data-key="${c.key}" title="${c.label}" aria-label="${c.label}"><span>${icon(c.icon)}</span></button>`
    : `<button class="stat" data-key="${c.key}"><span>${icon(c.icon)}</span><b>${c.count===""?"":c.count.toLocaleString()}</b><small>${c.label}</small></button>`).join("");
  statsEl.onclick=async e=>{
    const btn=e.target.closest(".stat");
    if(!btn) return;
    const key=btn.dataset.key;
    if(key==="broken"){ await openBrokenListModal(); return; }
    if(key==="duplicates"){ await openDuplicatesModal(); return; }
    await runCollection(btn.querySelector("small").textContent,key);
  };
}
function checkPriority(b){ return b.priority==="critical"?0:b.priority==="important"?1:2; }

async function openDuplicatesModal(){
  const overlay=document.createElement("div");
  overlay.className="bi-modal-overlay";
  overlay.innerHTML=`
    <div class="bi-modal check-progress" role="dialog" aria-modal="true" aria-label="${t("stats.duplicates")}">
      <div class="check-progress-head">
        <h3>${t("stats.duplicates")}</h3>
        <div class="check-progress-head-actions">
          <button type="button" class="deep-check-btn" data-rescan>${t("duplicates.rescan")}</button>
          <button type="button" class="deep-check-btn" data-delete>${t("duplicates.deleteSelected")}</button>
          <button type="button" class="ghost" data-close>${t("modal.cancel")}</button>
        </div>
      </div>
      <div class="check-progress-list" data-list></div>
    </div>`;
  document.body.appendChild(overlay);
  const close=()=>overlay.remove();
  const list=overlay.querySelector("[data-list]");
  const rescanBtn=overlay.querySelector("[data-rescan]");
  const deleteBtn=overlay.querySelector("[data-delete]");
  list.addEventListener("click",e=>{
    if(e.target.closest('input[type="checkbox"]')) return;
    const row=e.target.closest(".duplicate-row");
    if(row?.dataset.url) chrome.tabs.create({url:row.dataset.url});
  });
  overlay.addEventListener("click",e=>{
    if(e.target.closest("[data-close]")) close();
  });
  overlay.addEventListener("keydown",e=>{
    if(e.key==="Escape") close();
  });
  const render=async()=>{
    let all;
    try{ all=await loadBookmarks(); }catch(e){ all=[]; }
    const groups=duplicateGroups(all);
    if(!groups.length){
      list.innerHTML=`<div class="check-progress-empty">${t("duplicates.empty")}</div>`;
      deleteBtn.disabled=true;
      return;
    }
    list.innerHTML=groups.map((group,gi)=>`<div class="duplicate-group">
      <div class="duplicate-group-url" title="${escapeHTML(group.key)}">${escapeHTML(group.key)}</div>
      ${group.items.map((b,bi)=>`<div class="check-progress-row done duplicate-row" data-url="${escapeHTML(b.url)}" style="display:flex;flex-direction:row;align-items:center;gap:10px"><input type="checkbox" data-id="${escapeHTML(b.id)}"${bi>0?" checked":""}>${faviconMarkup(b.icon, b.domain, b.translatedTitle||b.title)}<div class="check-progress-main"><div class="check-progress-title">${escapeHTML(b.translatedTitle||b.title||b.url)}</div><div class="check-progress-domain">${escapeHTML(b.domain||"")}</div></div></div>`).join("")}
    </div>`).join("");
    wireBookmarkCards({}, list);
    deleteBtn.disabled=false;
  };
  rescanBtn.addEventListener("click",async()=>{
    rescanBtn.disabled=true;
    deleteBtn.disabled=true;
    invalidateBookmarks();
    await render();
    await reloadView();
    rescanBtn.disabled=false;
    deleteBtn.disabled=false;
  });
  deleteBtn.addEventListener("click",async()=>{
    const ids=[...list.querySelectorAll('input[type="checkbox"]:checked')].map(el=>el.dataset.id);
    if(!ids.length) return;
    deleteBtn.disabled=true;
    for(const id of ids){
      try{ await chrome.runtime.sendMessage({type:"deleteBookmark",id}); }catch(e){ console.warn(e); }
    }
    invalidateBookmarks();
    await render();
    await reloadView();
    deleteBtn.disabled=false;
  });
  await render();
}

async function openBrokenListModal(){
  if(document.querySelector(".broken-review")) return;
  const dialog=document.createElement("dialog");
  dialog.className="bi-modal broken-review smartisan-settings";
  dialog.setAttribute("aria-labelledby","broken-heading");
  dialog.innerHTML=`
    <header class="drawer-head"><h2 id="broken-heading">${t("review.title")}</h2>
      </header>
    <div class="review-status-line">
      <span class="review-summary" role="status"></span>
      <span class="review-percent" aria-hidden="true" hidden>0%</span>
    </div>
    <div class="review-progress" hidden>
      <progress aria-label="${t("progress.title")}"></progress>
    </div>
    <div class="settings-list review-list-frame"><div class="check-progress-list"></div></div>
    <footer class="settings-actions"><button class="ghost" data-delete disabled>${t("review.delete")}</button>
      <button class="ghost" data-all>${t("actions.checkAll")}</button>
      <button class="primary" data-recheck>${t("review.recheck")}</button>
      <button class="ghost" data-stop hidden>${t("review.stop")}</button></footer>`;
  document.body.append(dialog);
  const closeButton=document.querySelector("#drawerClose").cloneNode(true);
  closeButton.removeAttribute("id");
  closeButton.setAttribute("aria-label",t("review.close"));
  dialog.querySelector("header").append(closeButton);
  const content=document.createElement("div");
  content.className="review-content";
  content.append(...dialog.children);
  dialog.append(content);
  dialog.showModal();
  const list=dialog.querySelector(".check-progress-list");
  const summary=dialog.querySelector(".review-summary");
  const progress=dialog.querySelector("progress");
  const progressGroup=progress.parentElement;
  const percent=dialog.querySelector(".review-percent");
  const recheck=dialog.querySelector("[data-recheck]");
  const scanAll=dialog.querySelector("[data-all]");
  const stop=dialog.querySelector("[data-stop]");
  const remove=dialog.querySelector("[data-delete]");
  const selected=new Set();
  let all=[],issues=[],busy=false,stopped=false,closing=false;

  let targetHeight=dialog.offsetHeight;
  let heightAnimation;
  const sizeObserver=new ResizeObserver(()=>{
    const from=heightAnimation?.playState==="running" ? dialog.offsetHeight : targetHeight;
    heightAnimation?.cancel();
    targetHeight=dialog.offsetHeight;
    if(from===targetHeight || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    heightAnimation=dialog.animate([
      {height:from+"px",overflow:"clip"},
      {height:targetHeight+"px",overflow:"clip"}
    ],{duration:220,easing:"ease-out"});
  });
  sizeObserver.observe(content);

  function controls(){
    recheck.disabled=busy || !issues.length;
    scanAll.disabled=busy || !all.length;
    remove.disabled=busy || !selected.size;
    remove.textContent=t("review.delete")+(selected.size?` (${selected.size})`:"");
    list.inert=busy;
  }
  async function reload(){
    all=await getAll("bookmarks");
    issues=all.filter(b=>b.lastCheckedAt && !isAccessible(b.checkOutcome || b.status));
    selected.clear();
    renderRows(issues);
    controls();
  }
  function issueCounts(){
    const counts=new Map();
    for(const b of issues){
      const label=healthLabel({...b,lastHttpStatus:0});
      counts.set(label,(counts.get(label)||0)+1);
    }
    return [...counts].map(([label,count])=>label+" "+count).join(" · ");
  }
  function renderRows(bookmarks,pending=false){
    list.innerHTML=bookmarks.map(b=>{
      const name=escapeHTML(b.translatedTitle||b.title||b.url);
      const label=pending?t("progress.pending"):healthLabel(b);
      return `<div class="check-progress-row"><input type="checkbox" value="${escapeHTML(b.id)}" aria-label="${name}">
        <div class="check-progress-main"><button class="review-link" data-id="${escapeHTML(b.id)}">${name}</button>
        <div class="check-progress-domain">${escapeHTML(b.domain||b.url)}</div></div>
        <span class="check-progress-status ${pending?"":b.status==="broken"?"danger":"warn"}">${label}</span></div>`;
    }).join("") || `<div class="check-progress-empty">${t("progress.deepEmpty")}</div>`;
  }
  async function dismiss(){
    if(closing) return;
    closing=true;
    sizeObserver.disconnect();
    heightAnimation?.cancel();
    stopped=true;
    dialog.classList.add("leaving");
    await Promise.allSettled(dialog.getAnimations().map(animation=>animation.finished));
    dialog.close();
    dialog.remove();
  }
  closeButton.onclick=dismiss;
  dialog.oncancel=e=>{e.preventDefault();dismiss();};
  list.onchange=e=>{
    if(e.target.checked) selected.add(e.target.value);
    else selected.delete(e.target.value);
    controls();
  };
  list.onclick=e=>{
    const link=e.target.closest("[data-id]");
    const bookmark=link && issues.find(b=>b.id===link.dataset.id);
    if(bookmark) chrome.tabs.create({url:bookmark.url});
  };
  stop.onclick=()=>{stopped=true;stop.disabled=true;};
  async function run(kind){
    if(busy || closing) return;
    const queue=kind==="all"?[...all].sort((a,b)=>checkPriority(a)-checkPriority(b)):
      kind==="delete"?issues.filter(b=>selected.has(b.id)):issues.slice();
    if(!queue.length || (kind==="delete" && !confirm(t("review.confirm",{count:queue.length})))) return;
    const checking=kind!=="delete";
    if(checking) renderRows(queue,true);
    const statuses=new Map(Array.from(list.querySelectorAll(".check-progress-row"),row=>
      [row.querySelector("input").value,row.querySelector(".check-progress-status")]));
    busy=true;
    stopped=false;
    stop.hidden=kind==="delete";
    stop.disabled=false;
    controls();
    let cursor=0,done=0,failed=0;
    progressGroup.hidden=false;
    percent.hidden=false;
    percent.textContent="0%";
    progress.max=queue.length;
    progress.value=0;
    const update=()=>{summary.textContent=`${kind==="delete"?t("review.delete"):t("progress.checking")} · ${done} / ${queue.length}`;};
    update();
    async function worker(){
      while(!stopped && cursor<queue.length){
        const bookmark=queue[cursor++];
        const badge=checking && statuses.get(bookmark.id);
        if(badge){
          badge.className="check-progress-status checking";
          badge.textContent=t("progress.checking");
          const row=badge.closest(".check-progress-row").getBoundingClientRect();
          const top=list.getBoundingClientRect().top+list.clientTop;
          const bottom=top+list.clientHeight;
          if(row.top<top) list.scrollTop+=row.top-top;
          else if(row.bottom>bottom) list.scrollTop+=row.bottom-bottom;
        }
        let outcome={status:"unreachable"};
        try{
          const message=kind==="all"?{type:"check",bookmark}:
            {type:kind==="delete"?"deleteBookmark":"refresh",id:bookmark.id};
          const result=await chrome.runtime.sendMessage(message);
          if(!result || result.error || result.ok===false) throw new Error();
          outcome=result.bookmark || result.result || outcome;
        }catch{failed++;}
        if(badge){
          const status=outcome.checkOutcome || outcome.status;
          badge.className="check-progress-status "+(isAccessible(status)?"good":status==="broken"?"danger":"warn");
          badge.textContent=healthLabel(outcome);
        }
        progress.value=++done;
        percent.textContent=Math.floor(done*100/queue.length)+"%";
        update();
      }
    }
    try{
      await Promise.all(Array.from({length:Math.min(kind==="delete"?1:CHECK_CONCURRENCY,queue.length)},worker));
      invalidateBookmarks();
      if(!closing){
        await reload();
        summary.textContent=`${t(stopped?"review.stopped":kind==="delete"?"review.finished":"progress.done")} · ${done} / ${queue.length}`+
          (failed?` · ${t("review.failed",{count:failed})}`:"") + (issues.length?" · "+issueCounts():"");
      }
      await reloadView();
    }catch(error){summary.textContent=String(error.message||error);}
    finally{busy=false;stop.hidden=true;controls();}
  }
  recheck.onclick=()=>run("recheck");
  scanAll.onclick=()=>run("all");
  remove.onclick=()=>run("delete");
  controls();
  try{await reload();summary.textContent=issueCounts() || t("review.count",{count:0});}
  catch(error){summary.textContent=String(error.message||error);}
}

async function runCollection(label, filter){
  activeCollection={label,filter};
  currentCategory="";
  currentStatus="";
  await renderCategories();
  let items=await loadBookmarks();
  if(filter==="healthy") items=items.filter(x=>x.status==="healthy");
  if(filter==="broken") items=items.filter(x=>x.lastCheckedAt && !isAccessible(x.checkOutcome || x.status));
  if(filter==="server-error") items=items.filter(x=>x.status==="server-error");
  if(filter==="duplicates") items=duplicateGroups(items).flatMap(g=>g.items);
  if(!items.length){ results.innerHTML=`<div class="empty">${t("empty.nothing")}</div>`; applyViewClass(); return; }
  paintResults(items.map(renderBookmark));
}
async function renderSuggestions(){
  const items=await loadBookmarks();
  const words=new Set();
  for(const b of items){
    for(const tag of (b.tags||[])) words.add(tag);
    const firstWord=(b.title||"").trim().split(/\s+/)[0];
    if(firstWord) words.add(firstWord);
    if(b.domain) words.add(b.domain);
  }
  const suggestions=[...words].filter(Boolean).sort((a,b)=>a.localeCompare(b,undefined,{sensitivity:"base"})).slice(0,24);
  const el=$("#searchSuggestions");
  if(!el) return;
  el.innerHTML=suggestions.map(s=>`<option value="${escapeHTML(s)}"></option>`).join("");
}
async function reloadView(){
  await renderStats();
  await renderCategories();
  await renderSuggestions();
  renderSortChips();
  await renderCurrentView();
}
async function renderCurrentView(){
  if(currentView==="icon" && iconGroupMode) return renderIconGroups();
  if(activeCollection) return runCollection(activeCollection.label, activeCollection.filter);
  return render(search.value);
}
async function browserCategoryOrder(){
  const order=[];
  const walk=(nodes, path="")=>{
    for(const n of nodes){
      if(n.children){
        const childPath=path?`${path}/${n.title}`:n.title;
        if(n.title) order.push(childPath);
        walk(n.children, childPath);
      }
    }
  };
  try{
    const tree=await chrome.bookmarks.getTree();
    walk(tree[0]?.children||[]);
    return order;
  }catch(e){
    return [];
  }
}
async function renderCategories(){
  const all=await loadBookmarks();
  const counts=new Map();
  for(const b of all){
    const key=bookmarkCategory(b)||"__none__";
    counts.set(key,(counts.get(key)||0)+1);
  }
  const order=await browserCategoryOrder();
  const indexOf=key=>{
    if(key==="__none__") return Infinity;
    let i=order.indexOf(key);
    if(i<0) i=order.findIndex(p=>categoryShortName(p)===categoryShortName(key));
    return i<0 ? 10000 : i;
  };
  const keys=[...counts.keys()].sort((a,b)=>{
    const aNone=a==="__none__"?1:0;
    const bNone=b==="__none__"?1:0;
    if(aNone!==bNone) return aNone-bNone;
    const ia=indexOf(a);
    const ib=indexOf(b);
    if(ia!==ib) return ia-ib;
    return a.localeCompare(b);
  });
  const totalCount=[...counts.values()].reduce((n,v)=>n+v,0);
  const chips=keys.length?[`<button class="category-chip${currentCategory===""?" active":""}" data-category="">${t("category.all")}<small>${totalCount}</small></button>`]:[];
  chips.push(...keys.map(key=>
    `<button class="category-chip${key===currentCategory?" active":""}" data-category="${escapeHTML(key)}">`+
    `${escapeHTML(key==="__none__"?t("category.none"):categoryShortName(key))}<small>${counts.get(key)}</small></button>`
  ));
  categoriesEl.innerHTML=chips.join("") || `<div class="muted">${t("empty.categories")}</div>`;
  categoriesEl.querySelectorAll(".category-chip").forEach(chip=>{
    chip.onclick=async()=>{
      activeCollection=null;
      currentCategory=chip.dataset.category===currentCategory?"":chip.dataset.category;
      await renderCategories();
      renderSortChips();
      await switchBookmarkResults();
    };
  });
}
let resultsTransition=0;
let resultsAnimation;
async function switchBookmarkResults(){
  const revision=++resultsTransition;
  resultsAnimation?.cancel();
  if(matchMedia("(prefers-reduced-motion: reduce)").matches){
    await renderCurrentView();
    return;
  }
  const fadeOut=results.animate([{opacity:1},{opacity:0}],{duration:90,fill:"forwards"});
  resultsAnimation=fadeOut;
  try{
    await fadeOut.finished;
    if(revision!==resultsTransition) return;
    await renderCurrentView();
    if(revision!==resultsTransition) return;
    resultsAnimation=results.animate(
      [{opacity:0,translate:"0 5px"},{opacity:1,translate:"0 0"}],
      {duration:180,easing:"ease-out"}
    );
  }catch(error){
    if(error.name!=="AbortError") throw error;
  }finally{
    fadeOut.cancel();
  }
}
function renderSortChips(){
  const viewControlsEl=document.querySelector("#viewControls");
  const sortOptions=[
    ["created-desc","sort.newest"], ["created-asc","sort.oldest"],
    ["title-asc","sort.titleAsc"], ["title-desc","sort.titleDesc"],
    ["domain-asc","sort.domainAsc"], ["domain-desc","sort.domainDesc"]
  ];
  const viewModes=[
    ["icon",t("view.icon"),"gridOn"],
    ["list",t("view.list"),"viewList"],
    ["grid",t("view.grid"),"gridView"]
  ];
  const groupToggle=`<button id="iconGroupToggle" class="ghost" title="${t("view.iconGroup")}" aria-label="${t("view.iconGroup")}">${icon("apps")}</button>`;
  const viewModesHtml=`<div class="radio-inputs" role="radiogroup" aria-label="View mode">${viewModes.map(([view,label,ic])=>
    `<label class="radio" title="${label}"><input type="radio" name="viewMode" value="${view}" aria-label="${label}"${currentView===view?" checked":""}><span class="name">${icon(ic)}<span class="label-text">${label}</span></span></label>`
  ).join("")}</div>`;
  sortChipsEl.innerHTML=`<div class="bookmark-sort-control">
    <select data-ui-select id="bookmarkSort" aria-label="${t("sort.by")}">
      ${sortOptions.map(([key,label])=>`<option value="${key}"${key===currentSort?" selected":""}>${t(label)}</option>`).join("")}
    </select>
  </div>`;
  if(viewControlsEl) viewControlsEl.innerHTML=groupToggle+viewModesHtml;
  initSelects(sortChipsEl);
  const selector=sortChipsEl.querySelector("select");
  selector.onchange=()=>{
    currentSort=selector.value;
    explicitSort=true;
    switchBookmarkResults();
  };
  document.querySelectorAll('#viewControls .radio-inputs input[name="viewMode"]').forEach(input=>{
    input.addEventListener("change",async()=>{
      currentView=input.value;
      await chrome.storage.local.set({viewMode:currentView});
      renderViewModes();
      switchBookmarkResults();
    });
  });
  const groupToggleEl=document.querySelector("#iconGroupToggle");
  if(groupToggleEl){
    groupToggleEl.onclick=()=>{
      iconGroupMode=!iconGroupMode;
      renderViewModes();
      switchBookmarkResults();
    };
  }
  renderViewModes();
}
async function renderIconGroups(){
  const all=await loadBookmarks();
  const q=search.value.trim();
  const items=await searchBookmarks(q,{status:currentStatus,category:currentCategory,sort:q&&!explicitSort?null:currentSort},all);
  const groups=new Map();
  for(const b of items){
    const key=primaryDomain(b.domain)||t("category.unknown");
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(b);
  }
  const entries=[...groups.entries()].map(([domain,list])=>({domain,list,key:groupSortKey(list,currentSort)})).sort(compareGroups);
  const parts=entries.map(({domain,list})=>{
    if(list.length===1) return renderBookmark(list[0]);
    const main=list[0];
    const translated=list.find(b=>b.translatedTitle);
    const label=translated?.translatedTitle||main.translatedTitle||main.title||main.url||domain;
    const groupIcons=list.slice(0,9);
    return `<div class="icon-group-cell">
      <button class="icon-group" type="button">
        <span class="icon-group-stack">${groupIcons.map(m=>faviconMarkup(m.icon,m.domain,m.translatedTitle||m.title)).join("")}</span>
        <span class="icon-group-name" title="${escapeHTML(label)}">${escapeHTML(label)}</span>
      </button>
    </div>
    <div class="icon-group-panel view-icon">${list.map(b=>renderBookmark(b,{eager:true})).join("")}</div>`;
  });
  if(!parts.length){ results.innerHTML=`<div class="empty">${t("empty.noBookmarks")}</div>`; applyViewClass(); return; }
  paintResults(parts);
  wireIconGroups(results);
}

function groupSortKey(list, sort){
  const maxTime=field=>Math.max(...list.map(b=>b[field]||0));
  if(sort==="created-desc"||sort==="created-asc") return maxTime("createdAt");
  if(sort==="last-opened"||!sort) return maxTime("lastOpenedAt");
  if(sort==="title-asc"||sort==="title-desc") return (list.find(b=>b.translatedTitle)?.translatedTitle||list[0].translatedTitle||list[0].title||list[0].url||"").toLowerCase();
  if(sort==="domain-asc"||sort==="domain-desc") return (list[0].domain||"").toLowerCase();
  return maxTime("lastOpenedAt");
}

function compareGroups(a,b){
  const sort=currentSort;
  const numeric=!sort||sort==="created-desc"||sort==="created-asc"||sort==="last-opened";
  let cmp=numeric ? a.key-b.key : String(a.key).localeCompare(String(b.key));
  if(sort==="created-desc"||sort==="last-opened"||sort==="title-desc"||sort==="domain-desc") cmp=-cmp;
  return cmp;
}

function positionIconPanel(panel, cell){
  const cr=results.getBoundingClientRect();
  const btn=cell.querySelector(".icon-group") || cell;
  const br=btn.getBoundingClientRect();
  panel.style.width="";
  panel.style.transform="";
  panel.classList.add("open");
  const pr=panel.getBoundingClientRect();
  if(pr.width>cr.width){
    panel.style.left="0px";
    panel.style.transform="";
    panel.style.width=cr.width+"px";
  } else {
    const centerX=(br.left-cr.left)+br.width/2;
    panel.style.left=centerX+"px";
    panel.style.transform="translateX(-50%)";
  }
  const posGap=2;
  const belowTop=br.bottom-cr.top+posGap;
  const aboveTop=br.top-cr.top-pr.height-posGap;
  let top;
  if(belowTop+pr.height<=cr.height) top=belowTop;
  else if(aboveTop>=0) top=aboveTop;
  else top=belowTop;
  panel.style.setProperty("--group-fold", top===belowTop ? "inset(0 0 95% round 20px)" : "inset(95% 0 0 round 20px)");
  panel.style.top=top+"px";
  const shifted=panel.getBoundingClientRect();
  if(shifted.left<cr.left){
    panel.style.left=(pr.width/2)+"px";
  } else if(shifted.right>cr.right){
    panel.style.left=(cr.width-pr.width/2)+"px";
  }
}

function wireIconGroups(root = results){
  root.querySelectorAll(".icon-group").forEach(btn=>{
    btn.onclick=()=>{
      const cell=btn.closest(".icon-group-cell");
      const panel=cell?.nextElementSibling;
      if(!panel?.classList.contains("icon-group-panel")) return;
      results.querySelectorAll(".icon-group-panel.open").forEach(p=>{
        if(p!==panel) p.classList.remove("open");
      });
      const willOpen=!panel.classList.contains("open");
      if(willOpen){
        positionIconPanel(panel, cell);
        requestAnimationFrame(()=>{
          if(panel.classList.contains("open")) positionIconPanel(panel, cell);
        });
      } else {
        panel.classList.remove("open");
      }
    };
  });
}
document.addEventListener("click",e=>{
  if(e.target.closest(".icon-group-panel") || e.target.closest(".icon-group")) return;
  document.querySelectorAll(".icon-group-panel.open").forEach(p=>p.classList.remove("open"));
});
window.addEventListener("resize",()=>{
  document.querySelectorAll(".icon-group-panel.open").forEach(p=>{
    const cell=p.previousElementSibling;
    if(cell) positionIconPanel(p, cell);
  });
});
async function render(q=""){
  activeCollection=null;
  const epoch=++renderEpoch;
  if(currentView==="icon" && iconGroupMode){ await renderIconGroups(); return; }
  const items=await searchBookmarks(q,{status:currentStatus,category:currentCategory,sort:q&&!explicitSort?null:currentSort},await loadBookmarks());
  if(epoch!==renderEpoch) return;
  const parts=items.map(b=>renderBookmark(b));
  if(!parts.length){ results.innerHTML=`<div class="empty">${t("empty.noBookmarks")}</div>`; applyViewClass(); return; }
  paintResults(parts);
}
const searchClear=document.querySelector("#searchClear");
function updateSearchClear(){ if(searchClear) searchClear.hidden=!search.value.trim(); }
search.addEventListener("input",()=>{
  updateSearchClear();
  clearTimeout(searchTimer);
  searchTimer=setTimeout(async()=>{
    await render(search.value.trim());
  },200);
});
searchClear?.addEventListener("click",()=>{
  search.value="";
  updateSearchClear();
  render("").catch(()=>{});
  search.focus();
});
document.addEventListener("keydown",e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"){e.preventDefault();search.focus()}});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==="local"&&changes.language){
    renderStats();renderCategories();renderSortChips();renderViewModes();renderCurrentView();
  }
});

const pagesViewport=document.querySelector("#pagesViewport");
const pageTabs=document.querySelectorAll(".page-tab");
const backTopBtn=document.querySelector("#backTopBtn");
const bookmarkPanel=document.querySelector("#bookmarkPanel");
const bookmarkScroll=document.querySelector("#bookmarkScroll");
const categoryResizer=document.querySelector("#categoryResizer");
let sidebarResizing=false;
chrome.storage.local.get({sidebarWidth:200},v=>{
  if(bookmarkPanel && v.sidebarWidth) bookmarkPanel.style.setProperty("--sidebar-width", `${v.sidebarWidth}px`);
});
categoryResizer?.addEventListener("pointerdown",e=>{
  e.preventDefault();
  sidebarResizing=true;
  categoryResizer.setPointerCapture?.(e.pointerId);
});
categoryResizer?.addEventListener("pointermove",e=>{
  if(!sidebarResizing || !bookmarkPanel) return;
  const rect=bookmarkPanel.getBoundingClientRect();
  const w=Math.max(140,Math.min(320,e.clientX-rect.left));
  bookmarkPanel.style.setProperty("--sidebar-width", `${w}px`);
});
window.addEventListener("pointerup",()=>{
  if(!sidebarResizing || !bookmarkPanel) return;
  sidebarResizing=false;
  const w=parseFloat(getComputedStyle(bookmarkPanel).getPropertyValue("--sidebar-width"))||200;
  chrome.storage.local.set({sidebarWidth:Math.round(w)});
});
function setActivePage(page){
  pagesViewport?.classList.toggle("show-bookmarks",page==="bookmarks");
  document.body.classList.toggle("on-start",page==="start");
  pageTabs.forEach(tab=>tab.classList.toggle("active",tab.dataset.page===page));
  if(backTopBtn) backTopBtn.hidden=page!=="bookmarks";
  bloubController?.setActive(page==="start");
  flowArcController?.setActive(startBgMode==="arc" && page==="start");
}
function showStartPage(){ setActivePage("start"); }
function showBookmarksPage(){ setActivePage("bookmarks"); }
backTopBtn?.addEventListener("click",()=>bookmarkScroll?.scrollTo({top:0,behavior:"smooth"}));
bookmarkScroll?.addEventListener("scroll",()=>{
  if(backTopBtn) backTopBtn.hidden=bookmarkScroll.scrollTop<400;
});
pageTabs.forEach(tab=>tab.addEventListener("click",()=>{
  setActivePage(tab.dataset.page);
}));
let swipeState=null;
const currentPageOffset=()=>pagesViewport?.classList.contains("show-bookmarks")?-50:0;
function beginSwipe(x,y,type){
  swipeState={startX:x,startY:y,base:currentPageOffset(),page:document.body.classList.contains("on-start")?"start":"bookmarks",type};
  pagesViewport?.classList.add("dragging");
}
function moveSwipe(x,y){
  if(!swipeState) return;
  const dx=x-swipeState.startX;
  const dy=y-swipeState.startY;
  if(swipeState.type!=="wheel" && Math.abs(dx)<Math.abs(dy)*1.2) return;
  const width=pagesViewport.clientWidth||1;
  const pct=Math.max(-50,Math.min(0,swipeState.base+(dx/width)*100));
  pagesViewport.style.transform=`translateX(${pct}%)`;
}
function releaseSwipe(dx){
  if(!swipeState) return;
  const width=pagesViewport.clientWidth||1;
  const threshold=Math.min(240,width*0.3);
  const target=(dx<0&&Math.abs(dx)>threshold)?"bookmarks":(dx>0&&Math.abs(dx)>threshold?"start":swipeState.page);
  pagesViewport?.classList.remove("dragging");
  pagesViewport.style.removeProperty("transform");
  if(target==="bookmarks") showBookmarksPage();
  else showStartPage();
  swipeState=null;
}
pagesViewport?.addEventListener("touchstart",e=>{
  if(e.touches.length!==1) return;
  beginSwipe(e.touches[0].clientX,e.touches[0].clientY,"touch");
},{passive:true});
pagesViewport?.addEventListener("touchmove",e=>{
  if(!swipeState||swipeState.type!=="touch") return;
  if(e.touches.length!==1) return;
  moveSwipe(e.touches[0].clientX,e.touches[0].clientY);
},{passive:true});
pagesViewport?.addEventListener("touchend",e=>{
  if(!swipeState||swipeState.type!=="touch") return;
  releaseSwipe(e.changedTouches[0].clientX-swipeState.startX);
},{passive:true});
let wheelLock=0;
pagesViewport?.addEventListener("wheel",e=>{
  if(Math.abs(e.deltaX)<=Math.abs(e.deltaY)) return;
  if(Math.abs(e.deltaX)<30) return;
  if(Date.now()<wheelLock) return;
  if(e.deltaX>0) showBookmarksPage();
  else showStartPage();
  wheelLock=Date.now()+600;
  e.preventDefault();
},{passive:false});
pagesViewport?.addEventListener("pointerdown",e=>{
  if(e.pointerType==="mouse"&&e.button!==0) return;
  if(e.pointerType==="mouse"&&e.target.closest("button,a,input,select,label,#categoryResizer,.category-sidebar")) return;
  beginSwipe(e.clientX,e.clientY,e.pointerType);
});
window.addEventListener("pointermove",e=>{
  if(!swipeState||swipeState.type==="touch") return;
  moveSwipe(e.clientX,e.clientY);
});
window.addEventListener("pointerup",e=>{
  if(!swipeState||swipeState.type==="touch") return;
  releaseSwipe(e.clientX-swipeState.startX);
});
window.addEventListener("pointercancel",()=>{
  if(!swipeState||swipeState.type==="touch") return;
  releaseSwipe(0);
});
const settingsOverlay=document.querySelector("#settingsOverlay");
const drawerTheme=document.querySelector("#drawerTheme");
const drawerLang=document.querySelector("#drawerLang");
const drawerTranslateLang=document.querySelector("#drawerTranslateLang");
const drawerTranslateToggle=document.querySelector("#drawerTranslateToggle");
const translateStatus=document.querySelector("#translateStatus");
let translateStatusTimer=null;
function setTranslateStatus(text, hideAfter=0){
  if(!translateStatus) return;
  translateStatus.textContent=text;
  translateStatus.hidden=false;
  clearTimeout(translateStatusTimer);
  if(hideAfter>0) translateStatusTimer=setTimeout(()=>{ translateStatus.hidden=true; },hideAfter);
}
function applyTranslatePauseState(paused){
  translateStopped=!!paused;
  updateTranslateToggleLabel();
}
function updateTranslateToggleLabel(){
  if(!drawerTranslateToggle) return;
  drawerTranslateToggle.checked=!translateStopped;
}
const bgImageFile=document.querySelector("#bgImageFile");
const bgFit=document.querySelector("#bgFit");
const bgUse=document.querySelector("#bgUse");
const bgDelete=document.querySelector("#bgDelete");
let uploadedImage="";
let uploadVersion=0;
const bgThumb=document.querySelector("#bgThumb");
const bingAutoBtn=document.querySelector("#bingAutoBtn");
const bingGrid=document.querySelector("#bingGrid");
const bgModeSelect=document.querySelector("#bgMode");
function openSettingsDrawer(){ if(settingsOverlay) settingsOverlay.classList.add("open"); if(bgModeSelect) bgModeSelect.value=startBgMode; renderBingChoices().catch(()=>{}); }
function closeSettingsDrawer(){ if(settingsOverlay) settingsOverlay.classList.remove("open"); }
document.querySelector("#settingsBtn")?.addEventListener("click",openSettingsDrawer);
document.querySelector("#drawerClose")?.addEventListener("click",closeSettingsDrawer);
document.addEventListener("keydown",e=>{ if(e.key==="Escape") closeSettingsDrawer(); });
chrome.storage.local.get({theme:"system",language:"zh-CN",startBackground:"",bingChoice:"auto",uploadedBackground:null,uploadFit:"cover",backgroundFit:"cover",translateLanguage:"",translatePaused:false,startBgMode:"arc"},v=>{
  if(drawerTheme) drawerTheme.value=v.theme;
  if(drawerLang) drawerLang.value=v.language;
  if(drawerTranslateLang) drawerTranslateLang.value=v.translateLanguage==="off"?"":v.translateLanguage;
  if(bgModeSelect) bgModeSelect.value=v.startBgMode;
  applyTranslatePauseState(v.translatePaused || v.translateLanguage==="off");
  applyStartBgMode(v.startBgMode);
  bingAutoBtn.checked=!v.startBackground && v.bingChoice==="auto";
  uploadedImage=v.uploadedBackground ?? v.startBackground;
  if(v.uploadedBackground===null && uploadedImage) chrome.storage.local.set({uploadedBackground:uploadedImage});
  const savedFit=Array.from(bgFit.querySelectorAll("input")).find(input=>input.value===v.uploadFit);
  if(savedFit) savedFit.checked=true;
  showBgThumb(uploadedImage);
  if(startBgMode==="image"){
    if(v.startBackground) applyStartBackground(v.startBackground,v.backgroundFit);
    else loadBingBackground();
  }
});
drawerTheme?.addEventListener("change",()=>chrome.storage.local.set({theme:drawerTheme.value}));
drawerLang?.addEventListener("change",()=>chrome.storage.local.set({language:drawerLang.value}));
bgModeSelect?.addEventListener("change",async()=>{
  await chrome.storage.local.set({startBgMode:bgModeSelect.value});
  applyStartBgMode(bgModeSelect.value);
  if(bgModeSelect.value==="image") loadStartBackground();
  else applyStartBackground("");
});
drawerTranslateLang?.addEventListener("change",async()=>{
  await chrome.storage.local.set({translateLanguage:drawerTranslateLang.value,translatePaused:translateStopped});
  if(!translateStopped) autoTranslateBookmarks().catch(()=>{});
});
drawerTranslateToggle?.addEventListener("change",async()=>{
  const paused=!drawerTranslateToggle.checked;
  applyTranslatePauseState(paused);
  await chrome.storage.local.set({translatePaused:paused,translateLanguage:drawerTranslateLang.value});
  if(!paused) autoTranslateBookmarks().catch(()=>{});
});
bgThumb.addEventListener("click",()=>bgImageFile?.click());
bgImageFile?.addEventListener("change",async e=>{
  const file=e.target.files[0];
  e.target.value="";
  if(!file) return;
  const version=++uploadVersion;
  const dataUrl=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
  try{
    const compact=await compressBackgroundImage(dataUrl);
    if(version!==uploadVersion) return;
    await chrome.storage.local.set({uploadedBackground:compact});
    if(version!==uploadVersion) return;
    uploadedImage=compact;
    showBgThumb(uploadedImage);
  }catch(err){
    console.warn(err);
  }
});
function selectedUploadFit(){ return bgFit.querySelector("input:checked").value; }
bgFit.addEventListener("change",()=>{
  showBgThumb(uploadedImage);
  chrome.storage.local.set({uploadFit:selectedUploadFit()});
});
bgUse.addEventListener("click",async()=>{
  if(!uploadedImage) return;
  const image=uploadedImage, fit=selectedUploadFit();
  await chrome.storage.local.set({startBgMode:"image",startBackground:image,backgroundFit:fit});
  applyStartBgMode("image");
  bingAutoBtn.checked=false;
  applyStartBackground(image,fit);
  renderBingChoices();
});
bgDelete.addEventListener("click",async()=>{
  ++uploadVersion;
  const deleted=uploadedImage;
  const {startBackground}=await chrome.storage.local.get("startBackground");
  uploadedImage="";
  showBgThumb("");
  const active=Boolean(deleted && deleted===startBackground);
  await chrome.storage.local.set(active?{uploadedBackground:"",startBackground:""}:{uploadedBackground:""});
  if(active && startBgMode==="image"){
    await loadStartBackground();
    renderBingChoices();
  }
});
bingAutoBtn.addEventListener("change",async()=>{
  const automatic=bingAutoBtn.checked;
  applyStartBgMode("image");
  const current=wallpaper.lastElementChild?.getAttribute("src") || requestedWallpaper;
  const choice=automatic?"auto":current || "manual";
  if(!automatic && current) applyStartBackground(current);
  await chrome.storage.local.set({bingChoice:choice,startBgMode:"image",startBackground:""});
  loadBingBackground();
  renderBingChoices();
});
document.querySelector("#drawerExport")?.addEventListener("click",async()=>{
  const data=JSON.stringify(await getAll("bookmarks"),null,2);
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([data],{type:"application/json"}));
  a.download="liumo-export.json";
  a.click();
});
document.querySelector("#drawerImport")?.addEventListener("click",()=>document.querySelector("#drawerImportFile")?.click());
document.querySelector("#drawerImportFile")?.addEventListener("change",async e=>{
  const file=e.target.files[0];
  e.target.value="";
  if(!file) return;
  try{
    const text=await file.text();
    const data=JSON.parse(text);
    if(!Array.isArray(data)) throw new Error("invalid");
    const all=await getAll("bookmarks");
    const existing=new Set(all.map(b=>b.id));
    let added=0;
    const now=Date.now();
    for(const raw of data){
      if(!raw || typeof raw!=="object" || typeof raw.url!=="string") continue;
      const url=raw.url.trim();
      if(!/^https?:\/\//i.test(url)) continue;
      if(existing.has(raw.id)) continue;
      const id=String(raw.id||"").startsWith("local-")?String(raw.id):`local-${now}-${added}`;
      const b={id,url,canonicalURL:canonicalize(url),title:String(raw.title||url),translatedTitle:"",translatedLanguage:"",
        domain:domainOf(url),folder:String(raw.folder||""),category:String(raw.category||raw.folder||""),
        tags:Array.isArray(raw.tags)?raw.tags.filter(x=>typeof x==="string").slice(0,20):[],
        notes:String(raw.notes||""),language:String(raw.language||""),priority:["normal","important","critical"].includes(raw.priority)?raw.priority:"normal",
        status:"unknown",createdAt:Number(raw.createdAt)||now,lastOpenedAt:null,lastCheckedAt:null,
        lastChangedAt:null,contentHash:"",icon:String(raw.icon||""),autoTitle:false,
        lastModified:"",etag:"",categoryManual:!!raw.category,consecutiveFailures:0};
      await put("bookmarks",b);
      existing.add(id);
      added++;
    }
    invalidateBookmarks();
    await reloadView();
  }catch(err){}
});
document.addEventListener("keydown",e=>{
  if(e.key==="ArrowRight") showBookmarksPage();
  if(e.key==="ArrowLeft") showStartPage();
});

const startInput=document.querySelector("#startInput");
const startClearBtn=document.querySelector("#startClearBtn");
const startSearchBtn=document.querySelector("#startSearchBtn");
const startResults=document.querySelector("#startResults");
let startSearchTimer=null;
function openUrlValue(value){
  let v=String(value||"").trim();
  if(!v) return;
  if(!/^https?:\/\//i.test(v)) v="https://"+v;
  chrome.tabs.create({url:v});
}
function searchValue(value){
  const v=String(value||"").trim();
  if(!v) return;
  chrome.tabs.create({url:"https://www.bing.com/search?q="+encodeURIComponent(v)});
}
function setStartClearVisible(){
  if(startClearBtn) startClearBtn.hidden=!(startInput&&startInput.value.trim());
}
async function renderStartResults(q){
  const query=String(q||"").trim();
  if(!query){ if(startResults) startResults.hidden=true; return false; }
  let items=[];
  try{ items=await searchBookmarks(query,{},await getAll("bookmarks")); }catch(e){}
  if(startInput.value.trim()!==query) return false;
  if(startResults){
    if(!items.length){
      startResults.innerHTML=`<div class="start-result-empty">${t("empty.noResults")}</div>`;
    } else {
      startResults.innerHTML=items.slice(0,10).map(b=>`<div class="start-result-row" data-id="${escapeHTML(b.id)}">${faviconMarkup(b.icon,b.domain,b.translatedTitle||b.title)}<div class="start-result-main"><div class="start-result-title">${escapeHTML(b.translatedTitle||b.title||b.url)}</div><div class="start-result-domain">${escapeHTML(b.domain||"")}</div></div></div>`).join("");
      wireBookmarkCards({}, startResults);
      startResults.querySelectorAll(".start-result-row").forEach(el=>{
        el.addEventListener("click",()=>{
          const b=items.find(x=>x.id===el.dataset.id);
          if(!b) return;
          chrome.tabs.create({url:b.url});
          put("bookmarks",{...b,lastOpenedAt:Date.now()}).catch(()=>{});
        });
      });
    }
    startResults.hidden=false;
  }
  return items.length>0;
}
function goStart(){
  const v=(startInput?.value||"").trim();
  if(!v) return;
  const urlLike=/^https?:\/\//i.test(v)||(!/\s/.test(v)&&/\./.test(v));
  if(urlLike){ openUrlValue(v); return; }
  searchValue(v);
}
startInput?.addEventListener("input",()=>{
  setStartClearVisible();
  clearTimeout(startSearchTimer);
  const q=startInput.value;
  startSearchTimer=setTimeout(()=>renderStartResults(q),200);
});
startInput?.addEventListener("keydown",e=>{
  if(e.isComposing || e.keyCode===229) return;
  if(e.key==="Enter") goStart();
});
startSearchBtn?.addEventListener("click",()=>startInput?.focus());
document.querySelector("#startGoBtn")?.addEventListener("click",goStart);
const startBloubSvg=document.querySelector("#startGoBtn .bloub-svg");
if(startBloubSvg) bloubController=startBloub(startBloubSvg);
const flowArcCanvas=document.querySelector("#flowArcCanvas");
startClearBtn?.addEventListener("click",()=>{
  if(startInput){ startInput.value=""; startInput.focus(); }
  setStartClearVisible();
  if(startResults){ startResults.innerHTML=""; startResults.hidden=true; }
});

const recentGrid=document.querySelector("#recentGrid");
async function renderRecentGrid(){
  if(!recentGrid) return;
  let all;
  try{ all=await getAll("bookmarks"); }catch(e){ all=[]; }
  const items=[...all].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).slice(0,16);
  recentGrid.innerHTML=items.map(b=>`<div class="recent-item" data-id="${escapeHTML(b.id)}">${faviconMarkup(b.icon,b.domain,b.translatedTitle||b.title)}<span class="recent-item-name" title="${escapeHTML(b.translatedTitle||b.title||b.url)}">${escapeHTML(b.translatedTitle||b.title||b.url)}</span></div>`).join("");
  if(items.length && !recentGrid.dataset.entered){
    recentGrid.dataset.entered="true";
    Array.from(recentGrid.children).forEach((item,index)=>{
      item.classList.add("recent-enter");
      item.style.setProperty("--enter-delay",Math.min(index,7)*24+100+"ms");
    });
  }
  wireBookmarkCards({}, recentGrid);
  recentGrid.querySelectorAll(".recent-item").forEach(el=>{
    el.addEventListener("click",()=>{
      const b=items.find(x=>x.id===el.dataset.id);
      if(!b) return;
      chrome.tabs.create({url:b.url});
      put("bookmarks",{...b,lastOpenedAt:Date.now()}).catch(()=>{});
    });
  });
}

let bingImages=null;
let bingDay="";
let bingFetch;
async function fetchBingImages(){
  if(bingImages && bingDay===new Date().toDateString()) return bingImages;
  if(!bingFetch) bingFetch=readBingImages().finally(()=>{ bingFetch=null; });
  return bingFetch;
}
async function readBingImages(){
  const day=new Date().toDateString();
  const {bingArchive}=await chrome.storage.local.get("bingArchive");
  if(bingArchive?.day===day && bingArchive.images?.length){
    bingDay=day;
    bingImages=bingArchive.images;
    return bingImages;
  }
  const settled=await Promise.allSettled([0,8].map(idx=>{
    return fetch(`https://www.bing.com/HPImageArchive.aspx?format=js&idx=${idx}&n=8&mkt=en-US`)
      .then(res=>res.json())
      .then(data=>(data.images||[]).map(img=>({url:`https://www.bing.com${img.url}`,urlbase:img.urlbase||img.url,title:img.title||""})));
  }));
  bingImages=[];
  for(const r of settled){
    if(r.status!=="fulfilled") continue;
    bingImages.push(...r.value);
    if(bingImages.length>=15) break;
  }
  const seen=new Set();
  const unique=[];
  for(const img of bingImages){
    if(seen.has(img.urlbase)) continue;
    seen.add(img.urlbase);
    unique.push(img);
  }
  bingImages=unique.slice(0,15);
  if(settled[0].status==="fulfilled" && settled[0].value.length) bingDay=day;
  if(bingImages.length && settled.every(r=>r.status==="fulfilled" && r.value.length)){
    await chrome.storage.local.set({bingArchive:{day,images:bingImages}});
  }
  if(!bingImages.length) bingImages=bingArchive?.images || null;
  return bingImages || [];
}
function refreshDailyWallpaper(){
  if(startBgMode==="image" && bingAutoBtn.checked && bingDay!==new Date().toDateString() && !document.hidden) loadBingBackground();
}
document.addEventListener("visibilitychange",refreshDailyWallpaper);
window.setInterval(refreshDailyWallpaper,60000);

async function loadBingBackground(){
  try{
    const version=backgroundVersion;
    const {bingChoice,bingArchive}=await chrome.storage.local.get({bingChoice:"auto",bingArchive:null});
    if(version!==backgroundVersion) return;
    if(startBgMode!=="image") return;
    if(bingChoice.startsWith("https://")){
      applyStartBackground(bingChoice);
      return;
    }
    const cached=bingArchive?.images;
    const previous=cached?.[Number(bingChoice)||0] || cached?.[0];
    if(previous) {
      applyStartBackground(previous.url);
      if(bingChoice!=="auto"){
        await chrome.storage.local.set({bingChoice:previous.url});
        return;
      }
    }
    if(previous && bingArchive.day===new Date().toDateString()){ bingDay=bingArchive.day; return; }
    const images=await fetchBingImages();
    if(!images.length || startBgMode!=="image" || version!==backgroundVersion) return;
    const idx=bingChoice==="auto"?0:(Number(bingChoice)||0);
    const img=images[idx]||images[0];
    if(img){
      applyStartBackground(img.url);
      if(bingChoice!=="auto") await chrome.storage.local.set({bingChoice:img.url});
    }
  }catch(e){}
}
async function renderBingChoices(){
  if(!bingGrid) return;
  let images;
  try{ images=await fetchBingImages(); }catch(e){ images=[]; }
  if(!images || !images.length){ bingGrid.innerHTML=""; return; }
  const {bingChoice,startBackground}=await chrome.storage.local.get({bingChoice:"auto",startBackground:""});
  bingGrid.innerHTML=images.map((img,i)=>`<button class="bing-thumb${!startBackground && (bingChoice===img.url || bingChoice===String(i))?" active":""}" data-idx="${i}" title="${escapeHTML(img.title||"")}" aria-label="${escapeHTML(img.title||String(i+1))}"><img src="${escapeHTML(img.url)}" alt=""></button>`).join("");
  bingAutoBtn.checked=!startBackground && bingChoice==="auto";
  bingGrid.querySelectorAll(".bing-thumb").forEach(btn=>{
    btn.onclick=async()=>{
      const idx=Number(btn.dataset.idx);
      applyStartBgMode("image");
      applyStartBackground(images[idx].url);
      bingAutoBtn.checked=false;
      await chrome.storage.local.set({bingChoice:images[idx].url,startBgMode:"image",startBackground:""});
      renderBingChoices();
    };
  });
}

const wallpaper=document.querySelector("#startWallpaper");
let requestedWallpaper="";
let wallpaperRequest=0;

let requestedFit="cover";
async function applyStartBackground(url,fit="cover"){
  if(url===requestedWallpaper && fit===requestedFit) return;
  requestedFit=fit;
  requestedWallpaper=url;
  const request=++wallpaperRequest;
  if(!url){
    wallpaper.replaceChildren();
    return;
  }
  const image=new Image();
  image.className="start-wallpaper";
  image.style.objectFit=fit;
  image.style.backgroundColor="#111";
  image.alt="";
  image.src=url;
  try{
    await image.decode();
  }catch{
    if(request===wallpaperRequest) requestedWallpaper="";
    return;
  }
  if(request!==wallpaperRequest) return;
  const previous=Array.from(wallpaper.children);
  wallpaper.append(image);
  if(!window.matchMedia("(prefers-reduced-motion: reduce)").matches){
    const fade=image.animate([{opacity:0},{opacity:1}], {
      duration:520, easing:"ease-in-out"
    });
    await fade.finished.catch(()=>{});
  }
  for(const layer of previous) layer.remove();
}

function applyStartBgMode(mode){
  backgroundVersion++;
  startBgMode=mode==="image"?"image":"arc";
  document.querySelector("#wallpaperControls").inert=startBgMode!=="image";
  if(bgModeSelect) bgModeSelect.value=startBgMode;
  if(flowArcCanvas){
    flowArcCanvas.hidden=startBgMode!=="arc";
    if(!flowArcCanvas.hidden && !flowArcController){
      flowArcController=startFlowArc(flowArcCanvas);
    }
  }
  flowArcController?.setActive(startBgMode==="arc" && document.body.classList.contains("on-start"));
}

function showBgThumb(url){
  bgDelete.disabled=bgUse.disabled=!url;
  const fit=selectedUploadFit();
  bgThumb.style.backgroundSize=fit==="fill"?"100% 100%":fit==="none"?"auto":fit;
  bgThumb.style.backgroundRepeat="no-repeat";
  bgThumb.style.backgroundColor=url?"#111":"var(--settings-background)";
  if(url){
    bgThumb.classList.add("has-image");
    bgThumb.style.backgroundImage=`url("${url}")`;
  } else {
    bgThumb.classList.remove("has-image");
    bgThumb.style.backgroundImage="";
  }
}

async function compressBackgroundImage(dataUrl){
  const img=new Image();
  await new Promise((resolve,reject)=>{
    img.onload=resolve;
    img.onerror=reject;
    img.src=dataUrl;
  });
  const maxW=1920;
  const scale=Math.min(1,maxW/(img.naturalWidth||maxW));
  const w=Math.max(1,Math.round(img.naturalWidth*scale));
  const h=Math.max(1,Math.round(img.naturalHeight*scale));
  const canvas=document.createElement("canvas");
  canvas.width=w;
  canvas.height=h;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#0b0e13";
  ctx.fillRect(0,0,w,h);
  ctx.drawImage(img,0,0,w,h);
  return canvas.toDataURL("image/webp",0.82);
}

async function loadStartBackground(){
  const v=await chrome.storage.local.get({startBackground:"",startBgMode:"arc",backgroundFit:"cover"});
  if(v.startBgMode==="arc"){
    applyStartBackground("");
    return;
  }
  if(v.startBackground){
    applyStartBackground(v.startBackground,v.backgroundFit);
  } else {
    loadBingBackground();
  }
}

async function currentTranslateTarget(){
  try{
    const { translateLanguage = "", language = "zh-CN" } = await chrome.storage.local.get({ translateLanguage: "", language: "zh-CN" });
    let target;
    if(translateLanguage === "off") target = null;
    else if(translateLanguage) target = translateTarget(translateLanguage);
    else target = translateTarget(language);
    console.log("[translate] settings", { translateLanguage, language }, "-> target", target);
    return target;
  }catch(err){
    console.warn("[translate] target resolve failed", err);
    return "zh-CN";
  }
}

async function autoTranslateBookmarks({force=false}={}){
  if(autoTranslating) return;
  autoTranslating=true;
  updateTranslateToggleLabel();
  try{
    const {translatePaused=false}=await chrome.storage.local.get({translatePaused:false});
    if(!force && translatePaused){
      applyTranslatePauseState(true);
      return;
    }
    const target=await currentTranslateTarget();
    if(!target){
      setTranslateStatus(t("settings.translateOff"), 2000);
      return;
    }
    const all=await getAll("bookmarks");
    const queue=[];
    for(const b of all){
      const title=String(b.title||"").trim();
      if(!title) continue;
      if(!force && b.translatedLanguage===target && b.translatedTitle) continue;
      queue.push(b);
    }
    console.log("[translate] target", target, "queue", queue.length, "force", force);
    const total=queue.length;
    if(!total) return;
    const ids=queue.map(b=>b.id);
    setTranslateStatus(t("translate.running", { n: total }));
    let done=0;
    let translated=0;
    let saved=0;
    let failed=0;
    const workers=Array.from({length:Math.min(6,queue.length)},async()=>{
      while(queue.length){
        if(translateStopped) break;
        const b=queue.pop();
        let text=null;
        try{
          text=await googleTranslate(b.title, target);
        }catch(err){
          console.warn(err);
          await new Promise(r=>setTimeout(r,250));
          try{ text=await googleTranslate(b.title, target); }catch(err2){ console.warn(err2); }
        }
        if(text){
          b.translatedTitle=text;
          translated++;
        } else {
          failed++;
        }
        b.translatedLanguage=target;
        try{
          await put("bookmarks",b);
          saved++;
        }catch(err){
          console.warn("[translate] save failed", b.id, err);
        }
        done++;
        setTranslateStatus(t("translate.progress", { done, total }));
      }
    });
    await Promise.all(workers);
    const verify=(await getAll("bookmarks")).filter(x=>ids.includes(x.id)).slice(0,5).map(x=>({
      id:x.id,
      title:x.title,
      translatedTitle:x.translatedTitle,
      translatedLanguage:x.translatedLanguage
    }));
    console.log("[translate] verify", verify);
    if(translateStopped){
      invalidateBookmarks();
      await reloadView();
      renderRecentGrid().catch(()=>{});
      setTranslateStatus(t("toast.translatePaused"), 4000);
    } else if(translated && !failed){
      invalidateBookmarks();
      await reloadView();
      renderRecentGrid().catch(()=>{});
      setTranslateStatus(t("toast.translated", { n: saved || translated }), 4000);
    } else if(translated){
      invalidateBookmarks();
      await reloadView();
      renderRecentGrid().catch(()=>{});
      setTranslateStatus(t("toast.translatePartial", { n: translated, m: failed }), 6000);
    } else if(total){
      setTranslateStatus(t("toast.translateFailed"), 6000);
    }
  }catch(err){
    console.warn(err);
  }finally{
    autoTranslating=false;
    updateTranslateToggleLabel();
  }
}

(async()=>{setLoading(true);try{await loadLanguage();await loadViewMode();renderRecentGrid();invalidateBookmarks();await renderStats();await renderCategories();await renderSuggestions();renderSortChips();renderViewModes();await render("");updateSearchClear();const editId=new URLSearchParams(location.search).get("edit");if(editId){showBookmarksPage();await openEditModal(editId,onBookmarkChanged);}else if(new URLSearchParams(location.search).get("focus")==="search"){showBookmarksPage();search.focus();search.select();}}catch(err){console.warn(err);}finally{setLoading(false)}})();

bindBrowserBookmarkSync(onBookmarkChanged);
