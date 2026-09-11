import { EditorView, basicSetup } from "codemirror";
import { Prec, EditorState, Compartment } from "@codemirror/state";
import { keymap, highlightTrailingWhitespace } from "@codemirror/view";
import { indentLess, indentMore } from "@codemirror/commands";
import { indentUnit } from "@codemirror/language";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  open as openDialog,
  save as saveDialog,
  message,
} from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";

const appWindow = getCurrentWindow();
const webview = getCurrentWebview();

const TEXT_FILTERS = [
  { name: "Text Files", extensions: ["txt"] },
  { name: "All Files", extensions: ["*"] },
];

const AUTO_SAVE_DELAY_MS = 1200;

const INDENT = "    ";

const editorTheme = EditorView.theme(
  {
    ".cm-selectionBackground": {
      backgroundColor: "var(--selection)",
    },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": {
      backgroundColor: "var(--selection)",
    },
    ".cm-content": {
      caretColor: "var(--editor-fg)",
    },
  },
  { dark: false },
);

const editorExtensions = [
  basicSetup,
  editorTheme,
  indentUnit.of(INDENT),
  EditorState.tabSize.of(4),
  Prec.highest(
    keymap.of([
      {
        key: "Tab",
        run: ({ state, dispatch }) => {
          if (state.selection.ranges.some((r) => !r.empty)) {
            return indentMore(state, dispatch);
          }
          dispatch(state.replaceSelection(INDENT));
          return true;
        },
      },
      {
        key: "Shift-Tab",
        run: indentLess,
      },
    ]),
  ),
  EditorView.updateListener.of((update) => {
    const tab = getActiveTab();
    if (!tab) return;
    tab.state = update.state;
    if (update.docChanged) {
      updateCounts();
      updateTitle();
      scheduleAutosave(tab);
    }
  }),
];

const tabsEl = document.querySelector("#tabs");
const lineEl = document.querySelector("#status-line");
const wordEl = document.querySelector("#status-words");
const charEl = document.querySelector("#status-chars");
const fileEl = document.querySelector("#status-file");
const recentMenuEl = document.querySelector("#recent-menu");
const settingsMenuEl = document.querySelector("#settings-menu");
const explorerEl = document.querySelector("#explorer");
const explorerPathEl = document.querySelector("#explorer-path");
const explorerListEl = document.querySelector("#explorer-list");
const btnExplorerUp = document.querySelector("#btn-explorer-up");
const btnExplorerRefresh = document.querySelector("#btn-explorer-refresh");
const autoSaveToggle = document.querySelector("#autosave-toggle");
const wrapToggle = document.querySelector("#wrap-toggle");
const showSpacesToggle = document.querySelector("#show-spaces-toggle");
const zoomValueEl = document.querySelector("#zoom-value");
const btnZoomOut = document.querySelector("#btn-zoom-out");
const btnZoomIn = document.querySelector("#btn-zoom-in");
const btnZoomReset = document.querySelector("#btn-zoom-reset");

let tabs = [];
let activeId = null;
let nextId = 1;
let view = null;

let autoSaveEnabled = true;
let wrapText = false;
let showSpaces = false;
let zoom = 1;
let recentFiles = [];
let currentDir = null;
let directoryListing = null;

const SETTINGS_KEY = "mnote.settings";

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        autoSave: autoSaveEnabled,
        wrapText,
        showSpaces,
        zoom,
        folder: currentDir,
        explorerOpen: !explorerEl.classList.contains("collapsed"),
        openTabs: tabs.map((t) => t.path).filter(Boolean),
        activePath: getActiveTab()?.path ?? null,
      }),
    );
  } catch {
    // ignore
  }
}

const clampZoom = (z) => Math.min(2, Math.max(0.5, Math.round(z * 10) / 10));

function applyZoom() {
  document.documentElement.style.setProperty("--editor-zoom", String(zoom));
  zoomValueEl.textContent = `${Math.round(zoom * 100)}%`;
}

