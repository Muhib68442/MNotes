import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { createAnnotationController } from "./annotations.js";
import { beginLoading, endLoading } from "./loading.js";

export const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png"]);
export const isImagePath = (p) =>
  p && IMAGE_EXTENSIONS.has((p.split(".").pop() || "").toLowerCase());

const imageViewEl = document.createElement("div");
imageViewEl.id = "image-view";
imageViewEl.className = "hidden";
document.querySelector("#editor")?.appendChild(imageViewEl);

const imageScrollerEl = document.createElement("div");
imageScrollerEl.id = "image-scroller";
imageViewEl.appendChild(imageScrollerEl);

const imageToolbarEl = document.querySelector("#image-toolbar");
const imageStatusEl = document.querySelector("#image-status");
const imgZoomDisplayEl = document.querySelector("#img-zoom");
const imgStatusFileEl = document.querySelector("#img-status-file");
const imgStatusSizeEl = document.querySelector("#img-status-size");
const imgWidthValueEl = document.querySelector("#img-width-value");
const imgCurrentColorEl = document.querySelector("#img-current-color");

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function setImageVisible(open) {
  imageToolbarEl?.classList.toggle("hidden", !open);
  imageViewEl.classList.toggle("hidden", !open);
  imageStatusEl?.classList.toggle("hidden", !open);
  document.body.classList.toggle("image-mode", open);
}

