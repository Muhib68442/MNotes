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
import { indentUnit, foldGutter, foldKeymap } from "@codemirror/language";
import { markdown as markdownLang } from "@codemirror/lang-markdown";
import { json as jsonLang } from "@codemirror/lang-json";
import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  open as openDialog,
  save as saveDialog,
  message,
} from "@tauri-apps/plugin-dialog";
import { revealItemInDir, openUrl } from "@tauri-apps/plugin-opener";
import appLogo from "./assets/logo.png";
import { initPDFModule, activatePdfTab, deactivatePdfTab, releasePdfTab } from "./pdf-view.js";
import { beginLoading, endLoading } from "./loading.js";
import {
  initImageView,
  activateImageTab,
  deactivateImageTab,
  releaseImageTab,
  saveCurrentImage,
  saveImageAs,
  isImagePath,
} from "./image-view.js";

const APP_VERSION = "1.1.1";

const appWindow = getCurrentWindow();
const webview = getCurrentWebview();

const TEXT_FILTERS = [
  { name: "Text Files", extensions: ["txt", "md", "json", "php"] },
  { name: "All Files", extensions: ["*"] },
];

const IMAGE_FILTERS = [{ name: "Images", extensions: ["jpg", "jpeg", "png"] }];

const OPEN_FILTERS = [
  {
    name: "Supported Files",
    extensions: ["txt", "md", "json", "php", "jpg", "jpeg", "png", "pdf"],
  },
  { name: "Text Files", extensions: ["txt", "md", "json", "php"] },
  { name: "Images", extensions: ["jpg", "jpeg", "png"] },
  { name: "PDF Files", extensions: ["pdf"] },
  { name: "All Files", extensions: ["*"] },
];

const AUTO_SAVE_DELAY_MS = 1200;

const INDENT = "    ";

const MD_EXTENSIONS = new Set(["md", "markdown", "mdown", "mkd"]);
const isMarkdownPath = (p) =>
  p && MD_EXTENSIONS.has(p.split(".").pop().toLowerCase());

const JSON_EXTENSIONS = new Set(["json", "jsonc", "geojson"]);
const isJsonPath = (p) =>
  p && JSON_EXTENSIONS.has(p.split(".").pop().toLowerCase());

const escapeHtml = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const dirname = (p) => {
  const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  return i === -1 ? "" : p.slice(0, i);
};

const joinPath = (dir, name) => dir + "\\" + name;

const mdRenderer = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  highlight(code, lang) {
    const cls = lang ? ` class="language-${escapeHtml(lang.trim())}"` : "";
    return `<pre><code${cls}>${escapeHtml(code)}</code></pre>`;
  },
}).use(taskLists, { enabled: true, label: true, className: "task-list-item" });

/* ---------- Theme system ---------- */

const CSS_VAR_MAP = {
  toolbarBg: "--toolbar-bg",
  statusbarBg: "--statusbar-bg",
  tabbarBg: "--tabbar-bg",
  surface: "--surface",
  surfaceHover: "--surface-hover",
  surfaceDim: "--surface-dim",
  border: "--border",
  text: "--text",
  textMuted: "--text-muted",
  accent: "--accent",
  dirty: "--dirty",
  editorBg: "--editor-bg",
  tabActiveBg: "--tab-active-bg",
  btnActiveBg: "--btn-active-bg",
  editorFg: "--editor-fg",
  gutterBg: "--gutter-bg",
  gutterFg: "--gutter-fg",
  activeLine: "--active-line",
  selection: "--selection",
};

const MODE_CHROME = {
  light: {
    toolbarBg: "#f7f7f7",
    statusbarBg: "#f7f7f7",
    tabbarBg: "#fbfbfb",
    surface: "#ffffff",
    surfaceHover: "#ececec",
    surfaceDim: "#f3f3f3",
    border: "#d4d4d4",
    text: "#1f1f1f",
    textMuted: "#6a6a6a",
    accent: "#396cd8",
    dirty: "#d97706",
    editorBg: "#ffffff",
    tabActiveBg: "#e9effa",
    btnActiveBg: "#d6d6d6",
    editorFg: "#1f1f1f",
    gutterBg: "#f0f0f0",
    gutterFg: "#999999",
    activeLine: "#f2f6ff",
    selection: "#add6ff",
  },
  dark: {
    toolbarBg: "#1e1e1e",
    statusbarBg: "#1e1e1e",
    tabbarBg: "#252526",
    surface: "#2d2d30",
    surfaceHover: "#3a3a3d",
    surfaceDim: "#262626",
    border: "#404045",
    text: "#e0e0e0",
    textMuted: "#8a8a8a",
    accent: "#4f8cff",
    dirty: "#f0a030",
    editorBg: "#1e1e1e",
    tabActiveBg: "#2a3a55",
    btnActiveBg: "#3a3a3d",
    editorFg: "#d4d4d4",
    gutterBg: "#212121",
    gutterFg: "#6a6a6a",
    activeLine: "#2a2a2a",
    selection: "#264f78",
  },
};

const THEME_PRESETS = {
  "classic-light": {
    label: "Classic Light",
    mode: "light",
    accent: "#396cd8",
    colors: {},
  },
  "classic-dark": {
    label: "Classic Dark",
    mode: "dark",
    accent: "#4f8cff",
    colors: {},
  },
  ocean: {
    label: "Deep Ocean",
    mode: "dark",
    accent: "#38bdf8",
    colors: {
      toolbarBg: "#0d1117",
      statusbarBg: "#0d1117",
      tabbarBg: "#161b22",
      surface: "#161b22",
      surfaceHover: "#1c2333",
      border: "#30363d",
      text: "#e6edf3",
      textMuted: "#7d8590",
      dirty: "#f0a030",
      editorBg: "#0d1117",
      btnActiveBg: "#21262d",
      editorFg: "#e6edf3",
      gutterBg: "#0d1117",
      gutterFg: "#484f58",
      activeLine: "#161b22",
      selection: "#264f78",
    },
  },
  midnight: {
    label: "Midnight",
    mode: "dark",
    accent: "#a78bfa",
    colors: {
      toolbarBg: "#1a1625",
      statusbarBg: "#1a1625",
      tabbarBg: "#221e30",
      surface: "#221e30",
      surfaceHover: "#2d2845",
      border: "#3a3550",
      text: "#e8e6f0",
      textMuted: "#8a869e",
      dirty: "#f0a030",
      editorBg: "#171325",
      btnActiveBg: "#2d2845",
      editorFg: "#e2e0f0",
      gutterBg: "#171325",
      gutterFg: "#5a5670",
      activeLine: "#221e30",
      selection: "#3b2f60",
    },
  },
  forest: {
    label: "Forest",
    mode: "dark",
    accent: "#34d399",
    colors: {
      toolbarBg: "#111a14",
      statusbarBg: "#111a14",
      tabbarBg: "#172018",
      surface: "#172018",
      surfaceHover: "#1f2d22",
      border: "#2a3a2e",
      text: "#e0f0e4",
      textMuted: "#7a9a80",
      dirty: "#f0a030",
      editorBg: "#101914",
      btnActiveBg: "#1f2d22",
      editorFg: "#d8f0dc",
      gutterBg: "#101914",
      gutterFg: "#45654b",
      activeLine: "#172018",
      selection: "#1f4030",
    },
  },
  sunset: {
    label: "Sunset",
    mode: "light",
    accent: "#f97316",
    colors: {
      toolbarBg: "#f9f5f0",
      statusbarBg: "#f9f5f0",
      tabbarBg: "#fdfaf7",
      surface: "#ffffff",
      surfaceHover: "#f0ebe4",
      border: "#ddd5c8",
      text: "#2a2218",
      textMuted: "#7a6e5e",
      dirty: "#dc2626",
      editorBg: "#fffcf8",
      btnActiveBg: "#e8ddd0",
      editorFg: "#2a2218",
      gutterBg: "#f6f0e8",
      gutterFg: "#a09480",
      activeLine: "#fdf6ee",
      selection: "#fddcb0",
    },
  },
  contrast: {
    label: "High Contrast",
    mode: "light",
    accent: "#d32f2f",
    colors: {
      toolbarBg: "#ffffff",
      statusbarBg: "#ffffff",
      tabbarBg: "#ffffff",
      surface: "#ffffff",
      surfaceHover: "#e8e8e8",
      border: "#000000",
      text: "#000000",
      textMuted: "#4a4a4a",
      dirty: "#ff6600",
      editorBg: "#ffffff",
      btnActiveBg: "#c8c8c8",
      editorFg: "#000000",
      gutterBg: "#f0f0f0",
      gutterFg: "#4a4a4a",
      activeLine: "#fff8e0",
      selection: "#b3d7ff",
    },
  },
};

