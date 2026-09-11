import { EditorView, basicSetup } from "codemirror";
import {
  Prec,
  EditorState,
  Compartment,
  StateField,
  StateEffect,
  RangeSet,
} from "@codemirror/state";
import {
  keymap,
  highlightTrailingWhitespace,
  lineNumberMarkers,
  GutterMarker,
  ViewPlugin,
} from "@codemirror/view";
import { indentLess, indentMore } from "@codemirror/commands";
import {
  openSearchPanel,
  searchPanelOpen,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
} from "@codemirror/search";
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

const APP_VERSION = "0.3.0";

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

const setBookmarksEffect = StateEffect.define();

class BookmarkMarker extends GutterMarker {
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-bookmark-marker";
    span.textContent = "◆";
    return span;
  }
  eq(other) {
    return other instanceof BookmarkMarker;
  }
}

function buildBookmarkRange(lines, doc) {
  const sorted = [...lines]
    .filter((n) => n >= 1 && n <= doc.lines)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return RangeSet.empty;
  const ranges = [];
  for (const n of sorted) {
    ranges.push(new BookmarkMarker().range(doc.line(n).from));
  }
  return RangeSet.of(ranges);
}

const bookmarksField = StateField.define({
  create: () => RangeSet.empty,
  update(value, tr) {
    let result = value.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setBookmarksEffect)) {
        result = buildBookmarkRange(e.value, tr.state.doc);
      }
    }
    return result;
  },
});

const bookmarksExtension = [
  bookmarksField,
  lineNumberMarkers.compute([bookmarksField], (state) =>
    state.field(bookmarksField),
  ),
];

/* ---------- Search panel styling & match count ---------- */

const searchPanelTheme = EditorView.theme({
  "& .cm-panel.cm-search": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "6px 8px",
    padding: "8px 10px",
    paddingRight: "26px",
    background: "var(--surface)",
    borderBottom: "1px solid var(--border)",
    color: "var(--text)",
    animation: "mnote-slide-down 0.16s ease",
  },
  "& .cm-panel.cm-search.cm-search-closing": {
    animation: "mnote-slide-up 0.15s ease forwards",
    pointerEvents: "none",
  },
  "& .cm-panel.cm-search .cm-textfield": {
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text)",
    borderRadius: "6px",
    padding: "5px 9px",
    fontSize: "13px",
    outline: "none",
    fontFamily: "inherit",
    margin: 0,
  },
  "& .cm-panel.cm-search .cm-textfield:focus": {
    borderColor: "var(--accent)",
  },
  "& .cm-panel.cm-search .cm-button": {
    background: "var(--surface-hover)",
    border: "1px solid var(--border)",
    borderRadius: "6px",
    color: "var(--text)",
    fontSize: "12px",
    padding: "5px 10px",
    cursor: "pointer",
    fontFamily: "inherit",
    margin: 0,
  },
  "& .cm-panel.cm-search .cm-button:hover": {
    background: "var(--accent)",
    color: "#ffffff",
    borderColor: "var(--accent)",
  },
  "& .cm-panel.cm-search label": {
    display: "inline-flex",
    alignItems: "center",
    gap: "3px",
    fontSize: "11px",
    color: "var(--text-muted)",
    margin: 0,
    whiteSpace: "nowrap",
  },
  "& .cm-panel.cm-search input[type=checkbox]": {
    accentColor: "var(--accent)",
    margin: 0,
  },
  "& .cm-panel.cm-search br": {
    flexBasis: "100%",
    width: 0,
    height: 0,
  },
  "& .cm-panel.cm-search [name=close]": {
    position: "absolute",
    top: "6px",
    right: "6px",
    background: "transparent",
    border: "none",
    color: "var(--text-muted)",
    fontSize: "16px",
    cursor: "pointer",
  },
  "& .cm-panel.cm-search [name=close]:hover": {
    color: "var(--text)",
  },
  "& .cm-search-count": {
    fontSize: "11px",
    color: "var(--text-muted)",
    background: "var(--surface-hover)",
    padding: "2px 9px",
    borderRadius: "10px",
    border: "1px solid var(--border)",
    lineHeight: "1.4",
    whiteSpace: "nowrap",
  },
  "& .cm-searchMatch": {
    backgroundColor: "rgba(74, 144, 226, 0.35)",
  },
  "& .cm-searchMatch-selected": {
    backgroundColor: "rgba(240, 101, 67, 0.55)",
  },
});

