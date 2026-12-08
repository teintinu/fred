const state = {
  bootstrap: null,
  session: null,
  detail: null,
  file: null,
  tab: "doc",
  selection: null,
  poll: null,
};

const $ = (selector) => document.querySelector(selector);

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.add("hidden"), 3500);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers ?? {}) },
  });
  if (response.status === 401) {
    location.href = "/login";
    throw new Error("Sessão expirada.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function stopPoll() {
  clearInterval(state.poll);
  state.poll = null;
}

function statusLabel(status) {
  return { idle: "pronta", working: "DH trabalhando", error: "erro", closed: "encerrada" }[status] || status;
}

function renderHeader() {
  const boot = state.bootstrap;
  const select = $("#workspace-select");
  select.innerHTML = boot.workspaces.length
    ? boot.workspaces.map((workspace) => `<option value="${workspace.id}" ${workspace.id === boot.activeWorkspace?.id ? "selected" : ""}>${escapeHtml(workspace.name)}</option>`).join("")
    : `<option value="">Sem workspace</option>`;
  $("#workspace-meta").textContent = boot.activeWorkspace
    ? `${boot.activeWorkspace.branch || "branch padrão"} · ${boot.activeWorkspace.url}`
    : "Adicione um repositório";
  const session = state.session;
  $("#session-title").textContent = session?.title || "Nenhuma sessão";
  $("#session-meta").textContent = session ? `${session.type} · ${session.branch}` : "Crie uma sessão para começar";
  const status = $("#status");
  status.textContent = session ? statusLabel(session.status) : "—";
  status.className = `status ${session?.status || ""}`;
  $("#discard").disabled = !session;
  $("#finish").disabled = !session;
  $("#new-type").innerHTML = boot.types.map((type) => `<option value="${type.id}">${escapeHtml(type.title)}</option>`).join("");
  $("#github-status").textContent = boot.githubConnected ? `GitHub: ${boot.githubLogin || "conectado"}` : "GitHub não conectado";
  $("#github-connect").classList.toggle("hidden", Boolean(boot.githubConnected));
}

function renderSessions() {
  const sessions = state.bootstrap.sessions ?? [];
  $("#session-count").textContent = String(sessions.length);
  $("#sessions").innerHTML = sessions.length
    ? sessions.map((session) => `<button class="session-item ${session.id === state.session?.id ? "active" : ""}" data-session="${session.id}"><strong>${escapeHtml(session.title)}</strong><small>${escapeHtml(session.type)} · ${escapeHtml(statusLabel(session.status))}</small></button>`).join("")
    : `<span class="muted">Nenhuma sessão.</span>`;
  for (const item of document.querySelectorAll("[data-session]")) {
    item.addEventListener("click", () => void openSession(Number(item.dataset.session)));
  }
}

function renderFiles() {
  const files = state.detail?.files ?? [];
  const select = $("#file-select");
  select.innerHTML = files.length
    ? files.map((file) => `<option value="${escapeHtml(file.path)}" ${file.path === state.file?.path ? "selected" : ""}>${file.status === "new" ? "+ " : file.status === "deleted" ? "− " : file.status === "modified" ? "~ " : "  "}${escapeHtml(file.path)}</option>`).join("")
    : `<option value="">product/ vazio</option>`;
  const current = files.find((file) => file.path === state.file?.path);
  $("#file-status").textContent = current?.status || "";
}

function renderComments() {
  const comments = state.detail?.comments ?? [];
  const queue = comments.filter((comment) => !comment.sentAt);
  $("#queue-count").textContent = String(queue.length);
  $("#send").disabled = !queue.length || state.session?.status === "working";
  $("#comments").innerHTML = comments.length
    ? comments.map((comment) => `<div class="comment"><div class="comment-head"><span>${comment.sentAt ? "enviado" : "na fila"} · ${escapeHtml(comment.path || "resposta")}</span><button data-remove-comment="${comment.id}" title="Remover">×</button></div>${comment.quote ? `<div class="comment-quote">${escapeHtml(comment.quote)}</div>` : ""}<div class="comment-body">${escapeHtml(comment.body)}</div></div>`).join("")
    : `<span class="muted">Nenhum comentário.</span>`;
  for (const button of document.querySelectorAll("[data-remove-comment]")) {
    button.addEventListener("click", async () => {
      await api(`/api/sessions/${state.session.id}/comments/${button.dataset.removeComment}`, { method: "DELETE" });
      await refreshDetail();
    });
  }
}

function renderTabs() {
  for (const tab of document.querySelectorAll(".tab")) tab.classList.toggle("active", tab.dataset.tab === state.tab);
  $("#doc").classList.toggle("hidden", state.tab !== "doc");
  $("#diff").classList.toggle("hidden", state.tab !== "diff");
  $("#response").classList.toggle("hidden", state.tab !== "response");
  $("#file-select").classList.toggle("hidden", state.tab !== "doc");
}

function renderContent() {
  renderTabs();
  if (!state.session || !state.detail) {
    $("#doc").className = "doc empty";
    $("#doc").innerHTML = `<div class="empty">Selecione ou crie uma sessão.</div>`;
    return;
  }
  if (state.tab === "doc") {
    $("#doc").className = state.file?.html ? "doc" : "doc empty";
    $("#doc").innerHTML = state.file?.html || `<div class="empty">Selecione um arquivo em product/.</div>`;
  }
  if (state.tab === "diff") {
    $("#diff").textContent = state.detail.diff || "Nenhuma alteração em product/.";
    $("#diff").className = "diff";
  }
  if (state.tab === "response") {
    $("#response").innerHTML = state.session.response
      ? state.session.responseHtml || `<pre class="diff">${escapeHtml(state.session.response)}</pre>`
      : `<div class="empty">O DH ainda não respondeu.</div>`;
  }
}

function renderAll() {
  renderHeader();
  renderSessions();
  renderFiles();
  renderComments();
  renderContent();
}

async function refreshDetail() {
  if (!state.session) return;
  try {
    state.detail = await api(`/api/sessions/${state.session.id}`);
    state.session = state.detail.session;
    const files = state.detail.files ?? [];
    const currentPath = state.file?.path;
    const target = files.find((file) => file.path === currentPath) ?? files[0];
    state.file = target ? await api(`/api/sessions/${state.session.id}/file?path=${encodeURIComponent(target.path)}`) : null;
    state.bootstrap.sessions = state.bootstrap.sessions.map((item) => (item.id === state.session.id ? state.session : item));
    renderAll();
    if (state.session.status === "working" && !state.poll) {
      state.poll = setInterval(() => void refreshDetail(), 2500);
    }
    if (state.session.status !== "working") stopPoll();
  } catch (error) {
    toast(error.message);
  }
}

async function openSession(id) {
  stopPoll();
  state.file = null;
  state.selection = null;
  state.tab = "doc";
  state.session = (state.bootstrap.sessions ?? []).find((item) => item.id === id) ?? null;
  await refreshDetail();
}

async function loadFile(path) {
  if (!path || !state.session) return;
  state.file = await api(`/api/sessions/${state.session.id}/file?path=${encodeURIComponent(path)}`);
  renderFiles();
  renderContent();
}

function openComposer(target) {
  state.selection = target;
  $("#composer").classList.remove("hidden");
  $("#composer-quote").textContent = target.quote;
  $("#comment-summary").value = "";
  $("#comment-body").value = "";
  $("#comment-body").focus();
}

function selectionIn(container, targetKind) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return;
  const quote = selection.toString().trim();
  if (!quote) return;
  openComposer({ targetKind, path: targetKind === "file" ? state.file?.path ?? "" : "", quote });
}

