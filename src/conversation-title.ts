function stripMarkdown(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[\s>*+-]+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .replace(/[`*_~]/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function conversationTitleFromText(raw: string, max = 64): string {
  const lines = String(raw ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const first = lines[0] ?? "";
  const heading = first.replace(/^#{1,6}\s*/, "").split(/\s+#{1,6}\s+/)[0] ?? first;
  const cleaned = stripMarkdown(heading).replace(/[.,;:!?]+$/, "").trim();
  if (!cleaned) return "Nova conversa";
  if (cleaned.length <= max) return cleaned;
  const cut = cleaned.slice(0, max);
  const boundary = cut.lastIndexOf(" ");
  return `${(boundary > max * 0.6 ? cut.slice(0, boundary) : cut).trim()}…`;
}
