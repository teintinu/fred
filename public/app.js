const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const CAPABILITY_LABELS = {
  voice: "Voz",
  llm: "Linguagem (LLM)",
  runtime: "Runtime de agentes",
  scm: "Git / código",
  issues: "Issues",
};

const TASK_COLUMNS = [
  ["blocked", "Bloqueado"],
  ["todo", "A fazer"],
  ["progress", "Em progresso"],
  ["review", "Em revisão"],
  ["testing", "Teste alfa"],
  ["done", "Concluído"],
];

const COMMANDS = [
  ["diff", "mostre o diff"],
  ["kanban", "abra o kanban de features"],
  ["chart", "abrir gráficos"],
  ["prototype", "abrir protótipos"],
  ["prioritize", "coloque a feature voz em tempo real no topo"],
  ["workspace", "criar workspace"],
  ["llm-schedule", "replanejar uso de llms"],
  ["install", "instalar o aplicativo"],
  ["settings", "abrir ajustes"],
];

const state = {
  data: null,
  mode: "voice",
  voiceState: "idle",
  level: 0,
  listening: false,
  recognition: null,
  meter: { stream: null, ctx: null, analyser: null, data: null },
  speak: true,
  messages: [],
  canvas: null,
  canvasPayload: {},
  installPrompt: null,
  installable: false,
  diff: null,
  diffRepo: 0,
  kanbanLevel: "features",
  protoId: "A",
  generatedProtoId: null,
  chartId: "coverage",
  tests: {},
  sw: null,
  refreshing: false,
  toastTimer: 0,
  synthVoice: null,
  openhandsChecked: false,
  voice: null,
  attachments: [],
  selectedAttachments: new Set(),
  recorder: null,
  recordingChunks: [],
  audio: null,
  speechAbort: null,
  commandAbort: null,
  talkActive: false,
  configView: null,
  configTab: "voz",
  projectFilter: null,
  brainstormId: null,
  brainstorms: [],
  pending: null,
  review: null,
  conversations: [],
  currentConversationId: null,
  brainstormFeatures: [],
  diffMeta: null,
  featureMenuId: null,
  currentJobs: [],
  pullRequests: null,
  roles: [],
  rolesById: {},
  conversationPopoverOpen: false,
  openhandsStatus: null,
  thinking: null,
  thinkingTimer: null,
  workspaces: [],
  activeWorkspace: null,
  topics: [],
  topicsDone: new Set(),
  uploadPhase: "brainstorm",
  uploading: false,
  annotations: [],
  annotationsConversationId: null,
  commentSelection: null,
  commentEditingId: null,
  commentTimer: 0,
};