function countMatches(query, state) {
  if (!query.valid) return 0;
  const cursor = query.getCursor(state.doc, 0);
  let n = 0;
  while (!cursor.next().done) n++;
  return n;
}

const searchCountPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.view = view;
    }
    update(u) {
      if (!u.docChanged && !searchPanelOpen(u.state)) return;
      const panel = this.view.dom.querySelector(".cm-panel.cm-search");
      if (!panel) return;
      let countEl = panel.querySelector(".cm-search-count");
      if (!countEl) {
        countEl = document.createElement("span");
        countEl.className = "cm-search-count";
        const label = panel.querySelector("label");
        if (label) panel.insertBefore(countEl, label);
        else panel.appendChild(countEl);
      }
      const q = getSearchQuery(u.state);
      if (!q.search) {
        countEl.style.display = "none";
        return;
      }
      countEl.style.display = "";
      const n = countMatches(q, u.state);
      countEl.textContent = n === 1 ? "1 match" : `${n} matches`;
    }
    destroy() {}
  },
);

function animateSearchClose(view) {
  if (!searchPanelOpen(view.state)) return false;
  const panel = view.dom.querySelector(".cm-panel.cm-search");
  if (panel) {
    panel.classList.add("cm-search-closing");
    setTimeout(() => closeSearchPanel(view), 150);
  } else {
    closeSearchPanel(view);
  }
  return true;
}

let searchPanelCloseHooked = false;
function hookSearchPanelClose(view) {
  if (searchPanelCloseHooked) return;
  searchPanelCloseHooked = true;
  view.dom.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest(".cm-panel.cm-search [name=close]")) return;
      e.preventDefault();
      e.stopPropagation();
      animateSearchClose(view);
    },
    true,
  );
}

