/**
 * cssthema preview bridge — the ONLY script allowed inside the preview iframe (docs/02 §4.2).
 *
 * The editor's preview component builds the iframe document itself (`srcdoc`) and runs it in a
 * sandbox (`sandbox="allow-scripts"`, no `allow-same-origin`: opaque origin, no cookies, no
 * API). It fetches this file once from `/preview-bridge.js` and INLINES its text; the srcdoc
 * then starts with:
 *   <meta http-equiv="Content-Security-Policy"
 *         content="default-src 'none'; style-src 'unsafe-inline'; ...;
 *                  script-src 'sha256-<hash of this file>'">
 *   style element #ct-palette   palette tokens as :root { --ct-*: … }
 *   style element #ct-live      the theme CSS being edited
 *   an inline script element with the contents of this file
 * (This file must never contain a closing script or style tag: it is inlined verbatim.)
 * Not a `src` attribute: inside srcdoc a relative URL resolves against the editor route (and hits
 * the SPA fallback), and a CSP response header never reaches a srcdoc document, so the policy
 * has to travel inside it as a meta tag.
 *
 * Protocol, parent -> iframe (postMessage, target "*": the iframe origin is opaque):
 *   { type: "css", css: "<stylesheet text>", seq?: number }   -> style #ct-live
 *   { type: "palette", css: "<stylesheet text>" }             -> style #ct-palette
 * iframe -> parent:
 *   { type: "cssthema:ready" }               once the bridge listens (send the CSS now)
 *   { type: "cssthema:applied", seq }        after a "css" message was applied
 *   { type: "cssthema:too-large", kind, max } a "css"/"palette" message was over the size cap
 *                                            (max characters) and was NOT applied
 *   { type: "cssthema:shortcut", action }    Ctrl/Cmd+S ("publish"), Ctrl+\ ("togglePreview"),
 *                                            Ctrl/Cmd+K ("commandPalette"), Ctrl/Cmd+P ("quickOpen")
 *                                            pressed while the preview has focus; the browser
 *                                            default ("Save page as") is prevented here, the
 *                                            editor decides what to do
 * Both stylesheets are mirrored into every open shadow root via adoptedStyleSheets,
 * approximating what a userscript injection would do. A captured page of a real app (snapshot)
 * brings declarative shadow roots that may finish parsing after the first message, so the
 * sheets are adopted again once the document has loaded.
 * Clicking a link or submitting a form never navigates the preview away (a snapshot has real
 * links into the app; the CSP already blocks form submissions).
 *
 * Live editor (inspector), parent -> iframe:
 *   { type: "inspect", on: boolean }          element picker on/off (hover outline, click picks)
 *   { type: "highlight", selector: string|null } outline every match for a moment (max 200)
 * iframe -> parent:
 *   { type: "cssthema:picked", selector, path, styles } the clicked element: a selector for it,
 *                                            its ancestors and a few computed values
 *   { type: "cssthema:inspect", on: false }  the picker stopped (after a pick or Escape)
 *   { type: "cssthema:highlighted", selector, count } how many elements the selector matched
 *                                            (-1: invalid selector)
 * Plugin contrastcheck (Z1), parent -> iframe:
 *   { type: "contrast" }                      measure text contrast now (WCAG, 4.5:1)
 * iframe -> parent:
 *   { type: "cssthema:contrast", checked, low } number of text elements measured and the ones
 *                                            under 4.5:1 (max 50: selector, ratio, text, colours)
 * The outlines live in one fixed element #ct-overlay with !important inline styles, so the
 * theme being edited cannot hide or restyle them; they never take pointer events.
 * Safety: only messages from the direct parent with the exact expected shape are accepted;
 * CSS is only ever assigned as text (never parsed as HTML), and a size cap is enforced.
 */
