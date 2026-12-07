const manifest = chrome.runtime.getManifest();
document.querySelector("#aboutName").textContent = manifest.name;
document.querySelector("#aboutVersion").textContent = manifest.version;

const dialog = document.querySelector("#aboutDialog");
document.querySelector("#aboutOpen").addEventListener("click", () => dialog.showModal());
document.querySelector("#aboutClose").addEventListener("click", () => dialog.close());
dialog.addEventListener("keydown", event => event.stopPropagation());