const ACCENT_SWATCHES = [
  "#396cd8",
  "#4f8cff",
  "#38bdf8",
  "#a78bfa",
  "#ec4899",
  "#d32f2f",
  "#f97316",
  "#eab308",
  "#34d399",
  "#10b981",
];

function hexToRgb(hex) {
  let h = (hex || "").replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const num = parseInt(h, 16) || 0;
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function blendColors(aHex, bHex, t) {
  const a = hexToRgb(aHex);
  const b = hexToRgb(bHex);
  const r = Math.round(a.r * t + b.r * (1 - t));
  const g = Math.round(a.g * t + b.g * (1 - t));
  const bl = Math.round(a.b * t + b.b * (1 - t));
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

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
  EditorView.domEventHandlers({
    mousedown(event, v) {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return false;
      const lineNumEl = target.closest(".cm-lineNumbers .cm-gutterElement");
      if (!lineNumEl) return false;
      event.preventDefault();
      const number = parseInt(lineNumEl.textContent, 10);
      if (Number.isFinite(number) && number >= 1) toggleBookmarkAt(number);
      return true;
    },
  }),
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
    width: "28px",
    height: "28px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "var(--surface-hover)",
    border: "1px solid var(--border)",
    borderRadius: "6px",
    color: "var(--text)",
    fontSize: "16px",
    lineHeight: "1",
    padding: "0",
    cursor: "pointer",
    fontFamily: "inherit",
  },
  "& .cm-panel.cm-search [name=close]:hover": {
    background: "var(--accent)",
    color: "#ffffff",
    borderColor: "var(--accent)",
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

function toggleSearchPanel(view) {
  if (!view) return;
  if (searchPanelOpen(view.state)) animateSearchClose(view);
  else openSearchPanel(view);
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

/* ---------- Minimap ---------- */

function setMinimapVisibility(save) {
  if (showMinimap) showMinimapPanel();
  else hideMinimapPanel();
  if (save) saveSettings();
}

let minimapClosingTimer = 0;

function showMinimapPanel() {
  if (minimapClosingTimer) {
    clearTimeout(minimapClosingTimer);
    minimapClosingTimer = 0;
  }
  minimapEl.classList.remove("minimap-closing");
  minimapEl.classList.remove("hidden");
  scheduleMinimap();
}

function hideMinimapPanel() {
  if (minimapClosingTimer || minimapEl.classList.contains("hidden")) return;
  minimapEl.classList.add("minimap-closing");
  minimapClosingTimer = setTimeout(() => {
    minimapClosingTimer = 0;
    minimapEl.classList.add("hidden");
    minimapEl.classList.remove("minimap-closing");
  }, 150);
}

function setShowMinimap(value) {
  showMinimap = value === true;
minimapToggle.checked = showMinimap;
previewOpen = settings.preview === true;
zenMode = settings.zenMode === true;
zenToggle.checked = zenMode;
if (zenMode) {
  document.body.classList.add("zen-mode");
  setTimeout(() => appWindow.setFullscreen(true).catch(() => {}), 0);
}
  setMinimapVisibility(true);
}

let minimapRaf = 0;
let minimapDragging = false;

function scheduleMinimap() {
  if (!showMinimap || !view) return;
  if (minimapRaf) cancelAnimationFrame(minimapRaf);
  minimapRaf = requestAnimationFrame(drawMinimap);
}

function cssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return v || fallback;
}

function drawMinimap() {
  minimapRaf = 0;
  if (!showMinimap || !view || !minimapEl || !minimapCanvas) return;
  const w = minimapEl.clientWidth;
  const h = minimapEl.clientHeight;
  if (w <= 0 || h <= 0) return;
  const dpr = window.devicePixelRatio || 1;
  if (minimapCanvas.width !== Math.round(w * dpr)) minimapCanvas.width = Math.round(w * dpr);
  if (minimapCanvas.height !== Math.round(h * dpr)) minimapCanvas.height = Math.round(h * dpr);
  const ctx = minimapCanvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = cssVar("--editor-bg", "#ffffff");
  ctx.fillRect(0, 0, w, h);

  const doc = view.state.doc;
  const n = doc.lines;
  if (n === 0) return;
  const accent = cssVar("--accent", "#396cd8");
  const fg = cssVar("--gutter-fg", "#858585");
  const pad = 4;
  const avail = h - pad * 2;
  const baseFont = 10;
  const lh = baseFont * 1.5;
  const scale = Math.min(1, avail / (n * lh));
  const fs = Math.max(baseFont * scale, 2);
  ctx.font = `${fs}px Consolas, "Cascadia Mono", "Courier New", monospace`;
  ctx.textBaseline = "top";

  const step = Math.max(1, Math.ceil(n / 2000));
  ctx.fillStyle = fg;
  for (let i = 0; i < n; i += step) {
    const y = pad + i * lh * scale;
    if (y > h) break;
    ctx.fillText(doc.line(i + 1).text, pad, y, w - pad * 2);
  }

  const scroller = view.scrollDOM;
  const scrollH = scroller.scrollHeight;
  const viewH = scroller.clientHeight;
  const scrollTop = scroller.scrollTop;
  if (scrollH > viewH) {
    const top = pad + (scrollTop / scrollH) * avail;
    const rectH = Math.max((viewH / scrollH) * avail, 14);
    ctx.fillStyle = `${accent}26`;
    ctx.fillRect(0, top, w, rectH);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, top, w - 1, rectH);
  }
}

function minimapScrollTo(clientY) {
  if (!view) return;
  const scroller = view.scrollDOM;
  const rect = minimapEl.getBoundingClientRect();
  const h = rect.height;
  const avail = h - 8;
  const frac = Math.min(1, Math.max(0, (clientY - rect.top - 4) / avail));
  scroller.scrollTop = frac * (scroller.scrollHeight - scroller.clientHeight);
  scheduleMinimap();
}

function hookMinimap(view) {
  const el = minimapEl;
  if (!el) return;
  el.addEventListener("pointerdown", (e) => {
    if (!showMinimap) return;
    e.preventDefault();
    minimapDragging = true;
    minimapScrollTo(e.clientY);
    if (el.setPointerCapture) el.setPointerCapture(e.pointerId);
  });
  el.addEventListener("pointermove", (e) => {
    if (!minimapDragging || !showMinimap) return;
    minimapScrollTo(e.clientY);
  });
  const endDrag = () => {
    minimapDragging = false;
  };
  el.addEventListener("pointerup", endDrag);
  el.addEventListener("pointercancel", endDrag);
  const scroller = view.scrollDOM;
  scroller.addEventListener("scroll", () => scheduleMinimap(), { passive: true });
}

const minimapPlugin = ViewPlugin.fromClass(
  class {
    constructor(pluginView) {
      this.view = pluginView;
    }
    update(u) {
      scheduleMinimap();
    }
    destroy() {}
  },
);

const editorExtensions = [
  basicSetup,
  editorTheme,
  searchPanelTheme,
  searchCountPlugin,
  minimapPlugin,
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
      markTabDirty(tab);
      updateCounts();
      scheduleTitleUpdate();
      scheduleAutosave(tab);
      scheduleUntitledPersist(tab);
      schedulePreviewRender();
    }
  }),
];

