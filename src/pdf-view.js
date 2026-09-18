import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { createAnnotationController } from "./annotations.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const pdfViewEl = document.createElement("div");
pdfViewEl.id = "pdf-view";
pdfViewEl.className = "hidden";
document.querySelector("#editor")?.appendChild(pdfViewEl);

const pdfToolbarEl = document.querySelector("#pdf-toolbar");
const pdfZoomDisplayEl = document.querySelector("#pdf-zoom");
const pdfPageDisplayEl = document.querySelector("#pdf-page");
const pdfPageJumpEl = document.querySelector("#pdf-page-jump");
const pdfStatusFileEl = document.querySelector("#pdf-status-file");
const pdfScrollerEl = document.createElement("div");
pdfScrollerEl.id = "pdf-scroller";
pdfViewEl.appendChild(pdfScrollerEl);

function setPdfToolbarVisible(open) {
  pdfToolbarEl?.classList.toggle("hidden", !open);
  pdfViewEl.classList.toggle("hidden", !open);
  document.body.classList.toggle("pdf-mode", open);
}

function getActivePdfTab(tabs, activeId) {
  return tabs.find((t) => t.id === activeId && t.isPdf) ?? null;
}

function frameRect(el) {
  return el.getBoundingClientRect();
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

let appTabs = null;
let currentTab = null;
let exportWithAnnotations = true;
let tempNoticeShown = false;

function pdfToast(title, text) {
  document.querySelector(".pdf-toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "pdf-toast";
  const msg = document.createElement("span");
  msg.className = "pdf-toast-msg";
  msg.textContent = title ? `${title} — ${text}` : text;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "pdf-toast-close";
  close.textContent = "\u00d7";
  close.title = "Dismiss";
  const fadeAway = () => {
    if (!toast.isConnected) return;
    toast.classList.add("fade");
    setTimeout(() => toast.remove(), 320);
  };
  close.addEventListener("click", fadeAway);
  toast.append(msg, close);
  document.body.appendChild(toast);
  setTimeout(fadeAway, 5200);
}

function notifyTempAnnotations() {
  if (tempNoticeShown) return;
  tempNoticeShown = true;
  pdfToast("Temporary Annotations", "They will be LOST when the PDF tab closes. The original PDF file is never modified.");
}

const PDF_VIEW_PAD = { x: 40, y: 20 };

function viewScale(p, page, base) {
  const fw = (base.width - PDF_VIEW_PAD.x) / page.view[2];
  const fh = (base.height - PDF_VIEW_PAD.y) / page.view[3];
  const fit = Math.min(fw, fh);
  const safeFit = Number.isFinite(fit) && fit > 0 ? fit : 1;
  const zoom = Number.isFinite(p.zoom) && p.zoom > 0 ? p.zoom : 1;
  if (p.fitMode === "width") return (Number.isFinite(fw) && fw > 0 ? fw : 1) * zoom;
  if (p.fitMode === "page") return safeFit * zoom;
  return zoom;
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

const pdfLoadPromises = new Map();

function hexOf(bytes, offset, len) {
  let s = "";
  for (let i = offset; i < offset + len && i < bytes.length; i++) {
    s += bytes[i].toString(16).padStart(2, "0");
  }
  return s;
}

async function loadPdfIfNeeded(tab) {
  if (tab.pdf) return;
  const b64 = await invoke("read_binary_file_b64", { path: tab.path });
  const data = base64ToBytes(b64);
  console.info(
    `[PDF] "${tab.path}" -> ${b64.length} b64 chars, ${data.length} bytes\n  head: ${hexOf(data, 0, 8)}\n  tail: ${hexOf(data, data.length - 8, 8)}`,
  );
  tab.pdf = {
    doc: null,
    url: null,
    pageNum: 1,
    fitMode: "page",
    zoom: 1,
    rotation: 0,
    mirrored: false,
    renderSeq: 0,
  };
  const blob = new Blob([data], { type: "application/pdf" });
  tab.pdf.url = URL.createObjectURL(blob);
  try {
    tab.pdf.doc = await pdfjsLib.getDocument({ url: tab.pdf.url }).promise;
  } catch (error) {
    console.warn("[PDF] blob-url load failed, falling back to data:", error);
    tab.pdf.doc = await pdfjsLib.getDocument({ data }).promise;
  }
}

/* ---------- Continuous multipage render ---------- */

const SCHEDULE_MS = 140;
const pageOffsets = [];
let renderTimer = null;

function updatePageIndicator(tab, n) {
  if (pdfPageDisplayEl) {
    pdfPageDisplayEl.textContent = `${n} / ${tab.pdf.doc.numPages}`;
  }
}

/* jump-to-page field: click the n/n indicator (or Ctrl+G) to edit */
function openPageJump() {
  if (!pdfPageDisplayEl || !pdfPageJumpEl) return;
  if (!pdfPageJumpEl.classList.contains("hidden")) return;
  pdfPageDisplayEl.classList.add("hidden");
  pdfPageJumpEl.classList.remove("hidden");
  pdfPageJumpEl.value = String(currentTab?.pdf?.pageNum ?? 1);
  pdfPageJumpEl.focus();
  pdfPageJumpEl.select();
}

function commitPageJump() {
  if (!pdfPageJumpEl || pdfPageJumpEl.classList.contains("hidden")) return;
  const t = currentTab;
  const n = parseInt(pdfPageJumpEl.value, 10);
  if (t?.pdf?.doc && Number.isFinite(n)) {
    scrollToPage(t, clamp(n, 1, t.pdf.doc.numPages), true);
  }
  pdfPageJumpEl.classList.add("hidden");
  pdfPageDisplayEl?.classList.remove("hidden");
}

pdfPageDisplayEl?.addEventListener("click", openPageJump);
pdfPageJumpEl?.addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key === "Enter") {
    e.preventDefault();
    commitPageJump();
  } else if (e.key === "Escape") {
    e.preventDefault();
    pdfPageJumpEl.classList.add("hidden");
    pdfPageDisplayEl?.classList.remove("hidden");
  }
});
pdfPageJumpEl?.addEventListener("blur", commitPageJump);