function zoomBy(delta) {
  zoom = clampZoom(zoom + delta);
  applyZoom();
  saveSettings();
}

function resetZoom() {
  zoom = 1;
  applyZoom();
  saveSettings();
}

const settings = loadSettings();
autoSaveEnabled = settings.autoSave !== false;
wrapText = settings.wrapText === true;
showSpaces = settings.showSpaces === true;
zoom = clampZoom(settings.zoom ?? 1);
autoSaveToggle.checked = autoSaveEnabled;
wrapToggle.checked = wrapText;
showSpacesToggle.checked = showSpaces;
applyZoom();
if (settings.explorerOpen === true) {
  explorerEl.classList.remove("collapsed");
}

const baseName = (path) => path.split(/[\\/]/).filter(Boolean).pop() || path;

function getActiveTab() {
  return tabs.find((t) => t.id === activeId) ?? null;
}

function getDoc() {
  return view?.state.doc.toString() ?? "";
}

function isDirty(tab) {
  return !tab || tab.state.doc.toString() !== tab.savedContent;
}

function createState(content, extraExtensions = []) {
  return EditorState.create({
    doc: content,
    extensions: [...editorExtensions, ...extraExtensions],
  });
}

function createTab({ path = null, title = null, content = "" } = {}) {
  const spacesCompartment = new Compartment();
  const wrapCompartment = new Compartment();
  const tab = {
    id: nextId++,
    path,
    title: title ?? (path ? baseName(path) : "Untitled"),
    savedContent: content,
    spacesCompartment,
    wrapCompartment,
    state: createState(content, [
      spacesCompartment.of(showSpaces ? highlightTrailingWhitespace() : []),
      wrapCompartment.of(wrapText ? EditorView.lineWrapping : []),
    ]),
    autosaveTimer: null,
  };
  tabs.push(tab);
  if (!view) {
    view = new EditorView({ state: tab.state, parent: document.querySelector("#editor") });
  }
  activateTab(tab.id);
  renderTabs();
  saveSettings();
  return tab;
}

function activateTab(id) {
  const tab = tabs.find((t) => t.id === id);
  if (!tab || !view) return;
  const prev = getActiveTab();
  if (prev && prev.id !== id) {
    prev.state = view.state;
    flushAutosave(prev);
  }
  activeId = id;
  view.setState(tab.state);
  renderTabs();
  updateCounts();
  updateTitle();
}

async function closeTab(id) {
  const tab = tabs.find((t) => t.id === id);
  if (!tab) return;
  if (isDirty(tab)) {
    const action = await showUnsavedDialog(tab.title);
    if (action === "cancel") return;
    if (action === "save") {
      if (!(await saveTab(tab))) return;
    }
  }
  clearTimeout(tab.autosaveTimer);
  const idx = tabs.indexOf(tab);
  tabs.splice(idx, 1);
  if (tabs.length === 0) {
    createTab();
    return;
  }
  if (activeId === id) {
    activateTab(tabs[Math.min(idx, tabs.length - 1)].id);
  } else {
    renderTabs();
  }
  saveSettings();
}

function renderTabs() {
  tabsEl.innerHTML = "";
  for (const tab of tabs) {
    const el = document.createElement("div");
    el.className = "tab" + (tab.id === activeId ? " active" : "");

    const dirty = document.createElement("span");
    dirty.className = "tab-dirty" + (isDirty(tab) ? "" : " hidden");
    dirty.textContent = "•";
    el.appendChild(dirty);

    const label = document.createElement("span");
    label.className = "tab-title";
    label.textContent = tab.title;
    label.title = tab.path ?? tab.title;
    label.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      startTabRename(tab, label);
    });
    el.appendChild(label);

    const close = document.createElement("button");
    close.className = "tab-close";
    close.type = "button";
    close.title = "Close tab (Ctrl+W)";
    close.textContent = "×";
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      closeTab(tab.id);
    });
    el.appendChild(close);

    el.addEventListener("click", () => activateTab(tab.id));
    tabsEl.appendChild(el);
  }
}

