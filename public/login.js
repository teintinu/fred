const form = document.getElementById("login-form");
const input = document.getElementById("code");
const error = document.getElementById("login-error");
const submit = document.getElementById("submit");

async function login(event) {
  event.preventDefault();
  error.textContent = "";
  const code = input.value.trim();
  if (!code) {
    error.textContent = "Informe o código.";
    return;
  }
  submit.disabled = true;
  submit.textContent = "Verificando...";
  try {
    const response = await fetch("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      error.textContent = body.error || "Não foi possível entrar.";
      submit.disabled = false;
      submit.textContent = "Entrar";
      input.select();
      return;
    }
    window.location.assign("/");
  } catch (failure) {
    error.textContent = "Falha de conexão. Tente novamente.";
    submit.disabled = false;
    submit.textContent = "Entrar";
  }
}

form.addEventListener("submit", login);


const githubButton = document.getElementById("github-login");
const githubNote = document.getElementById("github-note");
const githubError = document.getElementById("github-error");

const OAUTH_ERRORS = {
  github_not_configured: "Login GitHub ainda não configurado. Use o código de acesso e cadastre o OAuth App no configurador.",
  github_denied: "Autorização cancelada no GitHub. Tente novamente e permita os escopos solicitados.",
  github_state: "A sessão de autorização expirou. Tente entrar com GitHub novamente.",
  github_scope: "Autorização incompleta. O Fred precisa de repo, project e read:org.",
  github_exchange: "O GitHub não devolveu um token. Confira client ID, client secret e callback do OAuth App.",
  github_user: "Não consegui ler o usuário do GitHub.",
  github_failure: "Falha ao concluir o login GitHub.",
};

async function setupGithubLogin() {
  const params = new URLSearchParams(window.location.search);
  const errorCode = params.get("error");
  if (errorCode) {
    const detail = params.get("detail");
    githubError.textContent = `${OAUTH_ERRORS[errorCode] ?? "Falha no login GitHub."}${detail ? ` (${detail})` : ""}`;
  }
  try {
    const response = await fetch("/api/auth");
    const body = await response.json();
    if (body?.github?.enabled) {
      githubButton.hidden = false;
      githubNote.hidden = false;
      if (body.github.only) {
        form.hidden = true;
        const intro = document.getElementById("login-intro");
        if (intro) {
          intro.textContent =
            "O Fred é privado. Entre com GitHub para autorizar commit/push, issues, milestones e projects.";
        }
        const separator = document.getElementById("code-separator");
        if (separator) {
          separator.hidden = true;
          separator.style.display = "none";
        }
        const foot = document.getElementById("login-foot");
        if (foot) foot.hidden = true;
      }
      const scopes = Array.isArray(body.github.requiredScopes)
        ? body.github.requiredScopes.join(", ")
        : "repo, project, read:org";
      githubNote.textContent = `O GitHub pedirá autorização para ${scopes}. O token fica cifrado no servidor do Fred.`;
    } else {
      githubButton.hidden = true;
      githubNote.hidden = false;
      githubNote.innerHTML =
        'Login GitHub ainda não configurado. Entre com o código e crie um OAuth App em <a href="https://github.com/settings/applications/new" target="_blank" rel="noreferrer noopener">GitHub Developer Settings</a> com callback https://fred.teintinu.com/auth/github/callback.';
    }
  } catch {
    githubButton.hidden = true;
    githubNote.hidden = false;
    githubNote.textContent = "Não consegui consultar o login GitHub. Use o código de acesso.";
  }
}

setupGithubLogin();
