import { saveCurrentTab } from "./app.js";
import { t, loadLanguage } from "./i18n.js";

const save=document.querySelector("#save");
const message=document.querySelector("#msg");
let existingId;

function showSaved(id,folder){
  existingId=id;
  save.removeAttribute("data-i18n");
  save.textContent=t("bookmark.edit");
  message.textContent=["✓ "+t("saved"),folder].filter(Boolean).join(" · ");
}

async function initialize(){
  await loadLanguage();
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  const title=document.createElement("div");
  title.className="current-title";
  title.textContent=tab?.title || t("popup.currentPage");
  const domain=document.createElement("div");
  domain.className="bookmark-domain";
  domain.textContent=tab?.url ? new URL(tab.url).hostname : "";
  document.querySelector("#current").replaceChildren(title,domain);
  if(!tab?.url || /^(chrome|edge|brave|about):/.test(tab.url)){
    message.textContent=t("errors.cannotSave");
    return;
  }
  const [match]=await chrome.bookmarks.search({url:tab.url});
  if(match){
    const [folder]=await chrome.bookmarks.get(match.parentId);
    showSaved(match.id,folder?.title);
  }
  save.disabled=false;
}

save.onclick=async()=>{
  save.disabled=true;
  try{
    if(existingId){
      const result=await chrome.runtime.sendMessage({type:"sync",force:true});
      if(result?.error) throw new Error(result.error);
      await chrome.tabs.create({url:chrome.runtime.getURL("src/newtab.html")+"?edit="+encodeURIComponent(existingId)});
    }else{
      const bookmark=await saveCurrentTab();
      showSaved(bookmark.id,bookmark.folder);
    }
  }catch(error){
    message.textContent=error.message || t("errors.saveFailed");
  }finally{
    save.disabled=false;
  }
};
initialize().catch(error=>{ message.textContent=error.message || t("errors.saveFailed"); });
document.querySelector("#searchBtn").onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL("src/newtab.html")+"?focus=search"});
document.querySelector("#homeBtn").onclick=()=>chrome.tabs.create({url:chrome.runtime.getURL("src/newtab.html")});