pdfStatusFileEl?.addEventListener("click", () => {
  if (currentTab?.path) revealItemInDir(currentTab.path).catch(() => {});
});

function updateZoomDisplay(p) {
  if (!pdfZoomDisplayEl) return;
  const zoom = p.zoom ?? 1;
  pdfZoomDisplayEl.textContent =
    p.fitMode === "width" && zoom === 1
      ? "Fit W"
      : p.fitMode === "page" && zoom === 1
        ? "Fit P"
        : `${Math.round(zoom * 100)}%`;
}

async function renderPdfPages(tab) {
  const p = tab.pdf;
  if (!p?.doc || pdfViewEl.classList.contains("hidden")) return;
  const seq = (p.renderSeq = (p.renderSeq || 0) + 1);
  const base = frameRect(pdfViewEl);
  const prevScrollRatio = pdfViewEl.scrollHeight
    ? pdfViewEl.scrollTop / pdfViewEl.scrollHeight
    : 0;
  pdfScrollerEl.textContent = "";
  pageOffsets.length = 0;
  const wraps = [];
  const overlays = new Map();
  for (let i = 1; i <= p.doc.numPages; i++) {
    if (p.renderSeq !== seq) return;
    const page = await p.doc.getPage(i);
    const scale = viewScale(p, page, base);
    const viewport = page.getViewport({ scale, rotation: p.rotation });
    const wrap = document.createElement("div");
    wrap.className = "pdf-page-wrap";
    const pcv = document.createElement("canvas");
    pcv.className = "pdf-page-canvas";
    const wpx = Math.max(1, Math.ceil(viewport.width));
    const hpx = Math.max(1, Math.ceil(viewport.height));
    pcv.width = wpx;
    pcv.height = hpx;
    pcv.style.width = wpx + "px";
    pcv.style.height = hpx + "px";
    const ov = document.createElement("canvas");
    ov.className = "pdf-annot-canvas";
    ov.dataset.pageNum = String(i);
    ov.width = wpx;
    ov.height = hpx;
    ov.style.width = wpx + "px";
    ov.style.height = hpx + "px";
    wrap.append(pcv, ov);
    pdfScrollerEl.appendChild(wrap);
    wraps.push({ wrap, pcv, ov, page, viewport });
    overlays.set(i, { canvas: ov, scale });
  }
  /* compute offsets from live layout so prev/next land page tops exactly */
  {
    for (const w of wraps) {
      pageOffsets.push(w.wrap.offsetTop);
    }
  }
  /* preserve approximate scroll position after rebuild */
  pdfViewEl.scrollTop = Math.round(prevScrollRatio * pdfViewEl.scrollHeight);
  annotController.setOverlays(overlays);
  /* paint each page sequentially (yields to browser) */
  for (const w of wraps) {
    if (p.renderSeq !== seq) return;
    const ctx = w.pcv.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (p.mirrored) {
      ctx.translate(w.viewport.width, 0);
      ctx.scale(-1, 1);
    }
    try {
      await w.page.render({ canvasContext: ctx, viewport: w.viewport }).promise;
    } catch (err) {
      if (p.renderSeq !== seq) return;
    }
  }
  if (p.renderSeq !== seq) return;
  annotController.redraw();
  updateZoomDisplay(p);
  updatePageIndicator(tab, tab.pdf.pageNum);
}

