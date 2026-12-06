const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const state = {
  workspace: null,
  workspaces: [],
  artifacts: [],
  currentId: Number(localStorage.getItem("fred.v2.artifact")) || 0,
  artifact: null,
  threads: [],
  pending: [],
  jobs: [],
  selection: null,
  replyThreadId: 0,
  pendingFiles: [],
  polling: 0,
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...(options.headers ?? {}) },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

function toast(message) {
  const el = $("#v2-toast");
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add("hidden"), 3200);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function currentArtifact() {
  return state.artifacts.find((artifact) => artifact.id === state.currentId) ?? null;
}

let hoverMessage = null;
let hoverTimer = 0;

function clearHoverTimer() {
  clearTimeout(hoverTimer);
  hoverTimer = 0;
}

function scheduleHideHover() {
  clearHoverTimer();
  hoverTimer = window.setTimeout(() => hideMessageHover(), 280);
}

function hoverSelectionText() {
  const popover = $("#v2-hover");
  const selection = window.getSelection();
  if (!popover || !selection || selection.isCollapsed || !selection.rangeCount) return "";
  const range = selection.getRangeAt(0);
  if (!popover.contains(range.commonAncestorContainer)) return "";
  return selection.toString().trim();
}

function showMessageHover(message, event) {
  if (!message) return;
  clearHoverTimer();
  let popover = $("#v2-hover");
  if (!popover) {
    popover = document.createElement("div");
    popover.id = "v2-hover";
    popover.className = "v2-hover hidden";
    document.body.appendChild(popover);
    popover.addEventListener("mouseenter", clearHoverTimer);
    popover.addEventListener("mouseleave", scheduleHideHover);
  }
  hoverMessage = message;
  popover.innerHTML = `<span class="v2-hover-head">${message.author === "po" ? "PO" : "PM"} · mensagem completa</span><div class="v2-hover-body">${escapeHtml(message.body)}</div><button id="v2-hover-comment" class="v2-chip" type="button">Comentar trecho selecionado</button>`;
  popover.querySelector("#v2-hover-comment")?.addEventListener("mousedown", (event) => event.preventDefault());
  popover.querySelector("#v2-hover-comment")?.addEventListener("click", () => {
    const quote = hoverSelectionText();
    if (!quote) return toast("Selecione um trecho dentro da mensagem.");
    openReplyComposer(message.threadId, quote);
  });
  const width = Math.min(900, window.innerWidth * 0.82);
  const left = Math.max(10, Math.min(event.clientX - width - 18, window.innerWidth - width - 10));
  const top = Math.max(10, Math.min(event.clientY - 40, window.innerHeight - 120));
  popover.style.width = `${width}px`;
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
  popover.classList.remove("hidden");
}

function hideMessageHover() {
  clearHoverTimer();
  $("#v2-hover")?.classList.add("hidden");
  hoverMessage = null;
}

