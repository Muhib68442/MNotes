/* ==========================================================================
   MNotes — Landing page behaviour
   - Loads all content from data/data.json
   - Renders nav, stats, what's new, features, formats, guide, themes, FAQ
   - Theme light/dark toggle + live theme preview
   ========================================================================== */

(function () {
  "use strict";

  var DEFAULT_ACCENTS = { light: "#396cd8", dark: "#4f8cff" };
  var STORAGE = { theme: "mnotes.theme", accent: "mnotes.accent" };

  /* ---------- Inline SVG icon set (stroke based) ---------- */
  var ICONS = {
    tabs: '<path d="M3 8a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    command: '<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2a4 4 0 0 0 4-4c0-4-4.5-7.5-9-7.5z"/><circle cx="7.5" cy="11" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16.5" cy="11" r="1"/>',
    markdown: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 15V9l2.5 3L12 9v6M15.5 9v5M14 12.5l1.5 1.5 1.5-1.5"/>',
    braces: '<path d="M8 4H7a2 2 0 0 0-2 2v3a2 2 0 0 1-2 2 2 2 0 0 1 2 2v3a2 2 0 0 0 2 2h1M16 4h1a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2 2 2 0 0 0-2 2v3a2 2 0 0 1-2 2h-1"/>',
    pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M8.5 13.5h1.2a1.3 1.3 0 0 0 0-2.6H8.5V17M13 11h1.5a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H13z"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-4.5-4.5L7 21"/>',
    leaves: '<path d="M11 20A7 7 0 0 1 4 13c0-5 4-9 16-9 0 12-4 16-9 16z"/><path d="M4 20c3-6 7-9 11-11"/>',
    rocket: '<path d="M14 4c3 0 6 3 6 6l-4 4-6-6z"/><path d="M10 8 4 14v4h4l6-6M6 18l-2 2"/>'
  };

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function $$(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function icon(name) {
    return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.tabs) + "</svg>";
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function getPath(obj, path) {
    return path.split(".").reduce(function (acc, key) {
      return acc == null ? acc : acc[key];
    }, obj);
  }

  /* ---------- Theme handling ---------- */
  function preferredTheme() {
    var stored = null;
    try { stored = localStorage.getItem(STORAGE.theme); } catch (e) {}
    if (stored === "light" || stored === "dark") return stored;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function storedAccent() {
    try { return localStorage.getItem(STORAGE.accent) || ""; } catch (e) { return ""; }
  }

  function applyTheme(mode, accent) {
    mode = mode === "dark" ? "dark" : "light";
    var color = accent || DEFAULT_ACCENTS[mode];
    document.documentElement.setAttribute("data-theme", mode);
    document.documentElement.style.setProperty("--accent", color);
    var btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.setAttribute("aria-pressed", mode === "dark" ? "true" : "false");
      btn.setAttribute("aria-label", mode === "dark" ? "Switch to light mode" : "Switch to dark mode");
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", color);
  }

  function resetActiveThemeCard(name) {
    $$(".theme-card").forEach(function (card) {
      var active = !!name && card.getAttribute("data-theme-name") === name;
      card.classList.toggle("is-active", active);
      card.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function toggleTheme() {
    var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    var accent = DEFAULT_ACCENTS[next];
    try {
      localStorage.setItem(STORAGE.theme, next);
      localStorage.setItem(STORAGE.accent, accent);
    } catch (e) {}
    applyTheme(next, accent);
    resetActiveThemeCard(null);
  }

  /* ---------- Data binding ---------- */
  function bindFields(data) {
    $$("[data-field]").forEach(function (el) {
      var val = getPath(data, el.getAttribute("data-field"));
      if (val != null && typeof val !== "object") el.textContent = val;
    });
    $$("[data-link]").forEach(function (el) {
      var key = el.getAttribute("data-link");
      var url = getPath(data.links, key);
      if (url) el.setAttribute("href", url);
      if (key === "installer" && data.download && data.download.fileName) {
        el.setAttribute("download", data.download.fileName);
      }
    });
    if (data.product) {
      document.title = data.product.name + " — " + data.product.tagline;
    }
  }

  /* ---------- Renderers ---------- */
  function renderNav(data) {
    var items = (data.nav || []).map(function (item) {
      return '<li><a href="' + esc(item.href) + '">' + esc(item.label) + "</a></li>";
    }).join("");
    var navList = $("#nav-list");
    if (navList) navList.innerHTML = items;
    var footerNav = $("#footer-nav-list");
    if (footerNav) footerNav.innerHTML = items;
  }

  function renderStats(data) {
    var grid = $("#stats-grid");
    if (!grid) return;
    grid.innerHTML = (data.stats || []).map(function (s) {
      return '<div class="stat"><div class="stat-value">' + esc(s.value) + '</div><div class="stat-label">' + esc(s.label) + "</div></div>";
    }).join("");
  }

  function renderWhatsNew(data) {
    var wn = data.whatsNew || {};
    var grid = $("#whats-new-grid");
    if (grid) {
      grid.innerHTML = (wn.items || []).map(function (item) {
        return '<article class="whatsnew-card reveal">' +
          '<div class="whatsnew-top">' +
            '<span class="whatsnew-icon">' + icon(item.icon) + "</span>" +
            '<span class="whatsnew-tag">' + esc(item.tag) + "</span>" +
          "</div>" +
          '<h3 class="whatsnew-title">' + esc(item.title) + "</h3>" +
          '<p class="whatsnew-text">' + esc(item.text) + "</p>" +
          "</article>";
      }).join("");
    }
    var chips = $("#whats-new-highlights");
    if (chips) {
      chips.innerHTML = (wn.chips || []).map(function (chip) {
        return '<span class="chip">' + esc(chip) + "</span>";
      }).join("");
    }
  }

  function renderFeatures(data) {
    var grid = $("#feature-grid");
    if (!grid) return;
    grid.innerHTML = (data.features || []).map(function (f) {
      return '<article class="feature-card reveal">' +
        '<span class="feature-icon">' + icon(f.icon) + "</span>" +
        '<h3 class="feature-title">' + esc(f.title) + "</h3>" +
        '<p class="feature-text">' + esc(f.text) + "</p>" +
        "</article>";
    }).join("");
  }

  function renderFormats(data) {
    var grid = $("#format-grid");
    if (grid) {
      grid.innerHTML = (data.formats || []).map(function (f) {
        return '<article class="format-card reveal" style="--fmt:' + esc(f.accent) + '">' +
          '<span class="format-ext">' + esc(f.ext) + "</span>" +
          '<h3 class="format-name">' + esc(f.name) + "</h3>" +
          '<p class="format-text">' + esc(f.text) + "</p>" +
          "</article>";
      }).join("");
    }
    var note = $("#format-note");
    if (note && data.formatsNote) note.textContent = data.formatsNote;
  }

  function renderGuide(data) {
    var guide = data.guide || {};
    var tips = $("#tips-list");
    if (tips) {
      tips.innerHTML = (guide.tips || []).map(function (tip, i) {
        return '<li class="tip">' +
          '<span class="tip-num" aria-hidden="true">' + (i + 1) + "</span>" +
          '<div class="tip-body">' +
            '<h4 class="tip-title">' + esc(tip.title) + "</h4>" +
            '<p class="tip-text">' + esc(tip.text) + "</p>" +
          "</div>" +
          "</li>";
      }).join("");
    }
    var groups = $("#shortcut-groups");
    if (groups) {
      groups.innerHTML = (guide.shortcuts || []).map(function (group) {
        return '<div class="shortcut-group">' +
          '<h4 class="shortcut-title">' + esc(group.title) + "</h4>" +
          '<ul class="shortcut-list">' +
            (group.rows || []).map(function (row) {
              return '<li class="shortcut-row"><span>' + esc(row[0]) + "</span><kbd>" + esc(row[1]) + "</kbd></li>";
            }).join("") +
          "</ul>" +
          "</div>";
      }).join("");
    }
  }

  function renderThemes(data) {
    var grid = $("#theme-grid");
    if (!grid) return;
    grid.innerHTML = (data.themes || []).map(function (t) {
      return '<button type="button" class="theme-card" data-theme-name="' + esc(t.name) + '" ' +
        'data-theme-mode="' + esc(t.mode) + '" data-theme-accent="' + esc(t.accent) + '" aria-pressed="false" ' +
        'aria-label="Preview the ' + esc(t.name) + ' theme">' +
        '<span class="theme-swatch" style="background:' + esc(t.bg) + '">' +
          '<span class="sw-row"><span class="sw-accent" style="background:' + esc(t.accent) + '"></span>' +
          '<span class="sw-bar" style="background:' + esc(t.text) + '"></span></span>' +
          '<span class="sw-bar short" style="background:' + esc(t.surface) + ";border:1px solid " + esc(t.text) + '22"></span>' +
        "</span>" +
        '<span class="theme-meta"><span class="theme-dot" style="background:' + esc(t.accent) + '"></span>' +
        '<span class="theme-name">' + esc(t.name) + "</span>" +
        '<span class="theme-mode">' + esc(t.mode) + "</span></span>" +
        "</button>";
    }).join("");
  }

  function renderFaq(data) {
    var list = $("#faq-list");
    if (!list) return;
    list.innerHTML = (data.faq || []).map(function (item, i) {
      var open = i === 0;
      var qId = "faq-q-" + i;
      var panelId = "faq-panel-" + i;
      return '<div class="faq-item reveal' + (open ? " is-open" : "") + '">' +
        '<button type="button" class="faq-q" id="' + qId + '" aria-expanded="' + open + '" aria-controls="' + panelId + '">' +
        "<span>" + esc(item.q) + "</span>" +
        '<svg class="chev" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>' +
        "</button>" +
        '<div class="faq-a-wrap" id="' + panelId + '" role="region" aria-labelledby="' + qId + '" aria-hidden="' + (!open) + '">' +
        '<div class="faq-a-inner"><div class="faq-a">' + esc(item.a) + "</div></div>" +
        "</div>" +
        "</div>";
    }).join("");
  }

  function renderAbout(data) {
    var list = $("#about-list");
    if (!list) return;
    var points = (data.about && data.about.points) || [];
    list.innerHTML = points.map(function (point) {
      return '<li><span class="check" aria-hidden="true">✓</span> ' + esc(point) + "</li>";
    }).join("");
  }

  /* ---------- Reveal on scroll ---------- */
  function setupReveal() {
    var els = $$(".reveal:not(.is-visible)");
    if (!("IntersectionObserver" in window)) {
      els.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ---------- Interactions ---------- */
  function setupInteractions() {
    // Sticky header shadow
    var header = $("#site-header");
    var onScroll = function () {
      if (header) header.classList.toggle("is-scrolled", window.scrollY > 8);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // Mobile nav
    var nav = $("#nav");
    var navToggle = $("#nav-toggle");
    var backdrop = $("#nav-backdrop");
    function setNav(open) {
      if (!nav || !navToggle) return;
      nav.classList.toggle("is-open", open);
      document.body.classList.toggle("nav-open", open);
      navToggle.setAttribute("aria-expanded", open ? "true" : "false");
      navToggle.setAttribute("aria-label", open ? "Close menu" : "Toggle menu");
    }
    if (navToggle) {
      navToggle.addEventListener("click", function () {
        setNav(!nav.classList.contains("is-open"));
      });
    }
    if (nav) {
      nav.addEventListener("click", function (e) {
        if (e.target.closest("a")) setNav(false);
      });
    }
    if (backdrop) {
      backdrop.addEventListener("click", function () { setNav(false); });
    }
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav && nav.classList.contains("is-open")) setNav(false);
    });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 980 && nav && nav.classList.contains("is-open")) setNav(false);
    });

    // Theme toggle
    var themeToggle = $("#theme-toggle");
    if (themeToggle) themeToggle.addEventListener("click", toggleTheme);

    // Theme preview
    var themeGrid = $("#theme-grid");
    if (themeGrid) {
      themeGrid.addEventListener("click", function (e) {
        var card = e.target.closest(".theme-card");
        if (!card) return;
        var mode = card.getAttribute("data-theme-mode");
        var accent = card.getAttribute("data-theme-accent");
        var name = card.getAttribute("data-theme-name");
        applyTheme(mode, accent);
        try {
          localStorage.setItem(STORAGE.theme, mode);
          localStorage.setItem(STORAGE.accent, accent);
        } catch (err) {}
        resetActiveThemeCard(name);
      });
    }

    // FAQ accordion — one open at a time
    var faqList = $("#faq-list");
    if (faqList) {
      faqList.addEventListener("click", function (e) {
        var btn = e.target.closest(".faq-q");
        if (!btn) return;
        var item = btn.closest(".faq-item");
        var isOpen = item.classList.contains("is-open");

        $$(".faq-item.is-open", faqList).forEach(function (other) {
          if (other === item) return;
          other.classList.remove("is-open");
          var otherBtn = $(".faq-q", other);
          if (otherBtn) otherBtn.setAttribute("aria-expanded", "false");
          var otherPanel = $(".faq-a-wrap", other);
          if (otherPanel) otherPanel.setAttribute("aria-hidden", "true");
        });

        item.classList.toggle("is-open", !isOpen);
        btn.setAttribute("aria-expanded", String(!isOpen));
        var panel = $(".faq-a-wrap", item);
        if (panel) panel.setAttribute("aria-hidden", String(isOpen));
      });
    }

    // Footer year
    var yearEl = $("#year");
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());
  }

  function highlightInitialThemeCard() {
    var mode = document.documentElement.getAttribute("data-theme");
    var accent = (document.documentElement.style.getPropertyValue("--accent") || "").trim().toLowerCase() ||
      DEFAULT_ACCENTS[mode];
    $$(".theme-card").forEach(function (card) {
      if (card.getAttribute("data-theme-accent").toLowerCase() === accent &&
          card.getAttribute("data-theme-mode") === mode) {
        resetActiveThemeCard(card.getAttribute("data-theme-name"));
      }
    });
  }

  function showLoadError(error) {
    var banner = document.createElement("div");
    banner.setAttribute("role", "alert");
    banner.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:300;max-width:92vw;" +
      "background:#b42318;color:#fff;padding:12px 18px;border-radius:10px;font:14px/1.5 Inter,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.3)";
    banner.textContent = "Could not load data/data.json (" + (error && error.message ? error.message : "network error") +
      "). Serve this folder over HTTP (e.g. `npx serve docs`) or open the GitHub Pages site — opening index.html directly from disk blocks local data loading.";
    document.body.appendChild(banner);
  }

  /* ---------- Boot ---------- */
  document.addEventListener("DOMContentLoaded", function () {
    applyTheme(preferredTheme(), storedAccent());

    fetch("data/data.json", { cache: "no-cache" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        bindFields(data);
        renderNav(data);
        renderStats(data);
        renderWhatsNew(data);
        renderFeatures(data);
        renderFormats(data);
        renderGuide(data);
        renderThemes(data);
        renderFaq(data);
        renderAbout(data);
        setupInteractions();
        setupReveal();
        highlightInitialThemeCard();
      })
      .catch(function (error) {
        setupInteractions();
        setupReveal();
        showLoadError(error);
      });
  });
})();
