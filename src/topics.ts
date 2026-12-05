export interface Topic {
  id: number;
  title: string;
  text: string;
}

function cleanTitle(text: string): string {
  const first = text.split(/\n/)[0] ?? text;
  const sentence = first.split(/(?<=[.!?])\s/)[0] ?? first;
  return sentence.replace(/\s+/g, " ").replace(/[.;:,]+$/, "").slice(0, 80).trim();
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9])/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function planTopics(input: string): Topic[] | null {
  const text = input.trim();
  if (text.length < 800) return null;

  let chunks = text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (chunks.length < 2) {
    chunks = splitSentences(text);
  }
  if (chunks.length < 2) return null;

  const topics: string[] = [];
  let current = "";
  for (const chunk of chunks) {
    if (chunk.length > 1_200) {
      if (current) {
        topics.push(current);
        current = "";
      }
      const sentences = splitSentences(chunk);
      for (const sentence of sentences) {
        if ((current + " " + sentence).trim().length > 900 && current) {
          topics.push(current.trim());
          current = sentence;
        } else {
          current = `${current} ${sentence}`.trim();
        }
      }
      continue;
    }
    if ((current + "\n\n" + chunk).trim().length > 1_200 && current) {
      topics.push(current.trim());
      current = chunk;
    } else {
      current = `${current}\n\n${chunk}`.trim();
    }
  }
  if (current.trim()) topics.push(current.trim());

  if (topics.length < 2) {
    const midpoint = Math.floor(text.length / 2);
    const boundary = text.indexOf(" ", midpoint);
    const cut = boundary > 0 ? boundary : midpoint;
    return [
      { id: 1, title: cleanTitle(text.slice(0, cut)) || "Tópico 1", text: text.slice(0, cut).trim() },
      { id: 2, title: cleanTitle(text.slice(cut)) || "Tópico 2", text: text.slice(cut).trim() },
    ];
  }

  return topics.slice(0, 8).map((body, index) => ({
    id: index + 1,
    title: cleanTitle(body) || `Tópico ${index + 1}`,
    text: body,
  }));
}