const canvasEl = $("#canvas");
const canvasBody = $("#canvas-body");
const canvasTitle = $("#canvas-title");
const scrim = $("#scrim");
const toastEl = $("#toast");

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function displayConversationTitle(value) {
  const first = String(value ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean) ?? "";
  const heading = first.replace(/^#{1,6}\s*/, "").split(/\s+#{1,6}\s+/)[0] ?? first;
  const clean = heading
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[\s>*+-]+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .replace(/[`*_~]/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.,;:!?]+$/, "")
    .trim();
  return clean || "Nova conversa";
}

function safeStorageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // modo privado pode bloquear; a sessão continua em memória
  }
}

function safeStorageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // modo privado pode bloquear
  }
}

function composerDraftKey(conversationId = state.currentConversationId) {
  if (!state.activeWorkspace?.id || !conversationId) return "";
  return `fred.draft.${state.activeWorkspace.id}.${conversationId}`;
}

function saveComposerDraft() {
  const key = composerDraftKey();
  const prompt = $("#prompt");
  if (!key || !prompt) return;
  const text = prompt.value;
  const attachmentIds = [...state.selectedAttachments];
  if (!text && attachmentIds.length === 0) {
    safeStorageRemove(key);
    return;
  }
  safeStorageSet(
    key,
    JSON.stringify({ text, attachmentIds, updatedAt: Date.now() }),
  );
}

function clearComposerDraft(conversationId = state.currentConversationId) {
  const key = composerDraftKey(conversationId);
  if (key) safeStorageRemove(key);
}

function restoreComposerDraft() {
  const prompt = $("#prompt");
  if (!prompt) return;
  const key = composerDraftKey();
  const raw = key ? safeStorageGet(key) : null;
  let draft = null;
  if (raw) {
    try {
      draft = JSON.parse(raw);
    } catch {
      draft = null;
    }
  }
  prompt.value = typeof draft?.text === "string" ? draft.text : "";
  prompt.style.height = "auto";
  prompt.style.height = `${Math.min(prompt.scrollHeight, 160)}px`;
  state.selectedAttachments.clear();
  const available = new Set((state.attachments ?? []).map((item) => item.id));
  for (const id of Array.isArray(draft?.attachmentIds) ? draft.attachmentIds : []) {
    if (typeof id === "number" && available.has(id)) state.selectedAttachments.add(id);
  }
  renderAttachmentChips();
}

let notificationSource = null;
let liveSource = null;
let liveRefreshTimer = null;

function connectLive() {
  if (liveSource) return;
  liveSource = new EventSource("/api/live");
  liveSource.addEventListener("state", (event) => {
    let payload = {};
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }
    scheduleLiveRefresh(payload);
  });
}

function scheduleLiveRefresh(payload) {
  window.clearTimeout(liveRefreshTimer);
  liveRefreshTimer = window.setTimeout(async () => {
    if (state.commandAbort) return;
    const beforeWorkspace = state.activeWorkspace?.id ?? null;
    try {
      await refreshState();
      const areas = Array.isArray(payload.areas) ? payload.areas : [];
      if (areas.includes("conversation")) await reloadCurrentConversation();
      if (state.data) state.conversations = state.data.conversations ?? state.conversations;
      const afterWorkspace = state.activeWorkspace?.id ?? null;
      if (areas.includes("workspace") && afterWorkspace !== beforeWorkspace) {
        toast(`Workspace ativo sincronizado: ${state.activeWorkspace?.name ?? "nenhum"}.`);
      }
      if (state.canvas === "kanban") renderKanbanCanvas();
      else if (state.canvas === "brainstorm") renderBrainstormCanvas();
      else if (state.canvas === "workspaces") renderWorkspacesCanvas();
      else if (state.canvas === "review") await refreshReviewState();
      else if (state.canvas === "pending") {
        const pending = await api("/api/pending", { method: "POST" });
        state.pending = pending;
        renderPendingCanvas();
      }
    } catch {
      // a próxima mutação ou reconexão tenta de novo
    }
  }, 220);
}

function notificationsEnabled() {
  return (
    "Notification" in window &&
    Notification.permission === "granted" &&
    safeStorageGet("fred.notify") !== "off"
  );
}

function connectNotifications() {
  if (!notificationsEnabled() || notificationSource) return;
  notificationSource = new EventSource("/api/notifications");
  notificationSource.addEventListener("task", (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data?.type === "task") showTaskNotification(data);
    } catch {
      // evento inválido
    }
  });
}

function disconnectNotifications() {
  if (notificationSource) {
    notificationSource.close();
    notificationSource = null;
  }
}

function showTaskNotification(data) {
  const title = data.status === "done" ? "Tarefa concluída" : "Tarefa bloqueada";
  const options = {
    body: data.title,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    tag: `fred-task-${data.id}`,
    data: { url: "/?canvas=kanban" },
  };
  try {
    if (navigator.serviceWorker?.ready) {
      navigator.serviceWorker.ready
        .then((registration) => registration.showNotification(title, options))
        .catch(() => new Notification(title, options));
    } else {
      new Notification(title, options);
    }
  } catch {
    // sem permissão ou sem suporte
  }
  toast(`${title}: ${data.title}`);
  if (state.canvas === "kanban") renderKanbanCanvas();
}

async function toggleNotifications() {
  if (!("Notification" in window)) {
    toast("Este navegador não oferece notificações.");
    return;
  }
  if (notificationsEnabled()) {
    safeStorageSet("fred.notify", "off");
    disconnectNotifications();
    toast("Notificações de tarefas desativadas.");
    renderSettingsCanvas();
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission === "granted") {
    safeStorageSet("fred.notify", "on");
    connectNotifications();
    toast("Notificações de tarefas ativadas.");
  } else {
    toast("Permissão de notificação não concedida.");
  }
  renderSettingsCanvas();
}

function relativeTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diff = Date.now() - date.getTime();
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(hours / 24);
  return `${days} d`;
}

async function api(path, options = {}) {
  const headers = { ...(options.body ? { "content-type": "application/json" } : {}), ...(options.headers ?? {}) };
  const response = await fetch(path, { ...options, headers });
  if (response.status === 401) {
    window.location.assign("/login");
    throw new Error("Sessão expirada.");
  }
  const contentType = response.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) {
    const message = typeof body === "object" && body && body.error ? body.error : `HTTP ${response.status}`;
    const error = new Error(message);
    error.body = body;
    error.status = response.status;
    throw error;
  }
  return body;
}

function toast(text, action) {
  window.clearTimeout(state.toastTimer);
  toastEl.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = text;
  toastEl.appendChild(span);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      toastEl.classList.add("hidden");
      action.onClick();
    });
    toastEl.appendChild(button);
  }
  toastEl.classList.remove("hidden");
  state.toastTimer = window.setTimeout(() => toastEl.classList.add("hidden"), action ? 12_000 : 4_200);
}

/* ---------------------------------- voz ---------------------------------- */

const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;

function voiceInfo() {
  return state.data?.voice ?? state.voice ?? null;
}

function sttProvider() {
  return voiceInfo()?.stt?.id ?? "browser";
}

function ttsProvider() {
  return voiceInfo()?.tts?.id ?? "browser";
}

function updateStopButton() {
  const visible = state.voiceState === "thinking" || state.voiceState === "speaking";
  $("#stop-button")?.classList.toggle("hidden", !visible);
}

function setVoiceState(next) {
  state.voiceState = next;
  document.body.dataset.voiceState = next;
  const labels = {
    idle: "Segure o microfone para falar.",
    listening: "Ouvindo... solte para enviar.",
    thinking: "Pensando e executando.",
    speaking: "Respondendo. Use Parar para interromper.",
  };
  $("#voice-status").textContent = labels[next] ?? labels.idle;
  updateStopButton();
}

function setStatus(text) {
  $("#voice-status").textContent = text;
}

function setTranscript(command, reply, interim = "") {
  const el = $("#transcript");
  if (!command && !reply && !interim) {
    el.innerHTML = "";
    return;
  }
  el.innerHTML = `
    ${command ? `<span class="command">você pediu</span>${escapeHtml(command)}` : ""}
    ${interim ? `<span class="interim">${escapeHtml(interim)}</span>` : ""}
    ${reply ? `<span class="reply">${escapeHtml(reply)}</span>` : ""}
  `;
}

function pickVoice() {
  if (state.synthVoice) return state.synthVoice;
  if (!("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const pt = voices.find((voice) => /pt[-_]BR/i.test(voice.lang)) ?? voices.find((voice) => /^pt/i.test(voice.lang));
  state.synthVoice = pt ?? null;
  return state.synthVoice;
}

if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    state.synthVoice = null;
    pickVoice();
  };
}

function stopPlayback() {
  state.speechAbort?.abort();
  state.speechAbort = null;
  if (state.audio) {
    try {
      state.audio.pause();
      state.audio.currentTime = 0;
    } catch {
      // áudio já encerrado
    }
    state.audio = null;
  }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

function speakBrowser(text) {
  if (!("speechSynthesis" in window)) {
    setVoiceState("idle");
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "pt-BR";
  utterance.rate = 1.03;
  utterance.pitch = 1;
  const voice = pickVoice();
  if (voice) utterance.voice = voice;
  utterance.onstart = () => setVoiceState("speaking");
  utterance.onend = () => {
    if (!state.listening) setVoiceState("idle");
  };
  utterance.onerror = () => {
    if (!state.listening) setVoiceState("idle");
  };
  window.speechSynthesis.speak(utterance);
}

async function speak(text) {
  if (!state.speak || !text) return;
  stopPlayback();
  const provider = ttsProvider();
  if (provider === "browser") {
    speakBrowser(text);
    return;
  }
  setVoiceState("speaking");
  const abort = new AbortController();
  state.speechAbort = abort;
  try {
    const response = await fetch("/api/voice/tts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, provider }),
      signal: abort.signal,
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error ?? `HTTP ${response.status}`);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    state.audio = audio;
    audio.onended = () => {
      URL.revokeObjectURL(url);
      state.audio = null;
      if (state.voiceState === "speaking") setVoiceState("idle");
    };
    audio.onerror = () => {
      URL.revokeObjectURL(url);
      state.audio = null;
      speakBrowser(text);
    };
    await audio.play();
  } catch (error) {
    if (error.name === "AbortError") return;
    state.speechAbort = null;
    setStatus(`TTS ${provider} falhou; usando o navegador.`);
    speakBrowser(text);
  }
}

function interrupt(message = "Interrompido. Segure o microfone para falar de novo.") {
  state.cancelledTalk = true;
  state.talkActive = false;
  state.commandAbort?.abort();
  state.commandAbort = null;
  stopPlayback();
  try {
    state.recognition?.abort?.();
  } catch {
    // reconhecimento já encerrado
  }
  state.recognition = null;
  if (state.recorder && state.recorder.state !== "inactive") {
    try {
      state.recorder.stop();
    } catch {
      // gravador já encerrado
    }
  }
  if (state.recordingStream) {
    state.recordingStream.getTracks().forEach((track) => track.stop());
    state.recordingStream = null;
  }
  state.listening = false;
  setMicPressed(false);
  stopMeter();
  setVoiceState("idle");
  setStatus(message);
}

function setMicPressed(pressed) {
  $("#mic-button").setAttribute("aria-pressed", String(pressed));
}

function attachMeter(stream) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.82;
    source.connect(analyser);
    state.meter = {
      stream,
      ctx,
      analyser,
      data: new Uint8Array(analyser.frequencyBinCount),
    };
  } catch {
    // sem medidor de amplitude; animação usa movimento sintético
  }
}

async function startMeter() {
  if (state.meter.stream) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    attachMeter(stream);
  } catch {
    // microfone indisponível para medidor
  }
}

function readMeter() {
  const analyser = state.meter.analyser;
  if (!analyser) return null;
  analyser.getByteFrequencyData(state.meter.data);
  let sum = 0;
  for (const value of state.meter.data) sum += value;
  return Math.min(sum / state.meter.data.length / 140, 1);
}

function stopMeter() {
  try {
    state.meter.stream?.getTracks().forEach((track) => track.stop());
    state.meter.ctx?.close();
  } catch {
    // ignora falha de limpeza
  }
  state.meter = { stream: null, ctx: null, analyser: null, data: null };
}

function startBrowserRecognition() {
  if (!SpeechRecognitionCtor) {
    toast("Este navegador não transcreve no dispositivo. Escolha um STT de servidor no configurador ou use o modo texto.");
    setVoiceState("idle");
    return;
  }
  const recognition = new SpeechRecognitionCtor();
  recognition.lang = "pt-BR";
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finalText = "";
  let hadError = false;

  recognition.onstart = () => {
    state.listening = true;
    setMicPressed(true);
    setVoiceState("listening");
    setTranscript("", "", "");
    if (!state.talkActive) {
      try {
        recognition.stop();
      } catch {
        // já parado
      }
    }
  };

  recognition.onresult = (event) => {
    let interim = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      const text = result[0]?.transcript ?? "";
      if (result.isFinal) finalText += `${text} `;
      else interim += text;
    }
    setTranscript(finalText.trim(), "", interim.trim());
  };

  recognition.onerror = (event) => {
    hadError = true;
    const messages = {
      "not-allowed": "Permissão de microfone negada. Libere o microfone no navegador.",
      "no-speech": "Não ouvi nada. Segure o microfone e tente de novo.",
      "audio-capture": "Nenhum microfone encontrado.",
      network: "Reconhecimento de voz sem rede.",
      aborted: "",
    };
    const message = messages[event.error] ?? `Falha no reconhecimento: ${event.error}.`;
    if (message) setStatus(message);
  };

  recognition.onend = () => {
    state.listening = false;
    state.recognition = null;
    setMicPressed(false);
    stopMeter();
    const text = finalText.trim();
    if (text && !state.cancelledTalk) {
      handleCommand(text);
    } else if (state.cancelledTalk) {
      state.cancelledTalk = false;
    } else if (!hadError) {
      setVoiceState("idle");
    }
  };

  state.recognition = recognition;
  try {
    recognition.start();
  } catch (error) {
    state.recognition = null;
    stopMeter();
    setVoiceState("idle");
    toast(`Não foi possível iniciar o microfone: ${error.message}`);
  }
}

function pickRecorderMime() {
  if (!window.MediaRecorder) return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

async function startServerRecording(stt) {
  if (!window.MediaRecorder) {
    toast("Este navegador não grava áudio para STT de servidor. Escolha o STT do navegador.");
    setVoiceState("idle");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (!state.talkActive) {
      stream.getTracks().forEach((track) => track.stop());
      setVoiceState("idle");
      return;
    }
    const mimeType = pickRecorderMime();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    state.recorder = recorder;
    state.recordingChunks = [];
    state.recordingStream = stream;
    attachMeter(stream);
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) state.recordingChunks.push(event.data);
    };
    recorder.onstop = async () => {
      const cancelled = state.cancelledTalk;
      state.cancelledTalk = false;
      const blob = new Blob(state.recordingChunks, { type: recorder.mimeType || "audio/webm" });
      state.recorder = null;
      state.recordingChunks = [];
      state.listening = false;
      setMicPressed(false);
      stopMeter();
      if (state.recordingStream) {
        state.recordingStream.getTracks().forEach((track) => track.stop());
        state.recordingStream = null;
      }
      if (cancelled) {
        setVoiceState("idle");
        return;
      }
      if (blob.size < 900) {
        setStatus("Não ouvi nada. Segure o microfone e fale mais perto.");
        setVoiceState("idle");
        return;
      }
      await uploadForStt(blob, stt);
    };
    recorder.start();
    state.listening = true;
    setMicPressed(true);
    setVoiceState("listening");
    setStatus("Ouvindo... solte para enviar.");
  } catch (error) {
    stopMeter();
    state.listening = false;
    setMicPressed(false);
    setVoiceState("idle");
    toast(`Microfone indisponível: ${error.message}`);
  }
}

function encodeWavMono(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset, text) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (const sample of samples) {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(offset, clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), true);
    offset += 2;
  }
  return buffer;
}

async function trimRecordedAudio(blob) {
  if (!window.AudioContext || !blob.size) return blob;
  try {
    const ctx = new AudioContext();
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const channel = decoded.getChannelData(0);
    const mono = new Float32Array(decoded.length);
    for (let c = 0; c < decoded.numberOfChannels; c += 1) {
      const data = decoded.getChannelData(c);
      for (let index = 0; index < data.length; index += 1) mono[index] += data[index] / decoded.numberOfChannels;
    }
    const sampleRate = decoded.sampleRate;
    const frameSize = Math.max(1, Math.round(sampleRate * 0.02));
    const frameCount = Math.ceil(mono.length / frameSize);
    const energy = new Float32Array(frameCount);
    let peak = 0;
    for (let frame = 0; frame < frameCount; frame += 1) {
      const start = frame * frameSize;
      const end = Math.min(mono.length, start + frameSize);
      let sum = 0;
      for (let index = start; index < end; index += 1) sum += mono[index] * mono[index];
      const rms = Math.sqrt(sum / Math.max(1, end - start));
      energy[frame] = rms;
      if (rms > peak) peak = rms;
    }
    await ctx.close();
    if (peak < 0.003) return blob;
    const threshold = Math.max(0.004, peak * 0.035);
    const pad = Math.round((0.12 * 1000) / 20);
    const minSilence = Math.round((0.5 * 1000) / 20);
    const keepSilence = Math.round((0.15 * 1000) / 20);
    let first = -1;
    let last = -1;
    for (let frame = 0; frame < frameCount; frame += 1) {
      if (energy[frame] > threshold) {
        if (first < 0) first = frame;
        last = frame;
      }
    }
    if (first < 0) return blob;
    const startFrame = Math.max(0, first - pad);
    const endFrame = Math.min(frameCount, last + pad + 1);
    const kept = [];
    let silentRun = 0;
    for (let frame = startFrame; frame < endFrame; frame += 1) {
      const voiced = energy[frame] > threshold;
      if (voiced) silentRun = 0;
      else {
        silentRun += 1;
        if (silentRun > minSilence && silentRun > keepSilence) continue;
      }
      const from = frame * frameSize;
      const to = Math.min(mono.length, from + frameSize);
      for (let index = from; index < to; index += 1) kept.push(mono[index]);
    }
    if (kept.length < sampleRate * 0.1) return blob;
    return new Blob([encodeWavMono(kept, sampleRate)], { type: "audio/wav" });
  } catch {
    return blob;
  }
}

async function uploadForStt(blob, stt) {
  blob = await trimRecordedAudio(blob);
  setVoiceState("thinking");
  setStatus("Transcrevendo o áudio...");
  const abort = new AbortController();
  state.commandAbort = abort;
  const form = new FormData();
  const extension = blob.type.includes("wav") ? "wav" : "webm";
  form.append("audio", blob, `fala.${extension}`);
  form.append("provider", stt);
  try {
    const response = await fetch("/api/voice/stt", { method: "POST", body: form, signal: abort.signal });
    const payload = await response.json().catch(() => ({}));
    state.commandAbort = null;
    if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
    const text = String(payload.text ?? "").trim();
    if (!text) throw new Error("Transcrição vazia.");
    handleCommand(text);
  } catch (error) {
    state.commandAbort = null;
    if (error.name === "AbortError") return;
    setVoiceState("idle");
    setStatus(`Falha na transcrição: ${error.message}`);
    toast(`Falha na transcrição: ${error.message}`);
  }
}

async function beginTalk() {
  if (state.listening) return;
  stopPlayback();
  state.cancelledTalk = false;
  state.talkActive = true;
  const stt = sttProvider();
  if (stt === "browser") {
    startBrowserRecognition();
    startMeter().catch(() => undefined);
  } else {
    await startServerRecording(stt);
  }
}

function endTalk() {
  state.talkActive = false;
  if (state.recognition) {
    try {
      state.recognition.stop();
    } catch {
      // já encerrado
    }
    return;
  }
  if (state.recorder && state.recorder.state === "recording") {
    try {
      state.recorder.stop();
    } catch {
      // já encerrado
    }
    return;
  }
  if (!state.listening && state.voiceState === "listening") setVoiceState("idle");
}

/* --------------------------------- orbe ---------------------------------- */

const orbCanvas = $("#orb");
const orbCtx = orbCanvas.getContext("2d");
const orbState = { width: 0, height: 0, dpr: 1, particles: [] };

function setupOrb() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = orbCanvas.getBoundingClientRect();
  const width = Math.max(rect.width, 260);
  const height = Math.max(rect.height, 260);
  orbCanvas.width = Math.round(width * dpr);
  orbCanvas.height = Math.round(height * dpr);
  orbCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  orbState.width = width;
  orbState.height = height;
  orbState.dpr = dpr;
  if (orbState.particles.length === 0) {
    for (let index = 0; index < 26; index += 1) {
      orbState.particles.push({
        angle: Math.random() * Math.PI * 2,
        radius: 0.45 + Math.random() * 0.55,
        speed: 0.00015 + Math.random() * 0.00035,
        size: 0.6 + Math.random() * 1.8,
        alpha: 0.12 + Math.random() * 0.3,
      });
    }
  }
}

function drawOrb(time) {
  const width = orbState.width;
  const height = orbState.height;
  if (!width || !height) return;
  const ctx = orbCtx;
  const cx = width / 2;
  const cy = height / 2;
  const base = Math.min(width, height) * 0.235;

  const measured = readMeter();
  if (measured !== null) {
    state.level = state.level * 0.82 + measured * 0.18;
  }

  let amplitude = state.level;
  if (state.voiceState === "thinking") amplitude = 0.28 + Math.sin(time / 260) * 0.08;
  if (state.voiceState === "speaking") amplitude = 0.42 + Math.abs(Math.sin(time / 170)) * 0.22;
  if (state.voiceState === "idle") amplitude = 0.1 + Math.sin(time / 900) * 0.025;

  ctx.clearRect(0, 0, width, height);
  ctx.globalCompositeOperation = "lighter";

  const blobs = [
    { drift: 0.0, orbit: base * 0.26, color: ["rgba(124,247,160,0.55)", "rgba(124,247,160,0)"] },
    { drift: 1.7, orbit: base * 0.34, color: ["rgba(102,227,210,0.42)", "rgba(102,227,210,0)"] },
    { drift: 3.4, orbit: base * 0.18, color: ["rgba(66,128,150,0.5)", "rgba(66,128,150,0)"] },
    { drift: 5.1, orbit: base * 0.42, color: ["rgba(124,247,160,0.18)", "rgba(124,247,160,0)"] },
  ];

  for (const [index, blob] of blobs.entries()) {
    const angle = time / 2400 + blob.drift;
    const x = cx + Math.cos(angle) * blob.orbit * (1 + amplitude * 0.35);
    const y = cy + Math.sin(angle * 1.13) * blob.orbit * 0.8 * (1 + amplitude * 0.35);
    const radius = base * (0.92 + amplitude * 0.75) * (index === 3 ? 1.35 : 1);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, blob.color[0]);
    gradient.addColorStop(0.55, blob.color[0].replace(/0\.\d+\)$/, "0.12)"));
    gradient.addColorStop(1, blob.color[1]);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = "source-over";

  const coreRadius = base * (0.72 + amplitude * 0.3);
  const core = ctx.createRadialGradient(cx - base * 0.2, cy - base * 0.25, base * 0.08, cx, cy, coreRadius);
  core.addColorStop(0, "rgba(240,255,246,0.95)");
  core.addColorStop(0.25, "rgba(124,247,160,0.85)");
  core.addColorStop(0.65, "rgba(26,92,74,0.75)");
  core.addColorStop(1, "rgba(4,12,10,0.1)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, coreRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = `rgba(124,247,160,${0.18 + amplitude * 0.35})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, base * 1.42 + amplitude * 14, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = `rgba(255,255,255,${0.05 + amplitude * 0.08})`;
  ctx.beginPath();
  ctx.arc(cx, cy, base * 1.72 + amplitude * 18, 0, Math.PI * 2);
  ctx.stroke();

  for (const particle of orbState.particles) {
    particle.angle += particle.speed * 16;
    const distance = base * (2.1 + particle.radius * 0.7);
    const x = cx + Math.cos(particle.angle) * distance;
    const y = cy + Math.sin(particle.angle * 0.9) * distance * 0.72;
    ctx.fillStyle = `rgba(124,247,160,${particle.alpha * (0.4 + amplitude)})`;
    ctx.beginPath();
    ctx.arc(x, y, particle.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function annotationStorageKey(conversationId = state.currentConversationId) {
  return `fred.comments.${conversationId ?? "draft"}`;
}

function ensureAnnotationsLoaded() {
  const key = String(state.currentConversationId ?? "draft");
  if (state.annotationsConversationId === key) return;
  state.annotationsConversationId = key;
  state.annotations = [];
  try {
    const parsed = JSON.parse(safeStorageGet(annotationStorageKey()) ?? "[]");
    if (Array.isArray(parsed)) {
      state.annotations = parsed.filter(
        (annotation) =>
          annotation &&
          typeof annotation.id === "string" &&
          typeof annotation.messageId === "string" &&
          typeof annotation.selectedText === "string" &&
          typeof annotation.comment === "string" &&
          Number.isInteger(annotation.start) &&
          Number.isInteger(annotation.end) &&
          annotation.end > annotation.start,
      );
    }
  } catch {
    state.annotations = [];
  }
}

function persistAnnotations() {
  safeStorageSet(annotationStorageKey(), JSON.stringify(state.annotations));
}

function annotationsForMessage(messageId) {
  return state.annotations
    .filter((annotation) => annotation.messageId === messageId)
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

function buildAnnotatedContent(message) {
  const content = String(message.content ?? "");
  const annotations = annotationsForMessage(String(message.id));
  if (annotations.length === 0) return escapeHtml(content);
  let cursor = 0;
  let html = "";
  for (const annotation of annotations) {
    const start = Math.max(0, Math.min(annotation.start, content.length));
    const end = Math.max(start, Math.min(annotation.end, content.length));
    if (start < cursor || end <= start) continue;
    html += escapeHtml(content.slice(cursor, start));
    const selected = escapeHtml(content.slice(start, end));
    const title = escapeHtml(annotation.comment || "Comentário");
    html += `<mark class="comment-highlight" data-comment-id="${escapeHtml(annotation.id)}" data-comment-message="${escapeHtml(String(message.id))}" tabindex="0" title="${title}">${selected}</mark>`;
    cursor = end;
  }
  html += escapeHtml(content.slice(cursor));
  return html;
}

function pendingAnnotations() {
  return state.annotations.filter((annotation) => !annotation.sentAt);
}

function markAnnotationsSent(ids) {
  if (!ids.length) return;
  const at = new Date().toISOString();
  for (const annotation of state.annotations) {
    if (ids.includes(annotation.id)) annotation.sentAt = at;
  }
  persistAnnotations();
}

function annotationMessageIdFromRange(range) {
  const startElement =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? range.startContainer
      : range.startContainer.parentElement;
  const endElement =
    range.endContainer.nodeType === Node.ELEMENT_NODE
      ? range.endContainer
      : range.endContainer.parentElement;
  const startParagraph = startElement?.closest?.("p[data-message-id]");
  const endParagraph = endElement?.closest?.("p[data-message-id]");
  if (!startParagraph || startParagraph !== endParagraph) return null;
  return startParagraph;
}

function textOffsetInParagraph(paragraph, node, offset) {
  const range = document.createRange();
  range.selectNodeContents(paragraph);
  range.setEnd(node, offset);
  return range.toString().length;
}

function hideCommentTrigger() {
  $("#comment-trigger")?.classList.add("hidden");
}

function positionCommentPopover(rect) {
  const popover = $("#comment-popover");
  if (!popover) return;
  const width = Math.min(430, window.innerWidth - 24);
  const left = Math.min(Math.max(12, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 12);
  const top = Math.min(Math.max(12, rect.bottom + 8), window.innerHeight - 260);
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.style.width = `${width}px`;
}

function resizeCommentTextarea() {
  const textarea = $("#comment-textarea");
  if (!textarea) return;
  textarea.style.height = "auto";
  textarea.style.height = `${Math.min(Math.max(textarea.scrollHeight, 42), 280)}px`;
}

function closeCommentPopover(save = true) {
  const popover = $("#comment-popover");
  if (!popover || popover.classList.contains("hidden")) return;
  if (save) commitCommentDraft();
  clearTimeout(state.commentTimer);
  state.commentTimer = 0;
  popover.classList.add("hidden");
  state.commentSelection = null;
  state.commentEditingId = null;
  hideCommentTrigger();
}

function removeAnnotation(id) {
  state.annotations = state.annotations.filter((annotation) => annotation.id !== id);
  persistAnnotations();
  renderMessages();
}

function commitCommentDraft() {
  const textarea = $("#comment-textarea");
  const selection = state.commentSelection;
  if (!textarea || !selection) return;
  const comment = textarea.value.trim().slice(0, 4_000);
  if (!comment) {
    if (state.commentEditingId) removeAnnotation(state.commentEditingId);
    return;
  }
  const existing = state.commentEditingId
    ? state.annotations.find((annotation) => annotation.id === state.commentEditingId)
    : null;
  if (existing) {
    existing.comment = comment;
    existing.sentAt = "";
    existing.updatedAt = new Date().toISOString();
  } else {
    const id = globalThis.crypto?.randomUUID?.() ?? `comment-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    state.annotations.push({
      id,
      messageId: String(selection.messageId),
      start: selection.start,
      end: selection.end,
      selectedText: selection.selectedText,
      comment,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      sentAt: "",
    });
    state.commentEditingId = id;
  }
  persistAnnotations();
  renderMessages();
}

function openCommentComposer(selection, existing = null) {
  ensureAnnotationsLoaded();
  state.commentSelection = selection;
  state.commentEditingId = existing?.id ?? null;
  const popover = $("#comment-popover");
  const textarea = $("#comment-textarea");
  if (!popover || !textarea) return;
  $("#comment-title").textContent = existing ? "Editar comentário" : "Comentar trecho";
  $("#comment-quote").textContent = selection.selectedText.slice(0, 500);
  textarea.value = existing?.comment ?? "";
  popover.classList.remove("hidden");
  hideCommentTrigger();
  positionCommentPopover(selection.rect);
  resizeCommentTextarea();
  textarea.focus();
}

function selectionCommentHandler() {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) {
    hideCommentTrigger();
    return;
  }
  const range = selection.getRangeAt(0);
  const paragraph = annotationMessageIdFromRange(range);
  if (!paragraph) {
    hideCommentTrigger();
    return;
  }
  const selectedText = selection.toString().replace(/\s+/g, " ").trim();
  if (!selectedText) {
    hideCommentTrigger();
    return;
  }
  const start = textOffsetInParagraph(paragraph, range.startContainer, range.startOffset);
  const end = textOffsetInParagraph(paragraph, range.endContainer, range.endOffset);
  if (end <= start) {
    hideCommentTrigger();
    return;
  }
  const rect = range.getBoundingClientRect();
  state.commentSelection = {
    messageId: paragraph.dataset.messageId,
    start,
    end,
    selectedText: paragraph.textContent.slice(start, end),
    rect,
  };
  const trigger = $("#comment-trigger");
  if (!trigger) return;
  trigger.style.left = `${Math.min(Math.max(80, rect.left + rect.width / 2), window.innerWidth - 80)}px`;
  trigger.style.top = `${Math.max(44, rect.top - 8)}px`;
  trigger.classList.remove("hidden");
}

function animateOrb(time) {
  drawOrb(time);
  requestAnimationFrame(animateOrb);
}

/* -------------------------------- comandos ------------------------------- */

function addMessage(role, content, meta = "", agentRole = "") {
  state.messages.push({
    id: `local-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    role,
    content,
    meta,
    agentRole: role === "assistant" ? agentRole || "pm" : "",
    at: Date.now(),
  });
  state.messages = state.messages.slice(-40);
  safeStorageSet("fred.messages", JSON.stringify(state.messages));
  renderMessages();
}

function roleInfo(id) {
  return (
    state.rolesById?.[id] ?? {
      id,
      prefix: (id || "PM").toUpperCase(),
      name: id || "PM",
      mission: "Papel do agente nesta conversa.",
    }
  );
}

function renderMessages() {
  const container = $("#messages");
  if (!container) return;
  ensureAnnotationsLoaded();
  const thinkingHtml = state.thinking ? renderThinkingMessage() : "";
  container.innerHTML = state.messages
    .map((message) => {
      const isUser = message.role === "user";
      const role = isUser ? { id: "po", prefix: "PO", name: "Product Owner", mission: "Você, o PO: decide prioridades, aprova e direciona o produto." } : roleInfo(message.agentRole || "pm");
      const meta = [
        isUser ? "" : role.name,
        message.meta,
      ].filter(Boolean).join(" · ");
      const tip = `${role.prefix} — ${role.name}: ${role.mission}`;
      return `
        <article class="message ${isUser ? "user" : "assistant"} role-${role.id}">
          <div class="message-avatar role-${role.id}" title="${escapeHtml(tip)}" data-tip="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}">${escapeHtml(role.prefix)}</div>
          <div class="message-body">
            <p data-message-id="${escapeHtml(String(message.id))}">${buildAnnotatedContent(message)}</p>
            ${meta ? `<div class="message-meta">${escapeHtml(meta)}</div>` : ""}
          </div>
        </article>
      `;
    })
    .join("") + thinkingHtml;
  container.scrollTop = container.scrollHeight;
}

function thinkingLinesFor(text, attachmentCount) {
  const lower = String(text ?? "").toLowerCase();
  const lines = [];
  if (attachmentCount) lines.push("Lendo os anexos…");
  if (/openhands/.test(lower)) lines.push("Enviando a tarefa ao OpenHands…");
  if (/(\bpr\b|pull request|review|revis)/.test(lower)) lines.push("Consultando o pull request…");
  if (/(kanban|tarefa|ticket)/.test(lower)) lines.push("Consultando tarefas e kanban…");
  if (/(workspace|projeto|reposit)/.test(lower)) lines.push("Lendo o workspace ativo…");
  lines.push("Entendendo o pedido…");
  lines.push("Verificando integrações e contexto…");
  lines.push("Preparando a resposta…");
  return [...new Set(lines)];
}

function startThinking(text, agentRole) {
  if (state.mode !== "text") return;
  stopThinking();
  state.thinking = {
    agentRole: agentRole || "pm",
    lines: thinkingLinesFor(text, state.selectedAttachments.size),
    shown: 1,
    startedAt: Date.now(),
  };
  renderMessages();
  state.thinkingTimer = setInterval(() => {
    if (!state.thinking) return;
    const total = state.thinking.lines.length;
    if (state.thinking.shown < total) {
      state.thinking.shown += 1;
      renderMessages();
    } else {
      clearInterval(state.thinkingTimer);
      state.thinkingTimer = null;
    }
  }, 600);
}

async function stopThinking(minDuration = 0) {
  if (!state.thinking) {
    if (state.thinkingTimer) {
      clearInterval(state.thinkingTimer);
      state.thinkingTimer = null;
    }
    return;
  }
  const remaining = Math.max(0, minDuration - (Date.now() - state.thinking.startedAt));
  if (remaining) await new Promise((resolve) => setTimeout(resolve, remaining));
  if (state.thinkingTimer) {
    clearInterval(state.thinkingTimer);
    state.thinkingTimer = null;
  }
  state.thinking = null;
  renderMessages();
}

function renderThinkingMessage() {
  const thinking = state.thinking;
  if (!thinking) return "";
  const role = roleInfo(thinking.agentRole || "pm");
  const shown = thinking.lines.slice(0, thinking.shown).slice(-4);
  return `
    <article class="message assistant thinking-message role-${escapeHtml(role.id)}" aria-live="polite">
      <div class="message-avatar role-${escapeHtml(role.id)}" title="${escapeHtml(role.prefix)} — ${escapeHtml(role.name)}: ${escapeHtml(role.mission)}" data-tip="${escapeHtml(role.prefix)} — ${escapeHtml(role.name)}: ${escapeHtml(role.mission)}">${escapeHtml(role.prefix)}</div>
      <div class="thinking-body">
        <div class="thinking-head"><span class="thinking-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>Pensando</span></div>
        <div class="thinking-lines">
          ${shown.map((line, index) => `<div class="thinking-line ${index === shown.length - 1 ? "current" : ""}">${escapeHtml(line)}<span class="thinking-cursor" aria-hidden="true"></span></div>`).join("")}
        </div>
      </div>
    </article>
  `;
}

async function executeActions(actions = []) {
  for (const action of actions) {
    if (action.type === "set_mode") setMode(action.value, false);
    else if (action.type === "open_canvas") openCanvas(action.value, action.payload ?? {});
    else if (action.type === "close_canvas") closeCanvas();
    else if (action.type === "open_dialog") openCanvas(action.value, action.payload ?? {});
    else if (action.type === "refresh_state") await refreshState();
    else if (action.type === "stop_audio") interrupt();
    else if (action.type === "open_url") {
      const opened = window.open(action.value, "_blank", "noopener,noreferrer");
      if (!opened) {
        toast(`Abra a conversa do OpenHands: ${action.value}`, {
          label: "Abrir",
          onClick: () => window.open(action.value, "_blank", "noopener,noreferrer"),
        });
      }
    }
    else if (action.type === "reorder_feature") {
      state.diff = null;
    }
  }
}

async function handleCommand(text) {
  let clean = String(text ?? "").trim();
  if (!clean && state.selectedAttachments.size > 0) {
    clean = "Analise o(s) arquivo(s) anexado(s) e responda considerando o conteúdo.";
  }
  if (!clean) return;
  const conversationId = await ensureConversation();
  if (conversationId) await setConversationStatus("working");
  let delegated = false;
  try {
    const result = await handleCommandInternal(clean);
    delegated = Boolean(result?.delegated);
    return result;
  } finally {
    if (conversationId && !delegated) await setConversationStatus("idle");
  }
}

async function handleCommandInternal(text) {
  const clean = String(text ?? "").trim();
  if (!clean) return;
  const mode = state.mode;
  await setInitialConversationKind(clean);
  if (await handleWorkflowCommand(clean)) return;
  closeCanvasIf("help");
  const conversation = state.conversations.find((item) => item.id === state.currentConversationId);
  const agentRole = (conversation?.kind || "brainstorm") === "brainstorm"
    ? "pm"
    : detectRoleForText(clean, currentConversationRole());
  const attachmentIds = [...state.selectedAttachments];
  const abort = new AbortController();
  state.commandAbort = abort;
  setVoiceState("thinking");
  setStatus(attachmentIds.length ? "Analisando o pedido e os anexos." : "Pensando e executando.");
  if (state.mode === "text") addMessage("user", clean, attachmentIds.length ? `${attachmentIds.length} anexo(s)` : "");
  else setTranscript(clean, "");
  startThinking(clean, agentRole);

  try {
    const result = await api("/api/command", {
      method: "POST",
      body: JSON.stringify({
        text: clean,
        attachmentIds,
        mode,
        conversationId: state.currentConversationId,
        annotations: pendingAnnotations().map((annotation) => ({
          messageId: annotation.messageId,
          selectedText: annotation.selectedText,
          comment: annotation.comment,
        })),
      }),
      signal: abort.signal,
    });
    state.commandAbort = null;
    markAnnotationsSent(pendingAnnotations().map((annotation) => annotation.id));
    await stopThinking(1150);
    if (attachmentIds.length) {
      state.selectedAttachments.clear();
      renderAttachmentChips();
    }
    if (state.mode === "text") {
      addMessage(
        "assistant",
        result.reply,
        result.source === "llm" ? "via LLM" : result.intent,
        agentRole,
      );
    } else {
      setTranscript(clean, result.reply);
      speak(result.speech || result.reply);
    }
    await recordConversation(clean, result.reply, result.intent, mode, agentRole);
    await executeActions(result.actions);
    if (result.actions?.some((action) => action.type === "refresh_state")) {
      await refreshState();
    }
    if (state.canvas === "workspace-entry" && state.activeWorkspace) {
      markWorkspaceEntryDone();
      closeCanvas();
    }
    return result;
  } catch (error) {
    state.commandAbort = null;
    await stopThinking(500);
    if (error.name === "AbortError") return;
    const message = `Não consegui executar: ${error.message}`;
    if (state.mode === "text") addMessage("assistant", message, "erro", agentRole);
    else {
      setTranscript(clean, message);
      speak(message);
    }
    setVoiceState("idle");
  }
}

/* ------------------------------- estado/API ------------------------------ */

async function refreshState() {
  const previousWorkspaceId = state.activeWorkspace?.id ?? null;
  const data = await api("/api/state");
  saveComposerDraft();
  state.data = data;
  state.voice = data.voice ?? null;
  state.attachments = data.attachments ?? [];
  state.workspaces = data.workspaces ?? [];
  state.activeWorkspace = data.activeWorkspace ?? null;
  state.llmSchedule = data.llmSchedule ?? null;
  state.brainstorms = data.brainstorms ?? [];
  state.conversations = data.conversations ?? [];
  renderConversationList();
  if (previousWorkspaceId && previousWorkspaceId !== state.activeWorkspace?.id) {
    void loadConversations(true);
  }
  updateVoiceWorkspace();
  state.chartId = data.metrics.some((metric) => metric.id === state.chartId) ? state.chartId : data.metrics[0]?.id ?? "coverage";
  renderSidebar();
  renderEvents();
  renderAttachmentChips();
  updateThreadSub();
  renderOpenHands();
}

function activeDescriptor(capability) {
  const entry = state.data?.providers;
  if (!entry) return null;
  const id = entry.active?.[capability];
  return entry.catalog?.[capability]?.find((provider) => provider.id === id) ?? null;
}

function renderSidebar() {
  const features = state.data?.features ?? [];
  const tasks = state.data?.tasks ?? [];
  const workspaceRepos = state.activeWorkspace
    ? [state.activeWorkspace.name, ...(state.activeWorkspace.repos ?? []).map((repo) => repo.name)]
    : [];
  const repos = [...new Set([...workspaceRepos, ...[...features, ...tasks].map((item) => item.repo).filter(Boolean)])];
  const active = state.projectFilter && repos.includes(state.projectFilter) ? state.projectFilter : null;
  const projectList = $("#project-list");
  projectList.innerHTML = repos.length
    ? repos
        .map((repo) => {
          const count = features.filter((feature) => feature.repo === repo).length;
          return `<li class="${repo === active ? "active" : ""}" data-project="${escapeHtml(repo)}" role="button" tabindex="0"><span class="project-dot"></span>${escapeHtml(repo)}<small>${count}</small></li>`;
        })
        .join("")
    : `<li class="sidebar-empty">Nenhum workspace conectado. <button class="link-btn" type="button" data-open-workspaces>Criar workspace</button></li>`;

  const visible = features.filter((feature) => !active || feature.repo === active);
  const featureList = $("#feature-list");
  featureList.innerHTML = visible.length
    ? visible
        .slice(0, 8)
        .map(
          (feature) => `
            <li data-feature="${feature.id}" role="button" tabindex="0">
              <div>
                <strong>${escapeHtml(feature.title)}</strong>
                <small>${escapeHtml(feature.key || "rascunho")} · ${escapeHtml(feature.phase)} · ${escapeHtml(feature.repo)}</small>
                ${feature.specPrUrl ? `<small><a href="${escapeHtml(feature.specPrUrl)}" target="_blank" rel="noreferrer noopener">PR da especificação</a></small>` : ""}
                ${feature.planningIssueUrl ? `<small><a href="${escapeHtml(feature.planningIssueUrl)}" target="_blank" rel="noreferrer noopener">planejamento</a></small>` : ""}
              </div>
            </li>
          `,
        )
        .join("")
    : `<li class="sidebar-empty">${
        active
          ? "Nenhuma feature neste projeto."
          : state.activeWorkspace
            ? "Nenhuma feature priorizada ainda. Abra o Kanban para criar a primeira."
            : "Nenhuma feature ainda. Ative um workspace em Workspaces."
      }</li>`;

  $$("[data-project]", projectList).forEach((item) => {
    const activate = () => {
      const repo = item.getAttribute("data-project");
      state.projectFilter = state.projectFilter === repo ? null : repo;
      renderSidebar();
    };
    item.addEventListener("click", activate);
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    });
  });
  $("[data-open-workspaces]", projectList)?.addEventListener("click", () => openCanvas("workspaces"));
  $$("[data-feature]", featureList).forEach((item) => {
    const open = () => openCanvas("kanban", { level: "features" });
    item.addEventListener("click", open);
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });
}

function renderEvents() {
  const events = state.data?.events ?? [];
  const targets = {
    deploy: "deploy",
    pr: "diff",
    merge: "diff",
    prototype: "prototype",
    attachment: "attachments",
    voice: "kanban",
    kanban: "kanban",
    squad: "kanban",
    config: "settings",
    provider: "settings",
  };
  $("#events").innerHTML = events
    .slice(0, 12)
    .map((event) => {
      const target = targets[event.kind];
      return `
        <li class="kind-${escapeHtml(event.kind)} ${target ? "clickable" : ""}" ${target ? `data-event-target="${target}" role="button" tabindex="0"` : ""}>
          <strong>${escapeHtml(event.title)}</strong>
          <p>${escapeHtml(event.detail)}</p>
          <time>${escapeHtml(relativeTime(event.at))}</time>
        </li>
      `;
    })
    .join("");
  $$("[data-event-target]", $("#events")).forEach((item) => {
    const open = () => openCanvas(item.getAttribute("data-event-target"));
    item.addEventListener("click", open);
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });
}

function updateThreadSub() {
  const runtime = activeDescriptor("runtime");
  const openhands = state.data?.config?.openhandsUrl;
  const details = [];
  if (runtime) details.push(`runtime: ${runtime.label}`);
  details.push(openhands ? "OpenHands embutido" : "OpenHands não configurado");
  const sub = $("#thread-sub");
  if (sub) sub.textContent = details.join(" · ");
}

function currentOpenHandsUrl() {
  const current = state.conversations.find((conversation) => conversation.id === state.currentConversationId);
  return current?.openhandsUrl || state.data?.config?.openhandsUrl || "";
}

async function ensureOpenHandsConversation() {
  const current = state.conversations.find((conversation) => conversation.id === state.currentConversationId);
  if (!current || current.openhandsUrl || state.openhandsLinking) return;
  if (!state.data?.config?.openhandsUrl) return;
  state.openhandsLinking = true;
  try {
    const result = await api(`/api/conversations/${current.id}/openhands`, { method: "POST" });
    state.conversations = state.conversations.map((conversation) =>
      conversation.id === current.id
        ? {
            ...conversation,
            openhandsConversationId: result.id,
            openhandsUrl: result.url,
            openhandsUpdatedAt: new Date().toISOString(),
          }
        : conversation,
    );
    renderConversationList();
    renderOpenHands();
    toast("Conversa vinculada ao OpenHands com o workspace atual.");
  } catch (error) {
    toast(`Falha ao vincular OpenHands: ${error.message}`);
  } finally {
    state.openhandsLinking = false;
  }
}

function renderOpenHands() {
  // O OpenHands é um executor interno. O PO resolve tudo pela conversa do Fred.
  const frame = $("#openhands-frame");
  const empty = $("#openhands-empty");
  const bar = $("#openhands-bar");
  if (frame) frame.hidden = true;
  if (empty) empty.hidden = true;
  if (bar) bar.classList.add("hidden");
}

async function checkOpenHands() {
  if (state.openhandsChecked) return;
  state.openhandsChecked = true;
  try {
    const status = await api("/api/openhands/status");
    if (state.data?.config) state.data.config.openhandsStatus = status;
    const sub = $("#thread-sub");
    if (sub && state.data?.config?.openhandsUrl) {
      sub.textContent = `runtime: OpenHands · ${status.ok ? "conectado" : status.detail}`;
    }
  } catch {
    // status é informativo
  }
}

/* -------------------------------- canvas --------------------------------- */

const CANVAS_TITLES = {
  diff: "O que mudou",
  brief: "Documento do produto",
  chart: "Gráfico",
  kanban: "Kanban",
  prototype: "Protótipo",
  settings: "Configurador",
  workspaces: "Workspaces e submódulos",
  brainstorm: "Brainstorm e anotações",
  pending: "Pendências em ordem de prioridade",
  "workspace-entry": "Escolha o workspace",
  review: "Revisão de PR",
  "llm-schedule": "Uso de LLMs por horário",
  attachments: "Anexos e briefing",
  topics: "Tópicos da conversa",
  install: "Instalar aplicativo",
  deploy: "Versões e deploy",
  help: "Comandos",
  openhands: "OpenHands",
  write: "Digitar comando",
};

const CLOSE_ON_COMMAND = new Set(["help", "write"]);

function closeCanvasIf(type) {
  if (state.canvas === type) closeCanvas();
}

const TEXT_ONLY_CANVASES = new Set(["settings", "llm-schedule", "workspaces", "install"]);

function openCanvas(type, payload = {}) {
  if (type === "diff" && !payload.keepDiff) {
    state.diff = null;
    state.diffMeta = null;
  }
  if (state.mode === "voice" && TEXT_ONLY_CANVASES.has(type)) {
    setMode("text", false);
  }
  state.canvas = type;
  state.canvasPayload = payload ?? {};
  if (type === "settings") state.configView = null;
  document.body.classList.add("canvas-open");
  canvasEl.classList.remove("hidden");
  scrim.classList.remove("hidden");
  canvasTitle.textContent = CANVAS_TITLES[type] ?? "Painel";
  canvasBody.innerHTML = "";
  renderCanvas();
}

function hideTokenTip() {
  document.getElementById("token-tip")?.classList.remove("open");
}

function showTokenTip(button) {
  let tip = document.getElementById("token-tip");
  if (!tip) {
    tip = document.createElement("div");
    tip.id = "token-tip";
    tip.className = "token-tip";
    document.body.appendChild(tip);
  }
  const label = button.getAttribute("data-label") ?? "Token";
  const hint = button.getAttribute("data-hint") ?? "";
  const url = button.getAttribute("data-url") ?? "";
  tip.innerHTML = `
    <strong>${escapeHtml(label)}</strong>
    <p>${escapeHtml(hint)}</p>
    ${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer noopener">Abrir página do provedor</a>` : ""}
  `;
  const rect = button.getBoundingClientRect();
  const width = Math.min(300, window.innerWidth - 24);
  const left = Math.max(12, Math.min(rect.left - 40, window.innerWidth - width - 12));
  const top = Math.min(rect.bottom + 8, window.innerHeight - 150);
  tip.style.width = `${width}px`;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
  tip.classList.add("open");
}

function closeCanvas() {
  hideTokenTip();
  state.canvas = null;
  state.canvasPayload = {};
  document.body.classList.remove("canvas-open");
  canvasEl.classList.add("hidden");
  scrim.classList.add("hidden");
  canvasBody.innerHTML = "";
}

function renderCanvas() {
  const type = state.canvas;
  if (!type) return;
  if (type === "diff") return renderDiffCanvas();
  if (type === "brief") return renderBriefCanvas();
  if (type === "chart") return renderChartCanvas();
  if (type === "kanban") return renderKanbanCanvas();
  if (type === "prototype") return renderPrototypeCanvas();
  if (type === "settings") return renderSettingsCanvas();
  if (type === "workspaces") return renderWorkspacesCanvas();
  if (type === "brainstorm") return renderBrainstormCanvas();
  if (type === "pending") return renderPendingCanvas();
  if (type === "workspace-entry") return renderWorkspaceEntryCanvas();
  if (type === "review") return renderReviewCanvas();
  if (type === "llm-schedule") return renderLlmScheduleCanvas();
  if (type === "attachments") return renderAttachmentsCanvas();
  if (type === "topics") return renderTopicsCanvas();
  if (type === "install") return renderInstallCanvas();
  if (type === "deploy") return renderDeployCanvas();
  if (type === "help") return renderHelpCanvas();
  if (type === "openhands") return renderOpenHandsCanvas();
  if (type === "write") return renderWriteCanvas();
}

const BRIEF_SECTIONS = [
  ["productName", "Nome do produto", "Nome, marca ou codinome."],
  ["summary", "Resumo", "O que é o produto em poucas linhas."],
  ["vision", "Visão", "O futuro que o produto quer criar."],
  ["objectives", "Objetivos", "Resultados de negócio e de usuário."],
  ["roles", "Perfis e papéis", "Quem usa, quem opera e quem decide."],
  ["problems", "Problemas", "Dores e oportunidades observadas."],
  ["solutions", "Soluções possíveis", "Alternativas, hipóteses e caminhos."],
  ["rules", "Regras de negócio", "Regras, permissões e restrições."],
  ["technicalNotes", "Leitura técnica", "Arquitetura, dados, integrações e riscos técnicos."],
  ["constraints", "Restrições", "Técnicas, legais, de custo e de prazo."],
  ["metrics", "Métricas de sucesso", "Como saber se está funcionando."],
  ["risks", "Riscos", "O que pode dar errado."],
  ["research", "Pesquisas e estudos", "O que precisa ser investigado nas próximas fases."],
  ["openQuestions", "Pontos em aberto", "Dúvidas que ainda não têm resposta."],
  ["decisions", "Decisões", "Escolhas já feitas pelo PO."],
  ["glossary", "Glossário", "Termos próprios do produto."],
  ["nextSteps", "Próximos passos", "O que fazer depois do brainstorm."],
];

function briefText(data) {
  const lines = ["DOCUMENTO DE PRODUTO", ""];
  for (const [id, label] of BRIEF_SECTIONS) {
    const value = String(data.brief?.[id] ?? "").trim();
    if (value) lines.push(label.toUpperCase(), value, "");
  }
  if (data.features?.length) {
    lines.push("FEATURES MAPEADAS");
    data.features.forEach((feature) => lines.push(`- ${feature.title}: ${feature.summary || ""}`));
    lines.push("");
  }
  return lines.join("\n").trim();
}

function paintBriefCanvas(data) {
  const sections = data.brief ?? {};
  canvasBody.innerHTML = `
    <div class="brief-head">
      <p class="source-tag">Documento vivo do brainstorm · versão ${data.version ?? 0}</p>
      <p class="hint">Editável. O Fred atualiza automaticamente, mas o que você salvar aqui prevalece.</p>
      <div class="brief-toolbar">
        <button class="btn ghost" type="button" id="brief-refresh">Atualizar do brainstorm</button>
        <button class="btn ghost" type="button" id="brief-copy">Copiar texto</button>
      </div>
    </div>
    <div class="brief-grid">
      ${BRIEF_SECTIONS.map(([id, label, hint]) => `
        <label class="brief-field">
          <span>${label}</span>
          <small>${hint}</small>
          <textarea data-brief="${id}" rows="2">${escapeHtml(sections[id] ?? "")}</textarea>
        </label>
      `).join("")}
    </div>
    ${data.features?.length ? `<section class="brief-features"><h3>Features mapeadas</h3>${data.features.map((feature) => `<p><strong>${escapeHtml(feature.title)}</strong> · ${escapeHtml(feature.summary || "")}</p>`).join("")}</section>` : ""}
    <div class="brief-actions">
      <button class="btn" type="button" id="brief-save">Salvar documento</button>
    </div>
  `;
  $$("[data-brief]", canvasBody).forEach((textarea) => {
    textarea.addEventListener("input", () => {
      textarea.style.height = "auto";
      textarea.style.height = `${Math.min(Math.max(textarea.scrollHeight, 54), 250)}px`;
    });
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(Math.max(textarea.scrollHeight, 54), 250)}px`;
  });
  $("#brief-refresh")?.addEventListener("click", async () => {
    try {
      const id = state.canvasPayload.conversationId ?? state.currentConversationId;
      await api(`/api/conversations/${id}/brief/refresh`, { method: "POST" });
      await renderBriefCanvas();
      toast("Documento atualizado a partir do brainstorm.");
    } catch (error) {
      toast(error.message);
    }
  });
  $("#brief-copy")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(briefText(data));
      toast("Documento copiado.");
    } catch {
      toast("Não foi possível copiar o documento.");
    }
  });
  $("#brief-save")?.addEventListener("click", async () => {
    const sections = Object.fromEntries($$("[data-brief]", canvasBody).map((field) => [field.getAttribute("data-brief"), field.value]));
    try {
      const id = state.canvasPayload.conversationId ?? state.currentConversationId;
      await api(`/api/conversations/${id}/brief`, {
        method: "PUT",
        body: JSON.stringify({ sections }),
      });
      toast("Documento salvo.");
    } catch (error) {
      toast(error.message);
    }
  });
}

