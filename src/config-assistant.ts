import type { AppConfig } from "./config";

export interface ProviderGuide {
  id: string;
  label: string;
  key: string;
  url: string;
  steps: string;
}

export const PROVIDER_GUIDES: Record<string, ProviderGuide> = {
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    key: "DEEPSEEK_API_KEY",
    url: "https://platform.deepseek.com/api_keys",
    steps: "Crie a chave em API Keys, copie e cole no JSON em DEEPSEEK_API_KEY.",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    key: "OPENAI_API_KEY",
    url: "https://platform.openai.com/api-keys",
    steps: "Crie uma chave de projeto em API keys e cole em OPENAI_API_KEY.",
  },
  gemini: {
    id: "gemini",
    label: "Gemini",
    key: "GEMINI_API_KEY",
    url: "https://aistudio.google.com/app/apikey",
    steps: "Gere uma API key no Google AI Studio e cole em GEMINI_API_KEY.",
  },
  grok: {
    id: "grok",
    label: "Grok",
    key: "XAI_API_KEY",
    url: "https://console.x.ai",
    steps: "Crie uma API key no console da xAI e cole em XAI_API_KEY.",
  },
};

const PROVIDER_ALIASES: Record<string, string> = {
  deepseek: "deepseek",
  openai: "openai",
  gemini: "gemini",
  google: "gemini",
  grok: "grok",
  xai: "grok",
  "x.ai": "grok",
};

export interface ConfigIntent {
  changes: Record<string, string>;
  provider: string;
  needs: string[];
  wantsPrices: boolean;
  summary: string;
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function configSummary(config: AppConfig, activeProvider = "deepseek"): string {
  const voice = config.voiceMode === "live" ? "voz ao vivo" : "voz em cascata";
  const labels: Record<string, string> = {
    deepseek: "DeepSeek",
    openai: "OpenAI",
    gemini: "Gemini",
    grok: "Grok",
  };
  const llm = config.llm[activeProvider as keyof AppConfig["llm"]];
  return [
    `Modo: ${voice}.`,
    `Ouvir: ${config.sttProvider}; falar: ${config.ttsProvider}.`,
    `LLM principal: ${labels[activeProvider] ?? activeProvider}${llm?.apiKey ? "" : " sem chave"}; modelos ${config.llm.deepseek.model}, ${config.llm.openai.model}, ${config.llm.gemini.model}, ${config.llm.grok.model}.`,
    `OpenHands: ${config.openhandsUrl ? "conectado" : "sem URL"}. Laya: ${config.laya.url ? "conectado" : "sem URL"}.`,
  ].join(" ");
}

export function keyForProvider(provider: string): string {
  return PROVIDER_GUIDES[provider]?.key ?? "";
}

export function parseConfigIntent(text: string, config: AppConfig): ConfigIntent {
  const lower = normalize(text);
  const changes: Record<string, string> = {};
  let provider = "";
  const needs: string[] = [];
  let wantsPrices = false;
  let summary = "";

  for (const [alias, id] of Object.entries(PROVIDER_ALIASES)) {
    if (new RegExp(`\\b${alias.replace(".", "\\.")}\\b`).test(lower)) {
      provider = id;
      break;
    }
  }

  const wantsLive = /\b(ao vivo|live|realtime|tempo real)\b/.test(lower);
  const wantsCascade = /\b(cascata|cascade)\b/.test(lower);

  if (wantsLive) {
    changes.FRED_VOICE_MODE = "live";
    if (provider === "gemini") {
      changes.FRED_STT_PROVIDER = "gemini";
      changes.FRED_TTS_PROVIDER = "gemini";
      needs.push("GEMINI_API_KEY");
      summary = "Vou deixar a voz ao vivo com Gemini.";
    } else if (provider === "openai") {
      changes.FRED_STT_PROVIDER = "openai";
      changes.FRED_TTS_PROVIDER = "openai";
      needs.push("OPENAI_API_KEY");
      summary = "Vou deixar a voz ao vivo com OpenAI.";
    } else if (provider === "grok") {
      changes.FRED_STT_PROVIDER = "grok";
      needs.push("XAI_API_KEY");
      summary = "Vou deixar a voz ao vivo com Grok.";
    } else {
      changes.FRED_STT_PROVIDER = "gemini";
      changes.FRED_TTS_PROVIDER = "gemini";
      needs.push("GEMINI_API_KEY");
      summary = "Vou usar a voz ao vivo com Gemini. Se preferir outro provedor, diga o nome.";
    }
  } else if (wantsCascade) {
    changes.FRED_VOICE_MODE = "cascade";
    changes.FRED_STT_PROVIDER = "browser";
    changes.FRED_TTS_PROVIDER = "browser";
    summary = "Vou voltar para voz em cascata com STT e TTS do navegador.";
  }

  let providerOut = "";
  if (provider) {
    changes[`${provider === "grok" ? "XAI" : provider.toUpperCase()}_MODEL`] =
      config.llm[provider as keyof AppConfig["llm"]].model;
    if (!wantsLive) {
      providerOut = provider;
      needs.push(PROVIDER_GUIDES[provider]!.key);
      summary = `Vou usar ${PROVIDER_GUIDES[provider]!.label} no raciocínio${wantsCascade ? " em cascata" : ""}.`;
    }
  }

  const modelMatch = lower.match(/modelo\s+([a-z0-9._/-]+(?:\s+[a-z0-9._/-]+)?)/);
  if (modelMatch?.[1] && provider) {
    const model = modelMatch[1].trim().split(/\s+/)[0]!;
    const key = `${provider === "grok" ? "XAI" : provider.toUpperCase()}_MODEL`;
    changes[key] = model;
    summary = `Vou trocar o modelo de ${PROVIDER_GUIDES[provider]!.label} para ${model}.`;
  }

  if (/\b(custo|custos|preco|precos|barato|barata|caro|caros|orcamento|web)\b/.test(lower)) {
    wantsPrices = true;
  }
  if (/\b(chave|api key|token|autorizacao|autorizar)\b/.test(lower)) {
    if (provider) needs.push(PROVIDER_GUIDES[provider]!.key);
    else if (config.llm.deepseek.apiKey === "") needs.push("DEEPSEEK_API_KEY");
  }

  return {
    changes,
    provider: providerOut,
    needs: [...new Set(needs)],
    wantsPrices,
    summary,
  };
}

export function guideFor(key: string): ProviderGuide | null {
  return Object.values(PROVIDER_GUIDES).find((guide) => guide.key === key) ?? null;
}