function imgToast(title, text) {
  document.querySelector(".pdf-toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "pdf-toast";
  const msg = document.createElement("span");
  msg.className = "pdf-toast-msg";
  msg.textContent = title ? `${title} \u2014 ${text}` : text;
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

let currentTab = null;
let currentAnnot = null;
let attachedAnnot = null;
let ctxRef = null;
let renderTimer = null;
let lastContainerW = 0;
let lastContainerH = 0;

function frameRect(el) {
  return el.getBoundingClientRect();
}

function containerSize() {
  const r = frameRect(imageViewEl);
  return { w: r.width, h: r.height };
}

function fitZoomFor(p, cw, ch) {
  const d = p.dims;
  if (!d || !d.w || !d.h) return 1;
  const fw = (cw - 48) / d.w;
  const fh = (ch - 48) / d.h;
  return clamp(Math.min(fw, fh), 0.05, 8) || 1;
}

function updateZoomDisplay(p) {
  if (!imgZoomDisplayEl) return;
  const z = p.zoom ?? 1;
  imgZoomDisplayEl.textContent =
    p.fit === "fit" ? "Fit" : `${Math.round(z * 100)}%`;
}

function applyImageZoom(tab) {
  const p = tab.image;
  if (!p?.master) return;
  if (p.fit === "fit") {
    const { w, h } = containerSize();
    if (w && h) p.zoom = fitZoomFor(p, w, h);
  }
  const z = p.zoom ?? 1;
  const cw = Math.max(1, Math.round(p.dims.w * z));
  const ch = Math.max(1, Math.round(p.dims.h * z));
  p.viewW = cw;
  p.viewH = ch;
  const img = p.displayCanvas;
  const ov = p.overlayCanvas;
  img.width = cw;
  img.height = ch;
  img.style.width = cw + "px";
  img.style.height = ch + "px";
  ov.width = cw;
  ov.height = ch;
  ov.style.width = cw + "px";
  ov.style.height = ch + "px";
  const ctx = img.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(p.master, 0, 0, cw, ch);
}

let wrapEl = null;
let imageCanvasEl = null;
let overlayCanvasEl = null;

function buildDom(tab) {
  imageScrollerEl.textContent = "";
  wrapEl = document.createElement("div");
  wrapEl.className = "img-page-wrap";
  imageCanvasEl = document.createElement("canvas");
  imageCanvasEl.className = "img-image-canvas";
  overlayCanvasEl = document.createElement("canvas");
  overlayCanvasEl.className = "img-annot-canvas pdf-annot-canvas";
  overlayCanvasEl.dataset.pageNum = "1";
  wrapEl.append(imageCanvasEl, overlayCanvasEl);
  imageScrollerEl.appendChild(wrapEl);
  tab.image.displayCanvas = imageCanvasEl;
  tab.image.overlayCanvas = overlayCanvasEl;
  tab.image.wrapEl = wrapEl;
}

function attachAnnot(annot) {
  if (attachedAnnot === annot) return;
  attachedAnnot?.detach?.();
  attachedAnnot = annot;
  annot?.attach?.(imageScrollerEl);
}

function detachAnnot() {
  attachedAnnot?.detach?.();
  attachedAnnot = null;
}

function renderImage(tab) {
  if (!tab.image?.master || imageViewEl.classList.contains("hidden")) return;
  if (!wrapEl || tab.image.wrapEl !== wrapEl) buildDom(tab);
  attachAnnot(tab.image.annot);
  applyImageZoom(tab);
  currentAnnot = tab.image.annot;
  currentAnnot?.setOverlays(
    new Map([[1, { canvas: overlayCanvasEl, scale: tab.image.zoom }]]),
  );
  currentAnnot?.redraw();
  updateZoomDisplay(tab.image);
  if (imgStatusSizeEl && tab.image.dims) {
    imgStatusSizeEl.textContent = `${tab.image.dims.w}\u00d7${tab.image.dims.h}px`;
    imgStatusSizeEl.title = `${tab.image.natural.w}\u00d7${tab.image.natural.h}px`;
  }
}

function scheduleRender(tab) {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => renderImage(tab), 60);
}

function fitView(tab) {
  const p = tab.image;
  if (!p?.master) return;
  p.fit = "fit";
  p.zoom = 1;
  renderImage(tab);
}

function buildMaster(tab) {
  const p = tab.image;
  const rot = p.rotation; // quarters clockwise
  const mirrored = p.mirrored;
  let w = p.natural.w;
  let h = p.natural.h;
  if (rot % 2 === 1) {
    const t = w;
    w = h;
    h = t;
  }
  p.dims = { w, h };
  const master = document.createElement("canvas");
  master.width = w;
  master.height = h;
  const ctx = master.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingQuality = "high";
  ctx.translate(w / 2, h / 2);
  ctx.rotate((rot * 90 * Math.PI) / 180);
  if (mirrored) ctx.scale(-1, 1);
  ctx.drawImage(p.source, -p.natural.w / 2, -p.natural.h / 2);
  p.master = master;
}

const imageLoadingTokens = new Map();

export async function activateImageTab(tab) {
  if (currentTab && currentTab !== tab) {
    const prevToken = imageLoadingTokens.get(currentTab.id);
    if (prevToken) {
      imageLoadingTokens.delete(currentTab.id);
      endLoading(prevToken);
    }
  }
  currentTab = tab;
  setImageVisible(true);
  if (imgStatusFileEl) {
    imgStatusFileEl.textContent = tab.path || "";
    imgStatusFileEl.title = tab.path || "";
  }
  const token = beginLoading(`Loading ${tab.title || "Image"}\u2026`);
  imageLoadingTokens.set(tab.id, token);
  try {
    if (!tab.image) {
      const dataUrl = await invoke("image_data_url", { path: tab.path });
      const img = new Image();
      img.src = dataUrl;
      await img.decode();
      if (!img.naturalWidth || !img.naturalHeight) {
        throw new Error("Image has no encoded size");
      }
      const annot = createAnnotationController();
      annot.subscribe((ev) => {
        if (ev.name === "change" || ev.name === "history") markDirty(tab);
        if (ev.name === "tool" || ev.name === "color" || ev.name === "width") {
          if (currentAnnot === annot) syncToolUI();
        }
      });
      tab.image = {
        source: img,
        natural: { w: img.naturalWidth, h: img.naturalHeight },
        dims: { w: img.naturalWidth, h: img.naturalHeight },
        rotation: 0,
        mirrored: false,
        fit: "fit",
        zoom: 1,
        dirty: false,
        viewW: 0,
        viewH: 0,
        master: null,
        displayCanvas: null,
        overlayCanvas: null,
        wrapEl: null,
        annot,
      };
      buildMaster(tab);
    }
    if (currentTab !== tab) return;
    renderImage(tab);
  } catch (error) {
    console.error("[image] failed to load:", error);
    if (currentTab !== tab) return;
    setImageVisible(false);
    imgToast("Open Image failed", String(error?.message || error));
    return;
  } finally {
    if (imageLoadingTokens.get(tab.id) === token) {
      imageLoadingTokens.delete(tab.id);
    }
    endLoading(token);
  }
  syncToolUI();
}

export function deactivateImageTab() {
  if (currentTab) {
    const token = imageLoadingTokens.get(currentTab.id);
    if (token) {
      imageLoadingTokens.delete(currentTab.id);
      endLoading(token);
    }
  }
  currentTab = null;
  currentAnnot = null;
  detachAnnot();
  setImageVisible(false);
}

export function releaseImageTab(tab) {
  if (tab?.image?.annot && attachedAnnot === tab.image.annot) {
    detachAnnot();
  }
}

/* ---------- Annotations: rotate / mirror ---------- */

function makeGeoTransform(fn) {
  return (sh) => {
    if (sh.points) {
      for (const p of sh.points) {
        const q = fn(p.x, p.y);
        p.x = q.x;
        p.y = q.y;
      }
      return;
    }
    if (sh.kind === "line" || sh.kind === "arrow") {
      const a = fn(sh.x1, sh.y1);
      const b = fn(sh.x2, sh.y2);
      sh.x1 = a.x;
      sh.y1 = a.y;
      sh.x2 = b.x;
      sh.y2 = b.y;
      return;
    }
    if (sh.kind === "text") {
      const q = fn(sh.x, sh.y);
      sh.x = q.x;
      sh.y = q.y;
      return;
    }
    if (sh.kind === "rect" || sh.kind === "circle") {
      const a = fn(sh.x, sh.y);
      const b = fn(sh.x + sh.w, sh.y + sh.h);
      sh.x = Math.min(a.x, b.x);
      sh.y = Math.min(a.y, b.y);
      sh.w = Math.abs(b.x - a.x);
      sh.h = Math.abs(b.y - a.y);
    }
  };
}

function rotate90(tab, clockwise) {
  const p = tab.image;
  const d = { w: p.dims.w, h: p.dims.h };
  p.annot.transformShapes(
    makeGeoTransform(
      clockwise
        ? (x, y) => ({ x: d.h - y, y: x })
        : (x, y) => ({ x: y, y: d.w - x }),
    ),
  );
  p.rotation = (p.rotation + (clockwise ? 1 : 3)) % 4;
  buildMaster(tab);
  markDirty(tab);
  renderImage(tab);
}

function mirrorImage(tab) {
  const p = tab.image;
  const d = p.dims;
  p.annot.transformShapes(makeGeoTransform((x, y) => ({ x: d.w - x, y })));
  p.mirrored = !p.mirrored;
  buildMaster(tab);
  markDirty(tab);
  renderImage(tab);
}

/* ---------- Dirty tracking / state refresh ---------- */

function markDirty(tab) {
  if (!tab?.image || tab.image.dirty) return;
  tab.image.dirty = true;
  ctxRef?.onImageDirty?.();
}

function clearDirty(tab) {
  if (!tab?.image || !tab.image.dirty) return;
  tab.image.dirty = false;
  ctxRef?.onImageDirty?.();
}

/* ---------- Save / Export ---------- */

function mimeOf(ext) {
  return ext === "png" ? "image/png" : "image/jpeg";
}

function fileExtOf(path, fallback) {
  const e = (path || "").split(".").pop()?.toLowerCase() ?? "";
  if (e === "png") return "png";
  if (e === "jpg" || e === "jpeg") return "jpg";
  return fallback;
}

function baseNameOf(p) {
  return (p || "image").split(/[\\/]/).filter(Boolean).pop() || p;
}

/** Ensure a save/export path carries a supported image extension. */
function withImageExt(path, fallbackExt) {
  const trimmed = String(path || "").replace(/\.+$/, "");
  const m = /\.([^./\\]+)$/.exec(trimmed);
  const e = m ? m[1].toLowerCase() : "";
  if (e === "png" || e === "jpg" || e === "jpeg") return trimmed;
  return `${trimmed}.${fallbackExt}`;
}

/** Composite the current (rotated/mirrored) image; optionally draw annotations. */
function compositeImage(tab, includeAnnotations, background) {
  const p = tab.image;
  if (!p?.master) return null;
  const w = p.dims.w;
  const h = p.dims.h;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(p.master, 0, 0);
  if (includeAnnotations) {
    p.annot.renderTo(ctx, {
      transform: { x: 0, y: 0, scale: 1, rot: 0 },
      canvasWidth: w,
    });
  }
  return out;
}

function canvasToB64(canvas, mime, quality) {
  return canvas.toDataURL(mime, quality).split(",")[1] ?? "";
}

async function writeImageBytes(path, b64) {
  if (!b64) throw new Error("Canvas produced no image data");
  await invoke("write_export_file", { path, contentsB64: b64 });
}

async function saveComposited(tab, path, includeAnnotations) {
  const ext = fileExtOf(path, "png");
  const canvas = compositeImage(tab, includeAnnotations, ext === "jpg" ? "#ffffff" : null);
  const b64 = canvasToB64(canvas, mimeOf(ext), 0.92);
  await writeImageBytes(path, b64);
}

const IMG_SAVE_FILTERS = [
  { name: "PNG Image", extensions: ["png"] },
  { name: "JPEG Image", extensions: ["jpg"] },
];

export async function saveCurrentImage(tab = currentTab) {
  if (!tab?.image?.master) return false;
  try {
    if (tab.path) {
      await saveComposited(tab, tab.path, true);
      clearDirty(tab);
      ctxRef?.onImageSaved?.(tab);
      imgToast("Save complete", tab.path);
      return true;
    }
    return await saveImageAs(tab);
  } catch (error) {
    console.error("[image-save] failed:", error);
    imgToast("Save failed", String(error?.message || error));
    return false;
  }
}

export async function saveImageAs(tab = currentTab) {
  if (!tab?.image?.master) return false;
  const defaultExt = fileExtOf(tab.path, "png");
  const base = (tab.title || "image").replace(/\.[^.]+$/, "");
  const selected = await ctxRef.savePath(`${base}.${defaultExt}`, IMG_SAVE_FILTERS);
  if (!selected) return false;
  const path = withImageExt(selected, defaultExt);
  try {
    await saveComposited(tab, path, true);
    tab.path = path;
    tab.title = baseNameOf(path);
    tab.isImage = true;
    clearDirty(tab);
    if (imgStatusFileEl) {
      imgStatusFileEl.textContent = tab.path;
      imgStatusFileEl.title = tab.path;
    }
    invoke("add_recent_file", { path }).catch(() => {});
    ctxRef?.onImageSaved?.(tab);
    imgToast("Save As complete", path);
    return true;
  } catch (error) {
    console.error("[image-save-as] failed:", error);
    imgToast("Save As failed", String(error?.message || error));
    return false;
  }
}

export async function saveImageCopy() {
  const tab = currentTab;
  if (!tab?.image?.master) return false;
  const defaultExt = fileExtOf(tab.path, "png");
  const base = (tab.title || "image").replace(/\.[^.]+$/, "");
  const selected = await ctxRef.savePath(`${base}-copy.${defaultExt}`, IMG_SAVE_FILTERS);
  if (!selected) return false;
  const path = withImageExt(selected, defaultExt);
  try {
    await saveComposited(tab, path, true);
    invoke("add_recent_file", { path }).catch(() => {});
    imgToast("Save As Copy complete", path);
    return true;
  } catch (error) {
    console.error("[image-save-copy] failed:", error);
    imgToast("Save As Copy failed", String(error?.message || error));
    return false;
  }
}

export async function exportImage(includeAnnotations, ext) {
  const tab = currentTab;
  if (!tab?.image?.master) return;
  const base = (tab.title || "image").replace(/\.[^.]+$/, "");
  const selected = await ctxRef.savePath(
    `${base}-${includeAnnotations ? "marked" : "original"}.${ext}`,
    [{ name: ext.toUpperCase() + " Image", extensions: [ext] }],
  );
  if (!selected) return;
  const path = withImageExt(selected, ext);
  try {
    const canvas = compositeImage(tab, includeAnnotations, ext === "jpg" ? "#ffffff" : null);
    const b64 = canvasToB64(canvas, mimeOf(ext), 0.92);
    await writeImageBytes(path, b64);
    imgToast("Export complete", path);
  } catch (error) {
    console.error("[image-export] failed:", error);
    imgToast("Export failed", String(error?.message || error));
  }
}

/* ---------- Toolbar UI ---------- */

const TOOL_TO_ID = {
  select: "img-tool-select",
  pen: "img-tool-pen",
  highlight: "img-tool-highlight",
  text: "img-tool-text",
  eraser: "img-tool-eraser",
  line: "img-tool-line",
  rect: "img-tool-rect",
  circle: "img-tool-circle",
  arrow: "img-tool-arrow",
};

function syncToolUI() {
  const s = currentTab?.image?.annot?.getState?.() ?? {};
  for (const [tool, id] of Object.entries(TOOL_TO_ID)) {
    document.getElementById(id)?.classList.toggle("active", s.tool === tool);
  }
  if (imgCurrentColorEl) imgCurrentColorEl.style.background = s.color ?? "#ff5252";
  document
    .querySelectorAll("#img-tool-color-btn + .img-dd-menu .img-swatch")
    .forEach((el) => el.classList.toggle("active", (el.dataset.color || "") === s.color));
  if (imgWidthValueEl) imgWidthValueEl.textContent = s.strokeWidth ?? 3;
}

function closeImgMenus() {
  imageToolbarEl
    ?.querySelectorAll(".img-dd.open")
    .forEach((el) => el.classList.remove("open"));
}

function currentTool() {
  return currentTab?.image?.annot?.getState?.()?.tool ?? "select";
}

function setTool(tool) {
  const tab = currentTab;
  if (!tab?.image?.annot) return;
  tab.image.annot.setTool(tool);
  syncToolUI();
}

function adjustWidth(delta) {
  const tab = currentTab;
  const annot = tab?.image?.annot;
  if (!annot) return;
  const s = annot.getState();
  annot.setStrokeWidth(clamp(Math.round((s.strokeWidth ?? 3) + delta), 1, 40));
  syncToolUI();
}

function zoomTo(factor) {
  const tab = currentTab;
  if (!tab?.image?.master) return;
  tab.image.fit = "actual";
  tab.image.zoom = clamp((tab.image.zoom ?? 1) * factor, 0.05, 8);
  renderImage(tab);
}

/* ---------- Keyboard shortcuts (image mode only) ---------- */

function isEditableTarget(t) {
  return (
    t &&
    (t.tagName === "INPUT" ||
      t.tagName === "TEXTAREA" ||
      t.isContentEditable ||
      t.classList?.contains("img-current-color"))
  );
}

document.addEventListener(
  "keydown",
  (e) => {
    if (imageViewEl.classList.contains("hidden") || !currentTab?.image) return;
    if (isEditableTarget(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === "z") {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) currentAnnot?.redo();
      else currentAnnot?.undo();
      return;
    }
    if (mod && key === "y") {
      e.preventDefault();
      e.stopPropagation();
      currentAnnot?.redo();
      return;
    }
    if (mod && (key === "=" || key === "+")) {
      e.preventDefault();
      e.stopPropagation();
      zoomTo(1.2);
      return;
    }
    if (mod && key === "-") {
      e.preventDefault();
      e.stopPropagation();
      zoomTo(1 / 1.2);
      return;
    }
    if (mod && key === "0") {
      e.preventDefault();
      e.stopPropagation();
      const tab = currentTab;
      if (!tab?.image?.master) return;
      tab.image.fit = "actual";
      tab.image.zoom = 1;
      renderImage(tab);
      return;
    }
  },
  true,
);

/* ---------- Middle-drag pan ---------- */

let panning = null;

imageViewEl.addEventListener("pointerdown", (e) => {
  if (imageViewEl.classList.contains("hidden")) return;
  if (e.button !== 1) return;
  e.preventDefault();
  panning = { x: e.clientX, y: e.clientY, sl: imageViewEl.scrollLeft, st: imageViewEl.scrollTop };
  imageViewEl.setPointerCapture(e.pointerId);
  imageViewEl.style.cursor = "grabbing";
});

imageViewEl.addEventListener("pointermove", (e) => {
  if (!panning) return;
  e.preventDefault();
  imageViewEl.scrollLeft = panning.sl - (e.clientX - panning.x);
  imageViewEl.scrollTop = panning.st - (e.clientY - panning.y);
});

function endPan(e) {
  if (!panning) return;
  panning = null;
  imageViewEl.style.cursor = "";
  try {
    imageViewEl.releasePointerCapture(e.pointerId);
  } catch {}
}

imageViewEl.addEventListener("pointerup", endPan);
imageViewEl.addEventListener("pointercancel", endPan);
imageViewEl.addEventListener("contextmenu", (e) => {
  if (e.button === 2 && panning) e.preventDefault();
});

export function initImageView(ctx) {
  ctxRef = ctx;
  if (!(ctxRef.savePath instanceof Function)) {
    ctxRef.savePath = async () => null;
  }
  const wire = (id, fn) => {
    imageToolbarEl?.querySelector(id)?.addEventListener("click", fn);
  };
  const withTab = (fn) => {
    if (!currentTab?.image?.master) return;
    fn(currentTab);
  };

  wire("#btn-img-open", () => ctxRef.onOpenImage?.());
  wire("#img-tool-select", () => setTool("select"));
  wire("#img-tool-pen", () => setTool("pen"));
  wire("#img-tool-highlight", () => setTool("highlight"));
  wire("#img-tool-text", () => setTool("text"));
  wire("#img-tool-eraser", () => setTool("eraser"));
  wire("#img-tool-line", () => setTool("line"));
  wire("#img-tool-rect", () => setTool("rect"));
  wire("#img-tool-circle", () => setTool("circle"));
  wire("#img-tool-arrow", () => setTool("arrow"));
  wire("#img-tool-shapes", () => closeImgMenus());
  wire("#img-tool-color-btn", () => closeImgMenus());
  wire("#btn-img-export", () => closeImgMenus());

  wire("#btn-img-width-up", () => adjustWidth(1));
  wire("#btn-img-width-down", () => adjustWidth(-1));

  wire("#btn-img-undo", () => withTab((t) => t.image.annot.undo()));
  wire("#btn-img-redo", () => withTab((t) => t.image.annot.redo()));
  wire("#btn-img-clear", () => {
    withTab((t) => {
      t.image.annot.clear();
      markDirty(t);
    });
  });

  wire("#btn-img-rotate-ccw", () => withTab((t) => rotate90(t, false)));
  wire("#btn-img-rotate-cw", () => withTab((t) => rotate90(t, true)));
  wire("#btn-img-mirror", () => withTab((t) => mirrorImage(t)));

  wire("#btn-img-zoom-in", () => zoomTo(1.2));
  wire("#btn-img-zoom-out", () => zoomTo(1 / 1.2));
  wire("#btn-img-fit", () => withTab((t) => fitView(t)));
  wire("#btn-img-zoom-100", () => {
    withTab((t) => {
      t.image.fit = "actual";
      t.image.zoom = 1;
      renderImage(t);
    });
  });

  wire("#btn-img-save", () => saveCurrentImage());
  wire("#btn-img-save-as", () => saveImageAs());
  wire("#btn-img-save-copy", () => saveImageCopy());
  wire("#img-export-with-png", () => {
    closeImgMenus();
    exportImage(true, "png");
  });
  wire("#img-export-with-jpg", () => {
    closeImgMenus();
    exportImage(true, "jpg");
  });
  wire("#img-export-wo-png", () => {
    closeImgMenus();
    exportImage(false, "png");
  });
  wire("#img-export-wo-jpg", () => {
    closeImgMenus();
    exportImage(false, "jpg");
  });

  /* swatches set color */
  imageToolbarEl?.querySelectorAll(".img-swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      const tab = currentTab;
      if (!tab?.image?.annot) return;
      tab.image.annot.setColor(sw.dataset.color || "#ff5252");
      syncToolUI();
    });
  });

  /* dropdown open/close */
  imageToolbarEl?.querySelectorAll(".img-dd-trigger").forEach((trig) => {
    trig.addEventListener("click", (e) => {
      e.stopPropagation();
      const dd = trig.closest(".img-dd");
      if (!dd) return;
      imageToolbarEl.querySelectorAll(".img-dd.open").forEach((el) => {
        if (el !== dd) el.classList.remove("open");
      });
      dd.classList.toggle("open");
    });
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.target.closest("#image-toolbar .img-dd")) return;
      closeImgMenus();
    },
    true,
  );

  /* keep the image fitted when the window/view is resized */
  window.addEventListener("resize", () => {
    if (imageViewEl.classList.contains("hidden") || !currentTab?.image?.master) return;
    const t = currentTab;
    const { w, h } = containerSize();
    if (Math.abs(w - lastContainerW) > 1 || Math.abs(h - lastContainerH) > 1) {
      lastContainerW = w;
      lastContainerH = h;
      if (t.image.fit === "fit") t.image.zoom = 1;
      scheduleRender(t);
    }
  });

  imgStatusFileEl?.addEventListener("click", () => {
    if (currentTab?.image && currentTab.path) {
      revealItemInDir(currentTab.path).catch(() => {});
    }
  });

  /* Ctrl + wheel / trackpad pinch zoom (same smooth accumulation scheme as PDF) */
  let imgWheelAcc = 0;
  let imgWheelLast = 0;
  let imgWheelSign = 0;
  document.addEventListener(
    "wheel",
    (e) => {
      if (imageViewEl.classList.contains("hidden") || !currentTab?.image?.master) return;
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      const now = performance.now();
      if (now - imgWheelLast > 180) {
        imgWheelAcc = 0;
        imgWheelSign = 0;
      }
      imgWheelLast = now;
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16;
      else if (e.deltaMode === 2) dy *= imageViewEl.clientHeight;
      if (imgWheelSign && (dy < 0) !== (imgWheelSign < 0)) imgWheelAcc = 0;
      imgWheelSign = dy < 0 ? -1 : 1;
      imgWheelAcc += dy;
      if (Math.abs(imgWheelAcc) >= 30) {
        const t = currentTab;
        t.image.zoom = clamp((t.image.zoom ?? 1) * Math.exp(-imgWheelAcc * 0.001484), 0.05, 8);
        t.image.fit = "actual";
        renderImage(t);
        imgWheelAcc = 0;
      }
    },
    { capture: true, passive: false },
  );
}