async function renderBriefCanvas() {
  canvasBody.innerHTML = `<p class="source-tag">carregando documento...</p>`;
  const id = state.canvasPayload.conversationId ?? state.currentConversationId;
  if (!id) {
    canvasBody.innerHTML = `<div class="empty-state"><h2>Nenhuma conversa aberta</h2><p>Abra um brainstorm para editar o documento do produto.</p></div>`;
    return;
  }
  try {
    const data = await api(`/api/conversations/${id}/brief`);
    paintBriefCanvas(data);
  } catch (error) {
    canvasBody.innerHTML = `<p class="source-tag">falha ao carregar documento: ${escapeHtml(error.message)}</p>`;
  }
}

async function renderDiffCanvas() {
  canvasBody.innerHTML = `<p class="source-tag">carregando diff...</p>`;
  try {
    if (!state.diff) state.diff = await api("/api/diff");
  } catch (error) {
    canvasBody.innerHTML = `<p class="source-tag">falha ao carregar: ${escapeHtml(error.message)}</p>`;
    return;
  }
  const diff = state.diff;
  const meta = state.diffMeta;
  const metaHtml = meta
    ? `<section class="conversation-diff-meta">
        <h3>Alterações registradas pela conversa</h3>
        ${meta.features?.length ? `<p><strong>Features:</strong> ${meta.features.map((feature) => `${escapeHtml(feature.title)} (${escapeHtml(feature.status)})`).join("; ")}</p>` : ""}
        ${meta.tasks?.length ? `<p><strong>Tarefas:</strong> ${meta.tasks.map((task) => `${escapeHtml(task.title)} (${escapeHtml(task.status)})`).join("; ")}</p>` : ""}
        ${meta.warnings?.length ? `<p class="hint warn">${meta.warnings.map((warning) => escapeHtml(warning)).join("<br>")}</p>` : ""}
      </section>`
    : "";
  if (diff.repos.length === 0) {
    canvasBody.innerHTML = `
      ${metaHtml || `<div class="empty-state">
        <div class="empty-mark" aria-hidden="true"></div>
        <h2>${diff.source === "git" ? "Sem alterações pendentes" : "Nenhum workspace conectado"}</h2>
        <p>${
          diff.source === "git"
            ? "O repositório está conectado, mas não há diff pendente nesta branch."
            : "Crie um workspace com o link do repositório raiz para ver o diff real. Nada de exemplo é exibido."
        }</p>
        <button class="btn ghost" type="button" id="diff-settings">Abrir workspaces</button>
      </div>`}
    `;
    $("#diff-settings")?.addEventListener("click", () => openCanvas("workspaces"));
    return;
  }
  state.diffRepo = Math.min(state.diffRepo, Math.max(diff.repos.length - 1, 0));
  const repo = diff.repos[state.diffRepo];

  canvasBody.innerHTML = `
    ${metaHtml}
    <p class="source-tag">diff do repositório conectado · ${escapeHtml(diff.branch)}</p>
    <div class="repo-tabs">
      ${diff.repos
        .map(
          (item, index) =>
            `<button class="repo-tab ${index === state.diffRepo ? "active" : ""}" type="button" data-repo="${index}">${escapeHtml(item.repo)}</button>`,
        )
        .join("")}
    </div>
    ${repo ? `<p class="repo-summary">${escapeHtml(repo.summary)}</p>` : ""}
    ${(repo?.files ?? [])
      .map(
        (file) => `
          <section class="diff-file">
            <header class="diff-file-head">
              <span>${escapeHtml(file.path)}</span>
              <span class="diff-stat"><span class="add">+${file.additions}</span><span class="del">-${file.deletions}</span></span>
            </header>
            <pre class="diff-lines">${file.lines
              .map((line) => {
                const marker = line.kind === "add" ? "+" : line.kind === "del" ? "-" : line.kind === "hunk" ? " " : " ";
                return `<span class="diff-line ${line.kind}"><span class="ln">${marker}</span>${escapeHtml(line.text)}</span>`;
              })
              .join("")}</pre>
          </section>
        `,
      )
      .join("")}
  `;

  $$("[data-repo]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      state.diffRepo = Number(button.getAttribute("data-repo"));
      renderDiffCanvas();
    });
  });
}

function renderChartCanvas() {
  const metrics = state.data?.metrics ?? [];
  const metric = metrics.find((item) => item.id === state.chartId) ?? metrics[0];
  if (!metric) {
    canvasBody.innerHTML = `
      <div class="empty-state">
        <div class="empty-mark" aria-hidden="true"></div>
        <h2>Nenhum indicador conectado</h2>
        <p>O gráfico usa métricas do workspace. Configure o repositório ou o coletor para exibir dados reais; nenhum número de exemplo é mostrado.</p>
        <button class="btn ghost" type="button" id="chart-settings">Abrir configurador</button>
      </div>
    `;
    $("#chart-settings")?.addEventListener("click", () => openCanvas("settings"));
    return;
  }
  const width = 580;
  const height = 240;
  const pad = { top: 24, right: 18, bottom: 34, left: 44 };
  const values = metric.points.map((point) => point.value);
  const max = Math.max(...values) * 1.12;
  const min = Math.min(0, ...values);
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const barWidth = innerW / metric.points.length / 1.6;
  const last = metric.points.at(-1);

  const bars = metric.points
    .map((point, index) => {
      const x = pad.left + (innerW / metric.points.length) * (index + 0.5) - barWidth / 2;
      const scale = (point.value - min) / (max - min || 1);
      const h = Math.max(scale * innerH, 3);
      const y = pad.top + innerH - h;
      const current = index === metric.points.length - 1;
      return `
        <rect x="${x}" y="${y}" width="${barWidth}" height="${h}" rx="4" fill="${current ? "rgba(124,247,160,0.92)" : "rgba(124,247,160,0.28)"}"></rect>
        <text x="${x + barWidth / 2}" y="${height - 12}" text-anchor="middle" fill="#6b7f8c" font-size="10" font-family="monospace">${escapeHtml(point.label)}</text>
        <text x="${x + barWidth / 2}" y="${y - 6}" text-anchor="middle" fill="${current ? "#7cf7a0" : "#8ea3b0"}" font-size="10" font-family="monospace">${point.value}</text>
      `;
    })
    .join("");

  canvasBody.innerHTML = `
    <div class="metric-tabs">
      ${metrics
        .map(
          (item) =>
            `<button class="chip ${item.id === metric.id ? "active" : ""}" type="button" data-metric="${item.id}">${escapeHtml(item.label)}</button>`,
        )
        .join("")}
    </div>
    <div class="chart-wrap">
      <div class="chart-head">
        <strong>${escapeHtml(metric.label)}</strong>
        <span>${last?.value ?? 0}${escapeHtml(metric.unit)}</span>
      </div>
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Gráfico de ${escapeHtml(metric.label)}">
        <line x1="${pad.left}" y1="${pad.top + innerH}" x2="${width - pad.right}" y2="${pad.top + innerH}" stroke="rgba(255,255,255,0.08)"></line>
        ${bars}
      </svg>
      <p class="chart-note">${escapeHtml(metric.description)} Fonte: coletor do workspace.</p>
    </div>
  `;

  $$("[data-metric]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      state.chartId = button.getAttribute("data-metric");
      renderChartCanvas();
    });
  });
}

function markWorkspaceEntryDone() {
  try {
    sessionStorage.setItem("fred.workspace-entered", "1");
  } catch {
    // sessão privada pode bloquear
  }
}

function maybeShowWorkspaceEntry() {
  const params = new URLSearchParams(window.location.search);
  const forced = params.get("choose") === "workspace";
  let entered = false;
  try {
    entered = sessionStorage.getItem("fred.workspace-entered") === "1";
  } catch {
    entered = false;
  }
  if (state.workspaces.length === 0) {
    if (forced) openWorkspaceEntry();
    return;
  }
  if (forced || !state.activeWorkspace || (state.workspaces.length > 1 && !entered)) {
    openWorkspaceEntry();
  }
}

function openWorkspaceEntry() {
  openCanvas("workspace-entry");
}

