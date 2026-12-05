document.querySelectorAll("[data-like]").forEach((button) => {
  button.addEventListener("click", () => {
    const pressed = button.getAttribute("aria-pressed") === "true";
    const base = Number(button.getAttribute("data-base") || "12");
    button.setAttribute("aria-pressed", String(!pressed));
    button.textContent = pressed ? `♡ ${base}` : `♥ ${base + 1}`;
  });
});

function note(message) {
  let element = document.getElementById("proto-note");
  if (!element) {
    element = document.createElement("div");
    element.id = "proto-note";
    element.style.cssText =
      "position:fixed;left:50%;bottom:14px;transform:translateX(-50%);padding:7px 12px;border-radius:999px;background:rgba(12,20,27,.95);border:1px solid rgba(255,255,255,.14);font-size:11px;color:#8ea3b0;z-index:9";
    document.body.appendChild(element);
  }
  element.textContent = message;
  window.setTimeout(() => {
    element.textContent = "";
  }, 2200);
}

document.querySelectorAll("[data-toast]").forEach((button) => {
  button.addEventListener("click", () => note("Ação simulada neste protótipo descartável."));
});
