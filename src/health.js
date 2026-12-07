const HOUR = 3600000;

export function retryTime(value, now) {
  if (!value) return 0;
  const time = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
  return Number.isFinite(time) && time > now ? time : 0;
}

export function softMissing(title, html) {
  const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "";
  const error = /^(?:error\s*)?404\b|^(?:page not found|页面不存在|页面未找到)(?:$|\s|[|–-])/i;
  return error.test(title.trim()) && error.test(heading.replace(/<[^>]+>/g, "").trim());
}

export function classify(bookmark, result, soft = false, now = Date.now()) {
  const code = result.httpStatus;
  bookmark.lastHttpStatus = code;
  bookmark.nextCheckAt = Math.max(now + HOUR, result.retryAt || 0);
  if (result.error || !code) {
    bookmark.checkOutcome = "unreachable";
    return;
  }
  if (code === 404 || code === 410) {
    const previous = bookmark.missingSince;
    bookmark.missingSince = previous || now;
    bookmark.status = previous && now - previous >= HOUR ? "broken" : "suspected";
  } else {
    bookmark.missingSince = null;
    if (soft) bookmark.status = "suspected";
    else if (code === 401) bookmark.status = "login";
    else if (code === 403) bookmark.status = "restricted";
    else if (code >= 400) bookmark.status = "temporary";
    else bookmark.status = result.status;
  }
  bookmark.checkOutcome = bookmark.status;
}