function renderWorkspaceEntryCanvas() {
  const workspaces = state.workspaces ?? [];
  const active = state.activeWorkspace;
  canvasBody.innerHTML = `
    <p class="source-tag">um workspace ativo por vez</p>
    ${
      workspaces.length
        ? `<div class="workspace-entry-list">${workspaces
            .map(
              (workspace) => `
                <div class="workspace-entry-item ${active?.id === workspace.id ? "active" : ""}">
                  <div>
                    <strong>${escapeHtml(workspace.name)}</strong>
                    <small>${escapeHtml(workspace.rootUrl)}${workspace.branch ? ` · ${escapeHtml(workspace.branch)}` : ""}</small>
                  </div>
                  <button class="btn ${active?.id === workspace.id ? "ghost" : "accent"}" type="button" data-activate-workspace="${workspace.id}">
                    ${active?.id === workspace.id ? "Ativo" : "Ativar"}
                  </button>
                </div>
              `,
            )
            .join("")}</div>`
        : `<div class="empty-state"><h2>Nenhum workspace</h2><p>Conecte um repositório raiz para começar. O Fred trabalha com um workspace ativo por vez.</p><button class="btn accent" type="button" id="entry-create-workspace">Criar workspace</button></div>`
    }
  `;
  $$("[data-activate-workspace]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => activateWorkspace(Number(button.getAttribute("data-activate-workspace"))));
  });
  $("#entry-create-workspace")?.addEventListener("click", () => openCanvas("workspaces"));
}

async function activateWorkspace(id) {
  try {
    const result = await api(`/api/workspaces/${id}/active`, { method: "POST" });
    markWorkspaceEntryDone();
    await refreshState();
    closeCanvas();
    const message = `Workspace ativo: ${result.workspace.name}.`;
    toast(message);
    speak(message);
  } catch (error) {
    toast(`Falha ao ativar workspace: ${error.message}`);
  }
}

async function openPendingCanvas() {
  try {
    const [data, pulls] = await Promise.all([
      api("/api/pending", { method: "POST" }),
      api("/api/pull-requests").catch(() => null),
    ]);
    state.pending = data;
    state.pullRequests = pulls;
    openCanvas("pending");
    if (data.speech) speak(data.speech);
  } catch (error) {
    toast(`Falha ao carregar pendências: ${error.message}`);
  }
}

async function completePending() {
  try {
    const data = await api("/api/pending/complete", { method: "POST" });
    state.pending = data;
    await refreshState();
    speak(data.speech);
    renderPendingCanvas();
    if (data.remaining === 0) await resolveCurrentConversation();
  } catch (error) {
    toast(`Falha ao concluir: ${error.message}`);
  }
}

async function skipPending() {
  try {
    const data = await api("/api/pending/skip", { method: "POST" });
    state.pending = data;
    speak(data.speech);
    renderPendingCanvas();
  } catch (error) {
    toast(`Falha ao pular: ${error.message}`);
  }
}

async function concludeBrainstorm(conversationId = state.currentConversationId) {
  if (!conversationId) return;
  try {
    const result = await api(`/api/conversations/${conversationId}/conclude`, { method: "POST" });
    if (result.prUrl) {
      state.conversations = state.conversations.map((conversation) =>
        conversation.id === conversationId
          ? { ...conversation, status: "pr", prUrl: result.prUrl }
          : conversation,
      );
      renderConversationList();
      toast(`Especificação enviada em PR draft: ${result.prUrl}`);
    } else {
      toast(result.message ?? "Todas as features já têm PR de especificação.");
    }
    await refreshCurrentConversation();
  } catch (error) {
    toast(`Falha ao concluir brainstorm: ${error.body?.error ?? error.message}`);
  }
}

async function startReview(taskId = 0, prUrl = "") {
  try {
    const data = await api("/api/review/start", {
      method: "POST",
      body: JSON.stringify({ taskId, prUrl }),
    });
    state.review = data;
    openCanvas("review");
    if (data.speech) speak(data.speech);
  } catch (error) {
    const message = error.body?.error ?? error.message;
    toast(message);
    speak(message);
  }
}

async function refreshReviewState() {
  if (!state.review?.session?.id) return;
  try {
    const data = await api(`/api/review/${state.review.session.id}`);
    data.explanation = state.review.explanation;
    data.answer = state.review.answer;
    state.review = data;
    renderReviewCanvas();
  } catch {
    // revisão pode ter sido encerrada
  }
}

async function approveReview() {
  if (!state.review?.session?.id) return;
  try {
    const data = await api(`/api/review/${state.review.session.id}/approve`, { method: "POST" });
    state.review = data;
    await refreshState();
    speak(data.speech);
    renderReviewCanvas();
  } catch (error) {
    toast(`Falha ao aprovar: ${error.message}`);
  }
}

async function explainReview() {
  if (!state.review?.session?.id) return;
  try {
    const data = await api(`/api/review/${state.review.session.id}/explain`, { method: "POST" });
    state.review = data;
    speak(data.speech);
    renderReviewCanvas();
  } catch (error) {
    toast(`Falha ao explicar: ${error.message}`);
  }
}

async function noteReview(content) {
  if (!state.review?.session?.id || !content.trim()) return;
  try {
    const data = await api(`/api/review/${state.review.session.id}/note`, {
      method: "POST",
      body: JSON.stringify({ content: content.trim() }),
    });
    state.review = data;
    toast("Anotação de revisão salva.");
    renderReviewCanvas();
  } catch (error) {
    toast(`Falha ao anotar: ${error.message}`);
  }
}

async function askReview(question) {
  if (!state.review?.session?.id || !question.trim()) return;
  try {
    const data = await api(`/api/review/${state.review.session.id}/ask`, {
      method: "POST",
      body: JSON.stringify({ question: question.trim() }),
    });
    state.review = data;
    speak(data.speech);
    renderReviewCanvas();
  } catch (error) {
    toast(`Falha ao conversar: ${error.message}`);
  }
}

async function mergeReview() {
  if (!state.review?.session?.id) return;
  if (!state.review.allApproved) {
    const message = "Ainda há mudanças sem aprovação. Não posso fazer merge.";
    toast(message);
    speak(message);
    return;
  }
  try {
    const data = await api(`/api/review/${state.review.session.id}/merge`, { method: "POST" });
    state.review = data;
    await refreshState();
    speak(data.speech);
    renderReviewCanvas();
  } catch (error) {
    const message = error.body?.speech ?? error.body?.error ?? error.message;
    toast(message);
    speak(message);
  }
}

function renderPendingCanvas() {
  const pending = state.pending;
  if (!pending) {
    canvasBody.innerHTML = `<div class="empty-state"><h2>Pendências</h2><p>Carregando a fila do workspace.</p></div>`;
    return;
  }
  const current = pending.current;
  const pulls = state.pullRequests;
  const pullRows = Array.isArray(pulls?.pullRequests) ? pulls.pullRequests : [];
  const pullCount = pulls?.open ?? pullRows.length;
  const branchExplanation = pulls?.branch
    ? `Branch do workspace: ${pulls.branch}. Os PRs abertos formam a cadeia abaixo; um PR que usa a branch de outro depende dele.`
    : "";
  canvasBody.innerHTML = `
    <p class="source-tag">workspace: ${escapeHtml(pending.workspace?.name ?? "nenhum")} · ${pending.remaining} tarefa(s) pendente(s) · ${pullCount} PR(s) aberto(s)</p>
    ${branchExplanation ? `<p class="hint">${escapeHtml(branchExplanation)}</p>` : ""}
    ${
      current
        ? `<section class="settings-section">
             <h3>${escapeHtml(current.featureTitle || "Pendência")}</h3>
             <p>${escapeHtml(current.summary)}</p>
             <div class="review-actions">
               <button class="btn accent" type="button" data-pending-action="complete">Concluir</button>
               <button class="btn ghost" type="button" data-pending-action="skip">Pular</button>
               ${current.task.prUrl ? `<button class="btn ghost" type="button" data-pending-action="review">Revisar PR</button>` : ""}
             </div>
           </section>`
        : `<div class="empty-state"><h2>${pullCount ? "Nenhuma tarefa pendente" : "Nenhuma pendência"}</h2><p>${pullCount ? `Existem ${pullCount} PR(s) aberto(s) no repositório. Eles aparecem abaixo com a dependência de cada um.` : "Não há tarefas abertas neste workspace. Crie tarefas no kanban para começar."}</p></div>`
    }
    ${
      pullRows.length
        ? `<section class="settings-section">
             <h3>Pull requests abertos</h3>
             ${pulls?.error ? `<p class="hint">${escapeHtml(pulls.error)}</p>` : ""}
             <ol class="queue">${pullRows
               .map((pull) => {
                 const stateLabel = pull.draft ? "draft" : "aberto";
                 const dependency = pull.dependsOn?.length
                   ? ` · depende de ${pull.dependsOn.map((number) => `#${number}`).join(", ")}`
                   : "";
                 return `<li>
                   <span class="pos">#${pull.number}</span>
                   <div class="q-title">
                     <strong>${escapeHtml(pull.title)}</strong>
                     <small>${escapeHtml(stateLabel)} · base ${escapeHtml(pull.baseRef || "?")} ← ${escapeHtml(pull.headRef || "?")}${escapeHtml(dependency)}</small>
                     <a href="${escapeHtml(pull.url)}" target="_blank" rel="noreferrer noopener">Abrir no GitHub</a>
                     <button class="btn ghost" type="button" data-review-pr="${escapeHtml(pull.url)}">Revisar no Fred</button>
                   </div>
                 </li>`;
               })
               .join("")}</ol>
           </section>`
        : ""
    }
    ${
      pending.queue?.length > 1
        ? `<section class="settings-section"><h3>Fila por prioridade</h3><ol class="queue">${pending.queue
            .map(
              (item) =>
                `<li><span class="pos">${String(item.priority).padStart(2, "0")}</span><div class="q-title"><strong>${escapeHtml(item.task.title)}</strong><small>${escapeHtml(item.featureTitle || "sem feature")} · ${escapeHtml(item.task.status)}</small></div></li>`,
            )
            .join("")}</ol></section>`
        : ""
    }
  `;
  $$("[data-pending-action]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.getAttribute("data-pending-action");
      if (action === "complete") completePending();
      else if (action === "skip") skipPending();
      else if (action === "review") startReview(current.task.id);
    });
  });
  $$("[data-review-pr]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => startReview(0, button.getAttribute("data-review-pr") || ""));
  });
}

function renderReviewCanvas() {
  const review = state.review;
  if (!review) {
    canvasBody.innerHTML = `<div class="empty-state"><h2>Revisão de PR</h2><p>Abra uma tarefa com PR para revisar.</p></div>`;
    return;
  }
  const current = review.current;
  const currentIndex = review.files.findIndex((file) => file.current);
  const criteria = review.criteria ?? { label: "Código", checklist: [] };
  canvasBody.innerHTML = `
    <p class="source-tag">${escapeHtml(review.session.title)} · ${escapeHtml(criteria.label)} · ${review.approved}/${review.files.length} aprovada(s)</p>
    ${criteria.checklist?.length ? `<div class="review-criteria"><strong>Critérios de ${escapeHtml(criteria.label)}</strong><ul>${criteria.checklist.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></div>` : ""}
    <div class="review-progress"><span>Mudança ${currentIndex + 1} de ${review.files.length}${current.approved ? " · aprovada" : ""}</span><span>${escapeHtml(current.filename)}</span></div>
    <p>${escapeHtml(current.summary)}</p>
    ${review.explanation ? `<div class="review-answer">${escapeHtml(review.explanation)}</div>` : ""}
    ${review.answer ? `<div class="review-answer">${escapeHtml(review.answer)}</div>` : ""}
    <div class="review-actions">
      <button class="btn accent" type="button" data-review-action="approve">${current.approved ? "Próxima" : "Aprovar"}</button>
      <button class="btn ghost" type="button" data-review-action="explain">Explicar no código</button>
      <button class="btn ghost" type="button" data-review-action="merge" ${review.allApproved ? "" : "disabled"}>Merge do PR</button>
    </div>
    <pre class="review-diff">${escapeHtml(current.patch || "Diff indisponível para este arquivo.")}</pre>
    <div class="task-create" style="margin-top:10px">
      <input id="review-note" placeholder="Anotar revisão..." aria-label="Anotação de revisão" />
      <button class="btn ghost" type="button" id="review-note-save">Anotar</button>
    </div>
    <div class="task-create">
      <input id="review-question" placeholder="Perguntar ou conversar sobre esta mudança..." aria-label="Pergunta sobre a revisão" />
      <button class="btn ghost" type="button" id="review-ask">Perguntar</button>
    </div>
    ${review.notes?.length ? `<ol class="review-notes">${review.notes.map((note) => `<li>${escapeHtml(note.content)}</li>`).join("")}</ol>` : ""}
  `;
  $$("[data-review-action]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      const action = button.getAttribute("data-review-action");
      if (action === "approve") approveReview();
      else if (action === "explain") explainReview();
      else if (action === "merge") mergeReview();
    });
  });
  $("#review-note-save")?.addEventListener("click", () => {
    const input = $("#review-note");
    noteReview(input?.value ?? "");
    if (input) input.value = "";
  });
  $("#review-ask")?.addEventListener("click", () => {
    const input = $("#review-question");
    askReview(input?.value ?? "");
    if (input) input.value = "";
  });
}

async function handleWorkflowCommand(text) {
  const lower = text.toLowerCase();
  if (/^(escolher|selecionar|trocar)\s+workspace\s*$/.test(lower)) {
    openWorkspaceEntry();
    return true;
  }
  if (/(concluir|encerrar|finalizar)\s+(o\s+)?brainstorm/.test(lower)) {
    await concludeBrainstorm();
    return true;
  }
  if (/(resolver|ver|abrir|mostrar)\s+pend[eê]ncias/.test(lower)) {
    await openPendingCanvas();
    return true;
  }
  if (state.canvas === "review" && state.review) {
    if (/^(aprovar|aprovado|pode aprovar|ok)\b/.test(lower)) {
      await approveReview();
      return true;
    }
    if (/(explicar|detalhar|no c[oó]digo)/.test(lower)) {
      await explainReview();
      return true;
    }
    if (/^(merge|fazer merge|mergear|pode mergear)\b/.test(lower)) {
      await mergeReview();
      return true;
    }
    if (/^(anotar|nota|anota)\b/.test(lower)) {
      await noteReview(text.replace(/^(anotar|nota|anota)\s*/i, ""));
      return true;
    }
    if (/^(perguntar|conversar|falar sobre)\b/.test(lower)) {
      const question = text.replace(/^(perguntar|conversar|falar sobre)\s*/i, "");
      if (question.trim()) await askReview(question);
      else {
        speak("Pode perguntar sobre esta mudança.");
        $("#review-question")?.focus();
      }
      return true;
    }
  }
  if (state.canvas === "pending" && state.pending?.current) {
    if (/^(concluir|resolver|feito|conclu[ií]da)\b/.test(lower)) {
      await completePending();
      return true;
    }
    if (/^(pular|pr[oó]xima|proxima)\b/.test(lower)) {
      await skipPending();
      return true;
    }
    if (/^revisar\b/.test(lower)) {
      await startReview(state.pending.current.task.id);
      return true;
    }
  }
  return false;
}

function renderKanbanCanvas() {
  const level = state.kanbanLevel;
  const features = state.data?.features ?? [];
  const tasks = state.data?.tasks ?? [];
  const activeWorkspace = state.activeWorkspace;

  const tabs = `
    <div class="repo-tabs" style="margin-bottom:16px">
      <button class="repo-tab ${level === "features" ? "active" : ""}" type="button" data-level="features">Features</button>
      <button class="repo-tab ${level === "tasks" ? "active" : ""}" type="button" data-level="tasks">Tarefas</button>
    </div>
  `;

  if (level === "features") {
    canvasBody.innerHTML = `
      ${tabs}
      <p class="source-tag">workspace: ${escapeHtml(activeWorkspace?.name ?? "nenhum")}</p>
      <div class="task-create">
        <input id="new-feature-title" placeholder="Título da feature draft..." aria-label="Título da nova feature" />
        <button class="btn ghost" type="button" id="create-feature">Criar feature</button>
      </div>
      ${
        features.length
          ? `<ol class="queue">
              ${features
                .map(
                  (feature) => `
                    <li>
                      <span class="pos">${String(feature.position).padStart(2, "0")}</span>
                      <div class="q-title">
                        <strong>${escapeHtml(feature.title)}</strong>
                        <span class="stage-pill">${escapeHtml(feature.phase)}</span>
                        <small>${escapeHtml(feature.key || "rascunho")} · ${escapeHtml(feature.repo)} · ${escapeHtml(feature.flag)}</small>
                        ${feature.specPrUrl ? `<a href="${escapeHtml(feature.specPrUrl)}" target="_blank" rel="noreferrer noopener">PR da especificação</a>` : ""}
                        ${feature.planningIssueUrl ? `<a href="${escapeHtml(feature.planningIssueUrl)}" target="_blank" rel="noreferrer noopener">issue de planejamento</a>` : ""}
                      </div>
                      <button class="btn ghost" type="button" data-prioritize="${feature.id}">Priorizar</button>
                    </li>
                  `,
                )
                .join("")}
            </ol>`
          : `<div class="empty-state"><h2>Fila vazia</h2><p>${
              state.activeWorkspace
                ? `Nenhuma feature no workspace ${escapeHtml(state.activeWorkspace.name)}. O Fred não exibe cartões de exemplo; crie ou importe features para priorizar.`
                : "Nenhuma feature real foi conectada. O Fred não exibe cartões de exemplo; conecte um workspace para trazer os repositórios e, depois, as issues."
            }</p><button class="btn ghost" type="button" id="kanban-settings">Abrir workspaces</button></div>`
      }
      <p class="chart-note">A posição 1 recebe alocação máxima de workers. Priorizar aqui é a mesma ação do comando de voz.</p>
    `;
    $("#kanban-settings")?.addEventListener("click", () => openCanvas("workspaces"));
    $("#create-feature")?.addEventListener("click", async () => {
      const input = $("#new-feature-title");
      const title = input?.value.trim() ?? "";
      if (!title) {
        toast("Informe o título da feature.");
        return;
      }
      try {
        await api("/api/features", { method: "POST", body: JSON.stringify({ title }) });
        await refreshState();
        renderCanvas();
      } catch (error) {
        toast(error.message);
      }
    });
  } else {
    canvasBody.innerHTML = `
      ${tabs}
      <p class="source-tag">workspace: ${escapeHtml(activeWorkspace?.name ?? "nenhum")}</p>
      <div class="task-create">
        <input id="new-task-title" placeholder="Nova tarefa real do time..." aria-label="Título da nova tarefa" />
        <button class="btn ghost" type="button" id="create-task">Criar tarefa</button>
      </div>
      <div class="board">
        ${TASK_COLUMNS.map(([status, label]) => {
          const columnTasks = tasks.filter((task) => task.status === status);
          return `
            <section class="column">
              <h3>${label} · ${columnTasks.length}</h3>
              ${columnTasks
                .map(
                  (task) => `
                    <article class="card">
                      <strong>${escapeHtml(task.title)}</strong>
                      <small>${escapeHtml(task.role)} · ${escapeHtml(task.repo)}</small>
                      ${task.prUrl ? `<a href="${escapeHtml(task.prUrl)}" target="_blank" rel="noreferrer noopener">abrir PR</a>` : ""}
                      <div class="task-actions">
                        ${task.status !== "done" ? `<button class="btn ghost" type="button" data-task-status="${task.id}:done">Concluir</button>` : ""}
                        ${task.status !== "blocked" ? `<button class="btn ghost" type="button" data-task-status="${task.id}:blocked">Bloquear</button>` : ""}
                        <button class="btn ghost" type="button" data-task-remove="${task.id}">Remover</button>
                      </div>
                    </article>
                  `,
                )
                .join("") || `<p class="chart-note">vazio</p>`}
            </section>
          `;
        }).join("")}
      </div>
    `;
  }

  $("#create-task")?.addEventListener("click", async () => {
    const input = $("#new-task-title");
    const title = input?.value.trim() ?? "";
    if (!title) {
      toast("Informe o título da tarefa.");
      return;
    }
    if (!state.activeWorkspace) {
      toast("Selecione um workspace antes de criar tarefas.");
      return;
    }
    try {
      const prInput = $("#new-task-pr");
      await api("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          title,
          repo: state.activeWorkspace.name,
          prUrl: prInput?.value.trim() ?? "",
          conversationId: state.currentConversationId,
        }),
      });
      input.value = "";
      if (prInput) prInput.value = "";
      await refreshState();
      renderKanbanCanvas();
      toast("Tarefa criada.");
    } catch (error) {
      toast(`Falha ao criar tarefa: ${error.message}`);
    }
  });

  $$("[data-task-remove]", canvasBody).forEach((button) => {
    button.addEventListener("click", async () => {
      if (!window.confirm("Remover esta tarefa?")) return;
      try {
        await api(`/api/tasks/${button.getAttribute("data-task-remove")}`, { method: "DELETE" });
        await refreshState();
        renderKanbanCanvas();
      } catch (error) {
        toast(`Falha ao remover: ${error.message}`);
      }
    });
  });

  $$("[data-task-status]", canvasBody).forEach((button) => {
    button.addEventListener("click", async () => {
      const [taskId, status] = button.getAttribute("data-task-status").split(":");
      try {
        await api(`/api/tasks/${taskId}/status`, {
          method: "POST",
          body: JSON.stringify({ status }),
        });
        await refreshState();
        renderKanbanCanvas();
      } catch (error) {
        toast(`Falha ao atualizar tarefa: ${error.message}`);
      }
    });
  });

  $$("[data-level]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      state.kanbanLevel = button.getAttribute("data-level");
      renderKanbanCanvas();
    });
  });
  $$("[data-prioritize]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => prioritizeFeature(Number(button.getAttribute("data-prioritize"))));
  });
}

async function prioritizeFeature(id) {
  try {
    await api(`/api/features/${id}/priority`, { method: "POST" });
    await refreshState();
    renderKanbanCanvas();
    toast("Feature movida para o topo da fila.");
  } catch (error) {
    toast(`Falha ao priorizar: ${error.message}`);
  }
}