async function boot() {
  state.bootstrap = await api("/api/bootstrap");
  renderHeader();
  renderSessions();
  const first = state.bootstrap.sessions[0];
  if (first) await openSession(first.id);
  else renderAll();
}

async function createSession() {
  if (!state.bootstrap.activeWorkspace) return toast("Adicione um workspace primeiro.");
  try {
    const type = $("#new-type").value || "brainstorm";
    const detail = await api("/api/sessions", {
      method: "POST",
      body: JSON.stringify({ type, workspaceId: state.bootstrap.activeWorkspace.id }),
    });
    state.bootstrap.sessions.unshift(detail.session);
    await openSession(detail.session.id);
    toast("Sessão criada.");
  } catch (error) {
    toast(error.message);
  }
}

async function createWorkspace() {
  const url = $("#workspace-url").value.trim();
  const name = $("#workspace-name").value.trim();
  if (!url) return toast("Informe a URL do repositório.");
  $("#workspace-error").textContent = "Clonando…";
  try {
    const data = await api("/api/workspaces", { method: "POST", body: JSON.stringify({ url, name }) });
    $("#workspace-form").classList.add("hidden");
    $("#workspace-error").textContent = "";
    await boot();
    toast(`Workspace ${data.workspace.name} adicionado.`);
  } catch (error) {
    $("#workspace-error").textContent = error.message;
  }
}