function startTabRename(tab, labelEl) {
  const input = document.createElement("input");
  input.className = "rename-input";
  input.value = tab.title;
  input.maxLength = 200;
  labelEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (commit) => {
    if (done) return;
    done = true;
    if (commit) {
      const name = input.value.trim();
      if (name) {
        if (tab.path) {
          await renamePath(tab.path, name);
        } else {
          tab.title = name;
        }
      }
    }
    renderTabs();
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") finish(true);
    else if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

function updateCounts() {
  const text = getDoc();
  const chars = text.length;
  const words = text.trim() === "" ? 0 : text.trim().split(/\s+/).length;
  const lines = view?.state.doc.lines ?? 1;
  lineEl.textContent = `${lines} ${lines === 1 ? "line" : "lines"}`;
  wordEl.textContent = `${words} ${words === 1 ? "word" : "words"}`;
  charEl.textContent = `${chars} ${chars === 1 ? "char" : "chars"}`;
}

function updateTitle() {
  const tab = getActiveTab();
  if (!tab) return;
  const dirty = isDirty(tab);
  fileEl.textContent = tab.path ?? "—";
  fileEl.title = tab.path ?? "";
  appWindow.setTitle(`${tab.title}${dirty ? " •" : ""} — MNotes`);
}

/* ---------- Autosave ---------- */

function scheduleAutosave(tab) {
  if (!autoSaveEnabled || !tab.path) return;
  clearTimeout(tab.autosaveTimer);
  tab.autosaveTimer = setTimeout(() => autosave(tab), AUTO_SAVE_DELAY_MS);
}

function flushAutosave(tab) {
  if (!tab) return;
  clearTimeout(tab.autosaveTimer);
  if (autoSaveEnabled && tab.path && isDirty(tab)) {
    autosave(tab);
  }
}

async function autosave(tab) {
  if (!tab.path || !isDirty(tab)) return;
  const content = tab.state.doc.toString();
  try {
    await invoke("write_text_file", { path: tab.path, content });
    if (tab.state.doc.toString() === content) {
      tab.savedContent = content;
      renderTabs();
      updateTitle();
    }
  } catch {
    // Silent on auto-save failure; the dirty marker remains.
  }
}

/* ---------- File operations ---------- */

async function openFileByPath(path, silent = false) {
  const existing = tabs.find((t) => t.path === path);
  if (existing) {
    activateTab(existing.id);
    return;
  }
  try {
    const content = await invoke("read_text_file", { path });
    createTab({ path, content });
    invoke("add_recent_file", { path }).catch(() => {});
    refreshRecentMenu();
  } catch (error) {
    if (!silent) {
      await message(String(error), { title: "Open File", kind: "error" });
    }
  }
}

async function openFilesFromDialog() {
  const selected = await openDialog({ multiple: true, filters: TEXT_FILTERS });
  if (!selected) return;
  const paths = Array.isArray(selected) ? selected : [selected];
  for (const p of paths) {
    await openFileByPath(p);
  }
}

async function saveToPath(tab, path) {
  clearTimeout(tab.autosaveTimer);
  const content = tab.state.doc.toString();
  try {
    await invoke("write_text_file", { path, content });
  } catch (error) {
    await message(String(error), { title: "Save File", kind: "error" });
    return false;
  }
  tab.path = path;
  tab.title = baseName(path);
  tab.savedContent = content;
  invoke("add_recent_file", { path }).catch(() => {});
  renderTabs();
  updateCounts();
  updateTitle();
  refreshRecentMenu();
  saveSettings();
  return true;
}

async function saveCurrent() {
  const tab = getActiveTab();
  if (!tab) return;
  if (tab.path) {
    await saveToPath(tab, tab.path);
  } else {
    await saveAsCurrent();
  }
}

async function saveAsCurrent() {
  const tab = getActiveTab();
  if (!tab) return;
  const selected = await saveDialog({
    defaultPath: tab.path ?? "untitled.txt",
    filters: TEXT_FILTERS,
  });
  if (!selected) return;
  await saveToPath(tab, selected);
}

async function saveTab(tab) {
  if (tab.path) {
    return saveToPath(tab, tab.path);
  }
  const selected = await saveDialog({
    defaultPath: `${tab.title}.txt`,
    filters: TEXT_FILTERS,
  });
  if (!selected) return false;
  return saveToPath(tab, selected);
}

/* ---------- Rename ---------- */

function updateTabsAfterRename(oldPath, newPath) {
  let changed = false;
  for (const tab of tabs) {
    if (!tab.path) continue;
    if (tab.path === oldPath) {
      tab.path = newPath;
      changed = true;
    } else if (
      tab.path.startsWith(oldPath + "\\") ||
      tab.path.startsWith(oldPath + "/")
    ) {
      tab.path = newPath + tab.path.slice(oldPath.length);
      changed = true;
    }
    if (changed) tab.title = baseName(tab.path);
  }
  if (changed) renderTabs();
}

async function renamePath(oldPath, newName) {
  const trimmed = newName.trim();
  if (!trimmed || trimmed === baseName(oldPath)) return true;
  try {
    const newPath = await invoke("rename_path", {
      oldPath,
      newName: trimmed,
    });
    updateTabsAfterRename(oldPath, newPath);
    if (currentDir) refreshExplorer();
    refreshRecentMenu();
    saveSettings();
    return true;
  } catch (error) {
    await message(String(error), { title: "Rename", kind: "error" });
    return false;
  }
}

/* ---------- Recent files ---------- */

async function refreshRecentMenu() {
  try {
    recentFiles = await invoke("get_recent_files");
  } catch {
    recentFiles = [];
  }
  renderRecentMenu();
}

function renderRecentMenu() {
  recentMenuEl.innerHTML = "";
  if (recentFiles.length === 0) {
    const empty = document.createElement("div");
    empty.className = "menu-empty";
    empty.textContent = "No recent files";
    recentMenuEl.appendChild(empty);
    return;
  }
  for (const item of recentFiles) {
    const row = document.createElement("div");
    row.className = "menu-item";
    const name = document.createElement("span");
    name.className = "menu-item-name";
    name.textContent = item.name;
    const path = document.createElement("span");
    path.className = "menu-item-path";
    path.textContent = item.path;
    row.appendChild(name);
    row.appendChild(path);
    row.addEventListener("click", () => {
      closeMenu(recentMenuEl);
      openFileByPath(item.path);
    });
    recentMenuEl.appendChild(row);
  }
  const clear = document.createElement("div");
  clear.className = "menu-item menu-clear";
  clear.textContent = "Clear recent files";
  clear.addEventListener("click", async () => {
    closeMenu(recentMenuEl);
    try {
      await invoke("clear_recent_files");
    } catch {
      // ignore
    }
    await refreshRecentMenu();
  });
  recentMenuEl.appendChild(clear);
}

function openMenu(el) {
  el.classList.add("open");
}

function closeMenu(el) {
  el.classList.remove("open");
}

function toggleRecentMenu() {
  if (recentMenuEl.classList.contains("open")) {
    closeMenu(recentMenuEl);
  } else {
    openMenu(recentMenuEl);
    refreshRecentMenu();
  }
}

/* ---------- Settings ---------- */

function setShowSpaces(enabled) {
  showSpaces = enabled;
  saveSettings();
  const ext = enabled ? highlightTrailingWhitespace() : [];
  for (const tab of tabs) {
    tab.state = tab.state.update({
      effects: tab.spacesCompartment.reconfigure(ext),
    }).state;
    if (tab.id === activeId && view) view.setState(tab.state);
  }
}

function setWrapText(enabled) {
  wrapText = enabled;
  saveSettings();
  for (const tab of tabs) {
    tab.state = tab.state.update({
      effects: tab.wrapCompartment.reconfigure(
        enabled ? EditorView.lineWrapping : [],
      ),
    }).state;
    if (tab.id === activeId && view) view.setState(tab.state);
  }
}

/* ---------- File explorer ---------- */

async function chooseFolder() {
  const dir = await openDialog({ directory: true, multiple: false });
  if (typeof dir === "string") {
    currentDir = dir;
    await refreshExplorer();
    saveSettings();
  }
}

async function refreshExplorer() {
  if (!currentDir) return;
  try {
    directoryListing = await invoke("list_directory", { path: currentDir });
    renderExplorer();
  } catch (error) {
    await message(String(error), { title: "Explorer", kind: "error" });
  }
}

function renderExplorer() {
  explorerPathEl.textContent = directoryListing.path;
  explorerPathEl.title = directoryListing.path;
  btnExplorerUp.disabled = !directoryListing.parent;
  btnExplorerRefresh.disabled = false;
  explorerListEl.innerHTML = "";
  for (const entry of directoryListing.entries) {
    const row = document.createElement("div");
    row.className = "explorer-item" + (entry.isDir ? " dir" : " file");
    row.textContent = (entry.isDir ? "\u25B8 " : "  ") + entry.name;
    row.title = entry.path;
    row.addEventListener("click", () => {
      if (entry.isDir) {
        currentDir = entry.path;
        refreshExplorer();
        saveSettings();
      } else {
        openFileByPath(entry.path);
      }
    });
    row.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      startExplorerRename(row, entry);
    });
    explorerListEl.appendChild(row);
  }
}