function renderPrototypeCanvas() {
  const generated = state.data?.generatedPrototypes ?? [];
  const selected = generated.find((item) => item.id === state.generatedProtoId) ?? null;
  const protoAttachments = (state.attachments ?? []).filter((item) => item.phase === "prototype");
  const picked = [...state.selectedAttachments].filter((id) =>
    protoAttachments.some((item) => item.id === id),
  );

  canvasBody.innerHTML = `
    <div class="repo-tabs">
      ${generated
        .map(
          (item) =>
            `<button class="repo-tab ${selected?.id === item.id ? "active" : ""}" type="button" data-generated-proto="${item.id}">G${item.id} · ${escapeHtml(item.title.slice(0, 24))}</button>`,
        )
        .join("")}
      ${generated.length ? "" : `<span class="source-tag">nenhum protótipo salvo</span>`}
    </div>
    ${
      selected
        ? `<iframe class="proto-frame" src="${escapeHtml(selected.url)}" title="${escapeHtml(selected.title)}" sandbox="allow-scripts"></iframe>
           <p class="proto-note">Protótipo gerado ${selected.source === "llm" ? "com LLM" : "localmente"} em ${escapeHtml(selected.createdAt.slice(0, 16).replace("T", " "))}. ${escapeHtml(selected.prompt)}</p>
           <button class="btn ghost" type="button" id="delete-generated-proto">Remover este protótipo</button>`
        : `<div class="empty-state">
             <div class="empty-mark" aria-hidden="true"></div>
             <h2>Nenhum protótipo gerado</h2>
             <p>Não há A, B ou C de exemplo. Gere o primeiro a partir do objetivo e dos anexos de prototipação; sem chave de LLM, o Fred monta um protótipo local navegável.</p>
           </div>`
    }
    <section class="settings-section">
      <h3>Gerar protótipo a partir do briefing</h3>
      <p>O Fred usa o texto e as imagens dos anexos de prototipação.</p>
      <textarea id="proto-prompt" class="proto-prompt" rows="3" placeholder="Descreva o produto, o fluxo ou a decisão que o protótipo deve apoiar..."></textarea>
      <div class="hint">
        ${
          picked.length
            ? `${picked.length} anexo(s) marcado(s) serão usados.`
            : protoAttachments.length
              ? `${protoAttachments.length} anexo(s) desta fase serão usados.`
              : "Nenhum anexo nesta fase; o objetivo escrito é suficiente."
        }
      </div>
      <button class="btn accent" type="button" id="generate-prototype">Gerar protótipo</button>
      <div id="proto-gen-status" class="test-result"></div>
    </section>
    <section class="settings-section">
      <h3>Anexos da prototipação</h3>
      <p>Documentos, imagens e vídeos enviados nesta fase alimentam a leitura do agente e ficam disponíveis para comparação.</p>
      <div class="proto-attachments">
        ${
          protoAttachments
            .slice(0, 8)
            .map(
              (item) => `
                <button class="chip" type="button" data-proto-attachment="${item.id}" title="${escapeHtml(item.name)}">
                  ${item.kind === "image" ? "imagem" : item.kind === "video" ? "vídeo" : "documento"} · ${escapeHtml(item.name.slice(0, 24))}
                </button>
              `,
            )
            .join("") || `<span class="hint">Nenhum anexo de prototipação ainda.</span>`
        }
      </div>
      <button class="btn ghost" type="button" id="proto-briefing">Abrir anexos de prototipação</button>
    </section>
  `;

  $$("[data-generated-proto]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      state.generatedProtoId = Number(button.getAttribute("data-generated-proto"));
      renderPrototypeCanvas();
    });
  });
  $$("[data-proto-attachment]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      const id = Number(button.getAttribute("data-proto-attachment"));
      if (state.selectedAttachments.has(id)) state.selectedAttachments.delete(id);
      else state.selectedAttachments.add(id);
      renderAttachmentChips();
      renderPrototypeCanvas();
    });
  });
  $("#proto-briefing")?.addEventListener("click", () => {
    state.uploadPhase = "prototype";
    openCanvas("attachments");
  });
  $("#generate-prototype")?.addEventListener("click", async () => {
    const prompt = $("#proto-prompt")?.value.trim() ?? "";
    const ids = picked.length ? picked : protoAttachments.slice(0, 8).map((item) => item.id);
    if (!prompt && ids.length === 0) {
      toast("Descreva o protótipo ou envie um anexo de prototipação.");
      return;
    }
    const button = $("#generate-prototype");
    const status = $("#proto-gen-status");
    button.disabled = true;
    button.textContent = "Gerando...";
    status.textContent = "Montando o protótipo com o briefing.";
    try {
      const result = await api("/api/prototypes/generate", {
        method: "POST",
        body: JSON.stringify({ prompt, attachmentIds: ids }),
      });
      state.data.generatedPrototypes = [
        result.prototype,
        ...(state.data.generatedPrototypes ?? []).filter((item) => item.id !== result.prototype.id),
      ];
      state.generatedProtoId = result.prototype.id;
      toast(result.note || "Protótipo gerado.");
      renderPrototypeCanvas();
    } catch (error) {
      status.textContent = `Falha: ${error.message}`;
      status.className = "test-result fail";
      button.disabled = false;
      button.textContent = "Gerar protótipo";
    }
  });
  $("#delete-generated-proto")?.addEventListener("click", async () => {
    if (!selected) return;
    try {
      await api(`/api/prototypes/${selected.id}`, { method: "DELETE" });
      state.data.generatedPrototypes = generated.filter((item) => item.id !== selected.id);
      state.generatedProtoId = null;
      renderPrototypeCanvas();
      toast("Protótipo removido.");
    } catch (error) {
      toast(`Falha ao remover: ${error.message}`);
    }
  });
}

function formatBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function renderAttachmentChips() {
  const container = $("#attachment-chips");
  if (!container) return;
  const items = [...state.selectedAttachments]
    .map((id) => state.attachments.find((item) => item.id === id))
    .filter(Boolean);
  container.classList.toggle("hidden", items.length === 0);
  container.innerHTML = items
    .map(
      (item) => `
        <span class="attachment-chip">
          ${escapeHtml(item.name)}
          <button type="button" data-unselect-attachment="${item.id}" aria-label="Remover anexo">×</button>
        </span>
      `,
    )
    .join("");
  $$("[data-unselect-attachment]", container).forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedAttachments.delete(Number(button.getAttribute("data-unselect-attachment")));
      renderAttachmentChips();
      saveComposerDraft();
      if (state.canvas === "attachments") renderAttachmentsCanvas();
    });
  });
}

function toggleAttachment(id) {
  if (state.selectedAttachments.has(id)) state.selectedAttachments.delete(id);
  else state.selectedAttachments.add(id);
  renderAttachmentChips();
  saveComposerDraft();
}

async function uploadAttachments(files, options = {}) {
  const list = Array.from(files ?? []);
  if (!list.length) return [];
  const select = options.select !== false;
  const phase = options.phase || state.uploadPhase || "brainstorm";
  const uploaded = [];
  state.uploading = true;
  toast(`Enviando ${list.length} arquivo(s)...`);
  try {
    for (const file of list) {
      const form = new FormData();
      form.append("file", file);
      form.append("phase", phase);
      const response = await fetch("/api/attachments", { method: "POST", body: form });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
      if (payload.attachment?.id) uploaded.push(payload.attachment);
    }
    await refreshState();
    if (select) {
      for (const attachment of uploaded) state.selectedAttachments.add(attachment.id);
      renderAttachmentChips();
      saveComposerDraft();
    }
    toast(
      uploaded.length === 1
        ? "Arquivo anexado. Ele será enviado ao LLM com a próxima mensagem."
        : `${uploaded.length} arquivos anexados. Eles serão enviados ao LLM com a próxima mensagem.`,
    );
    return uploaded;
  } catch (error) {
    toast(`Falha no upload: ${error.message}`);
    return uploaded;
  } finally {
    state.uploading = false;
    if (state.canvas === "attachments") renderAttachmentsCanvas();
  }
}

function renderAttachmentsCanvas() {
  const phase = state.uploadPhase;
  const items = (state.attachments ?? []).filter((item) => item.phase === phase);
  canvasBody.innerHTML = `
    <p class="source-tag">briefing da fase · ${phase === "prototype" ? "prototipação" : "brainstorm"}</p>
    <div class="repo-tabs">
      <button class="repo-tab ${phase === "brainstorm" ? "active" : ""}" type="button" data-phase="brainstorm">Brainstorm</button>
      <button class="repo-tab ${phase === "prototype" ? "active" : ""}" type="button" data-phase="prototype">Prototipação</button>
    </div>
    <div class="upload-zone">
      <input id="attachment-input" type="file" multiple hidden accept="image/*,video/*,.pdf,.docx,.pptx,.xlsx,.txt,.md,.csv,.json" />
      <strong>Enviar documentos, imagens ou vídeos</strong>
      <p>Até ${escapeHtml(String(state.data?.config?.maxUploadMb ?? 25))} MB por arquivo. Texto e imagens entram no contexto do LLM; vídeos ficam disponíveis para consulta e prévia.</p>
      <button class="btn accent" type="button" id="pick-attachments">Escolher arquivos</button>
    </div>
    <div class="attachment-list">
      ${
        items.length
          ? items
              .map(
                (item) => `
                  <article class="attachment-card">
                    <label class="attach-check">
                      <input type="checkbox" data-select-attachment="${item.id}" ${state.selectedAttachments.has(item.id) ? "checked" : ""} />
                    </label>
                    <div class="attach-preview">
                      ${
                        item.kind === "image"
                          ? `<img src="${item.url}" alt="${escapeHtml(item.name)}" loading="lazy" />`
                          : item.kind === "video"
                            ? `<video src="${item.url}" controls preload="metadata"></video>`
                            : `<span class="attach-icon">${item.kind === "document" ? "DOC" : "TXT"}</span>`
                      }
                    </div>
                    <div class="attach-meta">
                      <strong>${escapeHtml(item.name)}</strong>
                      <span>${escapeHtml(item.kind)} · ${formatBytes(item.size)} · ${escapeHtml(item.phase)}</span>
                      <p>${escapeHtml(item.excerpt || "Conteúdo não extraído; o arquivo fica disponível para consulta.")}</p>
                    </div>
                    <button class="btn ghost" type="button" data-delete-attachment="${item.id}">remover</button>
                  </article>
                `,
              )
              .join("")
          : `<p class="chart-note">Nenhum anexo nesta fase. Envie um documento, imagem ou vídeo para começar o briefing.</p>`
      }
    </div>
    <p class="chart-note">Os anexos marcados vão junto da próxima mensagem. A documentação consolidada deve ser atualizada ao fim de cada tópico discutido.</p>
  `;

  $$("[data-phase]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      state.uploadPhase = button.getAttribute("data-phase");
      renderAttachmentsCanvas();
    });
  });
  $("#pick-attachments")?.addEventListener("click", () => $("#attachment-input")?.click());
  $("#attachment-input")?.addEventListener("change", (event) => uploadAttachments(event.target.files));
  $$("[data-select-attachment]", canvasBody).forEach((input) => {
    input.addEventListener("change", () => {
      const id = Number(input.getAttribute("data-select-attachment"));
      if (input.checked) state.selectedAttachments.add(id);
      else state.selectedAttachments.delete(id);
      renderAttachmentChips();
      saveComposerDraft();
    });
  });
  $$("[data-delete-attachment]", canvasBody).forEach((button) => {
    button.addEventListener("click", async () => {
      const id = Number(button.getAttribute("data-delete-attachment"));
      try {
        await api(`/api/attachments/${id}`, { method: "DELETE" });
        state.selectedAttachments.delete(id);
        await refreshState();
        renderAttachmentChips();
        renderAttachmentsCanvas();
      } catch (error) {
        toast(`Falha ao remover: ${error.message}`);
      }
    });
  });
}

function renderTopicsCanvas() {
  const topics = state.canvasPayload?.topics ?? [];
  if (!topics.length) {
    canvasBody.innerHTML = `<p class="chart-note">Nenhum tópico pendente.</p>`;
    return;
  }
  canvasBody.innerHTML = `
    <p class="source-tag">um assunto por vez</p>
    <ol class="topic-list">
      ${topics
        .map(
          (topic) => `
            <li class="${state.topicsDone.has(topic.id) ? "done" : ""}">
              <span class="topic-number">${String(topic.id).padStart(2, "0")}</span>
              <div class="topic-body">
                <strong>${escapeHtml(topic.title)}</strong>
                <p>${escapeHtml(topic.text.slice(0, 280))}${topic.text.length > 280 ? "..." : ""}</p>
                <button class="btn ghost" type="button" data-topic="${topic.id}">
                  ${state.topicsDone.has(topic.id) ? "Discutir de novo" : "Discutir este tópico"}
                </button>
              </div>
            </li>
          `,
        )
        .join("")}
    </ol>
    <p class="chart-note">Cada tópico deve terminar com a documentação consolidada atualizada no idioma da conversa. Isso evita perder informação em prompts longos.</p>
  `;
  $$("[data-topic]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      const id = Number(button.getAttribute("data-topic"));
      const topic = topics.find((item) => item.id === id);
      if (!topic) return;
      state.topicsDone.add(id);
      handleCommand(topic.text);
      renderTopicsCanvas();
    });
  });
}

function configFieldHtml(field, view) {
  const value = field.secret ? "" : (view.values?.[field.key] ?? "");
  const configured = Boolean(view.configured?.[field.key]);
  const id = `cfg-${field.key}`;
  const placeholder = field.secret && configured
    ? "configurado — digite para trocar"
    : field.placeholder ?? "";
  let control;
  if (field.type === "select") {
    control = `<select id="${id}" data-setting="${field.key}">${(field.options ?? [])
      .map(
        (option) =>
          `<option value="${escapeHtml(option.value)}" ${option.value === value ? "selected" : ""}>${escapeHtml(option.label)}</option>`,
      )
      .join("")}</select>`;
  } else if (field.type === "json") {
    control = `<textarea id="${id}" data-setting="${field.key}" rows="4" placeholder="${escapeHtml(placeholder)}" autocomplete="off" spellcheck="false">${escapeHtml(value)}</textarea>`;
  } else {
    const type = field.secret ? "password" : field.type === "url" ? "url" : "text";
    control = `<input id="${id}" data-setting="${field.key}" type="${type}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" spellcheck="false" />`;
  }
  const tokenHelp =
    field.secret && (field.tokenUrl || field.tokenHint)
      ? `<button class="token-help" type="button" data-token-help data-label="${escapeHtml(field.label)}" data-hint="${escapeHtml(field.tokenHint ?? "Consulte a documentação do provedor.")}" data-url="${escapeHtml(field.tokenUrl)}" aria-label="Como obter ${escapeHtml(field.label)}">?</button>`
      : "";
  return `
    <div class="config-field ${field.priority ? "priority" : ""}">
      <label for="${id}">${escapeHtml(field.label)}${field.priority ? `<span class="priority-tag">prioridade</span>` : ""}${tokenHelp}</label>
      <div class="field-row">
        ${control}
        ${field.secret && configured ? `<button class="btn ghost" type="button" data-clear-secret="${field.key}">limpar</button>` : ""}
      </div>
      ${field.secret && configured ? `<span class="hint ok">configurado</span>` : ""}
      ${field.help ? `<span class="hint">${escapeHtml(field.help)}</span>` : ""}
    </div>
  `;
}

async function renderBrainstormCanvas() {
  const sessions = state.brainstorms ?? [];
  const selectedId =
    state.brainstormId && sessions.some((item) => item.id === state.brainstormId)
      ? state.brainstormId
      : sessions[0]?.id ?? null;
  state.brainstormId = selectedId;
  let detail = null;
  if (selectedId) {
    try {
      detail = (await api(`/api/brainstorms/${selectedId}`)).session;
    } catch {
      detail = null;
    }
  }
  canvasBody.innerHTML = `
    <p class="source-tag">anotações rápidas · sessões persistentes</p>
    <div class="repo-tabs">
      ${sessions
        .map(
          (session) =>
            `<button class="repo-tab ${session.id === selectedId ? "active" : ""}" type="button" data-brainstorm="${session.id}">B${session.id} · ${escapeHtml(session.title.slice(0, 26))}</button>`,
        )
        .join("")}
      ${sessions.length ? "" : `<span class="source-tag">nenhum brainstorm ainda</span>`}
    </div>
    ${
      detail
        ? `<section class="settings-section">
             <div class="brainstorm-head">
               <div><h3>${escapeHtml(detail.title)}</h3><p>${escapeHtml(detail.workspaceName)} · ${detail.status === "active" ? "em andamento" : "concluído"} · ${detail.notes.length} nota(s)</p></div>
               <div class="field-row">
                 <button class="btn ghost" type="button" id="brainstorm-new">Novo</button>
                 ${detail.status === "active" ? `<button class="btn ghost" type="button" id="brainstorm-close">Concluir</button>` : ""}
               </div>
             </div>
             <ol class="brainstorm-notes">
               ${detail.notes
                 .map(
                   (note) =>
                     `<li><span>${escapeHtml(note.createdAt.slice(11, 16))}</span><p>${escapeHtml(note.content)}</p></li>`,
                 )
                 .join("") || `<li class="hint">Nenhuma anotação. Fale "anotar no workspace ${escapeHtml(detail.workspaceName)}: ...".</li>`}
             </ol>
             <textarea id="brainstorm-note" class="proto-prompt" rows="3" placeholder="Continuar o brainstorm..."></textarea>
             <button class="btn accent" type="button" id="brainstorm-add">Anotar</button>
             <div id="brainstorm-status" class="test-result"></div>
           </section>`
        : `<div class="empty-state"><div class="empty-mark" aria-hidden="true"></div><h2>Nenhum brainstorm</h2><p>Abra o modo voz e diga "anotar no workspace ${escapeHtml(state.activeWorkspace?.name ?? "Fred")}: primeira ideia". A sessão fica ativa para continuar depois.</p><button class="btn accent" type="button" id="brainstorm-new">Iniciar brainstorm</button></div>`
    }
  `;

  const refresh = async (id = state.brainstormId) => {
    await refreshState();
    state.brainstormId = id;
    renderBrainstormCanvas();
  };

  $$("[data-brainstorm]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      state.brainstormId = Number(button.getAttribute("data-brainstorm"));
      renderBrainstormCanvas();
    });
  });
  $("#brainstorm-new")?.addEventListener("click", async () => {
    try {
      const result = await api("/api/brainstorms", {
        method: "POST",
        body: JSON.stringify({ workspaceId: state.activeWorkspace?.id }),
      });
      state.brainstormId = result.session.id;
      await refresh(result.session.id);
      toast("Brainstorm iniciado.");
    } catch (error) {
      toast(`Falha ao iniciar: ${error.message}`);
    }
  });
  $("#brainstorm-add")?.addEventListener("click", async () => {
    const input = $("#brainstorm-note");
    const content = input?.value.trim() ?? "";
    if (!content) {
      toast("Escreva a anotação.");
      return;
    }
    try {
      await api(`/api/brainstorms/${detail.id}/notes`, {
        method: "POST",
        body: JSON.stringify({ content }),
      });
      input.value = "";
      await refresh(detail.id);
    } catch (error) {
      toast(`Falha ao anotar: ${error.message}`);
    }
  });
  $("#brainstorm-close")?.addEventListener("click", async () => {
    try {
      await api(`/api/brainstorms/${detail.id}/close`, { method: "POST" });
      await refresh(detail.id);
      toast("Brainstorm concluído.");
    } catch (error) {
      toast(`Falha ao concluir: ${error.message}`);
    }
  });
}

async function renderLlmScheduleCanvas() {
  let data;
  try {
    const [stateData, live] = await Promise.all([
      api("/api/llm-schedule"),
      api("/api/llm-schedule/prices").catch(() => null),
    ]);
    data = live ?? stateData;
  } catch (error) {
    canvasBody.innerHTML = `<p class="source-tag">falha ao carregar: ${escapeHtml(error.message)}</p>`;
    return;
  }
  state.llmSchedule = data;
  const current = data.current;
  const saved = data.schedule;
  const initial = saved ?? data.suggestion;
  const available = new Set(data.available ?? []);
  const rows = (data.prices ?? [])
    .map(
      (price) => `
        <tr>
          <td><strong>${escapeHtml(price.label)}</strong><small>${available.has(price.id) ? "chave configurada" : "sem chave"}${price.model ? ` · ${escapeHtml(price.model)}` : ""}</small></td>
          <td>${price.input.toFixed(2)}</td>
          <td>${price.output.toFixed(2)}</td>
          <td><a href="${escapeHtml(price.sourceUrl)}" target="_blank" rel="noreferrer noopener">conferir</a><small>${escapeHtml(price.offPeak ? price.offPeak.note : price.note)}</small></td>
        </tr>
      `,
    )
    .join("");
  canvasBody.innerHTML = `
    <p class="source-tag">assistente local · sem tokens no prompt</p>
    <div class="schedule-current">
      <strong>${data.enabled ? (current ? `${escapeHtml(current.provider)} agora, até ${escapeHtml(current.to)}` : "programação sem faixa correspondente") : "sem programação ativa"}</strong>
      <p>${current ? escapeHtml(current.reason) : "O provedor ativo é usado em qualquer horário até você aprovar uma programação."}</p>
      <p>Ativo agora: ${escapeHtml(data.active)}. Chaves disponíveis: ${[...available].join(", ") || "nenhuma"}.</p>
    </div>
    <section class="settings-section">
      <h3>Preços pesquisados</h3>
      <p>USD por 1M tokens. Fonte: ${data.priceSource === "openrouter" ? "catálogo público do OpenRouter" : "tabela local de referência"} · ${escapeHtml((data.fetchedAt ?? "").slice(0, 16).replace("T", " "))}. O assistente não envia token nem configuração ao LLM. Confirme no link antes de aprovar.</p>
      <p class="hint">${escapeHtml(data.priceNote ?? "")}</p>
      <table class="schedule-table">
        <thead><tr><th>Provedor</th><th>Entrada</th><th>Saída</th><th>Referência</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="hint">${
        (data.prices ?? []).some((price) => price.offPeak)
          ? "DeepSeek tem janela off-peak de referência entre 13:30 e 21:30 em America/Sao_Paulo; o desconto de 50% é aplicado na sugestão local."
          : "Os preços pesquisados não incluem desconto off-peak do provedor; a sugestão usa o valor do catálogo."
      }</p>
    </section>
    <section class="settings-section">
      <h3>Programação sugerida</h3>
      <p>Edite o JSON se quiser. Aprovar grava a programação no configurador cifrado e o servidor escolhe o LLM pela hora local.</p>
      <textarea id="schedule-json" class="schedule-json" spellcheck="false">${escapeHtml(JSON.stringify(initial, null, 2))}</textarea>
      <div class="field-row">
        <button class="btn ghost" type="button" id="schedule-suggest">Gerar nova sugestão</button>
        <button class="btn accent" type="button" id="schedule-save">Aprovar e salvar</button>
        <button class="btn ghost" type="button" id="schedule-clear">Desativar programação</button>
      </div>
      <div id="schedule-status" class="test-result"></div>
    </section>
  `;

  $("#schedule-suggest")?.addEventListener("click", async () => {
    const status = $("#schedule-status");
    status.textContent = "Comparando preços de referência...";
    status.className = "test-result";
    try {
      const result = await api("/api/llm-schedule/suggest", { method: "POST" });
      $("#schedule-json").value = JSON.stringify(result.suggestion, null, 2);
      status.textContent = "Sugestão atualizada. Revise e aprove.";
      status.className = "test-result ok";
    } catch (error) {
      status.textContent = `Falha: ${error.message}`;
      status.className = "test-result fail";
    }
  });

  $("#schedule-save")?.addEventListener("click", async () => {
    const status = $("#schedule-status");
    let parsed;
    try {
      parsed = JSON.parse($("#schedule-json").value);
    } catch {
      status.textContent = "O texto não é um JSON válido.";
      status.className = "test-result fail";
      return;
    }
    try {
      const result = await api("/api/llm-schedule", {
        method: "PUT",
        body: JSON.stringify({ schedule: parsed }),
      });
      state.llmSchedule = result;
      toast("Programação de LLMs aprovada e salva.");
      await refreshState();
      renderLlmScheduleCanvas();
    } catch (error) {
      status.textContent = `Falha: ${error.message}`;
      status.className = "test-result fail";
    }
  });

  $("#schedule-clear")?.addEventListener("click", async () => {
    if (!window.confirm("Desativar a programação por horário e usar o LLM ativo em qualquer hora?")) return;
    try {
      const result = await api("/api/llm-schedule", { method: "DELETE" });
      state.llmSchedule = result;
      toast("Programação desativada.");
      await refreshState();
      renderLlmScheduleCanvas();
    } catch (error) {
      toast(`Falha: ${error.message}`);
    }
  });
}