function renderHeader() {
  const workspace = state.workspace;
  const workspaceSelect = $("#v2-workspace-select");
  workspaceSelect.innerHTML = state.workspaces.length
    ? state.workspaces.map((item) => `<option value="${item.id}" ${item.id === workspace?.id ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")
    : `<option value="">Sem workspace</option>`;
  $("#v2-workspace-meta").textContent = workspace ? `${workspace.branch || "branch padrão"} · ${workspace.rootUrl || ""}` : "Adicione um repositório";
  const current = currentArtifact();
  const contextSelect = $("#v2-context-select");
  contextSelect.innerHTML = state.artifacts.length
    ? state.artifacts.map((artifact) => `<option value="${artifact.id}" ${artifact.id === current?.id ? "selected" : ""}>${escapeHtml(artifact.title)}</option>`).join("")
    : `<option value="">Nenhum documento</option>`;
  contextSelect.disabled = state.artifacts.length === 0;
  $("#v2-current-path").textContent = current?.path || "";
  const total = state.artifacts.length;
  const ready = state.artifacts.filter((artifact) => artifact.status !== "draft").length;
  $("#v2-progress-label").textContent = `${ready} de ${total} documentos`;
  $("#v2-progress-fill").style.width = total ? `${Math.round((ready / total) * 100)}%` : "0%";
  $("#v2-jobs").innerHTML = `PM <b>${state.jobs.length}</b>`;
  $("#v2-pending").innerHTML = `PO <b>${state.pending.length}</b>`;
}

function renderEmpty() {
  if (state.artifacts.length) {
    $("#v2-content").innerHTML = `
      <div class="v2-empty">
        <h1>Escolha um documento</h1>
        <div class="v2-doc-list">${state.artifacts.map((artifact) => `<button class="v2-chip" type="button" data-open-doc="${artifact.id}">${escapeHtml(artifact.title)} · ${escapeHtml(artifact.path)}</button>`).join("")}</div>
      </div>
    `;
    $$("[data-open-doc]").forEach((button) => {
      button.addEventListener("click", () => {
        state.currentId = Number(button.getAttribute("data-open-doc"));
        void loadArtifact();
      });
    });
    return;
  }
  if (!state.workspace) {
    $("#v2-content").innerHTML = `
      <div class="v2-empty">
        <h1>Adicione um repositório</h1>
        <p>O Fred faz o clone, lê o que existe e entra em brainstorm. Se estiver vazio, ele pergunta o propósito.</p>
        <input id="v2-repo-url" placeholder="https://github.com/org/repo.git" />
        <input id="v2-repo-name" placeholder="Nome do workspace (opcional)" />
        <button id="v2-add-repo" class="v2-primary" type="button">Adicionar repositório</button>
      </div>
    `;
    $("#v2-add-repo")?.addEventListener("click", addRepository);
    return;
  }
  $("#v2-content").innerHTML = `
    <div class="v2-empty">
      <h1>Comece pelos documentos</h1>
      <p>O Fred vai criar <strong>product/PRD.md</strong> e os três <strong>SPEC-*.md</strong> para este workspace. Depois a conversa acontece por comentários no texto.</p>
      <button id="v2-bootstrap" class="v2-primary" type="button">Preparar PRD e SPECs</button>
    </div>
  `;
  $("#v2-bootstrap")?.addEventListener("click", bootstrapDocs);
}

function renderContent() {
  const artifact = state.artifact;
  if (!artifact) {
    renderEmpty();
    return;
  }
  $("#v2-content").innerHTML = `<article id="v2-doc" class="v2-doc">${artifact.html}</article>`;
}

function artifactName(id) {
  return state.artifacts.find((artifact) => artifact.id === id)?.title || "Outro documento";
}

function renderThread(thread) {
  const proposals = (thread.proposals ?? [])
    .filter((proposal) => proposal.status === "open")
    .map(
      (proposal) => `<div class="v2-proposal">
        <div class="v2-thread-meta"><span>proposta de edição</span><span>#${proposal.id}</span></div>
        <p class="v2-kicker">remover</p><pre>${escapeHtml(proposal.before || "(documento inteiro)")}</pre>
        <p class="v2-kicker">aplicar</p><pre>${escapeHtml(proposal.after)}</pre>
        <div class="v2-thread-actions">
          <button class="v2-link" type="button" data-approve-proposal="${proposal.id}">Aprovar</button>
          <button class="v2-link v2-danger" type="button" data-reject-proposal="${proposal.id}">Rejeitar</button>
        </div>
      </div>`,
    )
    .join("");
  const attachments = (thread.attachments ?? [])
    .map((attachment) => `<div class="v2-attachment">${escapeHtml(attachment.filename)} <span>${escapeHtml(attachment.mime)}</span></div>`)
    .join("");
  const messages = (thread.messages ?? [])
    .map((message) => `<div class="v2-msg ${message.author}" data-hover-author="${message.author}" data-hover-thread="${thread.id}" data-hover-body="${escapeHtml(message.body)}"><span class="v2-msg-author">${message.author === "po" ? "PO" : "PM"}</span>${message.quote ? `<blockquote class="v2-msg-quote">${escapeHtml(message.quote)}</blockquote>` : ""}${escapeHtml(message.body)}</div>`)
    .join("");
  return `
    <section class="v2-thread" data-thread="${thread.id}">
      <div class="v2-thread-meta"><span>${escapeHtml(thread.status)}</span><span>#${thread.id}</span></div>
      ${thread.quote ? `<blockquote>${escapeHtml(thread.quote)}</blockquote>` : ""}
      ${attachments}
      ${messages || '<p class="v2-loading">Aguardando o PM...</p>'}
      ${proposals}
      <textarea data-reply="${thread.id}" rows="2" placeholder="Responder..."></textarea>
      <div class="v2-thread-actions">
        <button class="v2-link" type="button" data-send-reply="${thread.id}">Responder</button>
        <button class="v2-link v2-danger" type="button" data-resolve="${thread.id}">Resolver</button>
      </div>
    </section>
  `;
}

function renderSidebar() {
  const currentThreads = state.threads ?? [];
  hideMessageHover();
  $("#v2-thread-list").innerHTML = currentThreads.length
    ? currentThreads.map(renderThread).join("")
    : `<p class="v2-loading" style="padding:14px">Nenhuma pendência neste documento.</p>`;
  const others = state.pending.filter((item) => item.artifactId !== state.currentId && item.artifactId);
  const groups = new Map();
  for (const item of others) {
    const list = groups.get(item.artifactId) ?? [];
    list.push(item);
    groups.set(item.artifactId, list);
  }
  $("#v2-other-content").innerHTML = groups.size
    ? [...groups.entries()]
        .map(
          ([artifactId, items]) => `<details><summary><span>${escapeHtml(artifactName(artifactId))}</span><span class="v2-badge">${items.length}</span></summary><div>${items
            .map((item) => `<div class="v2-thread"><div class="v2-thread-meta"><span>${escapeHtml(item.kind)}</span></div><p class="v2-loading">${escapeHtml(item.title)}</p></div>`)
            .join("")}</div></details>`,
        )
        .join("")
    : "";
  $$("[data-send-reply]").forEach((button) => {
    button.addEventListener("click", () => void sendReply(Number(button.getAttribute("data-send-reply"))));
  });
  $$("[data-resolve]").forEach((button) => {
    button.addEventListener("click", () => void resolveThread(Number(button.getAttribute("data-resolve"))));
  });
  $$("[data-approve-proposal]").forEach((button) => {
    button.addEventListener("click", () => void approveProposal(Number(button.getAttribute("data-approve-proposal"))));
  });
  $$("[data-reject-proposal]").forEach((button) => {
    button.addEventListener("click", () => void rejectProposal(Number(button.getAttribute("data-reject-proposal"))));
  });
}

async function createWorkspace() {
  const url = $("#v2-workspace-url").value.trim();
  const name = $("#v2-workspace-name").value.trim();
  if (!url) return toast("Informe a URL do repositório.");
  try {
    const result = await api("/api/workspaces", { method: "POST", body: JSON.stringify({ url, name }) });
    await api(`/api/workspaces/${result.workspace.id}/active`, { method: "POST" });
    $("#v2-workspace-form").classList.add("hidden");
    $("#v2-workspace-url").value = "";
    $("#v2-workspace-name").value = "";
    state.currentId = 0;
    await loadBootstrap();
    toast("Workspace adicionado.");
  } catch (error) {
    toast(error.message);
  }
}

async function addRepository() {
  const url = $("#v2-repo-url")?.value.trim();
  const name = $("#v2-repo-name")?.value.trim() ?? "";
  if (!url) return toast("Informe a URL do repositório.");
  try {
    await api("/api/workspaces", { method: "POST", body: JSON.stringify({ url, name }) });
    await loadBootstrap();
    toast("Repositório adicionado.");
  } catch (error) {
    toast(error.message);
  }
}

async function bootstrapDocs() {
  try {
    await api("/api/v2/bootstrap", { method: "POST" });
    await loadBootstrap();
    toast("PRD e SPECs preparados.");
  } catch (error) {
    toast(error.message);
  }
}

async function loadWorkspaces() {
  try {
    const payload = await api("/api/workspaces");
    state.workspaces = payload.workspaces ?? [];
  } catch {
    state.workspaces = [];
  }
}

async function loadBootstrap() {
  await loadWorkspaces();
  const payload = await api("/api/v2/bootstrap");
  state.workspace = payload.workspace;
  state.artifacts = payload.artifacts ?? [];
  state.pending = payload.pending ?? [];
  state.jobs = payload.jobs ?? [];
  if (!state.currentId || !state.artifacts.some((artifact) => artifact.id === state.currentId)) {
    state.currentId = state.artifacts[0]?.id ?? 0;
  }
  renderHeader();
  if (state.currentId) await loadArtifact();
  else {
    state.artifact = null;
    state.threads = [];
    renderContent();
    renderSidebar();
  }
}

async function loadArtifact() {
  if (!state.currentId) return;
  const payload = await api(`/api/v2/artifacts/${state.currentId}`);
  state.artifact = payload.artifact;
  state.threads = payload.threads ?? [];
  localStorage.setItem("fred.v2.artifact", String(state.currentId));
  renderHeader();
  renderContent();
  renderSidebar();
  bindSelection();
}

async function sendReply(threadId) {
  const textarea = $(`[data-reply="${threadId}"]`);
  const body = textarea?.value.trim();
  if (!body) return;
  try {
    await api(`/api/v2/threads/${threadId}/replies`, {
      method: "POST",
      body: JSON.stringify({ author: "po", body }),
    });
    textarea.value = "";
    await loadArtifact();
    await loadBootstrap();
  } catch (error) {
    toast(error.message);
  }
}

async function approveProposal(proposalId) {
  try {
    await api(`/api/v2/proposals/${proposalId}/approve`, { method: "POST" });
    await loadArtifact();
    await loadBootstrap();
    toast("Alteração aplicada.");
  } catch (error) {
    toast(error.message);
  }
}

async function rejectProposal(proposalId) {
  try {
    await api(`/api/v2/proposals/${proposalId}/reject`, { method: "POST" });
    await loadArtifact();
    await loadBootstrap();
    toast("Proposta rejeitada e thread excluída.");
  } catch (error) {
    toast(error.message);
  }
}

async function resolveThread(threadId) {
  try {
    await api(`/api/v2/threads/${threadId}/resolve`, { method: "POST" });
    await loadArtifact();
    await loadBootstrap();
  } catch (error) {
    toast(error.message);
  }
}

function selectionOffsets(range) {
  const doc = $("#v2-doc");
  if (!doc || !doc.contains(range.startContainer) || !doc.contains(range.endContainer)) return null;
  const pre = range.cloneRange();
  pre.selectNodeContents(doc);
  pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  return { start, end: start + range.toString().length };
}

function bindSelection() {
  const doc = $("#v2-doc");
  if (!doc) return;
  doc.addEventListener("mouseup", () => {
    window.setTimeout(() => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || !selection.rangeCount) {
        $("#v2-selection").classList.add("hidden");
        return;
      }
      const range = selection.getRangeAt(0);
      const offsets = selectionOffsets(range);
      const quote = selection.toString().trim();
      if (!offsets || !quote) return;
      state.selection = { quote: quote.slice(0, 2000), start: offsets.start, end: offsets.end };
      const rect = range.getBoundingClientRect();
      const button = $("#v2-selection");
      button.style.left = `${Math.max(90, Math.min(rect.left + rect.width / 2, window.innerWidth - 90))}px`;
      button.style.top = `${Math.max(70, rect.top - 8)}px`;
      button.classList.remove("hidden");
    }, 0);
  });
}

function openReplyComposer(threadId, quote) {
  hideMessageHover();
  state.replyThreadId = threadId;
  state.selection = { quote, start: 0, end: 0 };
  state.pendingFiles = [];
  $("#v2-composer-quote").textContent = quote;
  $("#v2-composer-text").value = "";
  $("#v2-composer").classList.remove("hidden");
  $("#v2-composer-text").focus();
}

function openComposer() {
  state.replyThreadId = 0;
  state.pendingFiles = [];
  $("#v2-composer-files-list").innerHTML = "";
  if (!state.selection) return;
  $("#v2-composer-quote").textContent = state.selection.quote;
  $("#v2-composer-text").value = "";
  $("#v2-composer").classList.remove("hidden");
  $("#v2-composer-text").focus();
}

async function sendComment() {
  if (!state.selection || !state.artifact) return;
  const body = $("#v2-composer-text").value.trim();
  if (!body && state.pendingFiles.length === 0) return;
  try {
    const attachmentIds = [];
    for (const file of state.pendingFiles) {
      const form = new FormData();
      form.append("file", file);
      form.append("phase", "brainstorm");
      const response = await fetch("/api/attachments", {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Falha no anexo.");
      attachmentIds.push(payload.attachment.id);
    }
    if (state.replyThreadId) {
      await api(`/api/v2/threads/${state.replyThreadId}/replies`, {
        method: "POST",
        body: JSON.stringify({ author: "po", body, quote: state.selection.quote }),
      });
    } else {
      await api("/api/v2/threads", {
        method: "POST",
        body: JSON.stringify({
          artifactId: state.artifact.id,
          quote: state.selection.quote,
          startOffset: state.selection.start,
          endOffset: state.selection.end,
          body: body || "Analise o anexo e comente os pontos relevantes.",
          attachmentIds,
        }),
      });
    }
    state.pendingFiles = [];
    $("#v2-composer-files").value = "";
    $("#v2-composer-files-list").innerHTML = "";
    state.selection = null;
    state.replyThreadId = 0;
    $("#v2-composer").classList.add("hidden");
    $("#v2-selection").classList.add("hidden");
    await loadArtifact();
    await loadBootstrap();
    toast("Comentário enviado. O PM vai responder.");
  } catch (error) {
    toast(error.message);
  }
}

async function poll() {
  if (state.polling) return;
  state.polling = 1;
  try {
    const previousJobs = state.jobs.length;
    await loadBootstrap();
    if (!state.currentId) return;
    if (previousJobs !== state.jobs.length || state.jobs.length === 0) await loadArtifact();
  } catch {
    // estado transitório
  } finally {
    state.polling = 0;
  }
}

function bindGlobal() {
  $("#v2-comment-selection").addEventListener("click", openComposer);
  $("#v2-composer-close").addEventListener("click", () => $("#v2-composer").classList.add("hidden"));
  $("#v2-composer-send").addEventListener("click", () => void sendComment());
  $("#v2-composer-files").addEventListener("change", (event) => {
    state.pendingFiles = Array.from(event.target.files ?? []);
    $("#v2-composer-files-list").innerHTML = state.pendingFiles
      .map((file) => `<span class="v2-file-chip">${escapeHtml(file.name)}</span>`)
      .join("");
  });
  $("#v2-workspace-select").addEventListener("change", async (event) => {
    const id = Number(event.target.value);
    if (!id) return;
    try {
      await api(`/api/workspaces/${id}/active`, { method: "POST" });
      state.currentId = 0;
      await loadBootstrap();
    } catch (error) {
      toast(error.message);
    }
  });
  $("#v2-context-select").addEventListener("change", (event) => {
    const id = Number(event.target.value);
    if (!id) return;
    state.currentId = id;
    void loadArtifact();
  });
  $("#v2-add-workspace").addEventListener("click", () => $("#v2-workspace-form").classList.toggle("hidden"));
  $("#v2-workspace-cancel").addEventListener("click", () => $("#v2-workspace-form").classList.add("hidden"));
  $("#v2-workspace-create").addEventListener("click", () => void createWorkspace());
  $("#v2-refresh").addEventListener("click", () => void poll());
  $("#v2-jobs").addEventListener("click", () => {
    toast(state.jobs.length ? `${state.jobs.length} trabalho(s) do PM na fila.` : "Nenhum trabalho do PM agora.");
  });
  $("#v2-pending").addEventListener("click", () => {
    toast(state.pending.length ? `${state.pending.length} pendência(s) do PO.` : "Nenhuma pendência do PO.");
  });
  $("#v2-menu").addEventListener("click", () => toast("Menu da primeira fatia: em construção."));
  document.addEventListener("mouseover", (event) => {
    const message = event.target instanceof Element ? event.target.closest(".v2-msg") : null;
    if (!message) return;
    if (message.scrollHeight <= message.clientHeight + 2) return;
    if (hoverMessage && hoverMessage.threadId === Number(message.getAttribute("data-hover-thread"))) return;
    showMessageHover(
      {
        threadId: Number(message.getAttribute("data-hover-thread")),
        author: message.getAttribute("data-hover-author"),
        body: message.getAttribute("data-hover-body") ?? "",
      },
      event,
    );
  });
  document.addEventListener("mouseout", (event) => {
    const message = event.target instanceof Element ? event.target.closest(".v2-msg") : null;
    if (!message) return;
    const related = event.relatedTarget;
    if (related instanceof Element && related.closest("#v2-hover")) return;
    scheduleHideHover();
  });
  document.addEventListener("mousedown", (event) => {
    if ($("#v2-selection").contains(event.target) || $("#v2-composer").contains(event.target)) return;
    if (!state.selection) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    $("#v2-selection").classList.add("hidden");
  });
}

async function boot() {
  bindGlobal();
  try {
    await loadBootstrap();
    setInterval(poll, 5000);
  } catch (error) {
    $("#v2-content").innerHTML = `<div class="v2-empty"><h1>Falha ao carregar</h1><p>${escapeHtml(error.message)}</p></div>`;
  }
}

boot();