function startExplorerRename(rowEl, entry) {
  const input = document.createElement("input");
  input.className = "rename-input";
  input.value = entry.name;
  input.maxLength = 200;
  rowEl.replaceChildren(input);
  input.addEventListener("click", (e) => e.stopPropagation());
  input.focus();
  input.select();
  let done = false;
  const finish = async (commit) => {
    if (done) return;
    done = true;
    const name = input.value.trim();
    if (commit && name && name !== entry.name) {
      const ok = await renamePath(entry.path, name);
      if (!ok) refreshExplorer();
    } else {
      refreshExplorer();
    }
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") finish(true);
    else if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

async function explorerUp() {
  if (directoryListing?.parent) {
    currentDir = directoryListing.parent;
    await refreshExplorer();
    saveSettings();
  }
}

function toggleExplorer() {
  explorerEl.classList.toggle("collapsed");
  saveSettings();
}

/* ---------- Session restore ---------- */

async function restoreSession() {
  const s = loadSettings();
  if (s.folder) {
    currentDir = s.folder;
    await refreshExplorer();
  }
  const paths = Array.isArray(s.openTabs) ? s.openTabs : [];
  if (paths.length === 0) {
    createTab();
    return;
  }
  for (const p of paths) {
    await openFileByPath(p, true);
  }
  const active = s.activePath ? tabs.find((t) => t.path === s.activePath) : null;
  if (active) {
    activateTab(active.id);
  }
}

/* ---------- Drag & drop ---------- */

webview.onDragDropEvent((event) => {
  if (event.payload.type === "drop") {
    for (const p of event.payload.paths) {
      openFileByPath(p);
    }
  }
});

/* ---------- Window close guard ---------- */

appWindow.onCloseRequested(async (event) => {
  const dirtyTabs = tabs.filter((t) => isDirty(t));
  if (dirtyTabs.length === 0) return;
  const action = await showUnsavedDialog(
    dirtyTabs.length === 1 ? dirtyTabs[0].title : null,
  );
  if (action === "cancel") {
    event.preventDefault();
    return;
  }
  if (action === "save") {
    for (const t of dirtyTabs) {
      if (!(await saveTab(t))) {
        event.preventDefault();
        return;
      }
    }
  }
});

/* ---------- Custom dialog ---------- */

function showUnsavedDialog(name) {
  return showAppDialog({
    title: "Unsaved Changes",
    message: name
      ? `"${name}" has unsaved changes. What would you like to do?`
      : "Some open files have unsaved changes. What would you like to do?",
    buttons: [
      { label: "Save", value: "save", variant: "primary" },
      { label: "Don't Save", value: "discard" },
      { label: "Cancel", value: "cancel" },
    ],
  });
}

function showAppDialog({ title, message: text, buttons }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "dialog-overlay";
    const box = document.createElement("div");
    box.className = "dialog-box";
    const tEl = document.createElement("div");
    tEl.className = "dialog-title";
    tEl.textContent = title;
    const mEl = document.createElement("div");
    mEl.className = "dialog-message";
    mEl.textContent = text;
    const actions = document.createElement("div");
    actions.className = "dialog-actions";
    const close = (value) => {
      overlay.remove();
      document.removeEventListener("keydown", onKey, true);
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close("cancel");
      }
    };
    buttons.forEach((b, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dialog-btn" + (b.variant === "primary" ? " primary" : "");
      btn.textContent = b.label;
      btn.addEventListener("click", () => close(b.value));
      actions.appendChild(btn);
      if (i === 0) btn.focus();
    });
    box.append(tEl, mEl, actions);
    overlay.appendChild(box);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close("cancel");
    });
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(overlay);
  });
}