function workspaceStatusLabel(workspace) {
  if (workspace.status === "ready") return workspace.active ? "em uso" : "pronta";
  if (workspace.status === "cloning") return "clonando";
  return "erro";
}

function workspaceCard(workspace) {
  const status = workspaceStatusLabel(workspace);
  return `
    <section class="workspace-card" data-workspace="${workspace.id}">
      <header class="workspace-head">
        <div>
          <strong>${escapeHtml(workspace.name)}</strong>
          <span class="badge ${workspace.status === "ready" ? "ghost" : "accent"}">${escapeHtml(status)}</span>
        </div>
        <div class="field-row">
          <button class="btn ${workspace.active ? "ghost" : "accent"}" type="button" data-ws-active="${workspace.id}" ${workspace.active ? "disabled" : ""}>${workspace.active ? "Workspace ativo" : "Ativar workspace"}</button>
          <button class="btn ghost" type="button" data-ws-sync="${workspace.id}">Atualizar</button>
          <button class="btn danger" type="button" data-ws-remove="${workspace.id}">Remover</button>
        </div>
      </header>
      <p class="workspace-url"><a href="${escapeHtml(workspace.rootUrl)}" target="_blank" rel="noreferrer noopener">${escapeHtml(workspace.rootUrl)}</a> · ${escapeHtml(workspace.branch || "branch padrão")}</p>
      ${workspace.error ? `<p class="hint warn">${escapeHtml(workspace.error)}</p>` : ""}
      <div class="workspace-repos">
        ${
          workspace.repos.length
            ? workspace.repos
                .map(
                  (repo) => `
                    <div class="workspace-repo">
                      <div><strong>${escapeHtml(repo.name)}</strong><small>${escapeHtml(repo.path)}</small></div>
                      <a href="${escapeHtml(repo.url)}" target="_blank" rel="noreferrer noopener">abrir</a>
                      <button class="btn ghost" type="button" data-ws-repo-remove="${workspace.id}:${repo.id}">remover</button>
                    </div>
                  `,
                )
                .join("")
            : `<p class="hint">Nenhum submódulo. Adicione o primeiro abaixo.</p>`
        }
      </div>
      <form class="submodule-form" data-ws-submodule="${workspace.id}">
        <input data-ws-repo-url placeholder="https://github.com/org/lib.git" aria-label="URL do submódulo" />
        <input data-ws-repo-path placeholder="caminho (opcional)" aria-label="Caminho do submódulo" />
        <button class="btn ghost" type="submit">Adicionar submódulo</button>
      </form>
    </section>
  `;
}

function renderWorkspacesCanvas() {
  const workspaces = state.workspaces ?? [];
  canvasBody.innerHTML = `
    <p class="source-tag">repositório raiz + submódulos</p>
    <section class="settings-section">
      <h3>Novo workspace</h3>
      <p>Informe o link Git do projeto raiz. O Fred clona raso, registra os submódulos e usa o clone para o diff. Nada é enviado de volta ao GitHub.</p>
      <div class="field">
        <label for="ws-name">Nome (opcional)</label>
        <input id="ws-name" placeholder="ex.: Cockpit principal" autocomplete="off" />
      </div>
      <div class="field">
        <label for="ws-url">URL Git do projeto raiz</label>
        <input id="ws-url" placeholder="https://github.com/org/repo.git" autocomplete="off" spellcheck="false" />
      </div>
      <div class="field">
        <label for="ws-branch">Branch (opcional)</label>
        <input id="ws-branch" placeholder="main" autocomplete="off" spellcheck="false" />
      </div>
      <button class="btn accent" type="button" id="ws-create">Clonar e criar workspace</button>
      <div id="ws-status" class="test-result"></div>
    </section>
    <div class="workspace-list">
      ${
        workspaces.length
          ? workspaces.map(workspaceCard).join("")
          : `<div class="empty-state"><div class="empty-mark" aria-hidden="true"></div><h2>Nenhum workspace ainda</h2><p>Cole o link do repositório raiz acima. Depois, use o campo de cada workspace para adicionar submódulos.</p></div>`
      }
    </div>
  `;

  const refresh = async () => {
    await refreshState();
    renderWorkspacesCanvas();
  };

  $("#ws-create")?.addEventListener("click", async () => {
    const button = $("#ws-create");
    const status = $("#ws-status");
    const url = $("#ws-url")?.value.trim() ?? "";
    const name = $("#ws-name")?.value.trim() ?? "";
    const branch = $("#ws-branch")?.value.trim() ?? "";
    if (!url) {
      status.textContent = "Informe a URL Git do projeto raiz.";
      status.className = "test-result fail";
      return;
    }
    button.disabled = true;
    button.textContent = "Clonando...";
    status.textContent = "Clonando o repositório raiz. Isso pode levar alguns segundos.";
    status.className = "test-result";
    try {
      const result = await api("/api/workspaces", {
        method: "POST",
        body: JSON.stringify({ url, name, branch }),
      });
      state.workspaces = result.workspaces;
      state.activeWorkspace = result.workspaces.find((item) => item.active) ?? null;
      toast("Workspace criado.");
      await refresh();
    } catch (error) {
      status.textContent = `Falha: ${error.message}`;
      status.className = "test-result fail";
      button.disabled = false;
      button.textContent = "Clonar e criar workspace";
    }
  });

  $$("[data-ws-active]", canvasBody).forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        const result = await api(`/api/workspaces/${button.getAttribute("data-ws-active")}/active`, { method: "POST" });
        state.workspaces = result.workspaces;
        state.activeWorkspace = result.active;
        toast(`Workspace ativo: ${result.active?.name ?? result.workspace?.name ?? "selecionado"}.`);
        await refresh();
      } catch (error) {
        toast(`Falha: ${error.message}`);
      }
    });
  });

  $$("[data-ws-sync]", canvasBody).forEach((button) => {
    button.addEventListener("click", async () => {
      button.disabled = true;
      button.textContent = "Atualizando...";
      try {
        const result = await api(`/api/workspaces/${button.getAttribute("data-ws-sync")}/sync`, { method: "POST" });
        state.workspaces = result.workspaces;
        state.activeWorkspace = result.workspaces.find((item) => item.active) ?? null;
        toast("Workspace atualizado.");
        await refresh();
      } catch (error) {
        toast(`Falha ao atualizar: ${error.message}`);
        button.disabled = false;
        button.textContent = "Atualizar";
      }
    });
  });

  $$("[data-ws-remove]", canvasBody).forEach((button) => {
    button.addEventListener("click", async () => {
      if (!window.confirm("Remover este workspace e o clone local? O repositório remoto não é alterado.")) return;
      try {
        const result = await api(`/api/workspaces/${button.getAttribute("data-ws-remove")}`, { method: "DELETE" });
        state.workspaces = result.workspaces;
        state.activeWorkspace = result.active;
        toast("Workspace removido.");
        await refresh();
      } catch (error) {
        toast(`Falha ao remover: ${error.message}`);
      }
    });
  });

  $$("[data-ws-submodule]", canvasBody).forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const workspaceId = form.getAttribute("data-ws-submodule");
      const url = form.querySelector("[data-ws-repo-url]")?.value.trim() ?? "";
      const path = form.querySelector("[data-ws-repo-path]")?.value.trim() ?? "";
      const button = form.querySelector("button[type=submit]");
      if (!url) {
        toast("Informe a URL Git do submódulo.");
        return;
      }
      button.disabled = true;
      button.textContent = "Adicionando...";
      try {
        const result = await api(`/api/workspaces/${workspaceId}/repos`, {
          method: "POST",
          body: JSON.stringify({ url, path }),
        });
        state.workspaces = result.workspaces;
        toast("Submódulo adicionado.");
        await refresh();
      } catch (error) {
        toast(`Falha no submódulo: ${error.message}`);
        button.disabled = false;
        button.textContent = "Adicionar submódulo";
      }
    });
  });

  $$("[data-ws-repo-remove]", canvasBody).forEach((button) => {
    button.addEventListener("click", async () => {
      const [workspaceId, repoId] = button.getAttribute("data-ws-repo-remove").split(":");
      if (!window.confirm("Remover este submódulo do workspace local?")) return;
      try {
        const result = await api(`/api/workspaces/${workspaceId}/repos/${repoId}`, { method: "DELETE" });
        state.workspaces = result.workspaces;
        toast("Submódulo removido.");
        await refresh();
      } catch (error) {
        toast(`Falha ao remover: ${error.message}`);
      }
    });
  });
}

async function renderSettingsCanvas() {
  hideTokenTip();
  if (!["assistente", "json", "app", "session"].includes(state.configTab)) {
    state.configTab = "assistente";
  }
  if (!state.configMessages) {
    state.configMessages = [
      {
        role: "assistant",
        content:
          "Sou o assistente de configuração. Diga o que quer mudar, por exemplo: \"voz em cascata com DeepSeek\", \"voz ao vivo com Gemini\" ou \"pesquise custos por horário\".",
      },
    ];
  }
  if (!state.configView) {
    canvasBody.innerHTML = `<p class="source-tag">carregando configuração...</p>`;
    try {
      state.configView = await api("/api/config");
    } catch (error) {
      canvasBody.innerHTML = `<p class="source-tag">falha ao carregar: ${escapeHtml(error.message)}</p>`;
      return;
    }
  }
  if (!state.configJson) {
    try {
      state.configJson = await api("/api/config/json");
    } catch {
      state.configJson = { json: {} };
    }
  }
  if (state.canvas !== "settings") return;
  const view = state.configView;
  const active = state.data?.providers?.active ?? {};
  const activeLlm = view.catalog?.llm?.find((provider) => provider.id === active.llm);
  const tab = state.configTab;
  const tabs = `
    <div class="repo-tabs">
      <button class="repo-tab ${tab === "assistente" ? "active" : ""}" type="button" data-config-tab="assistente">Assistente</button>
      <button class="repo-tab ${tab === "json" ? "active" : ""}" type="button" data-config-tab="json">JSON</button>
      <button class="repo-tab ${tab === "app" ? "active" : ""}" type="button" data-config-tab="app">Aplicativo</button>
      <button class="repo-tab ${tab === "session" ? "active" : ""}" type="button" data-config-tab="session">Sessão</button>
    </div>
  `;
  const bindTabs = () => {
    $$("[data-config-tab]", canvasBody).forEach((button) =>
      button.addEventListener("click", () => {
        state.configTab = button.getAttribute("data-config-tab");
        renderSettingsCanvas();
      }),
    );
  };

  if (tab === "app") {
    const instructions = installInstructions();
    canvasBody.innerHTML = `
      ${tabs}
      <div class="install-card">
        <h3>${isStandalone() ? "Fred já está instalado" : "Instalar o Fred"}</h3>
        <p>Janela própria, ícone na tela inicial e shell offline. A instalação fica apenas aqui.</p>
        <button class="btn accent" type="button" id="settings-install">${isStandalone() ? "Já instalado" : "Instalar aplicativo"}</button>
      </div>
      <section class="settings-section">
        <h3>${instructions.title}</h3>
        <ol class="install-steps">${instructions.steps.map((step) => `<li>${step}</li>`).join("")}</ol>
      </section>
      <section class="settings-section">
        <h3>Notificações de tarefas</h3>
        <p>Quando uma tarefa for concluída ou bloqueada, o Fred mostra uma notificação do sistema. No celular, ela aparece na central do PWA instalado enquanto o Fred estiver aberto em segundo plano.</p>
        <div class="kv"><span>Permissão</span><span>${"Notification" in window ? ({ granted: "concedida", denied: "negada", default: "não pedida" }[Notification.permission] ?? Notification.permission) : "sem suporte"}</span></div>
        <button class="btn ghost" type="button" id="notify-toggle">${notificationsEnabled() ? "Desativar notificações" : "Ativar notificações"}</button>
      </section>
    `;
    bindTabs();
    $("#settings-install")?.addEventListener("click", installApp);
    $("#notify-toggle")?.addEventListener("click", toggleNotifications);
    return;
  }

  if (tab === "session") {
    canvasBody.innerHTML = `
      ${tabs}
      <section class="settings-section">
        <h3>Sessão</h3>
        <div class="kv"><span>Origem</span><span>${escapeHtml(state.data?.config?.origin ?? location.origin)}</span></div>
        <div class="kv"><span>Ambiente</span><span>${escapeHtml(state.data?.config?.env ?? "")}</span></div>
        <div class="kv"><span>Versão</span><span>${escapeHtml(state.data?.config?.version ?? "")}</span></div>
        <div class="kv"><span>Acesso</span><span>${escapeHtml(state.data?.config?.accessMode ?? "GitHub OAuth")}</span></div>
        <button class="btn danger" type="button" id="logout">Encerrar sessão</button>
      </section>
    `;
    bindTabs();
    $("#logout")?.addEventListener("click", logout);
    return;
  }

  if (tab === "json") {
    const text = JSON.stringify(state.configJson.json ?? {}, null, 2);
    canvasBody.innerHTML = `
      ${tabs}
      <section class="settings-section">
        <h3>JSON dinâmico</h3>
        <p>Este é o estado efetivo dos campos usados. Chaves aparecem como <strong>***</strong>; para trocar, substitua o valor. Use <strong>__clear__</strong> para remover uma chave.</p>
        <textarea id="config-json" class="proto-prompt" rows="24" spellcheck="false">${escapeHtml(text)}</textarea>
        <div class="field-row" style="margin-top:10px">
          <button class="btn accent" type="button" id="config-json-save">Salvar JSON e aplicar</button>
          <button class="btn ghost" type="button" id="config-json-reload">Recarregar</button>
        </div>
        <div id="config-json-result" class="test-result"></div>
      </section>
    `;
    bindTabs();
    $("#config-json-save")?.addEventListener("click", async () => {
      const output = $("#config-json-result");
      try {
        const parsed = JSON.parse($("#config-json").value);
        output.textContent = "Salvando...";
        const response = await api("/api/config/json", {
          method: "PUT",
          body: JSON.stringify({ json: parsed }),
        });
        state.configJson = response;
        state.configView = null;
        state.configMessages.push({
          role: "assistant",
          content: `JSON aplicado. ${response.changed?.length ?? 0} campo(s) alterado(s).`,
        });
        await refreshState();
        toast("Configuração JSON aplicada.");
        renderSettingsCanvas();
      } catch (error) {
        output.textContent = error.message;
        output.className = "test-result fail";
      }
    });
    $("#config-json-reload")?.addEventListener("click", async () => {
      state.configJson = await api("/api/config/json");
      renderSettingsCanvas();
    });
    return;
  }

  const keyStatus = [
    ["DeepSeek", "DEEPSEEK_API_KEY"],
    ["OpenAI", "OPENAI_API_KEY"],
    ["Gemini", "GEMINI_API_KEY"],
    ["Grok", "XAI_API_KEY"],
  ]
    .map(([label, key]) => `<span class="stage-pill">${escapeHtml(label)}: ${view.configured[key] ? "ok" : "sem chave"}</span>`)
    .join(" ");
  const providerKey = { deepseek: "DEEPSEEK_API_KEY", openai: "OPENAI_API_KEY", gemini: "GEMINI_API_KEY", grok: "XAI_API_KEY" };
  const configWarnings = [];
  if (view.values.FRED_STT_PROVIDER && view.values.FRED_STT_PROVIDER !== "browser" && !view.configured[providerKey[view.values.FRED_STT_PROVIDER]]) {
    configWarnings.push(`Ouvir com ${view.values.FRED_STT_PROVIDER} exige chave; sem ela a voz pode falhar.`);
  }
  if (view.values.FRED_TTS_PROVIDER && view.values.FRED_TTS_PROVIDER !== "browser" && !view.configured[providerKey[view.values.FRED_TTS_PROVIDER]]) {
    configWarnings.push(`Falar com ${view.values.FRED_TTS_PROVIDER} exige chave; sem ela a voz pode falhar.`);
  }
  if (active?.llm && !view.configured[providerKey[active.llm]]) {
    configWarnings.push(`O LLM ativo ${active.llm} está sem chave; o Fred usa o fallback local.`);
  }
  const messages = (state.configMessages ?? [])
    .map(
      (message) => `
        <article class="assistant-message ${message.role}">
          <div class="message-avatar">${message.role === "assistant" ? "CF" : "PO"}</div>
          <div><p>${escapeHtml(message.content)}</p></div>
        </article>
      `,
    )
    .join("");
  const needs = (state.configNeeds ?? [])
    .map(
      (guide) => `
        <div class="assistant-need">
          <strong>${escapeHtml(guide.label)}</strong>
          <p>${escapeHtml(guide.steps)}</p>
          <a href="${escapeHtml(guide.url)}" target="_blank" rel="noreferrer noopener">Abrir página da chave</a>
        </div>
      `,
    )
    .join("");
  const prices = state.configPrices
    ? `<section class="settings-section"><h3>Preços consultados</h3><p>${escapeHtml(state.configPriceNote || "")}</p><pre class="review-diff">${escapeHtml(JSON.stringify(state.configPrices, null, 2))}</pre></section>`
    : "";
  canvasBody.innerHTML = `
    ${tabs}
    <section class="settings-section config-summary">
      <h3>Configuração ativa</h3>
      <p>${escapeHtml(view.values.FRED_VOICE_MODE === "live" ? "Voz ao vivo" : "Voz em cascata")} · ouvir: ${escapeHtml(view.values.FRED_STT_PROVIDER ?? "browser")} · falar: ${escapeHtml(view.values.FRED_TTS_PROVIDER ?? "browser")}</p>
      <p>LLM: ${escapeHtml(activeLlm?.label ?? active.llm ?? "não definido")} ${activeLlm ? `· ${escapeHtml(activeLlm.detail ?? "")}` : ""}</p>
      <div class="assistant-keys">${keyStatus}</div>
      ${configWarnings.map((warning) => `<p class="hint warn">${escapeHtml(warning)}</p>`).join("")}
      <p class="hint">Laya e OpenHands são serviços internos gerenciados pelo Fred; você não precisa acessar o endereço do cluster.</p>
      <div class="field-row"><span class="stage-pill">Laya: ${view.values.LAYA_URL ? "interno conectado" : "sem serviço"}</span><button class="btn ghost" type="button" id="assistant-laya-test">Testar Laya pelo Fred</button></div>
    </section>
    <section class="settings-section">
      <h3>Assistente</h3>
      <div class="assistant-chat" id="assistant-chat">${messages}</div>
      <div id="assistant-needs">${needs}</div>
      <div class="task-create">
        <input id="assistant-input" placeholder="Diga o que quer mudar..." aria-label="Mensagem para o assistente" />
        <button class="btn accent" type="button" id="assistant-send">Enviar</button>
      </div>
      <div class="quick-prompts">
        <button class="btn ghost" type="button" data-assistant-prompt="Explique a configuração atual e o que falta.">Explicar configuração</button>
        <button class="btn ghost" type="button" data-assistant-prompt="Mude para voz em cascata com DeepSeek.">Cascata + DeepSeek</button>
        <button class="btn ghost" type="button" data-assistant-prompt="Mude para voz ao vivo com Gemini.">Ao vivo + Gemini</button>
        <button class="btn ghost" type="button" data-assistant-prompt="Pesquise custos por horário e me ajude a escolher.">Pesquisar custos</button>
      </div>
      <div id="assistant-status" class="test-result"></div>
    </section>
    ${prices}
  `;
  bindTabs();

  const scrollChat = () => {
    const chat = $("#assistant-chat");
    if (chat) chat.scrollTop = chat.scrollHeight;
  };
  scrollChat();

  const sendAssistant = async (message) => {
    if (!message.trim()) return;
    state.configMessages.push({ role: "user", content: message.trim() });
    state.configNeeds = [];
    state.configPrices = null;
    state.configPriceNote = "";
    renderSettingsCanvas();
    $("#assistant-status").textContent = "Pensando...";
    try {
      const result = await api("/api/config-assistant", {
        method: "POST",
        body: JSON.stringify({ message }),
      });
      state.configMessages.push({ role: "assistant", content: result.reply });
      state.configNeeds = result.needs ?? [];
      state.configPrices = result.prices ?? null;
      state.configPriceNote = result.priceNote ?? "";
      if (result.dynamic) state.configJson = result.dynamic;
      if (result.applied?.length) {
        state.configView = null;
        await refreshState();
      }
      renderSettingsCanvas();
    } catch (error) {
      state.configMessages.push({ role: "assistant", content: `Não consegui responder: ${error.message}` });
      renderSettingsCanvas();
    }
  };

  $("#assistant-send")?.addEventListener("click", () => {
    const input = $("#assistant-input");
    sendAssistant(input?.value ?? "");
  });
  $("#assistant-input")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendAssistant(event.target.value);
    }
  });
  $$("[data-assistant-prompt]", canvasBody).forEach((button) =>
    button.addEventListener("click", () => sendAssistant(button.getAttribute("data-assistant-prompt"))),
  );
  $("#assistant-laya-test")?.addEventListener("click", async () => {
    const status = $("#assistant-status");
    status.textContent = "Testando Laya pelo servidor do Fred...";
    try {
      const result = await api("/api/laya/proxy", {
        method: "POST",
        body: JSON.stringify({ path: "/health" }),
      });
      status.textContent = `Laya interno respondeu via proxy do Fred: ${JSON.stringify(result)}`;
      status.className = "test-result ok";
    } catch (error) {
      status.textContent = `Laya indisponível: ${error.message}`;
      status.className = "test-result fail";
    }
  });
}

