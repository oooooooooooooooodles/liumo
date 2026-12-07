const TRANSLATE_TIMEOUT_MS = 8000;

export function translateTarget(lang) {
  const s = String(lang || "").toLowerCase();
  if (s.startsWith("zh")) return "zh-CN";
  if (s.startsWith("ja")) return "ja";
  if (s.startsWith("ko")) return "ko";
  return "en";
}

export function googleTranslateUrl(text, target = "zh-CN") {
  const q = encodeURIComponent(String(text || ""));
  const tl = encodeURIComponent(target);
  return `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${q}`;
}

export function parseGoogleTranslate(data) {
  if (!Array.isArray(data?.[0])) return "";
  return data[0].map(segment => (segment && segment[0]) || "").join("");
}

export async function googleTranslate(text, target = "zh-CN") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRANSLATE_TIMEOUT_MS);
  try {
    const res = await fetch(googleTranslateUrl(text, target), { signal: controller.signal });
    if (!res.ok) throw new Error(`translate request failed: ${res.status}`);
    return parseGoogleTranslate(await res.json());
  } finally {
    clearTimeout(timer);
  }
}