/* ---------- Shortcuts ---------- */

window.addEventListener("keydown", (event) => {
  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return;
  const key = event.key.toLowerCase();
  if (key === "t") {
    event.preventDefault();
    createTab();
  } else if (key === "n") {
    event.preventDefault();
    createTab();
  } else if (key === "w") {
    event.preventDefault();
    const tab = getActiveTab();
    if (tab) closeTab(tab.id);
  } else if (key === "o") {
    event.preventDefault();
    openFilesFromDialog();
  } else if (key === "=" || key === "+") {
    event.preventDefault();
    zoomBy(0.1);
  } else if (key === "-") {
    event.preventDefault();
    zoomBy(-0.1);
  } else if (key === "0") {
    event.preventDefault();
    resetZoom();
  } else if (key === "s") {
    event.preventDefault();
    if (event.shiftKey) {
      saveAsCurrent();
    } else {
      saveCurrent();
    }
  }
});

/* ---------- Wiring ---------- */

document.querySelector("#btn-new").addEventListener("click", () => createTab());
document.querySelector("#btn-new-tab").addEventListener("click", () => createTab());
document.querySelector("#btn-open").addEventListener("click", openFilesFromDialog);
document.querySelector("#btn-save").addEventListener("click", saveCurrent);
document.querySelector("#btn-save-as").addEventListener("click", saveAsCurrent);
document.querySelector("#btn-recent").addEventListener("click", (e) => {
  e.stopPropagation();
  closeMenu(settingsMenuEl);
  toggleRecentMenu();
});
document.querySelector("#btn-settings").addEventListener("click", (e) => {
  e.stopPropagation();
  closeMenu(recentMenuEl);
  settingsMenuEl.classList.toggle("open");
});
document.querySelector("#btn-explorer").addEventListener("click", toggleExplorer);
document.querySelector("#btn-explorer-folder").addEventListener("click", chooseFolder);
document.querySelector("#btn-explorer-up").addEventListener("click", explorerUp);
document.querySelector("#btn-explorer-refresh").addEventListener("click", refreshExplorer);
btnZoomOut.addEventListener("click", () => zoomBy(-0.1));
btnZoomIn.addEventListener("click", () => zoomBy(0.1));
btnZoomReset.addEventListener("click", resetZoom);
settingsMenuEl.addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", () => {
  closeMenu(recentMenuEl);
  closeMenu(settingsMenuEl);
});
fileEl.addEventListener("click", () => {
  const tab = getActiveTab();
  if (tab?.path) {
    revealItemInDir(tab.path).catch(() => {});
  }
});
autoSaveToggle.addEventListener("change", () => {
  autoSaveEnabled = autoSaveToggle.checked;
  saveSettings();
});
wrapToggle.addEventListener("change", () => {
  setWrapText(wrapToggle.checked);
});
showSpacesToggle.addEventListener("change", () => {
  setShowSpaces(showSpacesToggle.checked);
});

restoreSession();
refreshRecentMenu();