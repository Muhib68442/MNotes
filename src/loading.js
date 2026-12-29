const editorEl = document.querySelector("#editor");

const overlay = document.createElement("div");
overlay.id = "editor-loading";
overlay.setAttribute("role", "status");
overlay.setAttribute("aria-live", "polite");

const box = document.createElement("div");
box.className = "loading-box";

const spinner = document.createElement("span");
spinner.className = "loading-spinner";
spinner.setAttribute("aria-hidden", "true");

const labelEl = document.createElement("span");
labelEl.className = "loading-label";

box.append(spinner, labelEl);
overlay.appendChild(box);
editorEl?.appendChild(overlay);

const tokens = new Map();
let showTimer = null;
let visible = false;

function currentLabel() {
  let label = "Loading\u2026";
  for (const value of tokens.values()) label = value;
  return label;
}

function show() {
  showTimer = null;
  if (!tokens.size) return;
  labelEl.textContent = currentLabel();
  overlay.classList.add("visible");
  visible = true;
}

function hide() {
  if (!visible) return;
  overlay.classList.remove("visible");
  visible = false;
}

export function beginLoading(label = "Loading\u2026") {
  const token = Symbol(label);
  tokens.set(token, label);
  if (visible) {
    labelEl.textContent = currentLabel();
  } else if (!showTimer) {
    // Delay slightly so small files don't flash the overlay.
    showTimer = setTimeout(show, 150);
  }
  return token;
}

export function endLoading(token) {
  if (!token || !tokens.has(token)) return;
  tokens.delete(token);
  if (tokens.size === 0) {
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
    hide();
  } else if (visible) {
    labelEl.textContent = currentLabel();
  }
}