function detectPlatform() {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  return "desktop";
}

function installInstructions() {
  const platform = detectPlatform();
  if (platform === "ios") {
    return {
      title: "No iPhone ou iPad",
      steps: [
        "Abra o Fred no <strong>Safari</strong>.",
        "Toque em <strong>Compartilhar</strong> (ícone de quadrado com seta).",
        "Escolha <strong>Adicionar à Tela de Início</strong>.",
        "Confirme em <strong>Adicionar</strong>.",
      ],
    };
  }
  if (platform === "android") {
    return {
      title: "No Android",
      steps: [
        "Abra o Fred no <strong>Chrome</strong>.",
        "Toque no menu de três pontos.",
        "Escolha <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.",
      ],
    };
  }
  return {
    title: "No computador",
    steps: [
      "Use <strong>Chrome</strong> ou <strong>Edge</strong>.",
      "Clique no ícone de instalação na barra de endereço ou use o botão Instalar.",
      "Confirme em <strong>Instalar</strong>.",
    ],
  };
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    window.navigator.standalone === true
  );
}

function renderInstallCanvas() {
  const instructions = installInstructions();
  const standalone = isStandalone();
  const canPrompt = Boolean(state.installPrompt);
  canvasBody.innerHTML = `
    <div class="install-card">
      <h3>${standalone ? "Fred já está instalado" : "Leve o Fred com você"}</h3>
      <p>${
        standalone
          ? "Você está no aplicativo instalado. O shell abre offline e a sessão continua enquanto houver rede para os comandos."
          : "O aplicativo tem janela própria, ícone na tela inicial e abertura offline do shell. A conversa com voz continua funcionando quando o navegador tiver rede."
      }</p>
      ${
        canPrompt
          ? `<button class="btn accent" type="button" id="install-now">Instalar agora</button>`
          : `<button class="btn" type="button" id="install-now" disabled>Instalação automática indisponível</button>
             <p class="chart-note">Use as instruções do seu navegador abaixo.</p>`
      }
    </div>
    <div class="settings-section">
      <h3>${instructions.title}</h3>
      <ol class="install-steps">
        ${instructions.steps.map((step) => `<li>${step}</li>`).join("")}
      </ol>
    </div>
    <div class="settings-section">
      <h3>Por que instalar</h3>
      <div class="kv"><span>Janela própria</span><span>standalone</span></div>
      <div class="kv"><span>Shell offline</span><span>service worker</span></div>
      <div class="kv"><span>Atalhos</span><span>diff, kanban, ajustes</span></div>
      <div class="kv"><span>Versão</span><span>${escapeHtml(state.data?.config?.version ?? "")}</span></div>
    </div>
  `;
  $("#install-now")?.addEventListener("click", installApp);
}

async function installApp() {
  if (state.installPrompt) {
    state.installPrompt.prompt();
    try {
      const choice = await state.installPrompt.userChoice;
      if (choice.outcome === "accepted") toast("Instalação iniciada.");
      else toast("Instalação cancelada. Você pode tentar de novo em Ajustes.");
    } catch {
      toast("Não foi possível abrir a instalação.");
    }
    state.installPrompt = null;
    if (state.canvas === "install") renderInstallCanvas();
    return;
  }
  openCanvas("install");
}

async function logout() {
  try {
    await api("/api/session", { method: "DELETE" });
  } catch {
    // segue para o login de qualquer forma
  }
  window.location.assign("/login");
}

async function renderDeployCanvas() {
  let versions = state.data?.versions ?? [];
  try {
    const payload = await api("/api/versions");
    versions = payload.versions;
    if (state.data) state.data.versions = versions;
  } catch {
    // usa cache
  }
  const tags = versions.map((version) => version.tag).filter(Boolean);
  canvasBody.innerHTML = `
    <section class="settings-section">
      <h3>Solicitar promoção</h3>
      <p>Alfa sobe sozinho a cada merge. Beta e produção exigem aprovação explícita do PO e usam o artefato imutável da tag.</p>
      ${
        tags.length
          ? `<div class="field">
              <label for="promote-tag">Tag semântica</label>
              <select id="promote-tag">${tags.map((tag) => `<option>${escapeHtml(tag)}</option>`).join("")}</select>
            </div>
            <div class="field">
              <label for="promote-env">Ambiente</label>
              <select id="promote-env">
                <option value="beta">beta</option>
                <option value="producao">produção</option>
              </select>
            </div>
            <button class="btn accent" type="button" id="promote-submit">Registrar promoção</button>`
          : `<div class="empty-state"><h2>Nenhuma versão registrada</h2><p>As tags vêm do pipeline real. Nenhuma versão de exemplo é exibida.</p></div>`
      }
      <p class="chart-note">Registrar não é deployar. O rollout continua manual e fora deste app até a sua confirmação no pipeline.</p>
    </section>
    <section class="settings-section">
      <h3>Versões</h3>
      ${versions
        .map(
          (version) => `
            <div class="kv"><span>${escapeHtml(version.tag)}</span><span>${escapeHtml(version.env)} · ${escapeHtml(version.status)}</span></div>
          `,
        )
        .join("") || `<p class="chart-note">Nenhuma versão registrada.</p>`}
    </section>
  `;
  $("#promote-submit")?.addEventListener("click", async () => {
    const tag = $("#promote-tag")?.value;
    const env = $("#promote-env")?.value;
    if (!tag) return toast("Nenhuma tag disponível para promover.");
    try {
      const result = await api("/api/deploy/promote", {
        method: "POST",
        body: JSON.stringify({ tag, env }),
      });
      toast(result.message ?? "Promoção registrada. Aguardando aprovação do PO.");
      await refreshState();
      renderDeployCanvas();
    } catch (error) {
      toast(`Falha ao registrar promoção: ${error.message}`);
    }
  });
}

function renderHelpCanvas() {
  canvasBody.innerHTML = `
    <section class="settings-section">
      <h3>Comandos de voz e texto</h3>
      <p>Toque em um comando para executar. A mesma frase funciona no microfone ou no campo de texto.</p>
      <ol class="queue">
        ${COMMANDS.map(
          ([kind, command]) => `
            <li>
              <span class="pos">${escapeHtml(kind.slice(0, 2).toUpperCase())}</span>
              <div class="q-title"><strong>${escapeHtml(command)}</strong></div>
              <button class="btn ghost" type="button" data-run="${escapeHtml(command)}">Executar</button>
            </li>
          `,
        ).join("")}
      </ol>
    </section>
    <section class="settings-section">
      <h3>Como o modo voz funciona</h3>
      <p>O microfone do dispositivo transcreve em pt-BR, o Fred interpreta o comando e responde em voz. O palco visual abre sem sair do modo voz; o orbe encolhe para o canto e volta ao fechar. Provedores de voz em tempo real podem ser ligados em Ajustes quando a chave existir.</p>
    </section>
  `;
  $$("[data-run]", canvasBody).forEach((button) => {
    button.addEventListener("click", () => {
      handleCommand(button.getAttribute("data-run"));
      if (state.mode === "voice") closeCanvas();
    });
  });
}

function renderOpenHandsCanvas() {
  const url = currentOpenHandsUrl();
  if (!url) {
    canvasBody.innerHTML = `
      <div class="empty-state">
        <h2>OpenHands não configurado</h2>
        <p>Defina FRED_OPENHANDS_URL no Secret fred-env para embutir a interface oficial. O modo texto nativo continua disponível com o mesmo estado e os mesmos comandos.</p>
        <a class="btn ghost" href="https://github.com/OpenHands/OpenHands" target="_blank" rel="noreferrer noopener">Ver OpenHands</a>
      </div>
    `;
    return;
  }
  canvasBody.innerHTML = `<iframe class="proto-frame" src="${escapeHtml(url)}" title="OpenHands"></iframe>`;
}

function renderWriteCanvas() {
  canvasBody.innerHTML = `
    <section class="settings-section">
      <h3>Escreva o comando</h3>
      <p>Útil quando o microfone não está disponível ou quando você quer revisar o texto antes de enviar.</p>
      <div class="field">
        <label for="write-input">Comando</label>
        <textarea id="write-input" rows="4" style="width:100%;border-radius:10px;border:1px solid var(--line-strong);background:rgba(255,255,255,.04);padding:10px;resize:vertical"></textarea>
      </div>
      <button class="btn accent" type="button" id="write-send">Enviar para o Fred</button>
    </section>
  `;
  $("#write-send")?.addEventListener("click", () => {
    const value = $("#write-input")?.value ?? "";
    if (!value.trim()) return toast("Escreva um comando primeiro.");
    closeCanvas();
    handleCommand(value);
  });
  $("#write-input")?.focus();
}

/* ------------------------------- modo texto ------------------------------ */

function updateVoiceWorkspace() {
  const label = $("#voice-workspace");
  if (!label) return;
  label.textContent = state.activeWorkspace
    ? `workspace ativo: ${state.activeWorkspace.name}`
    : "nenhum workspace ativo";
}

function setMode(mode, persist = true) {
  state.mode = mode === "text" ? "text" : "voice";
  document.body.dataset.mode = state.mode;
  const modeButton = $("#mode-button");
  const modeLabel = state.mode === "voice" ? "Alternar para modo texto" : "Alternar para modo voz";
  modeButton.setAttribute("aria-label", modeLabel);
  modeButton.title = modeLabel;
  $("#stage-voice").classList.toggle("hidden", state.mode === "text");
  $("#stage-text").classList.toggle("hidden", state.mode === "voice");
  if (persist) safeStorageSet("fred.mode", state.mode);
  updateVoiceWorkspace();
  if (state.mode === "text") {
    void (state.currentConversationId ? reloadCurrentConversation() : loadConversations());
    checkOpenHands();
    setTimeout(() => $("#prompt")?.focus(), 60);
  } else {
    setVoiceState(state.listening ? "listening" : "idle");
  }
}

/* ------------------------------ instalação ------------------------------- */

function setupInstallDetection() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.installPrompt = event;
    state.installable = true;
  });
  window.addEventListener("appinstalled", () => {
    state.installPrompt = null;
    state.installable = false;
    toast("Fred instalado.");
  });
  if (isStandalone()) {
    state.installable = false;
  }
}

/* ------------------------------ service worker --------------------------- */

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    state.sw = registration;
    registration.addEventListener("updatefound", () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          toast("Nova versão do Fred pronta.", {
            label: "Recarregar",
            onClick: () => {
              state.refreshing = true;
              installing.postMessage({ type: "SKIP_WAITING" });
              window.location.reload();
            },
          });
        }
      });
    });
  } catch {
    // sem service worker a aplicação continua funcionando online
  }
}

/* --------------------------------- eventos ------------------------------- */

function setupCommentListeners() {
  const messages = $("#messages");
  messages?.addEventListener("mouseup", () => window.setTimeout(selectionCommentHandler, 0));
  messages?.addEventListener("touchend", () => window.setTimeout(selectionCommentHandler, 0));
  messages?.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("mark.comment-highlight") : null;
    if (!target) return;
    const id = target.getAttribute("data-comment-id");
    const annotation = state.annotations.find((item) => item.id === id);
    if (!annotation) return;
    const rect = target.getBoundingClientRect();
    openCommentComposer(
      {
        messageId: annotation.messageId,
        start: annotation.start,
        end: annotation.end,
        selectedText: annotation.selectedText,
        rect,
      },
      annotation,
    );
  });
  $("#comment-trigger")?.addEventListener("mousedown", (event) => event.preventDefault());
  $("#comment-trigger")?.addEventListener("click", () => {
    if (!state.commentSelection) return;
    openCommentComposer(state.commentSelection);
  });
  $("#comment-close")?.addEventListener("click", () => closeCommentPopover(true));
  $("#comment-textarea")?.addEventListener("input", () => {
    resizeCommentTextarea();
    clearTimeout(state.commentTimer);
    state.commentTimer = window.setTimeout(() => commitCommentDraft(), 350);
  });
  $("#comment-textarea")?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeCommentPopover(true);
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      closeCommentPopover(true);
    }
  });
  document.addEventListener("mousedown", (event) => {
    const menu = $("#feature-menu");
    if (menu && !menu.classList.contains("hidden") && !menu.contains(event.target) && !event.target.closest?.("[data-feature-menu]")) {
      closeFeatureMenu();
    }
    const popover = $("#comment-popover");
    if (!popover || popover.classList.contains("hidden")) return;
    if (popover.contains(event.target) || event.target.closest?.("#comment-trigger, mark.comment-highlight")) return;
    closeCommentPopover(true);
  });
  window.addEventListener("scroll", hideCommentTrigger, true);
}

function setupEventListeners() {
  setupCommentListeners();
  $("#mode-button").addEventListener("click", () => setMode(state.mode === "voice" ? "text" : "voice"));
  $("#open-settings").addEventListener("click", () => openCanvas("settings"));
  $("#attach-voice").addEventListener("click", () => openCanvas("attachments"));
  $("#attach-button").addEventListener("click", () => openCanvas("attachments"));
  $("#prompt")?.addEventListener("paste", async (event) => {
    const data = event.clipboardData;
    if (!data) return;
    const files = [
      ...Array.from(data.files ?? []),
      ...Array.from(data.items ?? [])
        .filter((item) => item.kind === "file")
        .map((item) => item.getAsFile())
        .filter((file) => file !== null),
    ];
    const unique = [...new Map(files.map((file) => [`${file.name}:${file.size}:${file.type}`, file])).values()];
    if (unique.length === 0) return;
    event.preventDefault();
    await uploadAttachments(unique, { select: true, phase: "brainstorm" });
  });
  $("#openhands-create")?.addEventListener("click", async () => {
    const input = $("#openhands-task");
    const prompt = input?.value.trim() ?? "";
    if (!prompt) {
      toast("Descreva a tarefa para o OpenHands.");
      return;
    }
    const button = $("#openhands-create");
    button.disabled = true;
    button.textContent = "Enviando...";
    try {
      const result = await api("/api/openhands/conversation", {
        method: "POST",
        body: JSON.stringify({ prompt }),
      });
      window.open(result.conversation.url, "_blank", "noopener,noreferrer");
      input.value = "";
      toast("Tarefa criada no OpenHands.");
    } catch (error) {
      toast(`Falha no OpenHands: ${error.message}`);
    } finally {
      button.disabled = false;
      button.textContent = "Enviar ao OpenHands";
    }
  });

  $("#openhands-reload")?.addEventListener("click", () => {
    const frame = $("#openhands-frame");
    const url = frame?.getAttribute("src");
    if (frame && url) {
      frame.setAttribute("src", "about:blank");
      setTimeout(() => frame.setAttribute("src", url), 50);
    }
  });
  $("#stop-button").addEventListener("click", () => interrupt());
  $("#canvas-close").addEventListener("click", closeCanvas);
  scrim.addEventListener("click", closeCanvas);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!$("#feature-menu")?.classList.contains("hidden")) {
        closeFeatureMenu();
      } else if (!$("#comment-popover")?.classList.contains("hidden")) {
        closeCommentPopover(true);
      } else if (document.getElementById("token-tip")?.classList.contains("open")) {
        hideTokenTip();
      } else if (state.listening) {
        interrupt("Fala cancelada.");
      } else {
        closeCanvas();
      }
    }
  });

  document.addEventListener("click", (event) => {
    const tip = document.getElementById("token-tip");
    if (!tip?.classList.contains("open")) return;
    if (tip.contains(event.target) || event.target.closest?.("[data-token-help]")) return;
    hideTokenTip();
  });

  const micButton = $("#mic-button");
  micButton.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    try {
      micButton.setPointerCapture?.(event.pointerId);
    } catch {
      // captura opcional
    }
    beginTalk();
  });
  micButton.addEventListener("pointerup", () => endTalk());
  micButton.addEventListener("pointercancel", () => interrupt("Fala cancelada."));
  micButton.addEventListener("pointerleave", (event) => {
    if (event.buttons) endTalk();
  });
  micButton.addEventListener("contextmenu", (event) => event.preventDefault());
  micButton.addEventListener("keydown", (event) => {
    if ((event.key === " " || event.key === "Enter") && !event.repeat) {
      event.preventDefault();
      beginTalk();
    }
  });
  micButton.addEventListener("keyup", (event) => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      endTalk();
    }
  });

  $("#speak-toggle").addEventListener("click", () => {
    state.speak = !state.speak;
    $("#speak-toggle").setAttribute("aria-pressed", String(state.speak));
    if (!state.speak && "speechSynthesis" in window) window.speechSynthesis.cancel();
    toast(state.speak ? "Narração ativada." : "Narração silenciada.");
  });

  $("#open-kanban").addEventListener("click", () => openCanvas("kanban", { level: "features" }));
  $("#open-workspaces").addEventListener("click", () => openCanvas("workspaces"));
  $("#open-pending").addEventListener("click", () => openPendingCanvas());
  $("#new-conversation")?.addEventListener("click", newConversation);
  $("#conversation-info")?.addEventListener("click", async (event) => {
    event.stopPropagation();
    await toggleConversationPopover();
  });
  $("#conversation-popover")?.addEventListener("click", (event) => event.stopPropagation());
  document.addEventListener("click", (event) => {
    if (!state.conversationPopoverOpen) return;
    const target = event.target;
    if (target instanceof Element && target.closest("#conversation-popover, #conversation-info")) return;
    toggleConversationPopover(false);
  });
  $("#refresh-state").addEventListener("click", async () => {
    await refreshState();
    toast("Estado atualizado.");
  });

  $("#composer").addEventListener("submit", (event) => {
    event.preventDefault();
    const value = $("#prompt").value;
    if (!value.trim() && state.selectedAttachments.size === 0) return;
    $("#prompt").value = "";
    $("#prompt").style.height = "auto";
    clearComposerDraft();
    handleCommand(value);
  });

  $("#prompt").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      $("#composer").requestSubmit();
    }
  });

  $("#prompt").addEventListener("input", (event) => {
    const target = event.target;
    target.style.height = "auto";
    target.style.height = `${Math.min(target.scrollHeight, 160)}px`;
    saveComposerDraft();
  });

  $$(".tab").forEach((tab) => {
    tab.addEventListener("click", async () => {
      const pane = tab.getAttribute("data-pane");
      $$(".tab").forEach((item) => item.classList.toggle("active", item === tab));
      $("#pane-chat").classList.toggle("hidden", pane !== "chat");
      $("#pane-openhands").classList.toggle("hidden", pane !== "openhands");
      if (pane === "openhands") {
        await ensureOpenHandsConversation();
        checkOpenHands();
        renderOpenHands();
      }
    });
  });

  window.addEventListener("beforeunload", saveComposerDraft);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveComposerDraft();
  });
  window.addEventListener("online", () => toast("Conexão restaurada."));
  window.addEventListener("offline", () => toast("Sem rede. O shell continua aberto; os comandos voltam quando a conexão retornar."));

  window.addEventListener("resize", () => {
    const current = orbCanvas.getBoundingClientRect();
    if (Math.abs(current.width - orbState.width) > 2) setupOrb();
  });
}

/* --------------------------------- boot ---------------------------------- */

function restoreMessages() {
  const raw = safeStorageGet("fred.messages");
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      state.messages = parsed
        .slice(-40)
        .filter((message) => message && typeof message.content === "string")
        .map((message, index) => ({
          ...message,
          id: String(message.id ?? `local-${message.at ?? index}-${index}`),
        }));
      renderMessages();
    }
  } catch {
    // mensagem local inválida é descartada
  }
}

async function loadRoles() {
  try {
    const payload = await api("/api/roles");
    state.roles = payload.roles ?? [];
    state.rolesById = Object.fromEntries(state.roles.map((role) => [role.id, role]));
  } catch {
    state.roles = [];
    state.rolesById = {};
  }
}

const ROLE_RULES = [
  [/\b(product manager|gerente de produto|product owner|\bpm\b)/, "pm"],
  [/\b(dba|banco de dados|database|sql|migra[cç][aã]o|schema|modelagem de dados)\b/, "dba"],
  [/\b(ux|experi[eê]ncia do usu[aá]rio|jornada|usabilidade|pesquisa com usu[aá]rio)\b/, "ux"],
  [/\b(ui|interface visual|tela|tipografia|design system|sistema de design)\b/, "ui"],
  [/\b(product design|design de produto|\bpd\b)\b/, "pd"],
  [/\b(secops|seguran[cç]a|security|owasp|vulnerabilidade|amea[cç]a|credencial)\b/, "secops"],
  [/\b(sre|confiabilidade|disponibilidade|monitora[cç][aã]o|kubernetes|infraestrutura|deploy|produ[cç][aã]o)\b/, "sre"],
  [/\b(data engineer|engenharia de dados|pipeline|etl|airflow|spark|big data)\b/, "de"],
  [/\b(data scientist|ci[eê]ncia de dados|machine learning|modelo preditivo|estat[ií]stica|\bds\b)\b/, "ds"],
  [/\b(data analyst|analista de dados|m[eé]trica|dashboard|relat[oó]rio|analytics|\bda\b)\b/, "da"],
];

function detectRoleForText(text, fallback = "pm") {
  const lower = String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  for (const [pattern, id] of ROLE_RULES) if (pattern.test(lower)) return id;
  return fallback;
}

function currentConversationRole() {
  return state.conversations.find((conversation) => conversation.id === state.currentConversationId)?.agentRole || "pm";
}

function conversationToMessages(list) {
  return (list ?? []).slice(-40).map((message, index) => ({
    id: String(message.id ?? `server-${message.createdAt ?? index}-${index}`),
    role: message.role === "user" ? "user" : "assistant",
    agentRole: message.agentRole || (message.role === "user" ? "" : "pm"),
    content: message.content,
    meta:
      message.role === "decision"
        ? "consolidado"
        : message.mode === "voice"
          ? "voz"
          : message.intent || "texto",
    at: Date.parse(message.createdAt) || Date.now(),
  }));
}

async function loadBrainstormFeatures() {
  if (!state.currentConversationId) {
    state.brainstormFeatures = [];
    renderBrainstormTree();
    return;
  }
  try {
    const payload = await api(`/api/conversations/${state.currentConversationId}/features`);
    state.brainstormFeatures = payload.features ?? [];
  } catch {
    state.brainstormFeatures = [];
  }
  renderBrainstormTree();
}