const tabsEl = document.querySelector("#tabs");
const lineEl = document.querySelector("#status-line");
const wordEl = document.querySelector("#status-words");
const charEl = document.querySelector("#status-chars");
const statusSavingEl = document.querySelector("#status-saving");
const fileEl = document.querySelector("#status-file");
const recentMenuEl = document.querySelector("#recent-menu");
const settingsMenuEl = document.querySelector("#settings-menu");
const helpMenuEl = document.querySelector("#help-menu");
const explorerEl = document.querySelector("#explorer");
const minimapEl = document.querySelector("#minimap");
const minimapCanvas = document.querySelector("#minimap-canvas");
const previewEl = document.querySelector("#preview");
const previewContentEl = document.querySelector("#preview-content");
const mdToolbarEl = document.querySelector("#md-toolbar");
const btnPreviewToggle = document.querySelector("#btn-preview");
const btnJsonPrettyEl = document.querySelector("#btn-json-pretty");
const previewResizer = document.querySelector("#preview-resizer");
const explorerResizerEl = document.querySelector("#explorer-resizer");
const EXPLORER_MIN_WIDTH = 120;
const EXPLORER_MAX_WIDTH = 480;
const explorerPathEl = document.querySelector("#explorer-path");
const explorerListEl = document.querySelector("#explorer-list");
const mainAreaEl = document.querySelector("#main-area");
const btnExplorerUp = document.querySelector("#btn-explorer-up");
const btnExplorerNew = document.querySelector("#btn-explorer-new");
const btnExplorerRefresh = document.querySelector("#btn-explorer-refresh");
const autoSaveToggle = document.querySelector("#autosave-toggle");
const wrapToggle = document.querySelector("#wrap-toggle");
const showSpacesToggle = document.querySelector("#show-spaces-toggle");
const minimapToggle = document.querySelector("#minimap-toggle");
const zenToggle = document.querySelector("#zen-toggle");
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
let showMinimap = false;
let zenMode = false;
let previewOpen = false;
let previewTimer = 0;
let themePresetId = "classic-light";
let themeMode = "light";
let customColors = {};
let customBasePresetId = "classic-light";
let systemThemeQuery = null;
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
  const activeTab = getActiveTab();
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        autoSave: autoSaveEnabled,
        wrapText,
        showSpaces,
        minimap: showMinimap,
        zenMode,
        preview: previewOpen,
        theme: {
          presetId: themePresetId,
          mode: themeMode,
          custom: customColors,
          basePresetId: customBasePresetId,
        },
        zoom,
        folder: currentDir,
        explorerOpen: !explorerEl.classList.contains("collapsed"),
        explorerWidth: Math.max(
          EXPLORER_MIN_WIDTH,
          Math.min(
            EXPLORER_MAX_WIDTH,
            explorerEl.style.width
              ? parseFloat(explorerEl.style.width)
              : parseFloat(explorerEl.dataset.savedWidth || "260"),
          ),
        ),
        openTabs: tabs.map((t) => t.path).filter(Boolean),
        activePath: getActiveTab()?.path ?? null,
        activeKey: activeTab?.path ?? (activeTab ? `u:${activeTab.unsavedId}` : null),
        unsavedTabs: tabs
          .filter((t) => !t.path && t.state.doc.length > 0)
          .map((t) => ({ id: t.unsavedId, title: t.title, tmpPath: t.tmpPath })),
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
  scheduleMinimap();
}

async function setZenMode(value, save = true) {
  zenMode = !!value;
  document.body.classList.toggle("zen-mode", zenMode);
  zenToggle.checked = zenMode;
  try {
    await appWindow.setFullscreen(zenMode);
  } catch {
    // ignore
  }
  if (view) view.requestMeasure?.();
  if (zenMode) scheduleMinimap();
  if (save) saveSettings();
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
showMinimap = settings.minimap === true;
themePresetId =
  settings.theme?.presetId && THEME_PRESETS[settings.theme.presetId]
    ? settings.theme.presetId
    : "classic-light";
themeMode =
  settings.theme?.mode ??
  (THEME_PRESETS[themePresetId]?.mode ?? "light");
customColors = settings.theme?.custom ?? {};
customBasePresetId =
  settings.theme?.basePresetId &&
  THEME_PRESETS[settings.theme.basePresetId]
    ? settings.theme.basePresetId
    : themePresetId === "custom"
      ? "classic-light"
      : themePresetId;
zoom = clampZoom(settings.zoom ?? 1);
autoSaveToggle.checked = autoSaveEnabled;
wrapToggle.checked = wrapText;
showSpacesToggle.checked = showSpaces;
minimapToggle.checked = showMinimap;
applyThemeFromState();
setMinimapVisibility(false);
applyZoom();
if (settings.explorerOpen === true) {
  explorerEl.classList.remove("collapsed");
  if (
    typeof settings.explorerWidth === "number" &&
    settings.explorerWidth >= EXPLORER_MIN_WIDTH
  ) {
    explorerEl.style.width =
      Math.max(
        EXPLORER_MIN_WIDTH,
        Math.min(EXPLORER_MAX_WIDTH, settings.explorerWidth),
      ) + "px";
  }
} else {
  explorerEl.style.width = "0px";
}

const baseName = (path) => path.split(/[\\/]/).filter(Boolean).pop() || path;

function getActiveTab() {
  return tabs.find((t) => t.id === activeId) ?? null;
}

function isDirty(tab) {
  if (!tab) return true;
  if (tab.image?.dirty) return true;
  return !!tab.dirty;
}

function markTabDirty(tab) {
  tab.dirty = true;
  tab.revision = (tab.revision || 0) + 1;
}

function createState(content, extraExtensions = []) {
  return EditorState.create({
    doc: content,
    extensions: [...editorExtensions, ...extraExtensions],
  });
}

function createTab({
  path = null,
  title = null,
  content = "",
  bookmarks = [],
  unsavedId = null,
  tmpPath = null,
  isMd = null,
  isJson = null,
  isPdf = null,
  isImage = null,
} = {}) {
  const spacesCompartment = new Compartment();
  const wrapCompartment = new Compartment();
  const mdCompartment = new Compartment();
  const jsonCompartment = new Compartment();
  const md = isMd ?? isMarkdownPath(path);
  const json = isJson ?? isJsonPath(path);
  const pdf = isPdf ?? (path ? path.toLowerCase().endsWith(".pdf") : false);
  const image = isImage ?? (path ? isImagePath(path) : false);
const tab = {
  id: nextId++,
  unsavedId: unsavedId || (path ? null : `u-${nextId}-${Date.now().toString(36)}`),
  tmpPath,
  path,
  title: title ?? (path ? baseName(path) : "Untitled"),
  isMd: md,
  isJson: json,
  isPdf: pdf,
  isImage: image,
  jsonPretty: false,
  dirty: false,
  revision: 0,
  saving: false,
  saveRevealTimer: null,
    bookmarks: [],
    spacesCompartment,
    wrapCompartment,
    mdCompartment,
    state: createState(content, [
      spacesCompartment.of(showSpaces ? highlightTrailingWhitespace() : []),
      wrapCompartment.of(wrapText ? EditorView.lineWrapping : []),
      ...bookmarksExtension,
      mdCompartment.of(md ? markdownLang() : []),
      jsonCompartment.of(json ? jsonLang() : []),
    ]),
    autosaveTimer: null,
    untitledTimer: null,
  };
  tabs.push(tab);
  if (!view) {
    view = new EditorView({ state: tab.state, parent: document.querySelector("#editor") });
    hookSearchPanelClose(view);
    hookMinimap(view);
    let scrollPersistTimer = null;
    view.scrollDOM.addEventListener(
      "scroll",
      () => {
        const tab = getActiveTab();
        if (!tab || tab.state.readOnly) return;
        tab.scrollTop = view.scrollDOM.scrollTop;
        tab.scrollLeft = view.scrollDOM.scrollLeft;
        clearTimeout(scrollPersistTimer);
        scrollPersistTimer = setTimeout(() => saveSettings(), 120);
      },
      { passive: true },
    );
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
  if (tab.isPdf) {
    deactivateImageTab();
    activatePdfTab(tab);
    renderTabs();
    updateTitle();
    applyPreviewUI();
    return;
  }
  if (tab.isImage) {
    deactivatePdfTab();
    activateImageTab(tab);
    renderTabs();
    updateTitle();
    applyPreviewUI();
    return;
  }
  deactivatePdfTab();
  deactivateImageTab();
  view.setState(tab.state);
  if (tab.scrollTop) view.scrollDOM.scrollTop = tab.scrollTop;
  if (tab.scrollLeft) view.scrollDOM.scrollLeft = tab.scrollLeft;
  renderTabs();
  updateCounts();
  updateTitle();
  applyPreviewUI();
  if (previewOpen) schedulePreviewRender();
  saveSettings();
}

function deleteUnsavedSession(tab) {
  if (!tab?.tmpPath) return;
  const { tmpPath, unsavedId } = tab;
  tab.tmpPath = null;
  invoke("delete_unsaved_text", { id: unsavedId }).catch(() => {});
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
  clearTimeout(tab.untitledTimer);
  if (tab.isPdf) releasePdfTab(tab);
  if (tab.isImage) releaseImageTab(tab);
  if (!tab.path) deleteUnsavedSession(tab);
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

let suppressorTabClickUntil = 0;

function renderTabs() {
  tabsEl.innerHTML = "";
  for (const tab of tabs) {
    const el = document.createElement("div");
    el.className = "tab" + (tab.id === activeId ? " active" : "");
    el.dataset.tabId = tab.id;

    if (tab.saving) {
      const spinner = document.createElement("span");
      spinner.className = "tab-spinner";
      spinner.title = "Saving\u2026";
      spinner.setAttribute("aria-label", "Saving");
      el.appendChild(spinner);
    } else {
      const dirty = document.createElement("span");
      dirty.className = "tab-dirty" + (isDirty(tab) ? "" : " hidden");
      el.appendChild(dirty);
    }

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
    close.setAttribute("aria-label", "Close tab");
    close.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      closeTab(tab.id);
    });
    el.appendChild(close);

    el.addEventListener("click", () => {
      if (performance.now() < suppressorTabClickUntil) return;
      activateTab(tab.id);
    });
    el.addEventListener("pointerdown", (e) => startTabDrag(e, el));
    tabsEl.appendChild(el);
  }
}

function startTabDrag(e, el) {
  if (e.button !== 0) return;
  if (e.target.closest(".tab-close, .rename-input")) return;
  const tabbar = tabsEl.parentElement;
  const pointerId = e.pointerId;
  const startX = e.clientX;
  let moving = false;

  const finish = (ev) => {
    if (ev && ev.pointerId !== pointerId) return;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    if (!moving) return;
    el.classList.remove("dragging");
    tabsEl.classList.remove("tab-dragging");
    document.body.classList.remove("tab-dragging");
    suppressorTabClickUntil = performance.now() + 200;
    const order = [...tabsEl.children].map((c) => c.dataset.tabId);
    tabs.sort(
      (a, b) =>
        order.indexOf(String(a.id)) - order.indexOf(String(b.id)),
    );
    saveSettings();
  };

  const onMove = (ev) => {
    if (ev.pointerId !== pointerId) return;
    if (!moving) {
      if (Math.abs(ev.clientX - startX) < 5) return;
      moving = true;
      el.classList.add("dragging");
      tabsEl.classList.add("tab-dragging");
      document.body.classList.add("tab-dragging");
    }
    ev.preventDefault();

    // Auto-scroll the tab bar when dragging near its edges.
    if (tabbar) {
      const barRect = tabbar.getBoundingClientRect();
      const edge = 28;
      if (ev.clientX < barRect.left + edge) tabbar.scrollLeft -= 14;
      else if (ev.clientX > barRect.right - edge) tabbar.scrollLeft += 14;
    }

    // Move the dragged tab before the first sibling whose center is past the pointer.
    let before = null;
    for (const sibling of tabsEl.children) {
      if (sibling === el) continue;
      const rect = sibling.getBoundingClientRect();
      if (ev.clientX < rect.left + rect.width / 2) {
        before = sibling;
        break;
      }
    }

    if (before) {
      if (el.nextElementSibling === before) return;
    } else if (tabsEl.lastElementChild === el) {
      return;
    }

    // FLIP animation: capture positions before the reorder.
    const prevRects = new Map();
    for (const child of tabsEl.children) {
      prevRects.set(child, child.getBoundingClientRect());
    }

    if (before) tabsEl.insertBefore(el, before);
    else tabsEl.appendChild(el);

    // Animate each tab from its old position to its new one.
    for (const child of tabsEl.children) {
      const prev = prevRects.get(child);
      if (!prev) continue;
      const next = child.getBoundingClientRect();
      const dx = prev.left - next.left;
      if (Math.abs(dx) < 0.5) continue;
      child.animate(
        [{ transform: `translateX(${dx}px)` }, { transform: "none" }],
        { duration: 160, easing: "ease-out" },
      );
    }
  };

  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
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

const WORD_COUNT_LIMIT = 1_000_000;
let wordCountTimer = null;

function updateCounts() {
  const doc = view?.state.doc;
  const chars = doc?.length ?? 0;
  const lines = doc?.lines ?? 1;
  lineEl.textContent = `${lines} ${lines === 1 ? "line" : "lines"}`;
  charEl.textContent = `${chars} ${chars === 1 ? "char" : "chars"}`;
  if (wordCountTimer) {
    clearTimeout(wordCountTimer);
    wordCountTimer = null;
  }
  if (chars > WORD_COUNT_LIMIT) {
    wordEl.textContent = "\u2014 words";
    return;
  }
  wordCountTimer = setTimeout(() => {
    wordCountTimer = null;
    const current = view?.state.doc;
    if (!current) return;
    const trimmed = current.toString().trim();
    const words = trimmed === "" ? 0 : trimmed.split(/\s+/).length;
    wordEl.textContent = `${words} ${words === 1 ? "word" : "words"}`;
  }, 180);
}

let titleUpdateTimer = null;
function scheduleTitleUpdate() {
  if (titleUpdateTimer) return;
  titleUpdateTimer = setTimeout(() => {
    titleUpdateTimer = null;
    updateTitle();
  }, 100);
}

function updateTitle() {
  if (titleUpdateTimer) {
    clearTimeout(titleUpdateTimer);
    titleUpdateTimer = null;
  }
  const tab = getActiveTab();
  if (!tab) return;
  const dirty = isDirty(tab);
  fileEl.textContent = tab.path ?? "—";
  fileEl.title = tab.path ?? "";
  appWindow.setTitle(`${tab.title}${dirty ? " •" : ""} — MNotes`);
}

/* ---------- Autosave ---------- */

function updateSavingIndicator() {
  if (!statusSavingEl) return;
  const saving = tabs.some((t) => t.saving);
  statusSavingEl.classList.toggle("hidden", !saving);
}

function beginSave(tab, delayed = false) {
  tab.saving = true;
  if (delayed) {
    tab.saveRevealTimer = setTimeout(() => {
      tab.saveRevealTimer = null;
      if (!tab.saving) return;
      updateSavingIndicator();
      renderTabs();
    }, 150);
  } else {
    updateSavingIndicator();
    renderTabs();
  }
}

function endSave(tab) {
  if (tab.saveRevealTimer) {
    clearTimeout(tab.saveRevealTimer);
    tab.saveRevealTimer = null;
  }
  if (!tab.saving) return;
  tab.saving = false;
  updateSavingIndicator();
  renderTabs();
}

function yieldToPaint() {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(() => setTimeout(finish, 0));
    setTimeout(finish, 60);
  });
}

