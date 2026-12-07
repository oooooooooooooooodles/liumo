// Runtime port of src/avatar/avatar.ts used by the vanilla MV3 UI.
export function generateBookmarkAvatar(input) {
  const seed = extractSeed(input);
  const clean = seed.replace(/[\p{P}\p{S}]/gu, "");
  const char = clean ? clean.charAt(0).toUpperCase() : "?";
  return {
    char,
    backgroundStyle: "linear-gradient(135deg, #9aa0a8, #6b7280)"
  };
}

export function avatarMarkup(input, className = "check-progress-avatar") {
  const { char, backgroundStyle } = generateBookmarkAvatar(input);
  const safe = String(char).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
  return `<span class="${className}" style="background:${backgroundStyle};color:#fff">${safe}</span>`;
}

function extractSeed(input) {
  const trimmed = String(input || "").trim();
  if (!trimmed) return "";

  let value = trimmed.toLowerCase();
  value = value.replace(/^https?:\/\//i, "");
  value = value.replace(/^www\./i, "");
  value = value.replace(/^([^/?#]+).*$/, "$1");
  value = value.replace(/^([^:]+).*$/, "$1");

  const parts = value.split(".").filter(Boolean);
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    if (last.length === 2 && parts.length >= 3) {
      return parts[parts.length - 3];
    }
    return parts[parts.length - 2];
  }
  return parts[0] || value;
}
