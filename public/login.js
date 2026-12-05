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
