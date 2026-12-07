import { bindBrowserBookmarkSync } from "./browser-bookmark-sync.js";
import { t, loadLanguage, applyLanguage } from "./i18n.js";
import { getAll, put } from "./db.js";
import { domainOf, canonicalize } from "./common.js";
const lang=document.querySelector("#lang"),theme=document.querySelector("#theme"),saved=document.querySelector("#saved");
const exportBtn=document.querySelector("#exportJson"),importBtn=document.querySelector("#importJson"),importFile=document.querySelector("#importFile");
const homeBtn=document.querySelector("#homeBtn");
(async()=>{
 await loadLanguage();
 chrome.storage.local.get({language:"zh-CN",theme:"system"},v=>{lang.value=v.language;theme.value=v.theme;applyLanguage()});
})();
lang.addEventListener("change",()=>applyLanguage());
homeBtn.onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL("src/newtab.html")});
function applyThemePreview(value){
  const dark=value==="dark"||(value==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.body.classList.toggle("dark",dark);
}
theme.addEventListener("change",()=>applyThemePreview(theme.value));
document.querySelector("#save").onclick=async()=>{await chrome.storage.local.set({language:lang.value,theme:theme.value});saved.textContent=t("saved");setTimeout(()=>saved.textContent="",1200);applyLanguage()};
exportBtn.onclick=async()=>{
  const data=JSON.stringify(await getAll("bookmarks"),null,2);
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([data],{type:"application/json"}));
  a.download="liumo-export.json";
  a.click();
};
importBtn.onclick=()=>importFile.click();
importFile.onchange=async e=>{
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
        tags:Array.isArray(raw.tags)?raw.tags.filter(t=>typeof t==="string").slice(0,20):[],
        notes:String(raw.notes||""),language:String(raw.language||""),priority:["normal","important","critical"].includes(raw.priority)?raw.priority:"normal",
        status:"unknown",createdAt:Number(raw.createdAt)||now,lastOpenedAt:null,lastCheckedAt:null,
        lastChangedAt:null,contentHash:"",icon:String(raw.icon||""),autoTitle:false,
        lastModified:"",etag:"",categoryManual:!!raw.category,consecutiveFailures:0};
      await put("bookmarks",b);
      existing.add(id);
      added++;
    }
    saved.textContent=t("toast.imported",{n:added});
    setTimeout(()=>saved.textContent="",2600);
  } catch(err){
    saved.textContent=t("errors.importFailed");
    setTimeout(()=>saved.textContent="",2600);
  }
};

bindBrowserBookmarkSync();