function scheduleRender(tab) {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => renderPdfPages(tab), SCHEDULE_MS);
}

function scrollToPage(tab, n, smooth) {
  const off = pageOffsets[n - 1];
  if (off == null) return;
  tab.pdf.pageNum = n;
  pdfViewEl.scrollTo({ top: off, behavior: smooth ? "smooth" : "auto" });
  updatePageIndicator(tab, n);
}

/* track scroll position to update page indicator */
pdfViewEl.addEventListener("scroll", () => {
  const t = currentTab;
  if (!t?.pdf?.doc || !pageOffsets.length) return;
  const st = pdfViewEl.scrollTop;
  let cur = 1;
  for (let i = 0; i < pageOffsets.length; i++) {
    if (pageOffsets[i] <= st + 48) cur = i + 1;
    else break;
  }
  if (t.pdf.pageNum !== cur) {
    t.pdf.pageNum = cur;
    updatePageIndicator(t, cur);
  }
});

/* re-layout when the window is resized */
window.addEventListener("resize", () => {
  const t = currentTab;
  if (t?.pdf?.doc && !pdfViewEl.classList.contains("hidden")) scheduleRender(t);
});

/* ---------- Annotation controller ---------- */

const annotController = createAnnotationController();

/* ---------- PDF keyboard shortcuts (active only in PDF mode) ---------- */

document.addEventListener("keydown", (e) => {
  if (pdfViewEl.classList.contains("hidden") || !currentTab?.pdf?.doc) return;
  const mod = e.ctrlKey || e.metaKey;
  if (!mod) return;
  const key = (e.key || "").toLowerCase();
  const editable = e.target?.closest?.("input, textarea, [contenteditable='true']");
  if (editable && key !== "g") return;
  if (key === "z") {
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) annotController.redo();
    else annotController.undo();
  } else if (key === "y") {
    e.preventDefault();
    e.stopPropagation();
    annotController.redo();
  } else if (key === "g") {
    e.preventDefault();
    e.stopPropagation();
    openPageJump();
  } else if (key === "=" || key === "+") {
    e.preventDefault();
    e.stopPropagation();
    currentTab.pdf.zoom = clamp((currentTab.pdf.zoom ?? 1) * 1.2, 0.2, 8);
    scheduleRender(currentTab);
  } else if (key === "-") {
    e.preventDefault();
    e.stopPropagation();
    currentTab.pdf.zoom = clamp((currentTab.pdf.zoom ?? 1) / 1.2, 0.2, 8);
    scheduleRender(currentTab);
  } else if (key === "0") {
    e.preventDefault();
    e.stopPropagation();
    currentTab.pdf.zoom = 1;
    scheduleRender(currentTab);
  }
});

