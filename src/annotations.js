/* MNotes PDF annotation tools (temporary in-session only)
 * Tools: highlighter, pen, text, eraser, line, rectangle, circle, arrow
 * History: undo / redo / clear-all   Colors: fixed palette
 * Rendering: vector store -> per-page 2D canvases (screen + export share one render)
 */

export const ANNOTATION_COLORS = [
  "#ff5252",
  "#ff9800",
  "#ffd600",
  "#4caf50",
  "#2196f3",
  "#9c27b0",
  "#8d6e63",
  "#212121",
];

export const ANNOTATION_TOOL_LABELS = {
  select: "Select",
  highlight: "Highlighter",
  pen: "Pen / Brush",
  text: "Text",
  eraser: "Eraser",
  line: "Line",
  rect: "Rectangle",
  circle: "Circle",
  arrow: "Arrow",
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createAnnotationController() {
  let tool = "pen";
  let color = ANNOTATION_COLORS[4];
  let strokeWidth = 3;
  const annotations = [];
  const undoStack = [];
  const redoStack = [];
  const overlays = new Map(); // page -> { canvas, ctx }
  let container = null;
  let transform = () => ({ x: 0, y: 0, scale: 1, rot: 0 });
  let activeShape = null;
  let activePage = 1;
  let textInput = null;
  const listeners = new Set();
  const emit = (name, data) => {
    for (const fn of listeners) fn({ name, data });
  };

  function rr(minX, minY, maxX, maxY) {
    return {
      x: minX,
      y: minY,
      w: maxX - minX,
      h: maxY - minY,
    };
  }

  function currentPoint(e) {
    const t = e.target;
    const rect = t && t.getBoundingClientRect ? t.getBoundingClientRect() : { left: 0, top: 0 };
    const { x, y } = transform();
    const o = overlays.get(pageOf(e));
    const scale = (o && o.scale) || 1;
    return {
      x: (e.clientX - rect.left - x) / scale,
      y: (e.clientY - rect.top - y) / scale,
      scale,
    };
  }

  function pageOf(e) {
    const n = Number(e.target && e.target.dataset && e.target.dataset.pageNum);
    return Number.isFinite(n) && n > 0 ? n : activePage;
  }

  function snapToAxis(x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (!len) return { x: x2, y: y2 };
    const ang = Math.atan2(dy, dx);
    const snapped = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    return { x: x1 + Math.cos(snapped) * len, y: y1 + Math.sin(snapped) * len };
  }

  function push(shape) {
    if (!shape) return;
    annotations.push(shape);
    undoStack.push(shape);
    redoStack.length = 0;
    emit("change", { count: annotations.length });
    draw();
  }

  function pushHistoryOnly() {
    const s = annotations[annotations.length - 1];
    if (s) {
      undoStack.push(s);
      redoStack.length = 0;
      emit("change", { count: annotations.length });
    }
  }

  function stroke(points, kind) {
    if (!points || points.length < 2) return;
    const sh = { kind, color, width: strokeWidth, points };
    if (kind === "highlight") {
      sh.width = Math.max(14, strokeWidth * 6);
      sh.alpha = 0.45;
    }
    return sh;
  }

  function drawStroke(ctx, sh) {
    ctx.save();
    ctx.globalAlpha = sh.alpha ?? 1;
    ctx.strokeStyle = sh.color;
    ctx.lineWidth = sh.width ?? strokeWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(sh.points[0].x, sh.points[0].y);
    for (let i = 1; i < sh.points.length; i++) {
      const p = sh.points[i];
      ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawShape(ctx, sh) {
    ctx.save();
    ctx.globalAlpha = sh.alpha ?? 1;
    ctx.strokeStyle = sh.color;
    ctx.lineWidth = sh.width ?? strokeWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (sh.kind === "line" || sh.kind === "arrow") {
      ctx.beginPath();
      ctx.moveTo(sh.x1, sh.y1);
      ctx.lineTo(sh.x2, sh.y2);
      ctx.stroke();
      if (sh.kind === "arrow") {
        drawArrowHead(ctx, sh);
      }
    } else if (sh.kind === "rect") {
      ctx.strokeRect(sh.x, sh.y, sh.w, sh.h);
    } else if (sh.kind === "circle") {
      ctx.beginPath();
      ctx.ellipse(
        sh.x + sh.w / 2,
        sh.y + sh.h / 2,
        Math.abs(sh.w) / 2,
        Math.abs(sh.h) / 2,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    } else if (sh.kind === "text") {
      ctx.font = `${sh.size}px sans-serif`;
      ctx.fillStyle = sh.color;
      ctx.textBaseline = "top";
      const lines = String(sh.value ?? "").split("\n");
      ctx.textAlign = "left";
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], sh.x, sh.y + i * sh.size * 1.2);
      }
    }
    ctx.restore();
  }

  function drawArrowHead(ctx, sh) {
    const ang = Math.atan2(sh.y2 - sh.y1, sh.x2 - sh.x1);
    const len = Math.max(12, sh.width * 5);
    ctx.save();
    ctx.translate(sh.x2, sh.y2);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-len, -len / 2.4);
    ctx.lineTo(-len, len / 2.4);
    ctx.closePath();
    ctx.fillStyle = sh.color;
    ctx.fill();
    ctx.restore();
  }

  function pointNear(x, y, pts, dist) {
    for (let i = 0; i < pts.length; i++) {
      if (Math.hypot(pts[i].x - x, pts[i].y - y) <= dist) return true;
    }
    return false;
  }

  function doesTapeInset(sh, x, y, half) {
    if (sh.points) {
      return pointNear(x, y, sh.points, half + sh.width / 2);
    }
    if (sh.kind === "line" || sh.kind === "arrow") {
      return distToSegment(x, y, sh.x1, sh.y1, sh.x2, sh.y2) <= half + sh.width / 2;
    }
    if (sh.kind === "rect") {
      const pad = half;
      return (
        x >= Math.min(sh.x, sh.x + sh.w) - pad &&
        x <= Math.max(sh.x, sh.x + sh.w) + pad &&
        y >= Math.min(sh.y, sh.y + sh.h) - pad &&
        y <= Math.max(sh.y, sh.y + sh.h) + pad
      );
    }
    if (sh.kind === "circle") {
      const cx = sh.x + sh.w / 2;
      const cy = sh.y + sh.h / 2;
      const r = Math.hypot(sh.w, sh.h) / 2;
      const d = Math.hypot(x - cx, y - cy);
      return Math.abs(d - r) <= half + sh.width;
    }
    return false;
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function inBounds(sh, x, y, pad) {
    if (sh.points) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of sh.points) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      const widened = drawWidth(sh);
      return (
        x >= minX - pad - widened / 2 &&
        x <= maxX + pad + widened / 2 &&
        y >= minY - pad - widened / 2 &&
        y <= maxY + pad + widened / 2
      );
    }
    if (sh.kind === "text") {
      const lines = String(sh.value ?? "").split("\n");
      const lw = Math.max(40, ...lines.map((l) => Math.max(40, l.length * (sh.size * 0.56))));
      return (
        x >= sh.x - pad &&
        x <= sh.x + lw + pad &&
        y >= sh.y - pad &&
        y <= sh.y + sh.size + (lines.length - 1) * (sh.size * 1.2) + pad
      );
    }
    const minX = Math.min(sh.x, sh.x + (sh.w ?? 0));
    const maxX = Math.max(sh.x, sh.x + (sh.w ?? 0));
    const minY = Math.min(sh.y, sh.y + (sh.h ?? 0));
    const maxY = Math.max(sh.y, sh.y + (sh.h ?? 0));
    return x >= minX - pad && x <= maxX + pad && y >= minY - pad && y <= maxY + pad;
  }

  function drawWidth(sh) {
    return Math.max(1, sh.width ?? strokeWidth);
  }

  /* ---------- Pointer handling (delegated on the scroll container) ---------- */

  function startDragShapes(event) {
    const pt = currentPoint(event);
    const page = pageOf(event);
    activePage = page;
    if (tool === "select") {
      return;
    } else if (tool === "pen" || tool === "highlight") {
      activeShape = { page, kind: tool, points: [pt], width: strokeWidth };
      if (tool === "highlight") {
        activeShape.width = Math.max(14, strokeWidth * 6);
        activeShape.alpha = 0.45;
      }
    } else if (tool === "line" || tool === "arrow") {
      activeShape = { page, kind: tool, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
    } else if (tool === "rect" || tool === "circle") {
      activeShape = { page, kind: tool, x: pt.x, y: pt.y, w: 0, h: 0, startX: pt.x, startY: pt.y };
    } else if (tool === "text") {
      if (textInput) return;
      const size = Math.max(14, strokeWidth * 4);
      const wrap = event.target && event.target.parentNode;
      if (!wrap || !wrap.appendChild) return;
      const el = document.createElement("textarea");
      el.rows = 1;
      el.spellcheck = false;
      el.className = "pdf-text-input";
      el.dataset.page = String(page);
      el.dataset.color = color;
      el.dataset.size = String(size);
      const T = pt.scale || 1;
      const lineH = Math.max(12, Math.round(size * 1.2 * T));
      el.style.left = Math.round(pt.x * T) + "px";
      el.style.top = Math.round(pt.y * T) + "px";
      el.style.fontSize = Math.round(size * T) + "px";
      el.style.color = color;
      const drag = document.createElement("span");
      drag.className = "pdf-text-drag";
      drag.title = "Drag to move";
      const resize = () => {
        const lines = (el.value || "").split("\n");
        const maxLen = Math.max(1, ...lines.map((l) => l.length));
        el.style.width = Math.max(24, maxLen * Math.ceil(size * 0.58 * T) + 16) + "px";
        el.style.height = Math.max(lineH + 4, lines.length * lineH + 6) + "px";
      };
      el.addEventListener("input", resize);
      el.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.key === "Enter" && !ev.ctrlKey) return;
        if (ev.key === "Enter") {
          ev.preventDefault();
          closeTextInput(true);
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          closeTextInput(false);
        }
      });
      el.addEventListener("blur", () => closeTextInput(true));
      wrap.append(el, drag);
      textInput = el;
      resize();
      el.focus();
      let dragging = null;
      drag.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        dragging = {
          id: ev.pointerId,
          sx: ev.clientX,
          sy: ev.clientY,
          lx: el.offsetLeft,
          ly: el.offsetTop,
        };
        try {
          drag.setPointerCapture?.(ev.pointerId);
        } catch {}
      });
      drag.addEventListener("pointermove", (ev) => {
        if (!dragging || ev.pointerId !== dragging.id) return;
        el.style.left = Math.max(0, dragging.lx + ev.clientX - dragging.sx) + "px";
        el.style.top = Math.max(0, dragging.ly + ev.clientY - dragging.sy) + "px";
      });
      const endDrag = (ev) => {
        if (dragging && ev.pointerId === dragging.id) dragging = null;
      };
      drag.addEventListener("pointerup", endDrag);
      drag.addEventListener("pointercancel", endDrag);
    } else if (tool === "eraser") {
      eraseAt(pt.x, pt.y, page);
    }
  }

  function onPointerDown(e) {
    if (!container) return;
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    if (e.button !== 0) return; // middle/right button: pan/context, never draw
    const t = e.target;
    if (!(t && t.classList && (t.classList.contains("pdf-annot-canvas") || t.classList.contains("img-annot-canvas")))) return;
    if (textInput) closeTextInput(true);
    e.preventDefault();
    try {
      t.setPointerCapture?.(e.pointerId);
    } catch {}
    startDragShapes(e);
    drawPage(pageOf(e));
  }

  function onPointerMove(e) {
    if (!container) return;
    let pt = currentPoint(e);
    const sh = activeShape;
    if (!sh) {
      if (tool === "eraser") eraseAt(pt.x, pt.y, activePage);
      return;
    }
    if (sh.points) {
      if (e.shiftKey && sh.points.length) {
        pt = snapToAxis(sh.points[0].x, sh.points[0].y, pt.x, pt.y);
      }
      sh.points.push(pt);
      drawPage(sh.page);
    } else if (sh.kind === "line" || sh.kind === "arrow") {
      let x2 = pt.x;
      let y2 = pt.y;
      if (e.shiftKey) {
        const s = snapToAxis(sh.x1, sh.y1, pt.x, pt.y);
        x2 = s.x;
        y2 = s.y;
      }
      sh.x2 = x2;
      sh.y2 = y2;
      drawPage(sh.page);
    } else if (sh.kind === "rect" || sh.kind === "circle") {
      if (e.shiftKey) {
        let dx = pt.x - sh.startX;
        let dy = pt.y - sh.startY;
        const s = Math.max(Math.abs(dx), Math.abs(dy)) || 1;
        dx = Math.sign(dx) * s;
        dy = Math.sign(dy) * s;
        sh.x = sh.startX;
        sh.y = sh.startY;
        sh.w = dx;
        sh.h = dy;
      } else {
        const r = rr(sh.x, sh.y, pt.x, pt.y);
        sh.x = r.x;
        sh.y = r.y;
        sh.w = r.w;
        sh.h = r.h;
      }
      drawPage(sh.page);
    }
  }

  function onPointerUp() {
    const sh = activeShape;
    activeShape = null;
    if (!sh) return;
    const page = sh.page ?? activePage;
    if (sh.points) {
      const s = stroke(sh.points, sh.points.length > 2 ? sh.kind : "pen");
      if (s) {
        s.page = page;
        annotations.push(s);
        pushHistoryOnly();
      }
      drawPage(page);
    } else if (
      sh.kind === "line" ||
      sh.kind === "arrow" ||
      sh.kind === "rect" ||
      sh.kind === "circle"
    ) {
      const lenOk =
        sh.kind === "line" || sh.kind === "arrow"
          ? Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1) > 2
          : Math.hypot(sh.w, sh.h) > 2;
      if (lenOk) {
        if (sh.kind === "line" || sh.kind === "arrow") {
          annotations.push({
            page,
            kind: sh.kind,
            color,
            width: strokeWidth,
            x1: sh.x1,
            y1: sh.y1,
            x2: sh.x2,
            y2: sh.y2,
          });
        } else {
          annotations.push({
            page,
            kind: sh.kind,
            color,
            width: strokeWidth,
            x: sh.x,
            y: sh.y,
            w: sh.w,
            h: sh.h,
          });
        }
        pushHistoryOnly();
      }
      drawPage(page);
    }
  }

  function eraseAt(x, y, page) {
    const margin = 6;
    const remaining = [];
    for (const sh of annotations) {
      if (sh.page !== page) {
        remaining.push(sh);
        continue;
      }
      const probe =
        sh.kind === "text" ? inBounds(sh, x, y, margin) : doesTapeInset(sh, x, y, margin);
      if (!probe) remaining.push(sh);
    }
    if (remaining.length !== annotations.length) {
      annotations.splice(0, annotations.length, ...remaining);
      emit("change", { count: annotations.length });
      emit("history", { undo: undoStack.length, redo: redoStack.length });
      drawPage(page);
    }
  }

  function pageCanvas(page) {
    const o = overlays.get(page);
    if (!o) return null;
    if (!o.ctx) o.ctx = o.canvas.getContext("2d");
    return o;
  }

  function closeTextInput(commit) {
    const el = textInput;
    textInput = null;
    if (!el || !el.isConnected) return;
    const value = el.value.trim();
    const wrap = el.parentNode;
    const drag = wrap && wrap.querySelector(".pdf-text-drag");
    if (drag) drag.remove();
    const ox = el.offsetLeft;
    const oy = el.offsetTop;
    el.remove();
    if (commit && value) {
      const page = Number(el.dataset.page || activePage);
      const overlay = overlays.get(page);
      const scale = (overlay && overlay.scale) || 1;
      push({
        page,
        kind: "text",
        color: el.dataset.color || color,
        size: Number(el.dataset.size || 16),
        x: ox / scale,
        y: oy / scale,
        value,
      });
    }
  }

  function drawPage(page) {
    const o = pageCanvas(page);
    if (!o) return;
    const ctx = o.ctx;
    const { x, y, rot } = transform();
    const scale = o.scale || 1;
    ctx.clearRect(0, 0, o.canvas.width, o.canvas.height);
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    if (rot) {
      ctx.translate(o.canvas.width / 2, o.canvas.height / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.translate(-o.canvas.width / 2, -o.canvas.height / 2);
    }
    ctx.translate(-x, -y);
    for (const sh of annotations) {
      if (sh.page !== page) continue;
      if (sh.points) drawStroke(ctx, sh);
      else drawShape(ctx, sh);
    }
    if (activeShape && activePage === page) {
      if (activeShape.points) drawStroke(ctx, activeShape);
      else drawShape(ctx, activeShape);
    }
    ctx.restore();
  }

  function draw() {
    for (const page of overlays.keys()) drawPage(page);
  }

  /* ---------- Public API ---------- */

  return {
    getState: () => ({
      tool,
      color,
      strokeWidth,
      count: annotations.length,
      undo: undoStack.length,
      redo: redoStack.length,
    }),
    setTool: (t) => {
      if (!ANNOTATION_TOOL_LABELS[t]) return;
      tool = t;
      emit("tool", { tool: t });
    },
    setColor: (c) => {
      color = c;
      emit("color", { color: c });
    },
    setStrokeWidth: (w) => {
      strokeWidth = clamp(Number.isFinite(w) ? w : 1, 1, 40);
      emit("width", { width: strokeWidth });
    },
    clear: () => {
      if (!annotations.length) return;
      pushHistoryOnly();
      annotations.length = 0;
      emit("change", { count: 0 });
      draw();
    },
    undo: () => {
      const last = undoStack.pop();
      if (!last) return;
      const idx = annotations.lastIndexOf(last);
      redoStack.push(last);
      if (idx >= 0) annotations.splice(idx, 1);
      emit("change", { count: annotations.length });
      draw();
    },
    redo: () => {
      const sh = redoStack.pop();
      if (!sh) return;
      annotations.push(sh);
      undoStack.push(sh);
      emit("change", { count: annotations.length });
      draw();
    },
    setOverlays: (map) => {
      overlays.clear();
      for (const [page, entry] of map.entries()) {
        overlays.set(page, entry && entry.canvas ? entry : { canvas: entry });
      }
      draw();
    },
    attach: (containerEl) => {
      container = containerEl;
      containerEl.addEventListener("pointerdown", onPointerDown);
      containerEl.addEventListener("pointermove", onPointerMove);
      containerEl.addEventListener("pointerup", onPointerUp);
      containerEl.addEventListener("pointercancel", onPointerUp);
      draw();
    },
    detach: () => {
      if (!container) return;
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerUp);
      container = null;
    },
    /** Mutate every annotation's geometry in place (used for rotate / mirror). */
    transformShapes: (fn) => {
      if (typeof fn !== "function") return;
      for (const sh of annotations) fn(sh);
      draw();
    },
    updateTransform: (tr) => {
      transform = tr;
      draw();
    },
    clearHistory: () => {
      undoStack.length = 0;
      redoStack.length = 0;
    },
    redraw: () => draw(),
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** Draw all annotations (optionally of one page) onto a foreign 2D context. */
    renderTo: (ctx, opts = {}) => {
      const { x, y, scale, rot } = opts.transform || transform();
      ctx.save();
      ctx.setTransform(scale * (opts.rotationFlip || 1), 0, 0, scale, 0, 0);
      if (rot) {
        ctx.translate(opts.canvasWidth || 0, 0);
      }
      ctx.translate(-x, -y);
      for (const sh of annotations) {
        if (opts.page != null && sh.page !== opts.page) continue;
        if (sh.points) drawStroke(ctx, sh);
        else drawShape(ctx, sh);
      }
      ctx.restore();
    },
  };
}