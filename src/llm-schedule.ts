export interface LlmScheduleRule {
  id: string;
  from: string;
  to: string;
  provider: string;
  reason: string;
}

export interface LlmSchedule {
  version: 1;
  timezone: string;
  defaultProvider: string;
  rules: LlmScheduleRule[];
  updatedAt?: string;
}

export interface LlmPrice {
  id: string;
  label: string;
  input: number;
  output: number;
  unit: string;
  sourceUrl: string;
  note: string;
  model?: string;
  offPeak?: { from: string; to: string; discount: number; note: string };
}

export interface PriceResearch {
  prices: LlmPrice[];
  source: "openrouter" | "reference";
  fetchedAt: string;
  note: string;
}

export interface ScheduleResolution {
  provider: string;
  ruleId: string;
  reason: string;
  from: string;
  to: string;
}

export const LLM_PRICES: LlmPrice[] = [
  {
    id: "deepseek",
    label: "DeepSeek",
    input: 0.28,
    output: 0.42,
    unit: "USD por 1M tokens",
    sourceUrl: "https://api-docs.deepseek.com/quick_start/pricing",
    note: "deepseek-chat. Preço de referência; confira o link.",
    offPeak: {
      from: "13:30",
      to: "21:30",
      discount: 0.5,
      note: "Janela off-peak em America/Sao_Paulo; 50% de desconto de referência.",
    },
  },
  {
    id: "gemini",
    label: "Gemini",
    input: 0.1,
    output: 0.4,
    unit: "USD por 1M tokens",
    sourceUrl: "https://ai.google.dev/gemini-api/docs/pricing",
    note: "gemini-2.5-flash. Preço de referência; confira o link.",
  },
  {
    id: "openai",
    label: "OpenAI",
    input: 0.4,
    output: 1.6,
    unit: "USD por 1M tokens",
    sourceUrl: "https://openai.com/api/pricing/",
    note: "gpt-4.1-mini. Preço de referência; confira o link.",
  },
  {
    id: "grok",
    label: "Grok",
    input: 0.3,
    output: 0.5,
    unit: "USD por 1M tokens",
    sourceUrl: "https://docs.x.ai/docs/models",
    note: "grok-4-1-fast. Preço de referência; confira o link.",
  },
];

function minutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function inWindow(now: number, from: number, to: number): boolean {
  if (from === to) return true;
  if (from < to) return now >= from && now < to;
  return now >= from || now < to;
}

export function parseSchedule(raw: string): LlmSchedule | null {
  const text = raw.trim();
  if (!text) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const data = parsed as Record<string, unknown>;
  if (data.version !== 1) return null;
  const timezone = typeof data.timezone === "string" ? data.timezone : "America/Sao_Paulo";
  const defaultProvider = typeof data.defaultProvider === "string" ? data.defaultProvider : "";
  const rules: LlmScheduleRule[] = [];
  if (Array.isArray(data.rules)) {
    for (const item of data.rules) {
      if (!item || typeof item !== "object") return null;
      const rule = item as Record<string, unknown>;
      if (typeof rule.from !== "string" || minutes(rule.from) === null) return null;
      if (typeof rule.to !== "string" || minutes(rule.to) === null) return null;
      if (typeof rule.provider !== "string" || !rule.provider.trim()) return null;
      rules.push({
        id: typeof rule.id === "string" && rule.id ? rule.id : `rule-${rules.length + 1}`,
        from: rule.from,
        to: rule.to,
        provider: rule.provider.trim().toLowerCase(),
        reason: typeof rule.reason === "string" ? rule.reason : "",
      });
    }
  }
  if (!defaultProvider && rules.length === 0) return null;
  return {
    version: 1,
    timezone,
    defaultProvider: defaultProvider.toLowerCase(),
    rules,
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : undefined,
  };
}

export function localMinutes(now: Date, timezone = "America/Sao_Paulo"): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
    const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
    return hour * 60 + minute;
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

export function resolveSchedule(
  schedule: LlmSchedule | null,
  now: Date,
  available: string[],
): ScheduleResolution | null {
  if (!schedule) return null;
  const nowMinutes = localMinutes(now, schedule.timezone);
  for (const rule of schedule.rules) {
    const from = minutes(rule.from);
    const to = minutes(rule.to);
    if (from === null || to === null) continue;
    if (!inWindow(nowMinutes, from, to)) continue;
    if (available.length > 0 && !available.includes(rule.provider)) continue;
    return { provider: rule.provider, ruleId: rule.id, reason: rule.reason, from: rule.from, to: rule.to };
  }
  if (schedule.defaultProvider && (available.length === 0 || available.includes(schedule.defaultProvider))) {
    return {
      provider: schedule.defaultProvider,
      ruleId: "default",
      reason: "Faixa padrão da programação.",
      from: "00:00",
      to: "23:59",
    };
  }
  return null;
}

function priceIndex(price: LlmPrice, at: number): number {
  const base = price.input * 0.75 + price.output * 0.25;
  if (!price.offPeak) return base;
  const from = minutes(price.offPeak.from);
  const to = minutes(price.offPeak.to);
  if (from === null || to === null) return base;
  return inWindow(at, from, to) ? base * price.offPeak.discount : base;
}