const editorExtensions = [
  basicSetup,
  editorTheme,
  searchPanelTheme,
  searchCountPlugin,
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
      {
        key: "Ctrl-g",
        run: () => {
          showGoToLine();
          return true;
        },
      },
      {
        key: "Ctrl-F2",
        run: () => {
          toggleBookmark();
          return true;
        },
      },
      {
        key: "F2",
        run: () => {
          nextBookmark(1);
          return true;
        },
        shift: () => {
          nextBookmark(-1);
          return true;
        },
      },
      {
        key: "Escape",
        scope: "editor search-panel",
        run: animateSearchClose,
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
const helpMenuEl = document.querySelector("#help-menu");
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
  if (view && activeId !== null) {
    const tab = getActiveTab();
    if (tab?.path) {
      tab.scrollTop = view.scrollDOM.scrollTop;
      tab.scrollLeft = view.scrollDOM.scrollLeft;
    }
  }
  const tabStates = {};
  for (const t of tabs) {
    if (!t.path) continue;
    const sel = t.state.selection.main;
    tabStates[t.path] = {
      anchor: sel.anchor,
      head: sel.head,
      scrollTop: t.scrollTop ?? 0,
      scrollLeft: t.scrollLeft ?? 0,
    };
  }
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
        bookmarks: Object.fromEntries(
          tabs.filter((t) => t.path).map((t) => [t.path, t.bookmarks]),
        ),
        tabStates,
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

function createTab({ path = null, title = null, content = "", bookmarks = [] } = {}) {
  const spacesCompartment = new Compartment();
  const wrapCompartment = new Compartment();
  const tab = {
    id: nextId++,
    path,
    title: title ?? (path ? baseName(path) : "Untitled"),
    savedContent: content,
    bookmarks: [],
    spacesCompartment,
    wrapCompartment,
    state: createState(content, [
      spacesCompartment.of(showSpaces ? highlightTrailingWhitespace() : []),
      wrapCompartment.of(wrapText ? EditorView.lineWrapping : []),
      ...bookmarksExtension,
    ]),
    autosaveTimer: null,
  };
  tabs.push(tab);
  if (!view) {
    view = new EditorView({ state: tab.state, parent: document.querySelector("#editor") });
    hookSearchPanelClose(view);
  }
  activateTab(tab.id);
  renderTabs();
  saveSettings();
  if (bookmarks.length) setTabBookmarks(tab, bookmarks);
  return tab;
}

function activateTab(id) {
  const tab = tabs.find((t) => t.id === id);
  if (!tab || !view) return;
  const prev = getActiveTab();
  if (prev && prev.id !== id) {
    prev.state = view.state;
    prev.scrollTop = view.scrollDOM.scrollTop;
    prev.scrollLeft = view.scrollDOM.scrollLeft;
    flushAutosave(prev);
  }
  activeId = id;
  view.setState(tab.state);
  if (tab.scrollTop) view.scrollDOM.scrollTop = tab.scrollTop;
  if (tab.scrollLeft) view.scrollDOM.scrollLeft = tab.scrollLeft;
  renderTabs();
  updateCounts();
  updateTitle();
  saveSettings();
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

/* ---------- Search & Navigation ---------- */

function jumpToLine(n) {
  const tab = getActiveTab();
  if (!tab || !view) return;
  const line = view.state.doc.line(Math.min(Math.max(1, n), view.state.doc.lines));
  view.dispatch({ selection: { anchor: line.from, head: line.to }, scrollIntoView: true });
  view.focus();
}

function showGoToLine() {
  const tab = getActiveTab();
  if (!tab || !view) return;
  const doc = view.state.doc;
  const current = doc.lineAt(view.state.selection.main.head).number;
  const overlay = document.createElement("div");
  overlay.className = "dialog-overlay";
  const box = document.createElement("div");
  box.className = "dialog-box dialog-goto";
  const tEl = document.createElement("div");
  tEl.className = "dialog-title";
  tEl.textContent = "Go to Line";
  const info = document.createElement("div");
  info.className = "dialog-message";
  info.textContent = `Line ${current} of ${doc.lines}`;
  const input = document.createElement("input");
  input.className = "prompt-input";
  input.type = "text";
  input.value = String(current);
  const actions = document.createElement("div");
  actions.className = "dialog-actions";
  const go = document.createElement("button");
  go.type = "button";
  go.className = "dialog-btn primary";
  go.textContent = "Go";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "dialog-btn";
  cancel.textContent = "Cancel";
  const close = (jump) => {
    overlay.remove();
    document.removeEventListener("keydown", onKey, true);
    if (jump) {
      const num = parseInt(input.value, 10);
      if (Number.isFinite(num)) jumpToLine(num);
      else view.focus();
    } else {
      view.focus();
    }
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close(false);
    }
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      close(true);
    } else if (e.key === "Escape") {
      close(false);
    }
  });
  go.addEventListener("click", () => close(true));
  cancel.addEventListener("click", () => close(false));
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close(false);
  });
  actions.append(cancel, go);
  box.append(tEl, info, input, actions);
  overlay.appendChild(box);
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(overlay);
  input.focus();
  input.select();
}

function revealCurrentInExplorer() {
  const tab = getActiveTab();
  if (tab?.path) revealItemInDir(tab.path).catch(() => {});
}

/* ---------- Bookmarks ---------- */

function setTabBookmarks(tab, lines) {
  const sorted = [...lines].sort((a, b) => a - b);
  tab.bookmarks = sorted;
  const effect = setBookmarksEffect.of(sorted);
  if (tab.id === activeId && view) {
    view.dispatch({ effects: effect });
  } else {
    tab.state = tab.state.update({ effects: effect }).state;
  }
  saveSettings();
}

function toggleBookmark() {
  const tab = getActiveTab();
  if (!tab || !view) return;
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  const set = new Set(tab.bookmarks);
  if (set.has(line)) set.delete(line);
  else set.add(line);
  setTabBookmarks(tab, [...set]);
}