/* ---------- Export helpers ---------- */

async function renderPageToCanvas(doc, pageNum, scale, rotation) {
  const page = await doc.getPage(pageNum);
  const viewport = page.getViewport({ scale, rotation });
  const c = document.createElement("canvas");
  c.width = Math.ceil(viewport.width);
  c.height = Math.ceil(viewport.height);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  if (exportWithAnnotations) {
    annotController.renderTo(ctx, {
      transform: { x: 0, y: 0, scale, rot: 0 },
      canvasWidth: c.width,
      page: pageNum,
    });
  }
  return c;
}

function canvasToBase64(canvas, mime, quality) {
  return canvas.toDataURL(mime, quality).split(",")[1] ?? "";
}

function joinPath(dir, name) {
  return dir.replace(/[\\/]+$/, "") + "\\" + name;
}

async function pageText(doc, pageNum) {
  const page = await doc.getPage(pageNum);
  const tc = await page.getTextContent();
  return (tc?.items ?? []).map((i) => i.str || "").join(" ");
}

async function findMatchPage(doc, query, startPage, forward) {
  const q = query.trim().toLowerCase();
  const n = doc.numPages;
  if (!q) return null;
  for (let step = 0; step < n; step++) {
    let pn = startPage + (forward ? step : -step);
    if (pn < 1) pn += n;
    else if (pn > n) pn -= n;
    const text = await pageText(doc, pn);
    if (text.toLowerCase().includes(q)) return pn;
  }
  return null;
}

/* ---------- Lifecycle ---------- */

export async function activatePdfTab(tab) {
  currentTab = tab;
  setPdfToolbarVisible(true);
  if (pdfStatusFileEl) {
    pdfStatusFileEl.textContent = tab.path || "";
    pdfStatusFileEl.title = tab.path || "";
  }
  let active = pdfLoadPromises.get(tab.id);
  if (!active) {
    active = (async () => {
      await loadPdfIfNeeded(tab);
      await renderPdfPages(tab);
    })();
    pdfLoadPromises.set(tab.id, active);
  }
  try {
    await active;
  } catch (error) {
    console.error("Failed to load PDF:", error);
    setPdfToolbarVisible(false);
    return;
  }
  pdfLoadPromises.delete(tab.id);
  window.pdfTabState = { tabs: appTabs ?? [], activeId: tab.id };
}

export function deactivatePdfTab() {
  currentTab = null;
  setPdfToolbarVisible(false);
}

export function releasePdfTab(tab) {
  if (tab?.pdf?.url) {
    URL.revokeObjectURL(tab.pdf.url);
    tab.pdf.url = null;
  }
}

/* ---------- Module init (called once) ---------- */