const AUTO_SAVE_MAX_CHARS = 5_000_000;

function isHugeDoc(tab) {
  return (tab?.state?.doc?.length ?? 0) > AUTO_SAVE_MAX_CHARS;
}

function scheduleAutosave(tab) {
  if (!autoSaveEnabled || !tab.path) return;
  clearTimeout(tab.autosaveTimer);
  if (isHugeDoc(tab)) return;
  tab.autosaveTimer = setTimeout(() => autosave(tab), AUTO_SAVE_DELAY_MS);
}

function flushAutosave(tab) {
  if (!tab) return;
  clearTimeout(tab.autosaveTimer);
  if (autoSaveEnabled && tab.path && isDirty(tab) && !isHugeDoc(tab)) {
    autosave(tab);
  }
}

async function persistUntitledTab(tab) {
  if (!tab || tab.path) return;
  clearTimeout(tab.untitledTimer);
  const content = tab.state.doc.toString();
  if (!content) {
    if (tab.tmpPath) deleteUnsavedSession(tab);
    return;
  }
  if (tab.tmpPath) {
    await invoke("write_text_file", { path: tab.tmpPath, content }).catch(() => {});
  } else {
    tab.tmpPath = await invoke("save_unsaved_text", { id: tab.unsavedId, content }).catch(() => null);
  }
  saveSettings();
}

function scheduleUntitledPersist(tab) {
  if (tab.path) return;
  clearTimeout(tab.untitledTimer);
  if (isHugeDoc(tab)) return;
  tab.untitledTimer = setTimeout(() => persistUntitledTab(tab), AUTO_SAVE_DELAY_MS);
}

async function autosave(tab) {
  if (
    !tab.path ||
    tab.isImage ||
    tab.isPdf ||
    !isDirty(tab) ||
    tab.saving
  ) {
    return;
  }
  beginSave(tab, true);
  try {
    const rev = tab.revision;
    const content = tab.state.doc.toString();
    try {
      await invoke("write_text_file", { path: tab.path, content });
      if (tab.revision === rev) {
        tab.dirty = false;
        updateTitle();
      }
    } catch {
      // Silent on auto-save failure; the dirty marker remains.
    }
  } finally {
    endSave(tab);
  }
}

/* ---------- File operations ---------- */