function nextBookmark(dir) {
  const tab = getActiveTab();
  if (!tab || !view || !tab.bookmarks.length) return;
  const cur = view.state.doc.lineAt(view.state.selection.main.head).number;
  const bs = tab.bookmarks;
  const target =
    dir > 0
      ? bs.find((n) => n > cur) ?? bs[0]
      : [...bs].reverse().find((n) => n < cur) ?? bs[bs.length - 1];
  jumpToLine(target);
}

/* ---------- Command Palette ---------- */

let paletteEl = null;
let paletteInputEl = null;
let paletteListEl = null;
let paletteSelected = 0;
let paletteFiltered = [];

const SHORTCUT_SECTIONS = [
  { title: "File", rows: [["New Tab", "Ctrl+T"], ["Open Files...", "Ctrl+O"], ["Close Tab", "Ctrl+W"], ["Save", "Ctrl+S"], ["Save As...", "Ctrl+Shift+S"]] },
  { title: "Search & Navigation", rows: [["Find", "Ctrl+F"], ["Replace", "Ctrl+H"], ["Find Next", "F3"], ["Find Previous", "Shift+F3"], ["Go to Line", "Ctrl+G"], ["Command Palette", "Ctrl+Shift+P"]] },
  { title: "Bookmarks", rows: [["Toggle Bookmark", "Ctrl+F2"], ["Next Bookmark", "F2"], ["Previous Bookmark", "Shift+F2"]] },
  { title: "View", rows: [["Zoom In", "Ctrl+="], ["Zoom Out", "Ctrl+-"], ["Reset Zoom", "Ctrl+0"], ["Toggle Explorer", ""]] },
  { title: "Editing", rows: [["Move Line Up/Down", "Alt+↑/↓"], ["Delete Line", "Shift+Ctrl+K"], ["Select Next Occurrence", "Ctrl+D"], ["Toggle Comment", "Ctrl+/"], ["Insert Blank Line", "Ctrl+Enter"]] },
  { title: "General", rows: [["Undo", "Ctrl+Z"], ["Redo", "Ctrl+Y"], ["Select All", "Ctrl+A"]] },
];

function fuzzyMatch(q, text) {
  if (!q) return true;
  let qi = 0;
  for (const ch of text) {
    if (ch === q[qi]) qi++;
    if (qi === q.length) return true;
  }
  return false;
}

const commandRegistry = [
  { id: "new", label: "New Tab", hint: "Ctrl+T", run: () => createTab() },
  { id: "open", label: "Open Files...", hint: "Ctrl+O", run: openFilesFromDialog },
  { id: "save", label: "Save", hint: "Ctrl+S", run: saveCurrent },
  { id: "saveAs", label: "Save As...", hint: "Ctrl+Shift+S", run: saveAsCurrent },
  { id: "closeTab", label: "Close Tab", hint: "Ctrl+W", run: () => { const t = getActiveTab(); if (t) closeTab(t.id); } },
  { id: "find", label: "Find", hint: "Ctrl+F", run: () => view && openSearchPanel(view) },
  { id: "replace", label: "Replace", hint: "Ctrl+H", run: () => view && openSearchPanel(view) },
  { id: "findNext", label: "Find Next", hint: "F3", run: () => view && findNext(view) },
  { id: "findPrev", label: "Find Previous", hint: "Shift+F3", run: () => view && findPrevious(view) },
  { id: "gotoLine", label: "Go to Line...", hint: "Ctrl+G", run: showGoToLine },
  { id: "toggleBookmark", label: "Toggle Bookmark", hint: "Ctrl+F2", run: toggleBookmark },
  { id: "nextBookmark", label: "Next Bookmark", hint: "F2", run: () => nextBookmark(1) },
  { id: "prevBookmark", label: "Previous Bookmark", hint: "Shift+F2", run: () => nextBookmark(-1) },
  { id: "toggleExplorer", label: "Toggle Explorer", hint: "", run: toggleExplorer },
  { id: "toggleWrap", label: "Toggle Wrap Text", hint: "", run: () => setWrapText(!wrapText) },
  { id: "toggleSpaces", label: "Toggle Trailing Spaces", hint: "", run: () => setShowSpaces(!showSpaces) },
  { id: "zoomIn", label: "Zoom In", hint: "Ctrl+=", run: () => zoomBy(0.1) },
  { id: "zoomOut", label: "Zoom Out", hint: "Ctrl+-", run: () => zoomBy(-0.1) },
  { id: "zoomReset", label: "Reset Zoom", hint: "Ctrl+0", run: resetZoom },
  { id: "reveal", label: "Reveal File in Explorer", hint: "", run: revealCurrentInExplorer },
  { id: "shortcuts", label: "Keyboard Shortcuts", hint: "", run: showShortcuts },
  { id: "about", label: "About MNotes", hint: "", run: showAbout },
];