function hhmm(value: number): string {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

export function suggestSchedule(available: string[], prices: LlmPrice[] = LLM_PRICES): LlmSchedule {
  if (available.length === 0) {
    return {
      version: 1,
      timezone: "America/Sao_Paulo",
      defaultProvider: "deepseek",
      rules: [
        {
          id: "deepseek-all",
          from: "00:00",
          to: "23:59",
          provider: "deepseek",
          reason: "DeepSeek em qualquer horário; nenhuma chave de LLM foi detectada.",
        },
      ],
    };
  }
  const usable = prices.filter((price) => available.includes(price.id));
  if (usable.length === 0) usable.push(prices[0] ?? LLM_PRICES[0]!);
  const slots: Array<{ from: number; to: number; provider: string; reason: string }> = [];
  for (let start = 0; start < 24 * 60; start += 30) {
    const end = Math.min(start + 30, 23 * 60 + 59);
    let best: { price: LlmPrice; cost: number } | null = null;
    for (const price of usable) {
      const cost = priceIndex(price, start);
      if (!best || cost < best.cost) best = { price, cost };
    }
    if (!best) continue;
    const offPeak = best.price.offPeak;
    const isOffPeak = offPeak
      ? inWindow(start, minutes(offPeak.from) ?? 0, minutes(offPeak.to) ?? 0)
      : false;
    const reason = isOffPeak
      ? `${best.price.label} em janela off-peak (${offPeak?.discount === 0.5 ? "50%" : "desconto"} de referência).`
      : `${best.price.label} na faixa; menor custo de referência entre as chaves disponíveis.`;
    const previous = slots.at(-1);
    if (previous && previous.provider === best.price.id && previous.reason === reason) {
      previous.to = end;
    } else {
      slots.push({ from: start, to: end, provider: best.price.id, reason });
    }
  }
  const rules = slots.map((slot, index) => ({
    id: `faixa-${index + 1}`,
    from: hhmm(slot.from),
    to: hhmm(slot.to),
    provider: slot.provider,
    reason: slot.reason,
  }));
  const counts = new Map<string, number>();
  for (const rule of rules) counts.set(rule.provider, (counts.get(rule.provider) ?? 0) + 1);
  const defaultProvider = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? usable[0]!.id;
  return {
    version: 1,
    timezone: "America/Sao_Paulo",
    defaultProvider,
    rules,
  };
}

export function scheduleText(schedule: LlmSchedule): string {
  return JSON.stringify(schedule, null, 2);
}


const OPENROUTER_MODELS: Record<string, string> = {
  deepseek: "deepseek/deepseek-chat",
  openai: "openai/gpt-4.1-mini",
  gemini: "google/gemini-2.5-flash-lite",
  grok: "x-ai/grok-4.3",
};

let priceCache: { result: PriceResearch; at: number } | null = null;

export async function researchPrices(): Promise<PriceResearch> {
  if (priceCache && Date.now() - priceCache.at < 5 * 60_000) return priceCache.result;
  const fallback: PriceResearch = {
    prices: LLM_PRICES,
    source: "reference",
    fetchedAt: new Date().toISOString(),
    note: "Tabela local de referência. Confira o link oficial de cada provedor.",
  };
  try {
    const response = await fetch("https://openrouter.ai/api/v1/models", {
      headers: { accept: "application/json", "user-agent": "fred-schedule/1" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = (await response.json()) as { data?: Array<Record<string, unknown>> };
    const models = Array.isArray(payload.data) ? payload.data : [];
    const prices: LlmPrice[] = [];
    for (const base of LLM_PRICES) {
      const wanted = OPENROUTER_MODELS[base.id];
      const model = models.find((item) => item.id === wanted) as
        | { id?: string; pricing?: { prompt?: string; completion?: string } }
        | undefined;
      const prompt = Number(model?.pricing?.prompt);
      const completion = Number(model?.pricing?.completion);
      if (!model || !Number.isFinite(prompt) || !Number.isFinite(completion)) {
        prices.push(base);
        continue;
      }
      prices.push({
        ...base,
        input: Number((prompt * 1_000_000).toFixed(4)),
        output: Number((completion * 1_000_000).toFixed(4)),
        model: model.id ?? wanted,
        sourceUrl: "https://openrouter.ai/models",
        note: `OpenRouter: ${model.id ?? wanted}. Preço do catálogo público, sem desconto off-peak.`,
        offPeak: undefined,
      });
    }
    const live = prices.some((price) => price.model);
    const result: PriceResearch = live
      ? {
          prices,
          source: "openrouter",
          fetchedAt: new Date().toISOString(),
          note: "Preços consultados no catálogo público do OpenRouter. Confirme no provedor antes de aprovar.",
        }
      : fallback;
    priceCache = { result, at: Date.now() };
    return result;
  } catch {
    priceCache = { result: fallback, at: Date.now() };
    return fallback;
  }
}
