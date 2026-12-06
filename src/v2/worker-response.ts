export interface PmProposal {
  before: string;
  after: string;
}

export interface PmResponse {
  reply: string;
  proposal: PmProposal | null;
}

function decodeJsonString(value: string): string {
  try {
    return JSON.parse(`"${value}"`) as string;
  } catch {
    return value
      .replace(/\\n/g, "\n")
      .replace(/\\"/g, '"')
      .replace(/\\t/g, "\t");
  }
}

export function parsePmResponse(raw: string): PmResponse {
  const text = String(raw ?? "").trim();
  if (!text) return { reply: "", proposal: null };
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1)) as {
        reply?: unknown;
        proposal?: { before?: unknown; after?: unknown } | null;
      };
      const reply = typeof parsed.reply === "string" ? parsed.reply.trim() : "";
      const proposal =
        parsed.proposal &&
        typeof parsed.proposal.before === "string" &&
        typeof parsed.proposal.after === "string" &&
        parsed.proposal.after.trim()
          ? { before: parsed.proposal.before, after: parsed.proposal.after }
          : null;
      if (reply) return { reply, proposal };
    } catch {
      // tenta recuperar JSON malformado por quebras de linha
    }
    const replyMatch = text.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/);
    const beforeMatch = text.match(/"before"\s*:\s*"((?:\\.|[^"\\])*)"/);
    const afterMatch = text.match(/"after"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (replyMatch?.[1]) {
      const proposal =
        beforeMatch?.[1] !== undefined && afterMatch?.[1]
          ? { before: decodeJsonString(beforeMatch[1]), after: decodeJsonString(afterMatch[1]) }
          : null;
      return { reply: decodeJsonString(replyMatch[1]).trim(), proposal };
    }
  }
  return { reply: text, proposal: null };
}