(function () {
  "use strict";

  var MAX_CSS_LENGTH = 2 * 1024 * 1024; // 2 MiB
  var TARGETS = { css: "ct-live", palette: "ct-palette" };
  var shadowSheets = { css: null, palette: null };

  function getStyleElement(id) {
    var el = document.getElementById(id);
    if (!el) {
      el = document.createElement("style");
      el.id = id;
      (document.head || document.documentElement).appendChild(el);
    }
    return el;
  }

  function collectOpenShadowRoots(root, out) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    var node = walker.currentNode;
    while (node) {
      if (node.shadowRoot) {
        out.push(node.shadowRoot);
        collectOpenShadowRoots(node.shadowRoot, out);
      }
      node = walker.nextNode();
    }
    return out;
  }

  function adoptEverywhere(sheet) {
    collectOpenShadowRoots(document, []).forEach(function (sr) {
      var sheets = sr.adoptedStyleSheets || [];
      if (sheets.indexOf(sheet) === -1) {
        sr.adoptedStyleSheets = sheets.concat([sheet]);
      }
    });
  }

  function applyToShadowRoots(kind, css) {
    if (typeof CSSStyleSheet !== "function" || !("replaceSync" in CSSStyleSheet.prototype)) return;
    if (!shadowSheets[kind]) shadowSheets[kind] = new CSSStyleSheet();
    var sheet = shadowSheets[kind];
    try {
      sheet.replaceSync(css);
    } catch {
      return; // invalid CSS for constructable sheets: keep previous state
    }
    adoptEverywhere(sheet);
  }

  // Shadow roots parsed after the first message (large snapshot) get the current sheets too.
  function adoptCurrentSheets() {
    if (shadowSheets.palette) adoptEverywhere(shadowSheets.palette);
    if (shadowSheets.css) adoptEverywhere(shadowSheets.css);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", adoptCurrentSheets);
  }

  // Keep the preview on its page: no navigation through links (also inside shadow roots).
  function isLink(node) {
    return (
      node &&
      node.nodeType === 1 &&
      (node.localName === "a" || node.localName === "area") &&
      (node.hasAttribute("href") || node.hasAttribute("xlink:href"))
    );
  }

  window.addEventListener(
    "click",
    function (event) {
      var path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
      for (var i = 0; i < path.length; i++) {
        if (isLink(path[i])) {
          event.preventDefault();
          return;
        }
      }
    },
    true,
  );

  window.addEventListener(
    "submit",
    function (event) {
      event.preventDefault();
    },
    true,
  );

  function isStyleMessage(data) {
    return (
      data !== null &&
      typeof data === "object" &&
      (data.type === "css" || data.type === "palette") &&
      typeof data.css === "string"
    );
  }

  function reply(message) {
    if (window.parent && window.parent !== window) window.parent.postMessage(message, "*");
  }

  // Same rules as editorShortcut() in src/features/editor/lib/shortcuts.ts.
  function shortcutOf(event) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
    var key = typeof event.key === "string" ? event.key : "";
    if (key === "s" || key === "S") return "publish";
    if (event.code === "KeyS" && !/^[a-z]$/i.test(key)) return "publish";
    if (key === "\\" || event.code === "Backslash") return "togglePreview";
    if (key === "k" || key === "K" || (event.code === "KeyK" && !/^[a-z]$/i.test(key))) {
      return "commandPalette";
    }
    if (key === "p" || key === "P" || (event.code === "KeyP" && !/^[a-z]$/i.test(key))) {
      return "quickOpen";
    }
    return null;
  }

  window.addEventListener(
    "keydown",
    function (event) {
      var action = shortcutOf(event);
      if (!action) return;
      event.preventDefault();
      reply({ type: "cssthema:shortcut", action: action });
    },
    true,
  );

  // --- Live editor: element kiezen en selector oplichten -----------------------------------
  var OVERLAY_ID = "ct-overlay";
  var MAX_HIGHLIGHT = 200;
  var MAX_SELECTOR_LENGTH = 2000;
  var HIGHLIGHT_MS = 1600;
  var inspecting = false;
  var highlightTimer = null;
  // Gegenereerde classnamen (Svelte, emotion, styled-components, Angular) en ids met nummers.
  var GENERATED = /^(?:svelte-|css-|sc-|jsx-|emotion-|ng-tns-|ng-star-)|\d{4,}/i;

  function important(el, styles) {
    for (var name in styles) el.style.setProperty(name, styles[name], "important");
  }

  function overlay() {
    var root = document.getElementById(OVERLAY_ID);
    if (!root) {
      root = document.createElement("div");
      root.id = OVERLAY_ID;
      important(root, {
        display: "block",
        position: "fixed",
        left: "0",
        top: "0",
        width: "0",
        height: "0",
        margin: "0",
        padding: "0",
        border: "0",
        overflow: "visible",
        "z-index": "2147483647",
        "pointer-events": "none",
      });
      document.documentElement.appendChild(root);
    }
    return root;
  }

  function clearOverlay(kind) {
    var root = document.getElementById(OVERLAY_ID);
    if (!root) return;
    var boxes = root.querySelectorAll('[data-kind="' + kind + '"]');
    for (var i = 0; i < boxes.length; i++) boxes[i].remove();
  }

  function box(el, kind) {
    var rect = el.getBoundingClientRect();
    if (!rect.width && !rect.height) return;
    var b = document.createElement("div");
    b.setAttribute("data-kind", kind);
    important(b, {
      display: "block",
      position: "fixed",
      left: rect.left + "px",
      top: rect.top + "px",
      width: rect.width + "px",
      height: rect.height + "px",
      margin: "0",
      padding: "0",
      "box-sizing": "border-box",
      border: kind === "hover" ? "2px solid #ffb74d" : "2px solid #4fc3f7",
      background: kind === "hover" ? "rgba(255,183,77,.12)" : "rgba(79,195,247,.14)",
      "border-radius": "2px",
      "pointer-events": "none",
    });
    overlay().appendChild(b);
  }

  function isOverlay(node) {
    return !!(node && node.nodeType === 1 && node.closest && node.closest("#" + OVERLAY_ID));
  }

  function esc(value) {
    if (window.CSS && typeof CSS.escape === "function") return CSS.escape(value);
    return value.replace(/[^\w-]/g, "\\$&");
  }

  function part(el) {
    if (el.id && !GENERATED.test(el.id)) return "#" + esc(el.id);
    var out = el.localName;
    var count = 0;
    for (var i = 0; i < el.classList.length && count < 2; i++) {
      var name = el.classList[i];
      if (GENERATED.test(name)) continue;
      out += "." + esc(name);
      count++;
    }
    return out;
  }

  function hasHook(selectorPart) {
    return selectorPart.indexOf("#") === 0 || selectorPart.indexOf(".") > 0;
  }

  // Een selector zoals je hem in een thema schrijft: de eigen id of classes van het element; een
  // kaal element krijgt de dichtstbijzijnde voorouder met een id of class ervoor.
  function selectorFor(el) {
    var own = part(el);
    if (hasHook(own) || el === document.body || el === document.documentElement) return own;
    var node = el.parentElement;
    for (var depth = 0; node && node !== document.documentElement && depth < 4; depth++) {
      var p = part(node);
      if (hasHook(p)) return p + " " + own;
      node = node.parentElement;
    }
    return own;
  }

  function pathOf(el) {
    var out = [];
    for (var node = el; node && node !== document.documentElement && out.length < 8;) {
      out.unshift(part(node));
      node = node.parentElement;
    }
    return out;
  }

  function stylesOf(el) {
    var cs = window.getComputedStyle(el);
    var out = {};
    var bg = cs.getPropertyValue("background-color");
    out.color = cs.getPropertyValue("color");
    if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") out["background-color"] = bg;
    if (parseFloat(cs.getPropertyValue("border-top-width")) > 0) {
      out["border-color"] = cs.getPropertyValue("border-top-color");
    }
    out["font-family"] = cs.getPropertyValue("font-family").slice(0, 200);
    return out;
  }

  function targetOf(event) {
    var path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
    for (var i = 0; i < path.length; i++) {
      var node = path[i];
      if (node && node.nodeType === 1 && !isOverlay(node)) return node;
    }
    return null;
  }

  function setInspect(on) {
    inspecting = on;
    clearOverlay("hover");
    document.documentElement.style.setProperty("cursor", on ? "crosshair" : "");
  }

  window.addEventListener(
    "mousemove",
    function (event) {
      if (!inspecting) return;
      var el = targetOf(event);
      clearOverlay("hover");
      if (el) box(el, "hover");
    },
    true,
  );

  function swallow(event) {
    if (!inspecting) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }
  // Het element onder de muis bij het indrukken: het doel van `click` is de gemeenschappelijke
  // voorouder van indrukken en loslaten, en dat is na een kleine beweging vaak een container.
  var pressed = null;
  window.addEventListener(
    "mousedown",
    function (event) {
      if (!inspecting) return;
      pressed = targetOf(event);
      swallow(event);
    },
    true,
  );
  window.addEventListener("mouseup", swallow, true);

  window.addEventListener(
    "click",
    function (event) {
      if (!inspecting) return;
      swallow(event);
      var el = pressed || targetOf(event);
      pressed = null;
      setInspect(false);
      reply({ type: "cssthema:inspect", on: false });
      if (!el) return;
      reply({
        type: "cssthema:picked",
        selector: selectorFor(el),
        path: pathOf(el),
        styles: stylesOf(el),
      });
    },
    true,
  );

  window.addEventListener(
    "keydown",
    function (event) {
      if (inspecting && event.key === "Escape") {
        event.preventDefault();
        setInspect(false);
        reply({ type: "cssthema:inspect", on: false });
      }
    },
    true,
  );

  // Kaders horen bij een positie op het scherm: bij scrollen weg.
  window.addEventListener(
    "scroll",
    function () {
      clearOverlay("hover");
      clearOverlay("match");
    },
    true,
  );

  function highlight(selector) {
    if (highlightTimer !== null) clearTimeout(highlightTimer);
    highlightTimer = null;
    clearOverlay("match");
    if (!selector) return;
    var matches;
    try {
      matches = document.querySelectorAll(selector);
    } catch {
      reply({ type: "cssthema:highlighted", selector: selector, count: -1 });
      return;
    }
    for (var i = 0; i < matches.length && i < MAX_HIGHLIGHT; i++) {
      if (!isOverlay(matches[i])) box(matches[i], "match");
    }
    reply({ type: "cssthema:highlighted", selector: selector, count: matches.length });
    highlightTimer = setTimeout(function () {
      highlightTimer = null;
      clearOverlay("match");
    }, HIGHLIGHT_MS);
  }

  // Plugin contrastcheck (Z1): alleen op vraag van de editor, nooit vanzelf.
  var MAX_CONTRAST_ITEMS = 50;
  var MAX_CONTRAST_ELEMENTS = 5000;

  function rgba(value) {
    var m = /rgba?\(([^)]+)\)/.exec(value || "");
    if (!m) return null;
    var v = m[1]
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    if (v.length < 3 || v.some(isNaN)) return null;
    return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1];
  }

  function luminance(c) {
    function f(x) {
      x /= 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }

  function mix(top, bottom) {
    return [0, 1, 2]
      .map(function (i) {
        return top[i] * top[3] + bottom[i] * (1 - top[3]);
      })
      .concat([1]);
  }

  // De achtergrond achter een element; null als er een afbeelding achter zit (niet te meten).
  function backgroundOf(el) {
    var layers = [];
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      var cs = getComputedStyle(e);
      if (cs.backgroundImage !== "none" && !/gradient/.test(cs.backgroundImage)) return null;
      var c = rgba(cs.backgroundColor);
      if (c && c[3] > 0) {
        layers.push(c);
        if (c[3] >= 0.99) break;
      }
    }
    var base = [255, 255, 255, 1];
    for (var i = layers.length - 1; i >= 0; i--) base = mix(layers[i], base);
    return base;
  }

  function hasOwnText(el) {
    for (var i = 0; i < el.childNodes.length; i++) {
      var node = el.childNodes[i];
      if (node.nodeType === 3 && node.textContent.trim()) return true;
    }
    return false;
  }

  function contrast() {
    var low = [];
    var checked = 0;
    var all = document.querySelectorAll("body *");
    for (var i = 0; i < all.length && i < MAX_CONTRAST_ELEMENTS; i++) {
      var el = all[i];
      if (isOverlay(el) || el.closest("svg, canvas, script, style, noscript")) continue;
      if (!hasOwnText(el)) continue;
      var rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      var cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      if (el.matches(":disabled, [disabled], [aria-disabled=true]")) continue;
      var fg = rgba(cs.color);
      var bg = backgroundOf(el);
      if (!fg || !bg) continue;
      checked++;
      var l1 = luminance(mix(fg, bg));
      var l2 = luminance(bg);
      var ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      if (ratio < 4.5 && low.length < MAX_CONTRAST_ITEMS) {
        low.push({
          selector: selectorFor(el),
          ratio: Math.round(ratio * 10) / 10,
          text: el.textContent.trim().slice(0, 60),
          color: cs.color,
          background: "rgb(" + bg.slice(0, 3).map(Math.round).join(", ") + ")",
        });
      }
    }
    reply({ type: "cssthema:contrast", checked: checked, low: low });
  }

  function handleInspector(data) {
    if (data === null || typeof data !== "object") return false;
    if (data.type === "contrast") {
      contrast();
      return true;
    }
    if (data.type === "inspect" && typeof data.on === "boolean") {
      setInspect(data.on);
      return true;
    }
    if (
      data.type === "highlight" &&
      (data.selector === null ||
        (typeof data.selector === "string" && data.selector.length <= MAX_SELECTOR_LENGTH))
    ) {
      highlight(data.selector);
      return true;
    }
    return false;
  }

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (handleInspector(data)) return;
    if (!isStyleMessage(data)) return;
    if (data.css.length > MAX_CSS_LENGTH) {
      reply({ type: "cssthema:too-large", kind: data.type, max: MAX_CSS_LENGTH });
      return;
    }
    getStyleElement(TARGETS[data.type]).textContent = data.css;
    applyToShadowRoots(data.type, data.css);
    if (data.type === "css") {
      reply({ type: "cssthema:applied", seq: typeof data.seq === "number" ? data.seq : null });
    }
  });

  reply({ type: "cssthema:ready" });
})();
