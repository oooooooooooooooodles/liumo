export function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); }
  catch { return ""; }
}

export function primaryDomain(host) {
  const h = String(host || "").toLowerCase().replace(/^www\./, "");
  const parts = h.split(".").filter(Boolean);
  if (parts.length <= 2) return h;
  return parts.slice(-2).join(".");
}

export function canonicalize(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    ["utm_source","utm_medium","utm_campaign","utm_term","utm_content","gclid","fbclid"].forEach(k => u.searchParams.delete(k));
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    if ((u.protocol === "http:" && u.port === "80") || (u.protocol === "https:" && u.port === "443")) {
      u.port = "";
    }
    u.pathname = u.pathname.replace(/\/+$/, "") || "/";
    const params = [...u.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    u.search = "";
    params.forEach(([k, v]) => u.searchParams.append(k, v));
    return u.toString();
  } catch {
    return url;
  }
}

export function escapeHTML(s = "") {
  return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;" }[c]));
}

export function languageHint(title = "") {
  if (/[\u3040-\u30ff]/.test(title)) return "ja";
  if (/[\uac00-\ud7af]/.test(title)) return "ko";
  if (/[\u4e00-\u9fff]/.test(title)) return "zh";
  return "en";
}

export function scoreBookmark(b, q) {
  if (!q) return 0;
  const terms = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return 0;
  const url = String(b.url || "");
  let path = "";
  try { path = new URL(url).pathname.toLowerCase(); } catch {}
  const haystacks = {
    title: String(b.title || "").toLowerCase(),
    translatedTitle: String(b.translatedTitle || "").toLowerCase(),
    domain: String(b.domain || "").toLowerCase(),
    url: url.toLowerCase(),
    path,
    tags: (b.tags || []).join(" ").toLowerCase(),
    notes: String(b.notes || "").toLowerCase(),
    folder: String(b.folder || "").toLowerCase(),
    category: String(b.category || "").toLowerCase()
  };
  let total = 0;
  for (const term of terms) {
    let score = 0;
    if (haystacks.title.includes(term)) score += 10;
    if (haystacks.title.startsWith(term)) score += 3;
    if (haystacks.translatedTitle.includes(term)) score += 9;
    if (haystacks.domain.includes(term)) score += 7;
    if (haystacks.url.includes(term)) score += 5;
    if (haystacks.path.includes(term)) score += 4;
    if (haystacks.tags.includes(term)) score += 4;
    if (haystacks.notes.includes(term)) score += 4;
    if (haystacks.folder.includes(term)) score += 2;
    if (haystacks.category.includes(term)) score += 3;
    total += score;
  }
  return total;
}

export function relativeTime(ts) {
  if (!ts) return "—";
  const d = Date.now() - ts;
  const mins = Math.floor(d/60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.floor(mins/60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h/24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}
