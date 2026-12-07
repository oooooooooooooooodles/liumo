import { t } from "./i18n.js";

export function bindBrowserBookmarkSync(afterSync) {
  const button = document.querySelector("#syncBrowserBookmarks");
  const status = document.querySelector("#browserSyncStatus");
  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = t("settings.browserSyncBusy");
    try {
      const result = await chrome.runtime.sendMessage({ type: "sync", force: true });
      if (!Number.isInteger(result?.count)) throw new Error("Sync failed");
      await afterSync?.();
      status.textContent = t("settings.browserSyncDone", { n: result.count });
    } catch {
      status.textContent = t("settings.browserSyncFailed");
    } finally {
      button.disabled = false;
    }
  });
}
