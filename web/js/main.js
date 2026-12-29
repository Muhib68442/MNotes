/* ==========================================================================
   MNotes — Landing page behaviour
   - Loads all content from data/data.json
   - Renders nav, stats, features, formats, themes, FAQ
   - Theme light/dark toggle + live theme preview
   ========================================================================== */

(function ($) {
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

  function icon(name) {
    return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.tabs) + "</svg>";
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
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
    document.documentElement.setAttribute("data-theme", mode);
    document.documentElement.style.setProperty("--accent", accent || DEFAULT_ACCENTS[mode]);
    var btn = document.getElementById("theme-toggle");
    if (btn) btn.setAttribute("aria-pressed", mode === "dark" ? "true" : "false");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", accent || DEFAULT_ACCENTS[mode]);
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

  function setAccent(accent) {
    var mode = document.documentElement.getAttribute("data-theme");
    document.documentElement.style.setProperty("--accent", accent);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", accent);
    try { localStorage.setItem(STORAGE.accent, accent); } catch (e) {}
  }

  function resetActiveThemeCard(name) {
    $(".theme-card").removeClass("is-active").attr("aria-pressed", "false");
    if (name) {
      $(".theme-card[data-theme-name='" + name.replace(/'/g, "\\'") + "']")
        .addClass("is-active").attr("aria-pressed", "true");
    }
  }

  /* ---------- Data binding ---------- */
  function getPath(obj, path) {
    return path.split(".").reduce(function (acc, key) {
      return acc == null ? acc : acc[key];
    }, obj);
  }

  function bindFields(data) {
    $("[data-field]").each(function () {
      var val = getPath(data, $(this).attr("data-field"));
      if (val != null && typeof val !== "object") $(this).text(val);
    });
    // Links
    $("[data-link]").each(function () {
      var url = getPath(data.links, $(this).attr("data-link"));
      if (url) $(this).attr("href", url);
    });
    document.title = data.product.name + " — " + data.product.tagline;
  }

  /* ---------- Renderers ---------- */
  function renderNav(data) {
    var navHtml = data.nav.map(function (item) {
      return '<li><a href="' + esc(item.href) + '">' + esc(item.label) + "</a></li>";
    }).join("");
    $("#nav-list").html(navHtml);
    $("#footer-nav-list").html(data.nav.map(function (item) {
      return '<li><a href="' + esc(item.href) + '">' + esc(item.label) + "</a></li>";
    }).join(""));
  }

  function renderStats(data) {
    $("#stats-grid").html(data.stats.map(function (s) {
      return '<div class="stat"><div class="stat-value">' + esc(s.value) + '</div><div class="stat-label">' + esc(s.label) + "</div></div>";
    }).join(""));
  }

  function renderFeatures(data) {
    $("#feature-grid").html(data.features.map(function (f) {
      return '<article class="feature-card reveal">' +
        '<span class="feature-icon">' + icon(f.icon) + "</span>" +
        '<h3 class="feature-title">' + esc(f.title) + "</h3>" +
        '<p class="feature-text">' + esc(f.text) + "</p>" +
        "</article>";
    }).join(""));
  }

  function renderFormats(data) {
    $("#format-grid").html(data.formats.map(function (f) {
      return '<article class="format-card reveal" style="--fmt:' + esc(f.accent) + '">' +
        '<span class="format-ext">' + esc(f.ext) + "</span>" +
        '<h3 class="format-name">' + esc(f.name) + "</h3>" +
        '<p class="format-text">' + esc(f.text) + "</p>" +
        "</article>";
    }).join(""));
  }

  function renderThemes(data) {
    var html = data.themes.map(function (t) {
      return '<button type="button" class="theme-card" data-theme-name="' + esc(t.name) + '" ' +
        'data-theme-mode="' + esc(t.mode) + '" data-theme-accent="' + esc(t.accent) + '" aria-pressed="false">' +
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
    $("#theme-grid").html(html);
  }

  function renderFaq(data) {
    $("#faq-list").html(data.faq.map(function (item, i) {
      var open = i === 0;
      var panelId = "faq-panel-" + i;
      return '<div class="faq-item reveal' + (open ? " is-open" : "") + '">' +
        '<button type="button" class="faq-q" aria-expanded="' + open + '" aria-controls="' + panelId + '">' +
        "<span>" + esc(item.q) + "</span>" +
        '<svg class="chev" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>' +
        "</button>" +
        '<div class="faq-a-wrap" id="' + panelId + '"' + (open ? "" : ' style="display:none"') + ">" +
        '<div class="faq-a">' + esc(item.a) + "</div>" +
        "</div>" +
        "</div>";
    }).join(""));
  }

  /* ---------- Reveal on scroll ---------- */
  function setupReveal() {
    var els = document.querySelectorAll(".reveal:not(.is-visible)");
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
    var onScroll = function () {
      $("#site-header").toggleClass("is-scrolled", window.scrollY > 8);
    };
    $(window).on("scroll", onScroll);
    onScroll();

    // Mobile nav
    $("#nav-toggle").on("click", function () {
      var open = $("#nav").toggleClass("is-open").hasClass("is-open");
      $(this).attr("aria-expanded", open ? "true" : "false");
    });
    $("#nav").on("click", "a", function () {
      $("#nav").removeClass("is-open");
      $("#nav-toggle").attr("aria-expanded", "false");
    });

    // Theme toggle
    $("#theme-toggle").on("click", toggleTheme);

    // Theme preview
    $("#theme-grid").on("click", ".theme-card", function () {
      var mode = $(this).data("theme-mode");
      var accent = $(this).data("theme-accent");
      applyTheme(mode, accent);
      try {
        localStorage.setItem(STORAGE.theme, mode);
        localStorage.setItem(STORAGE.accent, accent);
      } catch (e) {}
      resetActiveThemeCard($(this).data("theme-name"));
    });

    // FAQ accordion — animated open/collapse, one open at a time
    $("#faq-list").on("click", ".faq-q", function () {
      var $item = $(this).closest(".faq-item");
      var isOpen = $item.hasClass("is-open");

      // Collapse any other open item
      $("#faq-list .faq-item.is-open").not($item).each(function () {
        $(this).removeClass("is-open").find(".faq-q").attr("aria-expanded", "false");
        $(this).find(".faq-a-wrap").stop(true, true).slideUp(240);
      });

      if (isOpen) {
        $item.removeClass("is-open");
        $(this).attr("aria-expanded", "false");
        $item.find(".faq-a-wrap").stop(true, true).slideUp(240);
      } else {
        $item.addClass("is-open");
        $(this).attr("aria-expanded", "true");
        $item.find(".faq-a-wrap").stop(true, true).slideDown(240);
      }
    });

    // Footer year
    $("#year").text(new Date().getFullYear());
  }

  /* ---------- Boot ---------- */
  $(function () {
    // Apply saved theme ASAP (also done inline-safe before paint via script order)
    applyTheme(preferredTheme(), storedAccent());

    $.getJSON("data/data.json")
      .done(function (data) {
        bindFields(data);
        renderNav(data);
        renderStats(data);
        renderFeatures(data);
        renderFormats(data);
        renderThemes(data);
        renderFaq(data);
        setupInteractions();
        setupReveal();

        // Reflect currently selected accent on the matching card
        var mode = document.documentElement.getAttribute("data-theme");
        var accent = document.documentElement.style.getPropertyValue("--accent") ||
          DEFAULT_ACCENTS[mode];
        $(".theme-card").each(function () {
          if ($(this).data("theme-accent") === accent.trim() && $(this).data("theme-mode") === mode) {
            resetActiveThemeCard($(this).data("theme-name"));
          }
        });
      })
      .fail(function (xhr, status) {
        // Most common cause: opened via file:// (blocked CORS). Serve over HTTP.
        var banner = document.createElement("div");
        banner.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:300;max-width:92vw;" +
          "background:#b42318;color:#fff;padding:12px 18px;border-radius:10px;font:14px/1.5 Inter,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.3)";
        banner.textContent = "Could not load data/data.json (" + status + "). Serve this folder over HTTP (e.g. `npx serve web`), not file://.";
        document.body.appendChild(banner);
      });
  });
})(jQuery);