async function openFileByPath(path, silent = false) {
  const existing = tabs.find((t) => t.path === path);
  if (existing) {
    activateTab(existing.id);
    return;
  }
  const isPdf = path.toLowerCase().endsWith(".pdf");
  const isImage = isImagePath(path);
  const token =
    isPdf || isImage ? null : beginLoading(`Loading ${baseName(path)}\u2026`);
  try {
    if (isPdf) {
      const tab = createTab({ path, isPdf: true });
      invoke("add_recent_file", { path }).catch(() => {});
      return;
    }
    if (isImage) {
      const tab = createTab({ path, isImage: true });
      invoke("add_recent_file", { path }).catch(() => {});
      refreshRecentMenu();
      return;
    }
    const content = await invoke("read_text_file", { path });
    createTab({ path, content });
    invoke("add_recent_file", { path }).catch(() => {});
    refreshRecentMenu();
  } catch (error) {
    if (!silent) {
      await message(String(error), { title: "Open File", kind: "error" });
    }
  } finally {
    endLoading(token);
  }
}

async function openFilesFromDialog() {
  const selected = await openDialog({ multiple: true, filters: OPEN_FILTERS });
  if (!selected) return;
  const paths = Array.isArray(selected) ? selected : [selected];
  for (const p of paths) {
    await openFileByPath(p);
  }
}

function syncMarkdownFlag(tab) {
  const md = isMarkdownPath(tab.path);
  if (md === tab.isMd) return;
  tab.isMd = md;
  tab.state = tab.state.update({
    effects: tab.mdCompartment.reconfigure(md ? markdownLang() : []),
  });
  if (getActiveTab() === tab) {
    view.setState(tab.state);
  }
  applyPreviewUI();
}

async function saveToPath(tab, path) {
  if (tab.saving) return false;
  clearTimeout(tab.autosaveTimer);
  clearTimeout(tab.untitledTimer);
  beginSave(tab);
  try {
    await yieldToPaint();
    const rev = tab.revision;
    const content = tab.state.doc.toString();
    try {
      await invoke("write_text_file", { path, content });
    } catch (error) {
      await message(String(error), { title: "Save File", kind: "error" });
      return false;
    }
    tab.path = path;
    tab.title = baseName(path);
    tab.dirty = tab.revision !== rev;
    deleteUnsavedSession(tab);
    syncMarkdownFlag(tab);
    invoke("add_recent_file", { path }).catch(() => {});
    updateCounts();
    refreshRecentMenu();
    saveSettings();
    return true;
  } finally {
    endSave(tab);
    updateTitle();
  }
}

async function saveCurrent() {
  const tab = getActiveTab();
  if (!tab || tab.saving) return;
  if (tab.isImage) {
    await saveCurrentImage();
    return;
  }
  if (tab.path) {
    await saveToPath(tab, tab.path);
  } else {
    await saveAsCurrent();
  }
}

async function saveAsCurrent() {
  const tab = getActiveTab();
  if (!tab || tab.saving) return;
  if (tab.isImage) {
    await saveImageAs();
    return;
  }
  const selected = await saveDialog({
    defaultPath: tab.path ?? "untitled.txt",
    filters: TEXT_FILTERS,
  });
  if (!selected) return;
  await saveToPath(tab, selected);
}