function buildPalette() {
  const overlay = document.createElement("div");
  overlay.className = "palette-overlay";
  const box = document.createElement("div");
  box.className = "palette";
  const input = document.createElement("input");
  input.className = "palette-input";
  input.type = "text";
  input.placeholder = "Type a command...";
  const list = document.createElement("div");
  list.className = "palette-list";
  box.append(input, list);
  overlay.appendChild(box);
  paletteInputEl = input;
  paletteListEl = list;
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeCommandPalette();
  });
  input.addEventListener("input", () => renderPalette(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeCommandPalette();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      movePalette(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      movePalette(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      runSelectedCommand();
    } else {
      e.stopPropagation();
    }
  });
  return overlay;
}

function renderPalette(query) {
  const q = query.trim().toLowerCase();
  paletteFiltered = commandRegistry.filter(
    (c) => fuzzyMatch(q, c.label.toLowerCase()) || (c.hint && c.hint.toLowerCase().includes(q)),
  );
  paletteListEl.innerHTML = "";
  if (paletteFiltered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "palette-empty";
    empty.textContent = "No commands found";
    paletteListEl.appendChild(empty);
    paletteSelected = 0;
    return;
  }
  paletteFiltered.forEach((c, i) => {
    const item = document.createElement("div");
    item.className = "palette-item";
    const label = document.createElement("span");
    label.textContent = c.label;
    item.appendChild(label);
    if (c.hint) {
      const hint = document.createElement("span");
      hint.className = "palette-hint";
      hint.textContent = c.hint;
      item.appendChild(hint);
    }
    item.addEventListener("click", () => runCommand(c));
    item.addEventListener("mousemove", () => {
      paletteSelected = i;
      paintPalette();
    });
    paletteListEl.appendChild(item);
  });
  paletteSelected = 0;
  paintPalette();
}

function paintPalette() {
  [...paletteListEl.children].forEach((el, i) =>
    el.classList.toggle("selected", i === paletteSelected),
  );
}

function movePalette(d) {
  if (!paletteFiltered.length) return;
  paletteSelected = (paletteSelected + d + paletteFiltered.length) % paletteFiltered.length;
  paintPalette();
}

function runSelectedCommand() {
  if (paletteFiltered[paletteSelected]) runCommand(paletteFiltered[paletteSelected]);
}

function runCommand(c) {
  closeCommandPalette();
  c.run();
}

function openCommandPalette() {
  if (!paletteEl) paletteEl = buildPalette();
  paletteEl.hidden = false;
  paletteInputEl.value = "";
  renderPalette("");
  paletteInputEl.focus();
}

function closeCommandPalette() {
  if (paletteEl) paletteEl.hidden = true;
}

function toggleCommandPalette() {
  if (paletteEl && !paletteEl.hidden) closeCommandPalette();
  else openCommandPalette();
}

/* ---------- Shortcuts & About ---------- */

function showModal(title, bodyBuilder, opts = {}) {
  const overlay = document.createElement("div");
  overlay.className = "dialog-overlay";
  const box = document.createElement("div");
  box.className = "dialog-box";
  if (!opts.noTitle) {
    const tEl = document.createElement("div");
    tEl.className = "dialog-title";
    tEl.textContent = title;
    box.appendChild(tEl);
  }
  bodyBuilder(box);
  const actions = document.createElement("div");
  actions.className = "dialog-actions";
  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey, true);
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "dialog-btn primary";
  ok.textContent = "Close";
  ok.addEventListener("click", close);
  actions.appendChild(ok);
  box.appendChild(actions);
  overlay.appendChild(box);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(overlay);
  ok.focus();
}

