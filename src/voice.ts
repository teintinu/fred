import type { AppConfig } from "./config";

export interface CascadeDescriptor {
  id: string;
  label: string;
  available: boolean;
  reason: string;
  kind: string;
}

export class VoiceProviderError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

const STT_LABELS: Record<string, string> = {
  browser: "Navegador (Web Speech)",
  openai: "OpenAI Transcribe",
  grok: "Grok Voice Transcribe",
  gemini: "Gemini",
};

const TTS_LABELS: Record<string, string> = {
  browser: "Navegador (Speech Synthesis)",
  openai: "OpenAI TTS",
  gemini: "Gemini TTS",
};

function keyOf(config: AppConfig, provider: string): string {
  if (provider === "openai") return config.llm.openai.apiKey;
  if (provider === "grok") return config.llm.grok.apiKey;
  if (provider === "gemini") return config.llm.gemini.apiKey;
  return "";
}

export function cascadeCatalog(config: AppConfig): { stt: CascadeDescriptor[]; tts: CascadeDescriptor[] } {
  const describe = (kind: "stt" | "tts", id: string, label: string, available: boolean, reason: string): CascadeDescriptor => ({
    id,
    label,
    kind,
    available,
    reason,
  });
  return {
    stt: [
      describe("stt", "browser", STT_LABELS.browser, true, "Transcrição no dispositivo, sem chave e sem custo."),
      describe(
        "stt",
        "openai",
        STT_LABELS.openai,
        Boolean(config.llm.openai.apiKey),
        config.llm.openai.apiKey ? `Modelo ${config.voice.openaiSttModel}.` : "Defina OPENAI_API_KEY.",
      ),
      describe(
        "stt",
        "grok",
        STT_LABELS.grok,
        Boolean(config.llm.grok.apiKey),
        config.llm.grok.apiKey ? `Modelo ${config.voice.grokSttModel}.` : "Defina XAI_API_KEY.",
      ),
      describe(
        "stt",
        "gemini",
        STT_LABELS.gemini,
        Boolean(config.llm.gemini.apiKey),
        config.llm.gemini.apiKey ? `Modelo ${config.voice.geminiSttModel}.` : "Defina GEMINI_API_KEY.",
      ),
    ],
    tts: [
      describe("tts", "browser", TTS_LABELS.browser, true, "Síntese no dispositivo, sem chave e sem custo."),
      describe(
        "tts",
        "openai",
        TTS_LABELS.openai,
        Boolean(config.llm.openai.apiKey),
        config.llm.openai.apiKey ? `Modelo ${config.voice.openaiTtsModel}.` : "Defina OPENAI_API_KEY.",
      ),
      describe(
        "tts",
        "gemini",
        TTS_LABELS.gemini,
        Boolean(config.llm.gemini.apiKey),
        config.llm.gemini.apiKey ? `Modelo ${config.voice.geminiTtsModel}.` : "Defina GEMINI_API_KEY.",
      ),
    ],
  };
}

function ensure(condition: boolean, message: string, code: string): void {
  if (!condition) throw new VoiceProviderError(message, code, 400);
}

async function readError(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  return `HTTP ${response.status}${text ? `: ${text.slice(0, 240)}` : ""}`;
}

export async function transcribe(
  config: AppConfig,
  provider: string,
  audio: File | Blob,
  language = "pt",
): Promise<{ text: string; provider: string }> {
  const stt = provider === "browser" ? config.sttProvider : provider;
  if (stt === "browser") {
    throw new VoiceProviderError(
      "O provedor de STT escolhido é o navegador; o áudio deve ser transcrito no cliente.",
      "BROWSER_STT",
      409,
    );
  }
  ensure(keyOf(config, stt) !== "", `Chave ausente para ${STT_LABELS[stt] ?? stt}.`, "MISSING_KEY");

  if (stt === "openai" || stt === "grok") {
    const isOpenAi = stt === "openai";
    const base = (isOpenAi ? config.llm.openai.baseUrl : config.llm.grok.baseUrl).replace(/\/$/, "");
    const model = isOpenAi ? config.voice.openaiSttModel : config.voice.grokSttModel;
    const form = new FormData();
    form.append("file", audio, isOpenAi ? "audio.webm" : "audio.webm");
    form.append("model", model);
    form.append("language", language);
    form.append("response_format", "json");
    const response = await fetch(`${base}/audio/transcriptions`, {
      method: "POST",
      headers: { authorization: `Bearer ${keyOf(config, stt)}` },
      body: form,
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) {
      throw new VoiceProviderError(
        `Falha na transcrição (${STT_LABELS[stt]}): ${await readError(response)}`,
        "STT_FAILED",
      );
    }
    const payload = (await response.json()) as { text?: string };
    const text = (payload.text ?? "").trim();
    if (!text) throw new VoiceProviderError("Transcrição vazia.", "EMPTY_TRANSCRIPT", 422);
    return { text, provider: stt };
  }

  if (stt === "gemini") {
    const { baseUrl, model } = {
      baseUrl: config.llm.gemini.baseUrl.replace(/\/$/, ""),
      model: config.voice.geminiSttModel,
    };
    const buffer = Buffer.from(await audio.arrayBuffer());
    const payload = {
      contents: [
        {
          role: "user",
          parts: [
            { text: "Transcreva o áudio a seguir em português do Brasil. Devolva somente o texto falado, sem comentários." },
            { inlineData: { mimeType: audio.type || "audio/webm", data: buffer.toString("base64") } },
          ],
        },
      ],
      generationConfig: { temperature: 0, maxOutputTokens: 2_000 },
    };
    const response = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": keyOf(config, stt) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) {
      throw new VoiceProviderError(`Falha na transcrição (Gemini): ${await readError(response)}`, "STT_FAILED");
    }
    const body = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = (body.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? "")
      .join(" ")
      .trim();
    if (!text) throw new VoiceProviderError("Transcrição vazia.", "EMPTY_TRANSCRIPT", 422);
    return { text, provider: stt };
  }

  throw new VoiceProviderError(`Provedor de STT desconhecido: ${stt}.`, "UNKNOWN_STT", 400);
}