function renderBrainstormTree() {
  const tree = $("#brainstorm-tree");
  const head = $("#brainstorm-tree-head");
  if (!tree || !head) return;
  const features = state.brainstormFeatures ?? [];
  const show = Boolean(state.currentConversationId && features.length);
  head.classList.toggle("hidden", !show);
  tree.classList.toggle("hidden", !show);
  if (!show) {
    tree.innerHTML = "";
    return;
  }
  const current = state.conversations.find((conversation) => conversation.id === state.currentConversationId);
  const groups = [
    ["open", "Abertas"],
    ["deferred", "Depois"],
    ["closed", "Fechadas"],
  ];
  tree.innerHTML = groups
    .map(([key, label]) => {
      const items = features.filter((feature) => (feature.brainstormState ?? "open") === key);
      if (!items.length) return "";
      return `<li class="brainstorm-group"><span class="brainstorm-group-label">${label}</span>
        <ul>${items
          .map(
            (feature) => `<li class="brainstorm-feature ${feature.id === current?.featureId ? "active" : ""}">
              <button type="button" class="brainstorm-open" data-open-feature="${feature.id}">
                <span class="tree-branch" aria-hidden="true">├─</span>
                <span><strong>${escapeHtml(feature.title)}</strong><small>${escapeHtml(feature.key || "draft")} · ${escapeHtml(feature.phase)}${feature.specPrUrl ? " · PR" : ""}</small></span>
              </button>
              <button type="button" class="brainstorm-menu-trigger" data-feature-menu="${feature.id}" aria-label="Ações da feature">⋯</button>
            </li>`,
          )
          .join("")}</ul></li>`;
    })
    .join("");
  $$("[data-open-feature]", tree).forEach((button) => {
    button.addEventListener("click", () => void openFeatureConversation(Number(button.getAttribute("data-open-feature"))));
  });
  $$("[data-feature-menu]", tree).forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const feature = features.find((item) => item.id === Number(button.getAttribute("data-feature-menu")));
      if (feature) openFeatureMenu(feature, button.getBoundingClientRect());
    });
  });
}

function closeFeatureMenu() {
  state.featureMenuId = null;
  $("#feature-menu")?.classList.add("hidden");
}

function openFeatureMenu(feature, rect) {
  const menu = $("#feature-menu");
  if (!menu) return;
  state.featureMenuId = feature.id;
  const stateName = feature.brainstormState ?? "open";
  menu.innerHTML = `
    <button type="button" data-feature-action="talk">Conversar sobre a feature</button>
    ${feature.specPrUrl
      ? '<button type="button" data-feature-action="review">Revisar PR da feature</button>'
      : '<button type="button" data-feature-action="spec">Confirmar e abrir PR</button>'}
    ${stateName === "open" ? '<button type="button" data-feature-action="defer">Deixar para depois</button><button type="button" data-feature-action="close">Fechar feature</button>' : '<button type="button" data-feature-action="open">Reabrir feature</button>'}
    <button type="button" data-feature-action="delete" class="danger">Excluir feature</button>
  `;
  const width = 220;
  const left = Math.min(Math.max(10, rect.left - width + 28), window.innerWidth - width - 10);
  const top = Math.min(rect.bottom + 6, window.innerHeight - 190);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.classList.remove("hidden");
  $$("[data-feature-action]", menu).forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.getAttribute("data-feature-action");
      closeFeatureMenu();
      if (action === "talk") {
        await openFeatureConversation(feature.id);
        return;
      }
      if (action === "review") {
        if (feature.specPrUrl) startReview(0, feature.specPrUrl);
        return;
      }
      if (action === "spec") {
        try {
          const result = await api(`/api/features/${feature.id}/spec-pr`, { method: "POST" });
          const index = state.brainstormFeatures.findIndex((item) => item.id === feature.id);
          if (index >= 0 && result.feature) state.brainstormFeatures[index] = result.feature;
          renderBrainstormTree();
          toast(result.reused ? "PR da feature já existia." : `PR draft criado para ${feature.title}.`);
        } catch (error) {
          toast(error.message);
        }
        return;
      }
      if (action === "delete") {
        if (!window.confirm(`Excluir a feature "${feature.title}"?`)) return;
        try {
          await api(`/api/features/${feature.id}`, { method: "DELETE" });
          state.brainstormFeatures = state.brainstormFeatures.filter((item) => item.id !== feature.id);
          renderBrainstormTree();
          toast("Feature excluída.");
        } catch (error) {
          toast(error.message);
        }
        return;
      }
      const nextState = action === "close" ? "closed" : action === "defer" ? "deferred" : "open";
      try {
        const result = await api(`/api/features/${feature.id}/brainstorm-state`, {
          method: "POST",
          body: JSON.stringify({ state: nextState }),
        });
        const index = state.brainstormFeatures.findIndex((item) => item.id === feature.id);
        if (index >= 0 && result.feature) state.brainstormFeatures[index] = result.feature;
        renderBrainstormTree();
        toast(nextState === "closed" ? "Feature fechada." : nextState === "deferred" ? "Feature deixada para depois." : "Feature reaberta.");
      } catch (error) {
        toast(error.message);
      }
    });
  });
}

async function openFeatureConversation(featureId) {
  try {
    const result = await api(`/api/features/${featureId}/conversation`, { method: "POST" });
    state.conversations = await api("/api/conversations").then((payload) => payload.conversations ?? state.conversations);
    await selectConversation(result.conversation.id, true);
    toast(result.reused ? "Conversa da feature aberta." : "Conversa da feature criada com o entendimento inicial.");
  } catch (error) {
    toast(`Falha ao abrir a feature: ${error.message}`);
  }
}

async function loadConversations(forceSelect = false) {
  if (!state.activeWorkspace) {
    state.conversations = [];
    state.currentConversationId = null;
    renderConversationList();
    return null;
  }
  let list = [];
  try {
    const payload = await api("/api/conversations");
    list = payload.conversations ?? [];
    if (list.length === 0) {
      const created = await api("/api/conversations", { method: "POST" });
      list = created.conversations ?? [created.conversation];
    }
  } catch {
    state.conversations = [];
    renderConversationList();
    return null;
  }
  state.conversations = list;
  const stored = Number(safeStorageGet(`fred.conversation.${state.activeWorkspace.id}`));
  const validCurrent = list.some((item) => item.id === state.currentConversationId);
  const target =
    (!forceSelect && validCurrent ? state.currentConversationId : 0) ||
    (list.some((item) => item.id === stored) ? stored : 0) ||
    list[0]?.id;
  if (target) await selectConversation(target, true);
  else renderConversationList();
  return state.currentConversationId;
}

async function selectConversation(id, silent = false) {
  if (!id) return;
  if (state.conversations.some((conversation) => conversation.id === state.currentConversationId)) {
    saveComposerDraft();
  }
  try {
    const payload = await api(`/api/conversations/${id}`);
    state.currentConversationId = payload.conversation.id;
    state.currentJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
    state.messages = conversationToMessages(payload.messages);
    if (state.activeWorkspace) {
      safeStorageSet(`fred.conversation.${state.activeWorkspace.id}`, String(id));
    }
    renderMessages();
    renderConversationList();
    void loadBrainstormFeatures();
    restoreComposerDraft();
    renderOpenHands();
    if (!silent) closeCanvasIf("settings");
  } catch (error) {
    toast(`Falha ao abrir conversa: ${error.message}`);
  }
}

async function ensureConversation() {
  if (state.currentConversationId) return state.currentConversationId;
  return loadConversations();
}

async function newConversation() {
  try {
    const payload = await api("/api/conversations", { method: "POST" });
    state.conversations = payload.conversations ?? [payload.conversation];
    await selectConversation(payload.conversation.id, true);
    toast("Nova conversa.");
  } catch (error) {
    toast(`Falha ao criar conversa: ${error.message}`);
  }
}

async function resolveCurrentConversation() {
  if (!state.currentConversationId) return;
  const id = state.currentConversationId;
  clearComposerDraft(id);
  try {
    const payload = await api(`/api/conversations/${id}/resolve`, { method: "POST" });
    state.conversations = payload.conversations ?? [];
    state.currentConversationId = null;
    if (payload.conversation) {
      await selectConversation(payload.conversation.id, true);
    } else {
      await loadConversations(true);
    }
    toast("Conversa resolvida e removida.");
  } catch (error) {
    if (error.status === 404) {
      state.currentConversationId = null;
      await loadConversations(true);
      return;
    }
    toast(`Falha ao resolver conversa: ${error.message}`);
  }
}

async function setConversationStatus(status) {
  if (!state.currentConversationId) return;
  try {
    const payload = await api(`/api/conversations/${state.currentConversationId}/status`, {
      method: "POST",
      body: JSON.stringify({ status }),
    });
    state.conversations = state.conversations.map((conversation) =>
      conversation.id === payload.conversation.id ? payload.conversation : conversation,
    );
    renderConversationList();
  } catch {
    // indicador é informativo
  }
}

async function reloadCurrentConversation() {
  if (!state.currentConversationId) return;
  try {
    const payload = await api(`/api/conversations/${state.currentConversationId}`);
    state.messages = conversationToMessages(payload.messages);
    renderMessages();
    renderConversationList();
  } catch {
    // conversa pode ter sido resolvida
  }
}

async function refreshConversationList() {
  if (!state.activeWorkspace) return;
  try {
    const payload = await api("/api/conversations");
    state.conversations = payload.conversations ?? [];
    if (
      state.currentConversationId &&
      !state.conversations.some((conversation) => conversation.id === state.currentConversationId)
    ) {
      clearComposerDraft(state.currentConversationId);
      state.currentConversationId = null;
      await loadConversations(true);
      return;
    }
    renderConversationList();
  } catch {
    // mantém a lista local
  }
}

function detectConversationKindClient(text) {
  const lower = String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (!lower) return "brainstorm";
  if (/^(brainstorm|vamos pensar|ideia|ideias)\b/.test(lower)) return "brainstorm";
  if (
    /^(mostre|mostrar|abrir|abra|fechar|feche|instalar|configurar|ajustes|configuracao|usar workspace|ativar workspace|escolher workspace|trocar workspace|qual workspace|mande|envie|delegue|passe|implemente|resolver pendencias|revisar|revise|fazer merge|merge|publicar|deploy|criar tarefa|crie tarefa|adicionar tarefa|priorizar|status|pare|parar|abra o kanban|kanban|diff|grafico|prototipo|prototipos)\b/.test(lower)
  ) {
    return "task";
  }
  return "brainstorm";
}

async function setInitialConversationKind(text) {
  if (!state.currentConversationId) return;
  const conversation = state.conversations.find((item) => item.id === state.currentConversationId);
  if (!conversation) return;
  if (state.messages.some((message) => message.role === "user")) return;
  const kind = detectConversationKindClient(text);
  if ((conversation.kind || "brainstorm") === kind) return;
  try {
    const payload = await api(`/api/conversations/${conversation.id}`, {
      method: "PATCH",
      body: JSON.stringify({ kind }),
    });
    state.conversations = state.conversations.map((item) =>
      item.id === payload.conversation.id ? payload.conversation : item,
    );
    renderConversationList();
  } catch {
    // a primeira mensagem ainda define o tipo no servidor
  }
}

function conversationStatusMeta(conversation) {
  if (!conversation) return { id: "empty", icon: "·", label: "Nenhuma conversa" };
  if (conversation.status === "working") return { id: "working", icon: "●", label: "Trabalhando agora" };
  if (conversation.status === "ticket") {
    return {
      id: "ticket",
      icon: "◇",
      label: `Ticket${conversation.ticketId ? ` #${conversation.ticketId}` : ""} criado`,
    };
  }
  if (conversation.status === "pr") return { id: "pr", icon: "↗", label: "Pull request em andamento" };
  if ((conversation.kind || "brainstorm") === "brainstorm") {
    return { id: "waiting", icon: "?", label: "Brainstorm aguardando sua resposta" };
  }
  return { id: "idle", icon: "○", label: "Ociosa" };
}

function updateConversationInfo(conversation) {
  const button = $("#conversation-info");
  const icon = $("#conversation-status-icon");
  if (!button || !icon) return;
  const meta = conversationStatusMeta(conversation);
  button.className = `conversation-info status-${meta.id}`;
  button.title = meta.label;
  button.setAttribute("aria-label", `${meta.label}. Abrir informações da conversa.`);
  icon.textContent = meta.icon;
}

function renderConversationPopover(conversation) {
  const popover = $("#conversation-popover");
  if (!popover) return;
  if (!state.conversationPopoverOpen || !conversation) {
    popover.classList.add("hidden");
    return;
  }
  const meta = conversationStatusMeta(conversation);
  const role = roleInfo(conversation.agentRole || "pm");
  const kind = (conversation.kind || "brainstorm") === "brainstorm" ? "Brainstorm" : "Trabalho";
  popover.innerHTML = `
    <header class="conversation-popover-head">
      <div><strong>${escapeHtml(kind)}</strong><small>${escapeHtml(displayConversationTitle(conversation.title))}</small></div>
      <div class="conversation-popover-actions">
        <button id="conversation-diff" class="btn icon ghost" type="button" title="Ver alterações desta conversa" aria-label="Ver alterações">Δ</button>
        <button id="conversation-delete" class="btn icon ghost danger" type="button" title="Excluir conversa" aria-label="Excluir conversa">🗑</button>
        <button id="conversation-popover-close" class="btn icon ghost" type="button" aria-label="Fechar">×</button>
      </div>
    </header>
    <div class="conversation-popover-status status-${meta.id}">
      <span class="conversation-popover-icon">${escapeHtml(meta.icon)}</span>
      <strong>${escapeHtml(meta.label)}</strong>
    </div>
    <dl class="conversation-popover-list compact">
      <div><dt>Papel</dt><dd>${escapeHtml(role.prefix)} · ${escapeHtml(role.name)}</dd></div>
      ${conversation.ticketId ? `<div><dt>Ticket</dt><dd>#${conversation.ticketId} · ${escapeHtml(conversation.ticketTitle || "")}</dd></div>` : ""}
      ${conversation.prUrl ? `<div><dt>PR</dt><dd><a href="${escapeHtml(conversation.prUrl)}" target="_blank" rel="noreferrer noopener">${escapeHtml(conversation.prUrl)}</a></dd></div>` : ""}
    </dl>
    <div class="conversation-popover-actions-row">
      <button class="btn ghost" type="button" id="conversation-brief">Documento</button>
      ${conversation.prUrl ? `<button class="btn accent" type="button" id="conversation-review">Revisar PR</button>` : ""}
      ${conversation.kind === "brainstorm" && !conversation.prUrl ? `<button class="btn ghost" type="button" id="conversation-conclude">Concluir brainstorm</button>` : ""}
    </div>
  `;
  popover.classList.remove("hidden");
  $("#conversation-popover-close")?.addEventListener("click", () => toggleConversationPopover(false));
  $("#conversation-brief")?.addEventListener("click", () => {
    toggleConversationPopover(false);
    openCanvas("brief", { conversationId: conversation.id });
  });
  $("#conversation-diff")?.addEventListener("click", () => void showConversationDiff(conversation.id));
  $("#conversation-delete")?.addEventListener("click", () => void deleteConversation(conversation.id));
  $("#conversation-review")?.addEventListener("click", () => {
    toggleConversationPopover(false);
    startReview(0, conversation.prUrl);
  });
  $("#conversation-conclude")?.addEventListener("click", () => {
    toggleConversationPopover(false);
    void concludeBrainstorm(conversation.id);
  });
}

async function showConversationDiff(conversationId) {
  try {
    const data = await api(`/api/conversations/${conversationId}/diff`);
    state.diff = {
      source: data.source,
      branch: data.branch,
      updatedAt: data.updatedAt,
      repos: data.repos ?? [],
    };
    state.diffMeta = data;
    state.diffRepo = 0;
    toggleConversationPopover(false);
    openCanvas("diff", { keepDiff: true });
  } catch (error) {
    toast(`Falha ao carregar alterações: ${error.message}`);
  }
}

async function deleteConversation(conversationId) {
  if (!window.confirm("Excluir esta conversa? As alterações locais feitas por ela serão descartadas e a conversa não poderá mais alterar nada.")) return;
  try {
    const result = await api(`/api/conversations/${conversationId}`, { method: "DELETE" });
    safeStorageRemove(`fred.comments.${conversationId}`);
    state.annotations = [];
    state.annotationsConversationId = null;
    state.currentConversationId = null;
    state.messages = [];
    state.brainstormFeatures = [];
    renderMessages();
    toggleConversationPopover(false);
    await loadConversations(true);
    const featureCount = result.features?.length ?? 0;
    const taskCount = result.tasks ?? 0;
    toast(`Conversa excluída. ${featureCount} feature(s) draft e ${taskCount} tarefa(s) removidas.${result.warnings?.length ? " Há PRs antigos que não foram fechados." : ""}`);
  } catch (error) {
    toast(`Falha ao excluir: ${error.message}`);
  }
}

async function loadOpenHandsStatus() {
  try {
    state.openhandsStatus = await api("/api/openhands/status");
  } catch (error) {
    state.openhandsStatus = { ok: false, detail: error.message };
  }
  if (state.conversationPopoverOpen) {
    const current = state.conversations.find((item) => item.id === state.currentConversationId);
    renderConversationPopover(current);
  }
}

async function toggleConversationPopover(force) {
  state.conversationPopoverOpen = typeof force === "boolean" ? force : !state.conversationPopoverOpen;
  const button = $("#conversation-info");
  button?.setAttribute("aria-expanded", state.conversationPopoverOpen ? "true" : "false");
  const current = state.conversations.find((item) => item.id === state.currentConversationId);
  renderConversationPopover(current);
  if (state.conversationPopoverOpen && !state.openhandsStatus) void loadOpenHandsStatus();
}

function renderConversationList() {
  const list = $("#conversation-list");
  if (!list) return;
  const conversations = state.conversations ?? [];
  list.innerHTML = conversations.length
    ? conversations
        .map(
          (conversation) => `
            <li class="${conversation.id === state.currentConversationId ? "active" : ""}" data-conversation="${conversation.id}" role="button" tabindex="0">
              <span class="conversation-status ${conversation.status === "working" ? "working" : ""}" aria-label="${conversation.status === "working" ? "trabalhando" : "ociosa"}"></span>
              <span class="conversation-role role-${escapeHtml(conversation.agentRole || "pm")}">${escapeHtml(roleInfo(conversation.agentRole || "pm").prefix)}</span>
              <span class="conversation-title">${escapeHtml(displayConversationTitle(conversation.title))}</span>
              ${conversation.status === "ticket" ? `<span class="conversation-stage ticket">ticket${conversation.ticketId ? ` #${conversation.ticketId}` : ""}</span>` : ""}
              ${conversation.status === "pr" ? `<span class="conversation-stage pr">PR${conversation.prUrl ? ` · ${escapeHtml(conversation.prUrl.split("/").pop() || "")}` : ""}</span>` : ""}
            </li>
          `,
        )
        .join("")
    : `<li class="source-tag">Nenhuma conversa ainda.</li>`;
  const current = conversations.find((conversation) => conversation.id === state.currentConversationId);
  const title = $("#thread-title");
  if (title) {
    const role = roleInfo(current?.agentRole || "pm");
    title.textContent = current ? `${role.prefix} · ${displayConversationTitle(current.title)}` : "Conversa com o agente";
  }
  const stage = $("#thread-stage");
  if (stage) {
    const label = current?.status === "pr"
      ? `PR${current.prUrl ? ` · ${current.prUrl}` : ""}`
      : current?.status === "ticket"
        ? `Ticket${current.ticketId ? ` #${current.ticketId}` : ""} · ${current.ticketTitle || ""}`
        : "";
    stage.textContent = label;
    stage.className = `thread-stage ${current?.status === "pr" || current?.status === "ticket" ? `visible ${current.status}` : "hidden"}`;
  }
  updateConversationInfo(current);
  renderConversationPopover(current);
  $$("[data-conversation]", list).forEach((item) => {
    const open = () => selectConversation(Number(item.getAttribute("data-conversation")));
    item.addEventListener("click", open);
    item.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open();
      }
    });
  });
}

async function recordConversation(user, assistant, intent, mode, agentRole = "pm") {
  try {
    const conversationId = await ensureConversation();
    const result = await api("/api/conversation", {
      method: "POST",
      body: JSON.stringify({ conversationId, user, assistant, intent, mode, agentRole }),
    });
    if (result.resolved) {
      clearComposerDraft(conversationId);
      state.currentConversationId = null;
      state.messages = [];
      state.conversations = result.conversations ?? [];
      renderMessages();
      await loadConversations(true);
      return result;
    }
    const nextConversationId = result.conversation?.id ?? conversationId;
    if (state.annotationsConversationId === "draft" && nextConversationId) {
      safeStorageSet(`fred.comments.${nextConversationId}`, JSON.stringify(state.annotations));
      safeStorageRemove(annotationStorageKey());
      state.annotationsConversationId = String(nextConversationId);
    }
    state.currentConversationId = nextConversationId;
    state.conversations = result.conversations ?? state.conversations;
    if (result.messages) {
      state.messages = conversationToMessages(result.messages);
      safeStorageSet("fred.messages", JSON.stringify(state.messages));
      renderMessages();
    }
    renderConversationList();
    void loadBrainstormFeatures();
    return result;
  } catch {
    return null;
  }
}

async function boot() {
  setupOrb();
  setupEventListeners();
  setupInstallDetection();
  connectNotifications();
  restoreMessages();
  connectLive();
  setMode(safeStorageGet("fred.mode") === "text" ? "text" : "voice", false);
  setVoiceState("idle");
  requestAnimationFrame(animateOrb);
  await registerServiceWorker();

  try {
    await api("/api/auth/refresh", { method: "POST" }).catch(() => null);
    await loadRoles();
    await refreshState();
    await loadConversations();
    maybeShowWorkspaceEntry();
  } catch (error) {
    toast(`Não consegui carregar o estado: ${error.message}`);
  }

  const params = new URLSearchParams(window.location.search);
  const canvasParam = params.get("canvas");
  if (canvasParam && CANVAS_TITLES[canvasParam]) openCanvas(canvasParam);
  const modeParam = params.get("mode");
  if (modeParam === "text" || modeParam === "voice") setMode(modeParam, false);

  if (!state.messages.length) {
    addMessage(
      "assistant",
      "Sou o Fred. Fale ou escreva: posso mostrar o diff, abrir o kanban, desenhar gráficos, priorizar uma feature e preparar a promoção de versão.",
      "pronto",
      "pm",
    );
  }

}

boot();