function showShortcuts() {
  showModal("Keyboard Shortcuts", (box) => {
    const content = document.createElement("div");
    content.className = "shortcuts";
    for (const section of SHORTCUT_SECTIONS) {
      const h = document.createElement("div");
      h.className = "shortcuts-section";
      h.textContent = section.title;
      content.appendChild(h);
      for (const [label, hint] of section.rows) {
        const row = document.createElement("div");
        row.className = "shortcuts-row";
        const l = document.createElement("span");
        l.textContent = label;
        row.appendChild(l);
        if (hint) {
          const k = document.createElement("kbd");
          k.className = "shortcuts-key";
          k.textContent = hint;
          row.appendChild(k);
        }
        content.appendChild(row);
      }
    }
    box.appendChild(content);
  });
}

function showAbout() {
  showModal("About MNotes", (box) => {
    const content = document.createElement("div");
    content.innerHTML = `
      <div class="about">
        <div class="about-logo">M</div>
        <div class="about-name">MNotes</div>
        <div class="about-version">Version ${APP_VERSION}</div>
        <div class="about-divider"></div>
        <div class="about-desc">Simple like Notepad. Powerful like a modern editor.</div>
        <div class="about-divider"></div>
        <div class="about-tech"><b>Tauri 2</b> &middot; <b>Rust</b> &middot; <b>CodeMirror 6</b> &middot; <b>SQLite</b></div>
        <div class="about-tech">Windows App</div>
      </div>
    `;
    box.appendChild(content);
  }, { noTitle: true });
}

/* ---------- Session restore ---------- */

async function restoreSession() {
  const s = loadSettings();
  const savedBookmarks = s.bookmarks ?? {};
  const savedTabStates = s.tabStates ?? {};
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
    const opened = tabs.find((t) => t.path === p);
    if (!opened) continue;
    const ts = savedTabStates[p];
    if (ts) {
      opened.scrollTop = ts.scrollTop ?? 0;
      opened.scrollLeft = ts.scrollLeft ?? 0;
      if (ts.anchor != null) {
        const docLen = opened.state.doc.length;
        const anchor = Math.min(Math.max(ts.anchor, 0), docLen);
        const head =
          ts.head != null ? Math.min(Math.max(ts.head, 0), docLen) : anchor;
        opened.state = opened.state
          .update({ selection: { anchor, head } })
          .state;
      }
    }
    if (Array.isArray(savedBookmarks[p])) {
      setTabBookmarks(opened, savedBookmarks[p]);
    }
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
  saveSettings();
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
  } else if (key === "p" && event.shiftKey) {
    event.preventDefault();
    toggleCommandPalette();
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
document.querySelector("#btn-find").addEventListener("click", () => {
  if (view) openSearchPanel(view);
});
document.querySelector("#btn-help").addEventListener("click", (e) => {
  e.stopPropagation();
  closeMenu(recentMenuEl);
  closeMenu(settingsMenuEl);
  helpMenuEl.classList.toggle("open");
});
document.querySelector("#help-shortcuts").addEventListener("click", () => {
  closeMenu(helpMenuEl);
  showShortcuts();
});
document.querySelector("#help-about").addEventListener("click", () => {
  closeMenu(helpMenuEl);
  showAbout();
});
document.querySelector("#btn-explorer-folder").addEventListener("click", chooseFolder);
document.querySelector("#btn-explorer-up").addEventListener("click", explorerUp);
document.querySelector("#btn-explorer-refresh").addEventListener("click", refreshExplorer);
btnZoomOut.addEventListener("click", () => zoomBy(-0.1));
btnZoomIn.addEventListener("click", () => zoomBy(0.1));
btnZoomReset.addEventListener("click", resetZoom);
settingsMenuEl.addEventListener("click", (e) => e.stopPropagation());
helpMenuEl.addEventListener("click", (e) => e.stopPropagation());
document.addEventListener("click", () => {
  closeMenu(recentMenuEl);
  closeMenu(settingsMenuEl);
  closeMenu(helpMenuEl);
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