function pcmToWav(pcm: Buffer, sampleRate: number, channels = 1, bits = 16): Buffer {
  const byteRate = (sampleRate * channels * bits) / 8;
  const blockAlign = (channels * bits) / 8;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bits, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export async function synthesize(
  config: AppConfig,
  provider: string,
  text: string,
): Promise<{ audio: Buffer; mime: string; provider: string }> {
  const tts = provider === "browser" ? config.ttsProvider : provider;
  const clean = text.trim().slice(0, 4_000);
  ensure(clean.length > 0, "Texto vazio para síntese.", "EMPTY_TEXT");
  if (tts === "browser") {
    throw new VoiceProviderError(
      "O provedor de TTS escolhido é o navegador; a fala deve acontecer no cliente.",
      "BROWSER_TTS",
      409,
    );
  }
  ensure(keyOf(config, tts) !== "", `Chave ausente para ${TTS_LABELS[tts] ?? tts}.`, "MISSING_KEY");

  if (tts === "openai") {
    const base = config.llm.openai.baseUrl.replace(/\/$/, "");
    const response = await fetch(`${base}/audio/speech`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.llm.openai.apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: config.voice.openaiTtsModel,
        voice: config.voice.openaiTtsVoice,
        input: clean,
        response_format: "mp3",
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) {
      throw new VoiceProviderError(`Falha na síntese (OpenAI): ${await readError(response)}`, "TTS_FAILED");
    }
    return {
      audio: Buffer.from(await response.arrayBuffer()),
      mime: response.headers.get("content-type") ?? "audio/mpeg",
      provider: tts,
    };
  }

  if (tts === "gemini") {
    const base = config.llm.gemini.baseUrl.replace(/\/$/, "");
    const model = config.voice.geminiTtsModel;
    const payload = {
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Leia em português do Brasil, com tom natural, calmo e breve, exatamente o texto a seguir:\n\n${clean}`,
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: config.voice.geminiTtsVoice } } },
      },
    };
    const response = await fetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": config.llm.gemini.apiKey },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) {
      throw new VoiceProviderError(`Falha na síntese (Gemini): ${await readError(response)}`, "TTS_FAILED");
    }
    const body = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }>;
    };
    const inline = (body.candidates?.[0]?.content?.parts ?? []).find((part) => part.inlineData?.data)?.inlineData;
    if (!inline?.data) throw new VoiceProviderError("Gemini não devolveu áudio.", "TTS_FAILED");
    const raw = Buffer.from(inline.data, "base64");
    const mime = inline.mimeType ?? "audio/L16;codec=pcm;rate=24000";
    if (/pcm|L16/i.test(mime)) {
      const rateMatch = mime.match(/rate=(\d+)/i);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24_000;
      return { audio: pcmToWav(raw, sampleRate), mime: "audio/wav", provider: tts };
    }
    return { audio: raw, mime, provider: tts };
  }

  throw new VoiceProviderError(`Provedor de TTS desconhecido: ${tts}.`, "UNKNOWN_TTS", 400);
}

export function voiceRuntimeConfig(config: AppConfig, activeLlm: string): Record<string, unknown> {
  const catalog = cascadeCatalog(config);
  const stt = catalog.stt.find((item) => item.id === config.sttProvider) ?? catalog.stt[0]!;
  const tts = catalog.tts.find((item) => item.id === config.ttsProvider) ?? catalog.tts[0]!;
  return {
    mode: config.voiceMode,
    language: "pt-BR",
    holdToTalk: true,
    stt,
    tts,
    llm: activeLlm,
    providers: catalog,
    note:
      config.voiceMode === "live"
        ? "Modo live é experimental; se a sessão de áudio falhar, o cliente usa a cascata."
        : "Segure o microfone para falar. Solte para enviar. O botão Parar interrompe a resposta.",
  };
}