async function addComment() {
  if (!state.selection) return;
  const body = $("#comment-body").value.trim();
  if (!body) return toast("Escreva o comentário.");
  try {
    await api(`/api/sessions/${state.session.id}/comments`, {
      method: "POST",
      body: JSON.stringify({
        targetKind: state.selection.targetKind,
        path: state.selection.path,
        quote: state.selection.quote,
        summary: $("#comment-summary").value.trim(),
        body,
      }),
    });
    $("#composer").classList.add("hidden");
    state.selection = null;
    await refreshDetail();
    toast("Comentário adicionado à fila.");
  } catch (error) {
    toast(error.message);
  }
}

async function sendQueue() {
  try {
    await api(`/api/sessions/${state.session.id}/send`, { method: "POST" });
    await refreshDetail();
    if (!state.poll) state.poll = setInterval(() => void refreshDetail(), 2500);
    toast("Fila enviada ao DH.");
  } catch (error) {
    toast(error.message);
  }
}

async function discardSession() {
  if (!state.session || !confirm("Descartar esta sessão, worktree e branch?")) return;
  try {
    await api(`/api/sessions/${state.session.id}`, { method: "DELETE" });
    state.bootstrap = await api("/api/bootstrap");
    state.session = null;
    state.detail = null;
    state.file = null;
    await boot();
    toast("Sessão descartada.");
  } catch (error) {
    toast(error.message);
  }
}

async function finishSession() {
  if (!state.session) return;
  const message = $("#finish-message").value.trim();
  if (!confirm("Fazer commit, push e abrir PR desta sessão?")) return;
  try {
    const result = await api(`/api/sessions/${state.session.id}/finish`, { method: "POST", body: JSON.stringify({ message }) });
    $("#action-result").textContent = `commit ${result.commit.slice(0, 10)} · ${result.branch}${result.prUrl ? `\n${result.prUrl}` : ""}`;
    await refreshDetail();
    toast(result.prUrl ? "PR criado." : "Commit e push concluídos.");
  } catch (error) {
    toast(error.message);
  }
}

document.addEventListener("mouseup", (event) => {
  if (event.target.closest("#composer")) return;
  if ($("#doc").contains(event.target)) selectionIn($("#doc"), "file");
  else if ($("#response").contains(event.target)) selectionIn($("#response"), "response");
});
$("#workspace-select").addEventListener("change", async (event) => {
  if (!event.target.value) return;
  await api(`/api/workspaces/${event.target.value}/active`, { method: "POST" });
  state.session = null;
  state.detail = null;
  await boot();
});
$("#add-workspace").addEventListener("click", () => $("#workspace-form").classList.toggle("hidden"));
$("#workspace-cancel").addEventListener("click", () => $("#workspace-form").classList.add("hidden"));
$("#workspace-create").addEventListener("click", () => void createWorkspace());
$("#new-session").addEventListener("click", () => void createSession());
$("#file-select").addEventListener("change", (event) => void loadFile(event.target.value));
for (const tab of document.querySelectorAll(".tab")) tab.addEventListener("click", () => { state.tab = tab.dataset.tab; renderContent(); });
$("#comment-add").addEventListener("click", () => void addComment());
$("#composer-close").addEventListener("click", () => { state.selection = null; $("#composer").classList.add("hidden"); });
$("#send").addEventListener("click", () => void sendQueue());
$("#discard").addEventListener("click", () => void discardSession());
$("#finish").addEventListener("click", () => void finishSession());
$("#logout").addEventListener("click", async () => { await api("/api/logout", { method: "POST" }); location.href = "/login"; });

const githubResult = new URLSearchParams(location.search).get("github");
if (githubResult === "connected") toast("GitHub conectado. Commit, push e PR habilitados.");
if (githubResult === "error" || githubResult === "state" || githubResult === "unavailable") toast("Não foi possível conectar o GitHub.");
void boot().catch((error) => toast(error.message));