export function initPDFModule(ctx) {
  appTabs = ctx.tabs;
  window.pdfTabState = { tabs: appTabs, activeId: ctx.activeId };
  const wire = (id, fn) => {
    document.querySelector(id)?.addEventListener("click", fn);
  };
  const activePdfTab = () => {
    const tabs = appTabs ?? ctx.tabs ?? [];
    const id = window.pdfTabState?.activeId ?? ctx.activeId;
    const tab = getActivePdfTab(tabs, id);
    if (!tab?.pdf?.doc || pdfViewEl.classList.contains("hidden")) return null;
    return tab;
  };
  const withTab = (fn) => {
    const tab = activePdfTab();
    if (tab) fn(tab);
  };
  const withTabAsync = (fn) => {
    const tab = activePdfTab();
    if (tab) fn(tab).catch(() => {});
  };
  const syncToolUI = () => {
    const state = annotController.getState();
    const toolBtns = document.querySelectorAll(
      "#pdf-toolbar .pdf-tool-pick, #pdf-toolbar .pdf-shape-item",
    );
    for (const b of toolBtns) {
      b.classList.toggle("active", b.id.replace("pdf-tool-", "") === state.tool);
    }
    for (const s of document.querySelectorAll(".pdf-swatch")) {
      s.classList.toggle("active", s.dataset.color === state.color);
    }
    const cur = document.querySelector("#pdf-current-color");
    if (cur) cur.style.background = state.color;
    const wEl = document.querySelector("#pdf-width-value");
    if (wEl) wEl.textContent = String(state.strokeWidth);
  };
  annotController.subscribe(() => syncToolUI());

  const allDds = () => document.querySelectorAll(".pdf-dd");
  const closeAllDds = () => {
    for (const dd of allDds()) dd.classList.remove("open");
  };
  for (const trig of document.querySelectorAll(".pdf-dd-trigger")) {
    trig.addEventListener("click", (e) => {
      e.stopPropagation();
      const dd = trig.closest(".pdf-dd");
      if (!dd) return;
      const wasOpen = dd.classList.contains("open");
      closeAllDds();
      if (!wasOpen) dd.classList.add("open");
    });
  }
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest?.(".pdf-dd")) closeAllDds();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllDds();
  });

  wire("#btn-pdf-open", () => ctx.onOpenPdf?.());
  wire("#btn-pdf-prev", () =>
    withTab((t) => {
      if (t.pdf.pageNum > 1) scrollToPage(t, t.pdf.pageNum - 1, true);
    }),
  );
  wire("#btn-pdf-next", () =>
    withTab((t) => {
      if (t.pdf.pageNum < t.pdf.doc.numPages) scrollToPage(t, t.pdf.pageNum + 1, true);
    }),
  );
  wire("#btn-pdf-zoom-in", () =>
    withTab((t) => {
      t.pdf.zoom = clamp((t.pdf.zoom ?? 1) * 1.2, 0.2, 8);
      scheduleRender(t);
    }),
  );
  wire("#btn-pdf-zoom-out", () =>
    withTab((t) => {
      t.pdf.zoom = clamp((t.pdf.zoom ?? 1) / 1.2, 0.2, 8);
      scheduleRender(t);
    }),
  );
  wire("#btn-pdf-zoom-100", () =>
    withTab((t) => {
      t.pdf.zoom = 1;
      scheduleRender(t);
    }),
  );
  wire("#btn-pdf-fit-width", () =>
    withTab((t) => {
      t.pdf.fitMode = "width";
      t.pdf.zoom = 1;
      scheduleRender(t);
    }),
  );
  wire("#btn-pdf-fit-page", () =>
    withTab((t) => {
      t.pdf.fitMode = "page";
      t.pdf.zoom = 1;
      scheduleRender(t);
    }),
  );
  wire("#btn-pdf-rotate", () =>
    withTab((t) => {
      t.pdf.rotation = (t.pdf.rotation + 90) % 360;
      scheduleRender(t);
    }),
  );
  wire("#btn-pdf-mirror", () =>
    withTab((t) => {
      t.pdf.mirrored = !t.pdf.mirrored;
      scheduleRender(t);
    }),
  );

  const searchInput = document.querySelector("#pdf-search-input");
  const runSearch = (forward) =>
    withTabAsync(async (t) => {
      const q = searchInput?.value ?? "";
      if (!q.trim()) return;
      const start = t.pdf.pageNum + (forward ? 1 : -1);
      const target = await findMatchPage(t.pdf.doc, q, start, forward);
      if (target) {
        scrollToPage(t, target, true);
      } else {
        pdfToast("PDF Search", `No matches for "${q.trim()}"`);
      }
    });
  wire("#btn-pdf-search-prev", () => runSearch(false));
  wire("#btn-pdf-search-next", () => runSearch(true));
  searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") runSearch(true);
  });

  for (const b of document.querySelectorAll(
    "#pdf-toolbar .pdf-tool-pick, #pdf-toolbar .pdf-shape-item",
  )) {
    b.addEventListener("click", () => {
      annotController.setTool(b.id.replace("pdf-tool-", ""));
      notifyTempAnnotations();
      syncToolUI();
      closeAllDds();
    });
  }
  for (const s of document.querySelectorAll(".pdf-swatch")) {
    s.addEventListener("click", () => {
      annotController.setColor(s.dataset.color);
      notifyTempAnnotations();
      syncToolUI();
      closeAllDds();
    });
  }
  wire("#btn-pdf-width-down", () => {
    const w = annotController.getState().strokeWidth - 1;
    annotController.setStrokeWidth(Math.max(1, w));
    notifyTempAnnotations();
    syncToolUI();
  });
  wire("#btn-pdf-width-up", () => {
    const w = annotController.getState().strokeWidth + 1;
    annotController.setStrokeWidth(w);
    notifyTempAnnotations();
    syncToolUI();
  });
  wire("#btn-pdf-undo", () => annotController.undo());
  wire("#btn-pdf-redo", () => annotController.redo());
  wire("#btn-pdf-clear", () => annotController.clear());

  const ctxSavePath =
    ctx.savePath ??
    (async () => {
      return null;
    });
  const ctxPickFolder =
    ctx.pickFolder ??
    (async () => {
      return null;
    });
  const exportMime = (ext) => (ext === "png" ? "image/png" : "image/jpeg");
  const exportCurrent = (ext) =>
    withTabAsync(async (t) => {
      const page = await t.pdf.doc.getPage(t.pdf.pageNum);
      const base = frameRect(pdfViewEl);
      const scale = Math.max(1, viewScale(t.pdf, page, base) * 2);
      const canvas = await renderPageToCanvas(t.pdf.doc, t.pdf.pageNum, scale, t.pdf.rotation);
      const baseName = (t.title || "page").replace(/\.[^.]+$/, "");
      const path = await ctxSavePath(`${baseName}-p${t.pdf.pageNum}.${ext}`, ext);
      if (!path) return;
      await invoke("write_export_file", {
        path,
        contents_b64: canvasToBase64(canvas, exportMime(ext), 0.92),
      });
    });
  const exportAll = (ext) =>
    withTabAsync(async (t) => {
      const baseName = (t.title || "pages").replace(/\.[^.]+$/, "");
      const folder = await ctxPickFolder();
      if (!folder) return;
      for (let i = 1; i <= t.pdf.doc.numPages; i++) {
        const canvas = await renderPageToCanvas(t.pdf.doc, i, 2, t.pdf.rotation);
        await invoke("write_export_file", {
          path: joinPath(folder, `${baseName}-p${i}.${ext}`),
          contents_b64: canvasToBase64(canvas, exportMime(ext), 0.92),
        });
      }
    });
  wire("#btn-pdf-export-page-png", () => exportCurrent("png"));
  wire("#btn-pdf-export-page-jpg", () => exportCurrent("jpg"));
  wire("#btn-pdf-export-all-png", () => exportAll("png"));
  wire("#btn-pdf-export-all-jpg", () => exportAll("jpg"));
  wire("#btn-pdf-export-annot", () => {
    exportWithAnnotations = !exportWithAnnotations;
    const btn = document.querySelector("#btn-pdf-export-annot");
    if (btn) btn.textContent = exportWithAnnotations ? "Annot: On" : "Annot: Off";
  });

  annotController.attach(pdfScrollerEl);
}