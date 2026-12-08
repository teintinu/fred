const form = document.querySelector("#login-form");
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const code = document.querySelector("#code").value;
  const response = await fetch("/api/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (response.ok) {
    location.href = "/";
    return;
  }
  document.querySelector("#login-error").textContent = "Código inválido.";
});