async function saveTab(tab) {
  if (tab.saving) return false;
  if (tab.isImage) {
    return saveCurrentImage(tab);
  }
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
  let didRename = false;
  for (const tab of tabs) {
    if (!tab.path) continue;
    let changed = false;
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
    if (changed) {
      didRename = true;
      tab.title = baseName(tab.path);
      syncMarkdownFlag(tab);
    }
  }
  if (didRename) renderTabs();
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

/* ---------- Theme ---------- */

function resolveThemeMode(mode) {
  if (mode === "system") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return mode === "dark" ? "dark" : "light";
}

function getCurrentPalette() {
  const pid =
    themePresetId === "custom" ? customBasePresetId : themePresetId;
  const preset = THEME_PRESETS[pid] ?? THEME_PRESETS["classic-light"];
  const resolved = resolveThemeMode(themeMode);
  const palette = { ...MODE_CHROME[resolved] };
  if (resolved === preset.mode) {
    Object.assign(palette, preset.colors);
  }
  palette.accent = preset.accent;
  Object.assign(palette, customColors);
  palette.tabActiveBg = blendColors(palette.accent, palette.tabbarBg, 0.22);
  return palette;
}

function applyThemeFromState() {
  const resolved = resolveThemeMode(themeMode);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
  const palette = getCurrentPalette();
  for (const [key, varName] of Object.entries(CSS_VAR_MAP)) {
    if (palette[key] != null) {
      document.documentElement.style.setProperty(varName, palette[key]);
    }
  }
  if (systemThemeQuery) {
    systemThemeQuery.onchange = null;
    systemThemeQuery = null;
  }
  if (themeMode === "system") {
    systemThemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    systemThemeQuery.onchange = () => applyThemeFromState();
  }
  scheduleMinimap();
}

function setThemePreset(presetId) {
  if (!THEME_PRESETS[presetId]) return;
  themePresetId = presetId;
  themeMode = THEME_PRESETS[presetId].mode;
  customColors = {};
  customBasePresetId = presetId;
  applyThemeFromState();
  saveSettings();
  updatePersonalizeUI();
}

function setThemeMode(mode) {
  themeMode = mode === "dark" || mode === "system" ? mode : "light";
  applyThemeFromState();
  saveSettings();
  updatePersonalizeUI();
}

function setCustomColor(key, value) {
  if (!CSS_VAR_MAP[key]) return;
  if (themePresetId !== "custom") {
    customBasePresetId = themePresetId;
    themePresetId = "custom";
  }
  customColors[key] = value;
  applyThemeFromState();
  saveSettings();
  updatePersonalizeUI();
}

function resetTheme() {
  themePresetId = "classic-light";
  themeMode = "light";
  customColors = {};
  customBasePresetId = "classic-light";
  applyThemeFromState();
  saveSettings();
  updatePersonalizeUI();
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
  btnExplorerNew.disabled = false;
  explorerListEl.innerHTML = "";
  for (const entry of directoryListing.entries) {
    const row = document.createElement("div");
    row.className = "explorer-item" + (entry.isDir ? " dir" : " file");
    row.title = entry.path;
    const icon = document.createElement("span");
    icon.className = "explorer-icon";
    if (entry.isDir) {
      icon.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4l4 4-4 4"/></svg>';
    }
    row.appendChild(icon);
    const nameEl = document.createElement("span");
    nameEl.className = "explorer-name";
    nameEl.textContent = entry.name;
    row.appendChild(nameEl);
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

async function newFileInExplorer() {
  if (!currentDir) return;
  const createdPath = await invoke("create_file", {
    parent: currentDir,
    name: "untitled",
  }).catch(async (error) => {
    await message(String(error), { title: "New File", kind: "error" });
    return null;
  });
  if (!createdPath) return;
  await refreshExplorer();
  const row = [...explorerListEl.querySelectorAll(".explorer-item.file")].find(
    (r) => r.title === createdPath,
  );
  if (row) startNewFileRename(row, createdPath);
  else btnExplorerNew.focus();
}

function startNewFileRename(rowEl, createdPath) {
  const createdName = baseName(createdPath);
  const input = document.createElement("input");
  input.className = "rename-input";
  input.value = createdName;
  input.maxLength = 200;
  rowEl.replaceChildren(input);
  input.addEventListener("click", (e) => e.stopPropagation());
  input.focus();
  input.select();
  let done = false;
  const finish = async (commit) => {
    if (done) return;
    done = true;
    let name = input.value.trim();
    if (commit && name) {
      const dot = name.lastIndexOf(".");
      if (dot <= 0) name += ".txt";
      if (name !== createdName) {
        if (await renamePath(createdPath, name)) refreshExplorer();
      } else {
        refreshExplorer();
      }
    } else {
      await invoke("delete_file", { path: createdPath }).catch(() => {});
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
  const collapsing = explorerEl.classList.toggle("collapsed");
  if (collapsing) {
    explorerEl.dataset.savedWidth =
      explorerEl.style.width || explorerEl.getBoundingClientRect().width + "px";
    explorerEl.style.width = "0px";
  } else {
    explorerEl.style.width = explorerEl.dataset.savedWidth || "260px";
  }
  window.dispatchEvent(new Event("resize"));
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
    animateCloseAndRemove(overlay, () => {
      document.removeEventListener("keydown", onKey, true);
      if (jump) {
        const num = parseInt(input.value, 10);
        if (Number.isFinite(num)) jumpToLine(num);
        else view.focus();
      } else {
        view.focus();
      }
    });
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

function toggleBookmarkAt(lineNo) {
  const tab = getActiveTab();
  if (!tab || !view) return;
  const set = new Set(tab.bookmarks);
  if (set.has(lineNo)) set.delete(lineNo);
  else set.add(lineNo);
  setTabBookmarks(tab, [...set]);
}

function toggleBookmark() {
  const tab = getActiveTab();
  if (!tab || !view) return;
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  toggleBookmarkAt(line);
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
  { title: "View", rows: [["Zoom In", "Ctrl+="], ["Zoom Out", "Ctrl+-"], ["Reset Zoom", "Ctrl+0"], ["Toggle Explorer", ""], ["Toggle Markdown Preview", "Ctrl+M"], ["Toggle Zen Mode", "F11"]] },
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
  { id: "find", label: "Find", hint: "Ctrl+F", run: () => toggleSearchPanel(view) },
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

function animateCloseAndRemove(overlay, afterRemove) {
  if (!overlay) {
    afterRemove?.();
    return;
  }
  if (overlay.classList.contains("closing")) {
    afterRemove?.();
    return;
  }
  overlay.classList.add("closing");
  overlay.querySelectorAll(".dialog-box").forEach((b) => b.classList.add("closing"));
  setTimeout(() => {
    overlay.remove();
    afterRemove?.();
  }, 170);
}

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
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  const close = () => {
    animateCloseAndRemove(overlay, () => {
      document.removeEventListener("keydown", onKey, true);
    });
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
        <div class="about-logo"><img src="${appLogo}" alt="MNotes logo" /></div>
        <div class="about-name">MNotes</div>
        <div class="about-version">Version ${APP_VERSION}</div>
        <a class="about-link" href="https://muhib68442.github.io/MNotes" target="_blank" rel="noopener noreferrer">GitHub</a>
        <div class="about-divider"></div>
        <div class="about-desc">Simple like Notepad. Powerful like a modern editor.</div>
      </div>
    `;
    const link = content.querySelector(".about-link");
    link?.addEventListener("click", (e) => {
      e.preventDefault();
      openUrl("https://muhib68442.github.io/MNotes").catch(() => {});
    });
    box.appendChild(content);
  }, { noTitle: true });
}

/* ---------- Personalize ---------- */

let personalizeUI = null;

function showPersonalize() {
  if (personalizeUI) return;
  const overlay = document.createElement("div");
  overlay.className = "dialog-overlay";
  const box = document.createElement("div");
  box.className = "dialog-box personalize-dialog";
  const close = () => {
    animateCloseAndRemove(overlay, () => {
      document.removeEventListener("keydown", onKey, true);
      personalizeUI = null;
    });
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener("keydown", onKey, true);

  const palette = getCurrentPalette();

  const previewSection = document.createElement("div");
  previewSection.className = "personalize-section personalize-preview";
  previewSection.innerHTML = `
    <div class="personalize-title">Preview</div>
    <div class="preview-box">
      <div class="preview-toolbar">
        <div class="preview-btn"></div>
        <span class="preview-title">MNotes</span>
        <div class="preview-spacer"></div>
        <div class="preview-ghost"></div>
      </div>
      <div class="preview-tabbar">
        <div class="preview-tab">notes.txt</div>
        <div class="preview-tab active">readme.md</div>
        <div class="preview-tab">todo.txt</div>
      </div>
      <div class="preview-editor">
        <div class="preview-gutter">
          <div>1</div><div>2</div><div>3</div><div>4</div><div>5</div><div>6</div><div>7</div><div>8</div>
        </div>
        <div class="preview-content">
          <div class="preview-line active">function hello() {</div>
          <div class="preview-line">  const name = "MNotes";</div>
          <div class="preview-line"><span class="preview-sel">if (ok)</span> {</div>
          <div class="preview-line">    greet(name);</div>
          <div class="preview-line">  }</div>
          <div class="preview-line">}</div>
          <div class="preview-line"></div>
          <div class="preview-line">// personalization is live</div>
        </div>
      </div>
    </div>
  `;
  box.appendChild(previewSection);

  const presetsSection = document.createElement("div");
  presetsSection.className = "personalize-section";
  const presetsTitle = document.createElement("div");
  presetsTitle.className = "personalize-title";
  presetsTitle.textContent = "Theme Presets";
  presetsSection.appendChild(presetsTitle);
  const presetsGrid = document.createElement("div");
  presetsGrid.className = "presets-grid";
  for (const [id, preset] of Object.entries(THEME_PRESETS)) {
    const card = document.createElement("div");
    card.className =
      "preset-card" + (themePresetId === id ? " selected" : "");
    card.dataset.presetId = id;
    const pp = {
      ...MODE_CHROME[preset.mode],
      ...preset.colors,
      accent: preset.accent,
    };
    card.innerHTML = `
      <div class="preset-preview">
        <div class="preset-preview-toolbar" style="background:${pp.toolbarBg};border-bottom:1px solid ${pp.border}"></div>
        <div class="preset-preview-body">
          <div class="preset-preview-gutter" style="background:${pp.gutterBg}"></div>
          <div class="preset-preview-content" style="background:${pp.editorBg}">
            <div class="preset-preview-accent" style="background:${pp.accent}"></div>
          </div>
        </div>
      </div>
      <div class="preset-label">${preset.label}</div>
    `;
    card.addEventListener("click", () => setThemePreset(id));
    presetsGrid.appendChild(card);
  }
  presetsSection.appendChild(presetsGrid);
  box.appendChild(presetsSection);

  const modeSection = document.createElement("div");
  modeSection.className = "personalize-section";
  const modeTitle = document.createElement("div");
  modeTitle.className = "personalize-title";
  modeTitle.textContent = "Mode";
  modeSection.appendChild(modeTitle);
  const modeRow = document.createElement("div");
  modeRow.className = "mode-segment";
  for (const mode of ["light", "dark", "system"]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mode-btn" + (themeMode === mode ? " active" : "");
    btn.dataset.mode = mode;
    btn.textContent = mode.charAt(0).toUpperCase() + mode.slice(1);
    btn.addEventListener("click", () => setThemeMode(mode));
    modeRow.appendChild(btn);
  }
  modeSection.appendChild(modeRow);
  box.appendChild(modeSection);

  const accentSection = document.createElement("div");
  accentSection.className = "personalize-section";
  const accentTitle = document.createElement("div");
  accentTitle.className = "personalize-title";
  accentTitle.textContent = "Accent Color";
  accentSection.appendChild(accentTitle);
  const accentRow = document.createElement("div");
  accentRow.className = "accent-swatches";
  for (const color of ACCENT_SWATCHES) {
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className =
      "accent-swatch" + (palette.accent === color ? " selected" : "");
    swatch.dataset.color = color;
    swatch.style.background = color;
    swatch.title = color;
    swatch.addEventListener("click", () => setCustomColor("accent", color));
    accentRow.appendChild(swatch);
  }
  const accentPicker = document.createElement("input");
  accentPicker.type = "color";
  accentPicker.className = "accent-picker";
  accentPicker.value = palette.accent;
  accentPicker.title = "Custom accent color";
  accentPicker.addEventListener("input", (e) =>
    setCustomColor("accent", e.target.value),
  );
  accentRow.appendChild(accentPicker);
  accentSection.appendChild(accentRow);
  box.appendChild(accentSection);

  const customSection = document.createElement("div");
  customSection.className = "personalize-section";
  const customTitle = document.createElement("div");
  customTitle.className = "personalize-title";
  customTitle.textContent = "Custom Colors";
  customSection.appendChild(customTitle);
  const customRows = [
    { label: "Editor Background", key: "editorBg" },
    { label: "Editor Text", key: "editorFg" },
    { label: "Selection", key: "selection" },
    { label: "Line Highlight", key: "activeLine" },
  ];
  for (const { label, key } of customRows) {
    const row = document.createElement("div");
    row.className = "color-row";
    const lbl = document.createElement("span");
    lbl.textContent = label;
    row.appendChild(lbl);
    const input = document.createElement("input");
    input.type = "color";
    input.className = "color-picker";
    input.dataset.colorKey = key;
    input.value = palette[key];
    input.title = label;
    input.addEventListener("input", (e) => setCustomColor(key, e.target.value));
    row.appendChild(input);
    customSection.appendChild(row);
  }
  box.appendChild(customSection);

  const actions = document.createElement("div");
  actions.className = "dialog-actions personalize-actions";
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "reset-btn";
  reset.textContent = "Reset to default";
  reset.addEventListener("click", resetTheme);
  actions.appendChild(reset);
  const done = document.createElement("button");
  done.type = "button";
  done.className = "dialog-btn primary";
  done.textContent = "Done";
  done.addEventListener("click", close);
  actions.appendChild(done);
  box.appendChild(actions);

  overlay.appendChild(box);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  document.body.appendChild(overlay);
  done.focus();

  personalizeUI = { overlay, box, reset };
}

function updatePersonalizeUI() {
  if (!personalizeUI) return;
  const palette = getCurrentPalette();
  const root = personalizeUI.overlay;
  root.querySelectorAll(".preset-card").forEach((card) => {
    card.classList.toggle("selected", card.dataset.presetId === themePresetId);
  });
  root.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === themeMode);
  });
  root.querySelectorAll(".accent-swatch").forEach((sw) => {
    sw.classList.toggle("selected", sw.dataset.color === palette.accent);
  });
  const accentPicker = root.querySelector(".accent-picker");
  if (accentPicker) accentPicker.value = palette.accent;
  root.querySelectorAll("[data-color-key]").forEach((input) => {
    input.value = palette[input.dataset.colorKey];
  });
}

/* ---------- Markdown preview & tools ---------- */

function applyPreviewUI() {
  const tab = getActiveTab();
  const isMd = !!tab?.isMd;
  const isJson = !!tab?.isJson;
  mdToolbarEl.classList.toggle("hidden", !isMd);
  btnJsonPrettyEl.classList.toggle("hidden", !isJson);
  btnJsonPrettyEl.classList.toggle("active", isJson && !!tab?.jsonPretty);
  btnPreviewToggle.classList.toggle("active", previewOpen);
  const shown = previewOpen && isMd;
  if (!shown && previewEl.classList.contains("open")) {
    const w = parseFloat(previewEl.style.width)
      ? previewEl.style.width
      : `${Math.round(previewEl.getBoundingClientRect().width)}px`;
    document.documentElement.style.setProperty("--preview-width", w);
    previewEl.style.width = "";
  }
  previewEl.classList.toggle("open", shown);
  previewResizer.classList.toggle("hidden", !shown);
  if (shown) schedulePreviewRender();
}

function setPreviewOpen(value) {
  previewOpen = !!value;
  saveSettings();
  applyPreviewUI();
}

function togglePreview() {
  const tab = getActiveTab();
  if (!tab?.isMd) return;
  setPreviewOpen(!previewOpen);
}

function toggleJsonPretty() {
  const tab = getActiveTab();
  if (!tab?.isJson || !view) return;
  const doc = view.state.doc.toString();
  let parsed;
  try {
    parsed = JSON.parse(doc);
  } catch {
    flashJsonPrettyError();
    return;
  }
  if (!tab.jsonRawPretty) tab.jsonRawPretty = doc;
  const insert = tab.jsonPretty
    ? tab.jsonRawPretty
    : JSON.stringify(parsed, null, 2) + "\n";
  view.dispatch({
    changes: {
      from: 0,
      to: doc.length,
      insert,
      ...(tab.jsonPretty ? {} : {}),
    },
    scrollIntoView: false,
  });
  tab.jsonPretty = !tab.jsonPretty;
  applyPreviewUI();
  saveSettings();
}

function flashJsonPrettyError() {
  btnJsonPrettyEl.classList.add("json-pretty-error");
  setTimeout(() => btnJsonPrettyEl.classList.remove("json-pretty-error"), 900);
}

function schedulePreviewRender() {
  if (!previewOpen || !getActiveTab()?.isMd) return;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, 250);
}

async function resolvePreviewImages(container, tab) {
  if (!tab.path) return;
  const base = dirname(tab.path);
  if (!base) return;
  const imgs = container.querySelectorAll("img[src]");
  for (const img of imgs) {
    const src = img.getAttribute("src");
    if (
      !src ||
      src.startsWith("data:") ||
      src.startsWith("http:") ||
      src.startsWith("https:") ||
      src.startsWith("file:") ||
      /^[a-zA-Z]:[\\/]/.test(src) ||
      src.startsWith("/") ||
      src.startsWith("\\")
    ) {
      continue;
    }
    const target = joinPath(base, src);
    const dataUrl = await invoke("image_data_url", { path: target }).catch(
      () => null,
    );
    if (dataUrl) img.setAttribute("src", dataUrl);
    else img.setAttribute("src", "");
  }
}

async function renderPreview() {
  const tab = getActiveTab();
  if (!view || !tab?.isMd || !previewOpen) return;
  renderPreview.token = (renderPreview.token || 0) + 1;
  const token = renderPreview.token;
  const content = view.state.doc.toString();
  try {
    const container = document.createElement("div");
    container.className = "md-preview";
    container.innerHTML = mdRenderer.render(content);
    addCopyButtons(container);
    previewContentEl.replaceChildren(container);
    await resolvePreviewImages(container, tab);
    if (token !== renderPreview.token) return;
  } catch {
    if (token !== renderPreview.token) return;
    previewContentEl.innerHTML =
      '<div class="md-preview"><p>Preview error</p></div>';
  }
}

function addCopyButtons(container) {
  container.querySelectorAll("pre").forEach((pre) => {
    const wrap = document.createElement("div");
    wrap.className = "md-code-wrap";
    pre.replaceWith(wrap);
    wrap.appendChild(pre);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "md-copy";
    btn.textContent = "copy";
    btn.addEventListener("click", async () => {
      const text = pre.textContent || "";
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch {}
        ta.remove();
      }
      btn.textContent = "copied!";
      setTimeout(() => (btn.textContent = "copy"), 1200);
    });
    wrap.appendChild(btn);
  });
}

function initPreviewResizer() {
  let startX = null;
  let startW = 0;
  previewResizer.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    startX = e.clientX;
    startW = previewEl.style.width
      ? parseFloat(previewEl.style.width)
      : previewEl.getBoundingClientRect().width;
    previewResizer.classList.add("dragging");
    previewResizer.setPointerCapture(e.pointerId);
  });
  previewResizer.addEventListener("pointermove", (e) => {
    if (startX == null) return;
    const maxW = Math.max(220, mainAreaEl.clientWidth - 220);
    const dx = startX - e.clientX;
    const w = Math.max(180, Math.min(maxW, startW + dx));
    previewEl.style.width = w + "px";
    document.documentElement.style.setProperty("--preview-width", w + "px");
  });
  const endDrag = () => {
    if (startX == null) return;
    startX = null;
    previewResizer.classList.remove("dragging");
  };
  previewResizer.addEventListener("pointerup", endDrag);
  previewResizer.addEventListener("pointercancel", endDrag);
}

function initExplorerResizer() {
  let startX = null;
  let startW = 0;
  explorerResizerEl.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    startX = e.clientX;
    startW = explorerEl.style.width
      ? parseFloat(explorerEl.style.width)
      : explorerEl.getBoundingClientRect().width;
    explorerEl.classList.add("resizing");
    explorerResizerEl.classList.add("dragging");
    explorerResizerEl.setPointerCapture(e.pointerId);
  });
  explorerResizerEl.addEventListener("pointermove", (e) => {
    if (startX == null) return;
    const maxLimit = Math.min(
      EXPLORER_MAX_WIDTH,
      Math.max(EXPLORER_MIN_WIDTH, mainAreaEl.clientWidth - 220),
    );
    const dx = e.clientX - startX;
    const w = Math.max(EXPLORER_MIN_WIDTH, Math.min(maxLimit, startW + dx));
    explorerEl.style.width = w + "px";
  });
  const endDrag = () => {
    if (startX == null) return;
    startX = null;
    explorerEl.classList.remove("resizing");
    explorerResizerEl.classList.remove("dragging");
    saveSettings();
  };
  explorerResizerEl.addEventListener("pointerup", endDrag);
  explorerResizerEl.addEventListener("pointercancel", endDrag);
}

async function exportMarkdownHtml() {
  const tab = getActiveTab();
  if (!tab?.isMd) return;
  const baseName = (p) => p.split(/[\\/]/).filter(Boolean).pop() || p;
  const defaultName = tab.path
    ? baseName(tab.path).replace(/\.[^.]+$/, "")
    : tab.title;
  const selected = await saveDialog({
    defaultPath: defaultName + ".html",
    filters: [{ name: "HTML", extensions: ["html"] }],
  });
  if (!selected) return;
  const bodyHtml = mdRenderer.render(tab.state.doc.toString());
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(tab.title)}</title>
</head>
<body>
<div class="markdown-body">
${bodyHtml}
</div>
</body>
</html>`;
  try {
    await invoke("write_text_file", { path: selected, content: html });
    if (getActiveTab() === tab) updateTitle();
  } catch (error) {
    await message(String(error), { title: "Export HTML", kind: "error" });
  }
}

/* ---------- Markdown quick-insert ---------- */

function mdDispatch(fn) {
  if (!view) return;
  const spec = fn(view.state, view.state.selection.main);
  view.dispatch(spec);
  view.focus();
}

function mdSurround(left, right) {
  mdDispatch((state, sel) => {
    const text = state.sliceDoc(sel.from, sel.to);
    const changes = [{ from: sel.from, to: sel.to, insert: left + text + right }];
    if (sel.from === sel.to) {
      return {
        changes,
        selection: { anchor: sel.from + left.length },
      };
    }
    return {
      changes,
      selection: { anchor: sel.from + left.length, head: sel.to + left.length },
    };
  });
}

function mdToggleLinePrefix(markerReg, insertStr) {
  mdDispatch((state, sel) => {
    const changes = [];
    const first = state.doc.lineAt(sel.from);
    const last = state.doc.lineAt(sel.to > sel.from ? sel.to - 1 : sel.from);
    for (let l = first.number; l <= last.number; l++) {
      const { text, from } = state.doc.line(l);
      const m = markerReg.exec(text);
      if (m) changes.push({ from, to: from + m[0].length, insert: "" });
      else changes.push({ from, insert: insertStr });
    }
    return { changes };
  });
}

function mdHeading(level) {
  const prefix = "#".repeat(level) + " ";
  mdDispatch((state, sel) => {
    const changes = [];
    const first = state.doc.lineAt(sel.from);
    const last = state.doc.lineAt(sel.to > sel.from ? sel.to - 1 : sel.from);
    for (let l = first.number; l <= last.number; l++) {
      const { text, from } = state.doc.line(l);
      const m = /^#{1,6}\s*/.exec(text);
      if (m) changes.push({ from, to: from + m[0].length, insert: prefix });
      else changes.push({ from, insert: prefix });
    }
    return { changes };
  });
}

function mdCodeBlock() {
  mdDispatch((state, sel) => {
    const text = state.sliceDoc(sel.from, sel.to);
    const changes = [{ from: sel.from, to: sel.to, insert: "```\n" + text + "\n```" }];
    if (sel.from === sel.to) {
      return {
        changes,
        selection: { anchor: sel.from + 4 },
      };
    }
    return {
      changes,
      selection: { anchor: sel.from + 4, head: sel.from + 4 + text.length },
    };
  });
}

function mdInlineLink(image) {
  mdDispatch((state, sel) => {
    const label = state.sliceDoc(sel.from, sel.to) || (image ? "alt" : "text");
    const marker = image ? "!" : "";
    const line = `${marker}[${label}](url)`;
    const changes = [{ from: sel.from, to: sel.to, insert: line }];
    return {
      changes,
      selection: { anchor: sel.from + marker.length + 1, head: sel.from + marker.length + 1 + label.length },
    };
  });
}

function mdTable() {
  mdDispatch((state, sel) => {
    const table = "\n\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n| Cell | Cell | Cell |\n\n";
    const at = sel.from;
    return {
      changes: [{ from: at, insert: table }],
      selection: { anchor: at + 2 },
    };
  });
}

function mdHr() {
  mdDispatch((state, sel) => {
    const line = state.doc.lineAt(sel.from);
    return { changes: [{ from: line.from, insert: "---\n" }] };
  });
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
  if (paths.length === 0 && !Array.isArray(s.unsavedTabs)) {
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
  const unsavedEntries = Array.isArray(s.unsavedTabs) ? s.unsavedTabs : [];
  for (const u of unsavedEntries) {
    if (!u || !u.id || !u.tmpPath) continue;
    if (tabs.some((t) => t.unsavedId === u.id)) continue;
    let content = "";
    try {
      content = await invoke("read_text_file", { path: u.tmpPath });
    } catch {
      continue;
    }
    const untitled = createTab({
      path: null,
      title: u.title || "Untitled",
      content,
      unsavedId: u.id,
      tmpPath: u.tmpPath,
    });
    untitled.dirty = content.length > 0;
  }
  if (tabs.length === 0) createTab();
  let active = null;
  const key = s.activeKey;
  if (key) {
    active = key.startsWith("u:")
      ? tabs.find((t) => t.unsavedId === key.slice(2))
      : tabs.find((t) => t.path === key);
  }
  if (!active && s.activePath) {
    active = tabs.find((t) => t.path === s.activePath);
  }
  if (!active) active = tabs[tabs.length - 1] ?? null;
  if (active) activateTab(active.id);
}

/* ---------- Drag & drop ---------- */

webview.onDragDropEvent((event) => {
  if (event.payload.type === "drop") {
    for (const p of event.payload.paths) {
      openFileByPath(p);
    }
  }
});

/* ---------- Window close ---------- */

appWindow.onCloseRequested(async (event) => {
  event.preventDefault();
  try {
    for (const t of tabs) {
      if (t.path && isDirty(t) && autoSaveEnabled) {
        if (t.autosaveTimer) clearTimeout(t.autosaveTimer);
        await autosave(t);
      }
    }
    for (const t of tabs) {
      if (!t.path) {
        await persistUntitledTab(t);
      }
    }
    saveSettings();
  } finally {
    appWindow.destroy();
  }
});

window.addEventListener("pagehide", () => {
  for (const t of tabs) {
    if (!t.path) persistUntitledTab(t);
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
      animateCloseAndRemove(overlay, () => {
        document.removeEventListener("keydown", onKey, true);
        resolve(value);
      });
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
  if (event.key === "F11") {
    event.preventDefault();
    setZenMode(!zenMode);
    return;
  }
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
  } else if (key === "m") {
    event.preventDefault();
    togglePreview();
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
  toggleSearchPanel(view);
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
document.querySelector("#btn-explorer-new").addEventListener("click", newFileInExplorer);
btnZoomOut.addEventListener("click", () => zoomBy(-0.1));
btnZoomIn.addEventListener("click", () => zoomBy(0.1));
btnZoomReset.addEventListener("click", resetZoom);
settingsMenuEl.addEventListener("click", (e) => e.stopPropagation());
document.querySelector("#settings-personalize").addEventListener("click", () => {
  closeMenu(settingsMenuEl);
  showPersonalize();
});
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
minimapToggle.addEventListener("change", () => {
  setShowMinimap(minimapToggle.checked);
});
zenToggle.addEventListener("change", () => {
  setZenMode(zenToggle.checked);
});
btnPreviewToggle.addEventListener("click", togglePreview);
btnJsonPrettyEl.addEventListener("click", toggleJsonPretty);
initPreviewResizer();
initExplorerResizer();
const mdButtonActions = {
  "md-bold": () => mdSurround("**", "**"),
  "md-italic": () => mdSurround("*", "*"),
  "md-strike": () => mdSurround("~~", "~~"),
  "md-code": () => mdSurround("`", "`"),
  "md-h1": () => mdHeading(1),
  "md-h2": () => mdHeading(2),
  "md-link": () => mdInlineLink(false),
  "md-image": () => mdInlineLink(true),
  "md-codeblock": mdCodeBlock,
  "md-ul": () => mdToggleLinePrefix(/^\s*(?:[-*+])\s+/, "- "),
  "md-ol": () => mdToggleLinePrefix(/^\s*(?:\d+\.)\s+/, "1. "),
  "md-task": () => mdToggleLinePrefix(/^\s*(?:[-*+])\s+\[[ xX]\]\s+/, "- [ ] "),
  "md-quote": () => mdToggleLinePrefix(/^\s*>\s?/, "> "),
  "md-table": mdTable,
  "md-hr": mdHr,
  "md-export": exportMarkdownHtml,
};
for (const [id, action] of Object.entries(mdButtonActions)) {
  document.querySelector("#" + id)?.addEventListener("click", action);
}

restoreSession();
refreshRecentMenu();
initPDFModule({
  tabs,
  activeId,
  onOpenPdf: async () => {
    const selected = await openDialog({
      multiple: true,
      filters: [{ name: "PDF Files", extensions: ["pdf"] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    for (const p of paths) await openFileByPath(p);
  },
  savePath: async (defaultName, ext) =>
    saveDialog({
      defaultPath: defaultName,
      filters: [{ name: ext.toUpperCase() + " File", extensions: [ext] }],
    }),
  pickFolder: async () => openDialog({ directory: true }),
});

initImageView({
  tabs,
  activeId,
  onOpenImage: async () => {
    const selected = await openDialog({
      multiple: true,
      filters: IMAGE_FILTERS,
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    for (const p of paths) await openFileByPath(p);
  },
  savePath: (name, filters) =>
    saveDialog({ defaultPath: name, filters }),
  onImageDirty: () => {
    renderTabs();
    updateTitle();
  },
  onImageSaved: () => {
    renderTabs();
    updateTitle();
    refreshRecentMenu();
  },
});