export interface AvatarData {
  char: string;
  backgroundStyle: string;
}

function extractSeed(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";

  let value = trimmed.toLowerCase();
  value = value.replace(/^https?:\/\//i, "");
  value = value.replace(/^www\./i, "");

  // Keep only the host part, dropping path/query/hash and port.
  value = value.replace(/^([^/?#]+).*$/, "$1");
  value = value.replace(/^([^:]+).*$/, "$1");

  const parts = value.split(".").filter(Boolean);
  if (parts.length >= 2) {
    // Prefer the registrable label: example.com -> example; bbc.co.uk -> bbc.
    const last = parts[parts.length - 1];
    if (last.length === 2 && parts.length >= 3) {
      return parts[parts.length - 3];
    }
    return parts[parts.length - 2];
  }
  return parts[0] || value;
}

export function generateBookmarkAvatar(input: string): AvatarData {
  const seed = extractSeed(input);
  const clean = seed.replace(/[\p{P}\p{S}]/gu, "");
  const char = clean ? clean.charAt(0).toUpperCase() : "?";

  return {
    char,
    backgroundStyle: "linear-gradient(135deg, #9aa0a8, #6b7280)"
  };
}
