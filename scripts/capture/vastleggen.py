# ruff: noqa: E501  (ingebedde JavaScript)
"""Legt de webinterface van al je diensten vast, als basis voor een thema per dienst.

Per dienst (en per extra pagina die je met `handmatig` vastlegt) bewaart het:

- snapshot.html   de gerenderde DOM zonder scripts, met open shadow roots als
                  <template shadowrootmode="open">, de CSS gelinkt naar ../../_css/
- elementen.json  welke elementen er zijn (tag, klassen, rol), hoe vaak, een selector
                  en de berekende stijl (kleur, achtergrond, rand, radius, font, ...)
- kleuren.json    de meest gebruikte achtergrond-, tekst- en randkleuren
- info.json       titel, frameworks, CSS-variabelen op :root/body, CSP-headers,
                  of algemeen.css/.js geladen werd (en CSP-fouten), shadow-DOM-hosts
- origineel.jpg   desktop zonder je thema
- met-thema.jpg   desktop met het thema dat NPM injecteert (als dat er is)
- mobiel.jpg      390 px breed, met thema

Gebruik (zie README.md):
    python vastleggen.py login --npm http://IP-VAN-NPM:81    # eenmalig, met scherm
    python vastleggen.py alles                               # alle diensten, zonder scherm
    python vastleggen.py handmatig                           # extra pagina's, met scherm

Het resultaat staat in ./vastgelegd/ en in zip-delen van max. 24 MB
(vastgelegd-deel1.zip, ...) die je in de cssthema-thread kan uploaden.

Nodig: Python 3.9+ en Playwright:
    pip install -U playwright
    python -m playwright install chromium
"""

from __future__ import annotations

import argparse
import asyncio
import getpass
import hashlib
import html
import json
import os
import re
import shutil
import sys
import threading
import time
import urllib.error
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

try:
    from playwright.async_api import BrowserContext, Page, async_playwright
    from playwright.async_api import Error as PlaywrightError
    from playwright.async_api import TimeoutError as PlaywrightTimeout
except ImportError:  # pragma: no cover - alleen een duidelijke melding
    sys.exit(
        "Playwright ontbreekt. Installeer het eenmalig met:\n"
        "  pip install -U playwright\n"
        "  python -m playwright install chromium"
    )

DESKTOP = {"width": 1440, "height": 900}
MOBIEL = {"width": 390, "height": 844}
MAX_HOOGTE = 4000  # px; langere pagina's worden afgeknipt in de screenshot
JPEG_KWALITEIT = 70
DEELGROOTTE_MB = 24

# ---------------------------------------------------------------------------------------
# JavaScript dat in de pagina draait
# ---------------------------------------------------------------------------------------

# Zet de thema-bestanden (links naar de thema-host, /alg-thema/, /__cssthema/) aan of uit,
# zonder herladen. Geeft het aantal thema-links terug.
THEMA_SCHAKELAAR_JS = r"""
(args) => {
  const hosts = args.hosts || [];
  const isThema = (u) => {
    try { const x = new URL(u, document.baseURI);
      return hosts.includes(x.host) || /^\/(alg-thema|__cssthema)\//.test(x.pathname);
    } catch { return false; }
  };
  let n = 0;
  for (const l of document.querySelectorAll('link[rel~="stylesheet"]')) {
    if (isThema(l.href)) { l.disabled = !args.aan; n++; }
  }
  const c = document.getElementById('alg-netwerk');
  if (c) c.style.visibility = args.aan ? '' : 'hidden';
  // Overgangen uit, anders schuiven de kleuren nog na het omschakelen.
  try {
    if (!window.__ctGeenOvergang) {
      window.__ctGeenOvergang = new CSSStyleSheet();
      window.__ctGeenOvergang.replaceSync('*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, window.__ctGeenOvergang];
    }
  } catch {}
  return n;
}
"""

# Hoe het thema er nu voor staat (met thema aan).
THEMA_STATUS_JS = r"""
(args) => {
  const hosts = args.hosts || [];
  const isThema = (u) => {
    try { const x = new URL(u, document.baseURI);
      return hosts.includes(x.host) || /^\/(alg-thema|__cssthema)\//.test(x.pathname);
    } catch { return false; }
  };
  const links = [...document.querySelectorAll('link[rel~="stylesheet"]')]
    .filter((l) => isThema(l.href))
    .map((l) => {
      // Een mislukte of door CSP geblokkeerde link heeft geen of een leeg sheet; een geladen
      // sheet van een ander domein (zonder CORS) is niet leesbaar en gooit een fout.
      let geladen = false;
      try { geladen = !!l.sheet && l.sheet.cssRules.length > 0; } catch { geladen = !!l.sheet; }
      return { href: l.href, geladen };
    });
  const scripts = [...document.querySelectorAll('script[src]')]
    .filter((s) => isThema(s.src)).map((s) => s.src);
  return {
    links, scripts,
    netwerk: !!document.getElementById('alg-netwerk'),
    marker: getComputedStyle(document.documentElement).getPropertyValue('--alg-geladen').trim(),
  };
}
"""

DOM_RUSTIG_JS = r"""
() => new Promise((resolve) => {
  let timer; const klaar = () => { obs.disconnect(); resolve(); };
  const obs = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(klaar, 500); });
  obs.observe(document, { subtree: true, childList: true, attributes: true });
  timer = setTimeout(klaar, 500);
  setTimeout(klaar, 8000);
})
"""

PAGINA_HOOGTE_JS = r"""
() => Math.max(document.documentElement ? document.documentElement.scrollHeight : 0,
               document.body ? document.body.scrollHeight : 0)
"""

ACTIEF_JS = r"""
() => ({ focus: document.hasFocus(), zichtbaar: document.visibilityState === 'visible' })
"""

# Alles verzamelen: snapshot, elementen, kleuren, info. Draait met het thema UIT.
#
# Dit is hetzelfde script als de bladwijzer "Kloon met je browser" van het dashboard gebruikt
# (frontend/public/kloon/pagina.js): de CSS komt uit de bron van de app, afbeeldingen en fonts
# komen mee als data:-URL (de preview in cssthema laadt niets van het netwerk) en een canvas
# houdt zijn doorzichtigheid. Niet hier wijzigen: pas pagina.js aan en draai sync.py.
# --- begin pagina.js (python3 scripts/capture/sync.py) ---
VERZAMEL_JS = r"""
/**
 * cssthema kloon — legt de pagina vast zoals de browser haar nu toont.
 *
 * Eén functie zonder afhankelijkheden, `cssthemaVastleggen(opts)`, die in de pagina zelf draait:
 * in de bladwijzer en de console-snippet van het dashboard (Services › Kloon met je browser,
 * `bladwijzer.js` hiernaast) en in `scripts/capture/vastleggen.py`, dat een kopie van dit
 * bestand bevat (`python3 scripts/capture/sync.py` zet ze gelijk, `--check` controleert het).
 *
 * Wat ze teruggeeft (een Promise):
 *   snapshot   de DOM na JavaScript als HTML, zonder scripts, met open shadow roots als
 *              `<template shadowrootmode>`; elke stylesheet is een `<link href="@@CSS:n@@">`
 *   sheets     de CSS van die links (`sheets[n]`), in de bron zoals de app ze schreef
 *   info       titel, adres, frameworks, CSS-variabelen op :root, of het een inlogpagina is
 *   kleuren    de meest gebruikte achtergrond-, tekst- en randkleuren
 *   elementen  groepen elementen met hun berekende stijl (alleen voor vastleggen.py)
 *   stats      tellingen, en wat niet meekon
 *
 * De preview in cssthema laadt niets van het netwerk. Daarom komen de afbeeldingen en fonts
 * die de pagina echt gebruikt mee als `data:`-URL (opgehaald met de sessie van de browser),
 * wordt een `<canvas>` een beeld met behoud van doorzichtigheid, en houdt een `<iframe>` zijn
 * plaats als leeg vak. Invoervelden worden `xxx`, wachtwoorden en verborgen velden leeg, en
 * tokens in URL's gewist: er gaat niets mee waarmee iemand kan inloggen.
 *
 * `opts`: `themaHosts` (hosts van cssthema zelf, die bladen slaan we over), `anoniem` (alle
 * tekst wordt `xxx`), `insluiten: false` (geen afbeeldingen en fonts), `elementen: false`,
 * `maxBestand` en `maxTotaal` (bytes), `tijd` (ms per bestand).
 */
/* exported cssthemaVastleggen */
async function cssthemaVastleggen(opts) {
  opts = opts || {};
  const VERSIE = 2;
  const MAX_EL = opts.maxElementen || 60000;
  const HOSTS = opts.themaHosts || [];
  const ANONIEM = !!opts.anoniem;
  const INSLUITEN = opts.insluiten !== false;
  const MET_ELEMENTEN = opts.elementen !== false;
  const MAX_BESTAND = opts.maxBestand || 3 * 1024 * 1024;
  // Samen met de HTML moet het in de preview passen (16 MB) en in één upload (25 MB): als
  // data:-URL wordt elk bestand een derde groter.
  const MAX_TOTAAL = opts.maxTotaal || 9 * 1024 * 1024;
  const MAX_CANVAS = 1500000;
  const MAX_CSS = 3 * 1024 * 1024;
  const TIJD = opts.tijd || 8000;
  const TEGELIJK = 6;
  const VOID = new Set([
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "source",
    "track",
    "wbr",
  ]);
  const SKIP = new Set(["SCRIPT", "NOSCRIPT", "TEMPLATE", "BASE"]);
  const stats = {
    elementen: 0,
    shadowRoots: 0,
    stylesheets: 0,
    onleesbareCss: [],
    canvassen: 0,
    afgekapt: false,
    frames: 0,
    bestanden: { ingesloten: 0, bytes: 0, te_groot: 0, niet_opgehaald: 0 },
  };
  const MIME = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    svg: "image/svg+xml",
    ico: "image/x-icon",
    bmp: "image/bmp",
    cur: "image/x-icon",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
    otf: "font/otf",
    eot: "application/vnd.ms-fontobject",
  };
  // Query-parameters die een sleutel of sessie dragen (zoals wis_tokens in vastleggen.py).
  const GEHEIM =
    /((?:[?&#;]|&amp;)(?:token|access_token|refresh_token|id_token|auth_token|authtoken|api_key|apikey|api-key|x-api-key|key|x-plex-token|x-emby-token|x-emby-authorization|x-mediabrowser-token|auth|authorization|sig|signature|x-amz-signature|x-amz-credential|x-amz-security-token|session|sessionid|session_id|sid|jwt|secret|client_secret|password|passwd|pwd|code|state|ticket|csrf|csrf_token|_csrf|xsrf|_token)=)([^&#\s"'<>;)\\]+)/gi;
  const GEBRUIKER = /(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s"'<>@:]+:[^/\s"'<>@]+@/gi;
  const wis = (s) => s.replace(GEHEIM, "$1xxx").replace(GEBRUIKER, "$1xxx@");

  const isThema = (u) => {
    try {
      const x = new URL(u, document.baseURI);
      return HOSTS.includes(x.host) || /^\/(alg-thema|__cssthema)\//.test(x.pathname);
    } catch {
      return false;
    }
  };
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const escAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const verberg = (s) => s.replace(/\p{L}/gu, "x").replace(/\p{N}/gu, "0");
  const tekst = (s) => (ANONIEM ? verberg(s) : s);
  const absoluut = (u, base) => {
    try {
      const a = new URL(u, base).href;
      return /^https?:/i.test(a) ? a : null;
    } catch {
      return null;
    }
  };

  // ---------- bestanden (afbeeldingen, fonts): één keer per URL, later als data:-URL ----------
  // In de tekst staat eerst een merkteken: @@IMG:n@@ (lukt het ophalen niet, dan een lege
  // afbeelding van dezelfde maat) of @@RES:n@@ (dan blijft de URL staan).
  const bestanden = [];
  const bestandIndex = new Map();
  const bestand = (url, soort, w, h) => {
    let i = bestandIndex.get(url);
    if (i === undefined) {
      i = bestanden.length;
      bestanden.push({ url, soort, w: 0, h: 0, data: null, altijd: false });
      bestandIndex.set(url, i);
    }
    const b = bestanden[i];
    if (w && !b.w) {
      b.w = w;
      b.h = h;
    }
    if (soort === "img") b.altijd = true;
    return i;
  };
  const cssUrls = (css, base, altijd) =>
    css.replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/g, (m, q, u) => {
      u = u.trim();
      if (!u || /^(data:|#|about:|blob:)/i.test(u)) return m;
      const a = absoluut(u, base);
      if (!a) return m;
      if (!INSLUITEN) return `url("${a}")`;
      const i = bestand(a, "css");
      if (altijd) bestanden[i].altijd = true;
      return `url("@@RES:${i}@@")`;
    });

  // ---------- stylesheets (gededupliceerd; de ontvanger maakt er _css/<sha16>.css van) ----------
  // Elk blad is eerst een taak (@@BLAD:n@@ in de pagina) en wordt na het serialiseren verwerkt:
  // liefst uit de brontekst (het <style>-blok, of het bestand opnieuw opgehaald), want wat de
  // browser uit zijn regels teruggeeft (cssText) verliest declaraties: `border: 1px solid
  // var(--x); border-bottom-width: 2px` komt terug met een lege border. Alleen bladen die een
  // script gevuld of gewijzigd heeft (CSS-in-JS, adoptedStyleSheets) komen uit de regels zelf.
  const sheets = [];
  const sheetIndex = new Map();
  const voegToe = (t) => {
    if (sheetIndex.has(t)) return sheetIndex.get(t);
    sheets.push(t);
    sheetIndex.set(t, sheets.length - 1);
    return sheets.length - 1;
  };
  const bladen = [];
  const blad = (taak) => {
    bladen.push(taak);
    return `@@BLAD:${bladen.length - 1}@@`;
  };
  // @import in een blad dat alleen via zijn regels te lezen is, naar een blad dat niet te lezen is.
  const extern = [];
  const externIndex = new Map();
  const externeCss = (url) => {
    let i = externIndex.get(url);
    if (i === undefined) {
      i = extern.length;
      extern.push({ url, tekst: null });
      externIndex.set(url, i);
    }
    return i;
  };
  const omwikkel = (inhoud, media, steun, laag) => {
    let t = inhoud;
    if (media) t = `@media ${media} {\n${t}\n}`;
    if (steun) t = `@supports (${steun}) {\n${t}\n}`;
    if (typeof laag === "string") t = `@layer ${laag} {\n${t}\n}`;
    return t;
  };
  const sheetTekst = (sheet, diepte = 0) => {
    try {
      const base = sheet.href || document.baseURI;
      const delen = [];
      for (const r of sheet.cssRules) {
        if (r instanceof CSSImportRule && diepte < 5) {
          let t = null;
          try {
            t = r.styleSheet ? sheetTekst(r.styleSheet, diepte + 1) : null;
          } catch {
            t = null;
          }
          const a = absoluut(r.href, base);
          if (t === null && a) t = `@@IMP:${externeCss(a)}@@`;
          if (t !== null) {
            delen.push(omwikkel(t, r.media && r.media.mediaText, r.supportsText, r.layerName));
            continue;
          }
        }
        delen.push(r.cssText);
      }
      return cssUrls(delen.join("\n"), base, false);
    } catch {
      return null;
    }
  };
  // Past de browser dit blad toe? Bij een alternatief blad (rel="alternate stylesheet") zegt
  // het blad zelf dat niet: een proefregel met een eigen variabele wel.
  let proefTeller = 0;
  const toegepast = (sheet) => {
    const naam = `--ct-proef-${++proefTeller}`;
    try {
      const i = sheet.insertRule(`:root { ${naam}: 1 }`, sheet.cssRules.length);
      const ja = getComputedStyle(document.documentElement).getPropertyValue(naam).trim() === "1";
      sheet.deleteRule(i);
      return ja;
    } catch {
      return false;
    }
  };
  const adopted = (root) =>
    (root.adoptedStyleSheets || [])
      .filter((s) => s !== window.__ctGeenOvergang && !s.disabled)
      .map((s) => blad({ bron: "adopted", sheet: s, media: "", href: "" }))
      .join("");

  // ---------- SVG-sprites van een ander bestand (<use href="/sprite.svg#id">) ----------
  const sprites = [];
  const spriteIndex = new Map(); // { url, ids:Set, wortels:Set }
  let wortel = 0;
  let wortelTeller = 0;
  const sprite = (url, id) => {
    let i = spriteIndex.get(url);
    if (i === undefined) {
      i = sprites.length;
      sprites.push({ url, nodig: new Map() });
      spriteIndex.set(url, i);
    }
    const sleutel = wortel + ":" + id;
    if (!sprites[i].nodig.has(sleutel)) sprites[i].nodig.set(sleutel, { wortel, id });
    return `ctk${i}-${id}`;
  };

  // ---------- attributen ----------
  const attrs = (el, tag, weg) => {
    let out = "";
    for (const a of el.attributes) {
      const n = a.name.toLowerCase();
      if (n.startsWith("on") || n === "nonce" || n === "integrity" || n === "srcdoc") continue;
      if (weg && weg.has(n)) continue;
      if (
        (tag === "input" || tag === "option") &&
        (n === "value" || n === "checked" || n === "selected")
      )
        continue;
      let v = a.value;
      if (/^\s*javascript:/i.test(v)) continue;
      if (n === "style") {
        v = cssUrls(v, document.baseURI, true);
      } else if (tag === "use" && (n === "href" || n === "xlink:href") && v && v[0] !== "#") {
        const u = absoluut(v, document.baseURI);
        const gat = u ? u.indexOf("#") : -1;
        if (INSLUITEN && gat > 0 && u.length > gat + 1) {
          let id = u.slice(gat + 1);
          try {
            id = decodeURIComponent(id);
          } catch {
            // dan zonder
          }
          v = "#" + sprite(u.slice(0, gat), id);
        } else if (u) v = u;
      } else if (
        tag === "image" &&
        (n === "href" || n === "xlink:href") &&
        v &&
        !/^(data:|#|blob:)/i.test(v)
      ) {
        const u = absoluut(v, document.baseURI);
        if (u) v = INSLUITEN ? `@@IMG:${bestand(u, "img")}@@` : u;
      } else if (/^(src|href|poster|action|data)$/.test(n) && v && !/^(data:|#|blob:)/i.test(v)) {
        try {
          v = new URL(v, document.baseURI).href;
        } catch {
          // dan zonder
        }
        if (INSLUITEN && n === "poster") {
          const u = absoluut(v, document.baseURI);
          if (u) v = `@@IMG:${bestand(u, "img")}@@`;
        } else v = wis(v);
      }
      if (n !== "style" && v.length > 20000 && !/^data:/i.test(v)) v = v.slice(0, 20000);
      if (ANONIEM && /^(title|alt|placeholder|aria-label|aria-description)$/.test(n))
        v = verberg(v);
      out += ` ${a.name}="${escAttr(v)}"`;
    }
    return out;
  };
  const GEEN_SRC = new Set([
    "src",
    "srcset",
    "sizes",
    "loading",
    "decoding",
    "fetchpriority",
    "crossorigin",
    "referrerpolicy",
  ]);
  const afbeelding = (el) => {
    const u = el.currentSrc || el.src || "";
    if (!u) return "";
    if (/^data:/i.test(u)) return u.length > MAX_BESTAND * 1.4 ? "" : u;
    if (/^blob:/i.test(u) || !INSLUITEN) return /^https?:/i.test(u) ? wis(u) : "";
    const a = absoluut(u, document.baseURI);
    return a
      ? `@@IMG:${bestand(a, "img", el.naturalWidth || el.width || 0, el.naturalHeight || el.height || 0)}@@`
      : "";
  };

  // ---------- serialiseren ----------
  const ser = (node) => {
    if (stats.elementen > MAX_EL) {
      stats.afgekapt = true;
      return "";
    }
    if (node.nodeType === Node.TEXT_NODE) {
      const p = node.parentNode;
      if (p && p.nodeName === "STYLE") return node.data;
      if (p && p.nodeName === "TEXTAREA") return esc(node.data.replace(/\S/g, "x"));
      return esc(tekst(node.data));
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node;
    if (SKIP.has(el.tagName) || el.hasAttribute("data-ct-kloon")) return "";
    const tag = el.tagName.toLowerCase();

    if (tag === "link") {
      const rel = (el.rel || "").toLowerCase();
      if (isThema(el.href)) return "";
      if (/stylesheet/.test(rel)) {
        // Uitgeschakeld, of een alternatief blad dat niet gekozen is: de browser past het niet toe.
        if (el.disabled || (el.sheet && el.sheet.disabled)) return "";
        if (/alternate/.test(rel) && !(el.sheet && toegepast(el.sheet))) return "";
        if (!el.href) return "";
        return blad({ bron: "link", sheet: el.sheet, media: el.media || "", href: el.href });
      }
      return ""; // icon, preload, manifest, ...: niet nodig in de preview
    }
    if (tag === "meta") {
      const n = (
        (el.getAttribute("name") || "") +
        " " +
        (el.getAttribute("http-equiv") || "")
      ).toLowerCase();
      if (/csrf|token|nonce|content-security-policy|xsrf|refresh/.test(n)) return "";
    }
    if (tag === "style") {
      if (el.sheet && el.sheet.disabled) return "";
      return blad({
        bron: "style",
        sheet: el.sheet,
        media: el.media || "",
        href: "",
        tekst: el.textContent || "",
      });
    }
    if (tag === "canvas") {
      if (el.id === "alg-netwerk") return "";
      stats.canvassen++;
      // PNG houdt de doorzichtigheid: een effect dat over de pagina ligt, blijft doorzichtig.
      let src = "";
      try {
        src = el.toDataURL("image/png");
      } catch {
        // dan zonder
      }
      if (src.length > MAX_CANVAS) {
        try {
          src = el.toDataURL("image/webp", 0.8);
        } catch {
          src = "";
        }
      }
      if (!/^data:image\//.test(src) || src.length > MAX_CANVAS) src = "";
      // Het blijft een <canvas>: zo passen de regels van de app (canvas, .klasse, #id) nog. Een
      // canvas zonder script is leeg; het beeld komt er als achtergrond achter.
      const eigen = el.getAttribute("style") || "";
      const beeld = src
        ? `background-image:url(${src});background-size:100% 100%;background-repeat:no-repeat`
        : "";
      const stijl = [cssUrls(eigen, document.baseURI, true).replace(/;\s*$/, ""), beeld]
        .filter(Boolean)
        .join(";");
      return `<canvas data-ct-canvas="1"${attrs(el, tag, new Set(["style"]))}${stijl ? ` style="${escAttr(stijl)}"` : ""}></canvas>`;
    }
    if (tag === "iframe" || tag === "frame" || tag === "object" || tag === "embed") {
      // De preview toont geen ingebedde pagina's; een leeg vak van dezelfde maat houdt de opmaak.
      stats.frames++;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const d = cs.display === "inline" ? "inline-block" : cs.display;
      const eigen = (el.getAttribute("style") || "").replace(/;\s*$/, "");
      const stijl = [
        eigen,
        `display:${d}`,
        `width:${Math.round(r.width)}px`,
        `height:${Math.round(r.height)}px`,
        "box-sizing:border-box",
      ]
        .filter(Boolean)
        .join(";");
      const cls = el.getAttribute("class");
      const id = el.getAttribute("id");
      return `<div data-ct-frame="${tag}"${id ? ` id="${escAttr(id)}"` : ""}${cls ? ` class="${escAttr(cls)}"` : ""} style="${escAttr(stijl)}"></div>`;
    }
    stats.elementen++;

    let extra = "";
    let weg = null;
    if (tag === "img") {
      weg = GEEN_SRC;
      const src = afbeelding(el);
      if (src) extra = ` src="${escAttr(src)}"`;
    }
    if (tag === "source" && el.parentNode && el.parentNode.nodeName === "PICTURE") return ""; // de <img> heeft de gekozen bron al
    if (tag === "input") {
      const t = (el.type || "text").toLowerCase();
      if (t === "checkbox" || t === "radio") {
        if (el.checked) extra = " checked";
      } else if (t === "submit" || t === "button" || t === "reset") {
        if (el.value) extra = ` value="${escAttr(tekst(el.value))}"`;
      } else if (t === "image") {
        weg = GEEN_SRC;
        const src = afbeelding(el);
        if (src) extra = ` src="${escAttr(src)}"`;
      } else if (t !== "password" && t !== "hidden" && t !== "file" && el.value)
        extra = ` value="${escAttr(el.value.replace(/\S/g, "x"))}"`;
    }
    if (tag === "option") {
      if (el.selected) extra = " selected";
    }

    let inner = "";
    if (el.shadowRoot) {
      stats.shadowRoots++;
      const buiten = wortel;
      wortel = ++wortelTeller;
      inner += `<template shadowrootmode="open">${adopted(el.shadowRoot)}${Array.from(el.shadowRoot.childNodes, ser).join("")}@@SPR:${wortel}@@</template>`;
      wortel = buiten;
    }
    inner += Array.from(el.childNodes, ser).join("");
    if (tag === "body") inner += "@@SPR:0@@";
    if (VOID.has(tag)) return `<${tag}${attrs(el, tag, weg)}${extra}>`;
    return `<${tag}${attrs(el, tag, weg)}${extra}>${inner}</${tag}>`;
  };

  let snapshot = "<!DOCTYPE html>" + ser(document.documentElement);
  const docAdopted = adopted(document);
  snapshot = snapshot.includes("</head>")
    ? snapshot.replace("</head>", () => docAdopted + "</head>")
    : snapshot + docAdopted;

  // ---------- alle elementen (ook in open shadow roots) ----------
  const alle = [];
  const shadowHosts = {};
  const loop = (root, keten) => {
    const kids = root.children || [];
    for (const el of kids) {
      if (alle.length >= MAX_EL) return;
      if (el.hasAttribute && el.hasAttribute("data-ct-kloon")) continue;
      alle.push([el, keten]);
      if (el.shadowRoot) {
        const t = el.tagName.toLowerCase();
        shadowHosts[t] = (shadowHosts[t] || 0) + 1;
        loop(el.shadowRoot, keten.concat(t));
      }
      loop(el, keten);
    }
  };
  loop(document, []);

  const zichtbaar = (el, cs) => {
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const kort = (s, n = 120) => (s && s.length > n ? s.slice(0, n) + "…" : s);
  const selector = (el) => {
    const delen = [];
    for (let e = el, i = 0; e && e.nodeType === 1 && i < 4; e = e.parentElement, i++) {
      const t = e.tagName.toLowerCase();
      if (e.id && !/\d{3,}/.test(e.id)) {
        delen.unshift(`${t}#${CSS.escape(e.id)}`);
        break;
      }
      const k = [...e.classList]
        .slice(0, 2)
        .map((c) => "." + CSS.escape(c))
        .join("");
      delen.unshift(t + k);
    }
    return delen.join(" > ");
  };
  const sleutel = (el) => {
    const t = el.tagName.toLowerCase();
    let k =
      t +
      [...el.classList]
        .slice(0, 6)
        .map((c) => "." + c)
        .join("");
    const role = el.getAttribute("role");
    if (role) k += `[role=${role}]`;
    if (t === "input") k += `[type=${(el.type || "text").toLowerCase()}]`;
    return k;
  };
  const categorie = (el) => {
    const t = el.tagName.toLowerCase();
    const role = (el.getAttribute("role") || "").toLowerCase();
    const c = (typeof el.className === "string" ? el.className : "").toLowerCase();
    if (
      t === "button" ||
      role === "button" ||
      (t === "input" && /^(button|submit|reset)$/.test(el.type)) ||
      /(^|[\s_-])(btn|button)/.test(c)
    )
      return "knop";
    if (
      /^(input|select|textarea)$/.test(t) ||
      el.isContentEditable ||
      /^(textbox|combobox|switch|checkbox|radio|slider|searchbox|spinbutton|listbox|option)$/.test(
        role,
      )
    )
      return "invoer";
    if (
      t === "dialog" ||
      /dialog/.test(role) ||
      /modal|dialog|popup|popover|tooltip|dropdown|overlay/.test(c)
    )
      return "dialoog";
    if (
      /^(table|thead|tbody|tfoot|tr|th|td|caption)$/.test(t) ||
      /^(grid|row|cell|columnheader|rowheader|gridcell|table|treegrid)$/.test(role) ||
      /datagrid|grid-row|table/.test(c)
    )
      return "tabel";
    if (
      /^(nav|header|aside|footer)$/.test(t) ||
      /^(navigation|menubar|menu|menuitem|tab|tablist|tree|treeitem|banner)$/.test(role) ||
      /nav|menu|sidebar|sidenav|drawer|tab|breadcrumb|toolbar|topbar|header/.test(c)
    )
      return "navigatie";
    if (/^h[1-6]$/.test(t) || /title|heading/.test(c)) return "kop";
    if (
      /^(alert|status|alertdialog)$/.test(role) ||
      /alert|toast|notif|snackbar|message|callout|banner/.test(c)
    )
      return "melding";
    if (/badge|chip|pill|tag|label|status|indicator/.test(c)) return "badge";
    if (
      /card|panel|box|tile|widget|paper|container|section|well/.test(c) ||
      t === "section" ||
      t === "fieldset"
    )
      return "kaart";
    if (t === "a") return "link";
    if (t === "label" || t === "legend") return "invoer";
    return "overig";
  };
  const stijl = (cs) => ({
    kleur: cs.color,
    achtergrond: cs.backgroundColor,
    achtergrondbeeld:
      cs.backgroundImage !== "none"
        ? kort(cs.backgroundImage.replace(/url\("?data:[^)]*\)/g, "url(data:…)"), 160)
        : "",
    rand:
      parseFloat(cs.borderTopWidth) > 0
        ? `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`
        : "",
    radius: cs.borderRadius !== "0px" ? cs.borderRadius : "",
    font: kort(cs.fontFamily, 80),
    grootte: cs.fontSize,
    gewicht: cs.fontWeight,
    padding: cs.padding !== "0px" ? cs.padding : "",
    schaduw: cs.boxShadow !== "none" ? kort(cs.boxShadow, 120) : "",
    opaciteit: cs.opacity !== "1" ? cs.opacity : "",
  });

  // Welke afbeeldingen uit de CSS de pagina echt toont: uit de berekende stijl (ook ::before en
  // ::after) en uit wat de browser geladen heeft. Een stylesheet noemt er vaak veel meer.
  const gebruikt = new Set();
  const noteer = (waarde) => {
    if (!waarde || waarde === "none" || waarde.indexOf("url(") < 0) return;
    for (const m of waarde.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/g)) {
      const a = absoluut(m[2], document.baseURI);
      if (a) gebruikt.add(a);
    }
  };
  const beelden = (cs) => {
    noteer(cs.backgroundImage);
    noteer(cs.maskImage || cs.webkitMaskImage);
    noteer(cs.listStyleImage);
    noteer(cs.borderImageSource);
    noteer(cs.content);
    noteer(cs.cursor);
  };
  let geladen = [];
  try {
    geladen = performance.getEntriesByType("resource");
  } catch {
    // dan zonder
  }
  for (const e of geladen) gebruikt.add(e.name);
  const volledig = geladen.length > 0 && geladen.length < 240; // de buffer houdt er standaard 250

  const groepen = new Map();
  const kleur = { achtergrond: new Map(), tekst: new Map(), rand: new Map() };
  const telKleur = (m, v, k) => {
    let e = m.get(v);
    if (!e) {
      e = { aantal: 0, voorbeelden: [] };
      m.set(v, e);
    }
    e.aantal++;
    if (e.voorbeelden.length < 3 && !e.voorbeelden.includes(k)) e.voorbeelden.push(k);
  };
  let wachtwoordveld = false;
  for (const [el, keten] of alle) {
    let cs;
    try {
      cs = getComputedStyle(el);
    } catch {
      continue;
    }
    if (cs.display === "none") continue;
    if (INSLUITEN) {
      beelden(cs);
      try {
        const v = getComputedStyle(el, "::before");
        if (v.content !== "none") beelden(v);
      } catch {
        // dan zonder
      }
      try {
        const n = getComputedStyle(el, "::after");
        if (n.content !== "none") beelden(n);
      } catch {
        // dan zonder
      }
    }
    if (!zichtbaar(el, cs)) continue;
    const k = sleutel(el);
    if (el.tagName === "INPUT" && el.type === "password") wachtwoordveld = true;
    let g = groepen.get(k);
    if (!g) {
      const r = el.getBoundingClientRect();
      const txt = (el.innerText || el.value || "").trim().replace(/\s+/g, " ");
      g = {
        sleutel: k,
        categorie: categorie(el),
        aantal: 0,
        selector: selector(el),
        shadow: keten.join(" > "),
        tekst: kort(tekst(el.tagName === "INPUT" ? "" : txt), 40),
        maat: `${Math.round(r.width)}x${Math.round(r.height)}`,
        stijl: stijl(cs),
      };
      groepen.set(k, g);
    }
    g.aantal++;
    if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)")
      telKleur(kleur.achtergrond, cs.backgroundColor, k);
    const heeftTekst = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    if (heeftTekst) telKleur(kleur.tekst, cs.color, k);
    if (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== "none")
      telKleur(kleur.rand, cs.borderTopColor, k);
  }
  const PER_CAT = { overig: 150 };
  const perCat = {};
  for (const g of groepen.values()) (perCat[g.categorie] = perCat[g.categorie] || []).push(g);
  const elementen = [];
  for (const [cat, lijst] of Object.entries(perCat)) {
    lijst.sort((a, b) => b.aantal - a.aantal);
    elementen.push(...lijst.slice(0, PER_CAT[cat] || 80));
  }
  const topKleuren = (m) =>
    [...m.entries()]
      .sort((a, b) => b[1].aantal - a[1].aantal)
      .slice(0, 40)
      .map(([waarde, e]) => ({ waarde, aantal: e.aantal, voorbeelden: e.voorbeelden }));

  // ---------- CSS-variabelen op :root/html/body/:host ----------
  const varNamen = new Set();
  const scanRegels = (rules, diepte) => {
    if (!rules || diepte > 4) return;
    for (const r of rules) {
      if (r.style && r.selectorText && /(^|,|\s)(:root|html|body|:host)\b/.test(r.selectorText)) {
        for (const p of r.style) if (p.startsWith("--")) varNamen.add(p);
      }
      if (r.cssRules) scanRegels(r.cssRules, diepte + 1);
    }
  };
  for (const s of document.styleSheets) {
    try {
      scanRegels(s.cssRules, 0);
    } catch {
      // dan zonder
    }
  }
  for (const s of document.adoptedStyleSheets || []) {
    try {
      scanRegels(s.cssRules, 0);
    } catch {
      // dan zonder
    }
  }
  const rootCs = getComputedStyle(document.documentElement);
  for (let i = 0; i < rootCs.length; i++) if (rootCs[i].startsWith("--")) varNamen.add(rootCs[i]);
  const bodyCs = document.body ? getComputedStyle(document.body) : rootCs;
  const variabelen = {};
  for (const n of [...varNamen].sort().slice(0, 2500)) {
    const v = (bodyCs.getPropertyValue(n) || rootCs.getPropertyValue(n)).trim();
    variabelen[n] = kort(v, 300);
  }

  // ---------- frameworks ----------
  const fw = [];
  const q = (s) => {
    try {
      return document.querySelector(s);
    } catch {
      return null;
    }
  };
  const rv = (n) => rootCs.getPropertyValue(n).trim();
  if (window.Ext || q(".x-body, .x-viewport")) fw.push("extjs");
  if (
    rv("--bs-body-bg") ||
    rv("--bs-primary") ||
    q(".btn.btn-primary, .navbar-expand, .navbar-expand-lg, .form-control, .container-fluid")
  )
    fw.push("bootstrap");
  if (rv("--tblr-body-bg") || rv("--tblr-primary")) fw.push("tabler");
  if (q(".app-wrapper, .main-sidebar, .content-wrapper")) fw.push("adminlte");
  if (q('[class*="Mui"]')) fw.push("mui");
  if (q('[class*="mat-mdc-"], .mat-toolbar, .mat-drawer, .mat-sidenav'))
    fw.push("angular-material");
  if (q("[ng-version]")) fw.push("angular");
  if (q(".v-application, .v-app-bar")) fw.push("vuetify");
  if (q(".q-layout, .q-page, .q-btn")) fw.push("quasar");
  if (q('[class*=" el-"], [class^="el-"]')) fw.push("element");
  if (q('[class*=" ant-"], [class^="ant-"]')) fw.push("antd");
  if (q('[class*="pf-c-"], [class*="pf-v5-"], [class*="pf-v6-"], [class*="pf-m-"]'))
    fw.push("patternfly");
  if (q(".ui.menu, .ui.button, .ui.segment, .ui.form")) fw.push("semantic");
  if (q(".navbar.is-dark, .button.is-primary, .columns > .column, .is-size-1")) fw.push("bulma");
  if (q("[data-v-app]") || window.__VUE__) fw.push("vue");
  if (
    window.React ||
    q("[data-reactroot]") ||
    (document.getElementById("root") &&
      Object.keys(document.getElementById("root")).some((k) => k.startsWith("__react")))
  )
    fw.push("react");
  if (q('[class*="svelte-"]')) fw.push("svelte");
  if (rv("--tw-ring-color") || rv("--tw-shadow")) fw.push("tailwind");
  if (q('[class*="chakra-"]')) fw.push("chakra");
  if (q('[class*="mantine-"]')) fw.push("mantine");
  if (Object.keys(shadowHosts).length) fw.push("shadow-dom");

  const fontFamilies = [
    ...new Set(
      [...document.fonts]
        .filter((f) => f.status === "loaded")
        .map((f) => f.family.replace(/["']/g, "")),
    ),
  ];
  const de = document.documentElement;
  const info = {
    kloon_versie: VERSIE,
    titel: document.title,
    url: wis(location.href),
    taal: de.lang || "",
    frameworks: fw,
    inlogpagina: wachtwoordveld,
    venster: { breedte: window.innerWidth, hoogte: window.innerHeight },
    html: {
      klassen: kort(de.className && de.className.baseVal === undefined ? de.className : "", 300),
      kleurschema: rootCs.colorScheme,
      achtergrond: rootCs.backgroundColor,
      achtergrondbeeld: kort(rootCs.backgroundImage, 200),
      kleur: rootCs.color,
      font: kort(rootCs.fontFamily, 120),
    },
    body: document.body
      ? {
          klassen: kort(
            typeof document.body.className === "string" ? document.body.className : "",
            300,
          ),
          achtergrond: bodyCs.backgroundColor,
          achtergrondbeeld: kort(bodyCs.backgroundImage, 200),
          kleur: bodyCs.color,
          font: kort(bodyCs.fontFamily, 120),
          grootte: bodyCs.fontSize,
        }
      : null,
    variabelen,
    shadow_hosts: shadowHosts,
    iframes: [...document.querySelectorAll("iframe")]
      .slice(0, 20)
      .map((f) => wis(f.src || "(srcdoc)")),
    fonts: fontFamilies.slice(0, 30),
    aantal_elementen: alle.length,
  };

  // ---------- ophalen: CSS van een andere host, sprites, afbeeldingen en fonts ----------
  const eigen = (u) => {
    try {
      return new URL(u).origin === location.origin;
    } catch {
      return false;
    }
  };
  const haal = async (url) => {
    const stop = new AbortController();
    const klok = setTimeout(() => stop.abort(), TIJD);
    try {
      const r = await fetch(url, {
        credentials: eigen(url) ? "include" : "omit",
        cache: "force-cache",
        signal: stop.signal,
      });
      return r.ok ? r : null;
    } catch {
      return null;
    } finally {
      clearTimeout(klok);
    }
  };
  const inRij = async (taken) => {
    let i = 0;
    const werk = async () => {
      while (i < taken.length) {
        const t = taken[i++];
        try {
          await t();
        } catch {
          // dan zonder
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(TEGELIJK, taken.length) }, werk));
  };
  // CSS als tekst: @import erin oplossen (ook met layer(), supports() en media) en url()
  // absoluut maken. Geeft null als het geen CSS is (een loginpagina, een fout).
  const haalCss = async (url) => {
    const r = await haal(url);
    if (!r) return null;
    const type = (r.headers.get("content-type") || "").toLowerCase();
    if (type && !/css|text\/plain|octet-stream/.test(type)) return null;
    const t = await r.text();
    return t.length > MAX_CSS ? null : { tekst: t, url: r.url || url };
  };
  const importRest = (rest) => {
    let r = rest.trim();
    let laag;
    let steun = "";
    let m;
    if ((m = /^layer\(\s*([^)]*)\)\s*/i.exec(r))) {
      laag = m[1].trim();
      r = r.slice(m[0].length);
    } else if ((m = /^layer\b\s*/i.exec(r))) {
      laag = "";
      r = r.slice(m[0].length);
    }
    if (/^supports\(/i.test(r)) {
      let diep = 0;
      let i = 8;
      for (; i < r.length; i++) {
        if (r[i] === "(") diep++;
        else if (r[i] === ")" && --diep === 0) break;
      }
      steun = r.slice(9, i).trim();
      r = r.slice(i + 1).trim();
    }
    return { media: r, steun, laag };
  };
  const cssVanTekst = async (tekst, base, diepte) => {
    let t = tekst.replace(/^\uFEFF/, "").replace(/@charset\s+[^;]+;/gi, "");
    const imports = [
      ...t.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);/gi),
    ];
    for (const m of imports) {
      const a = absoluut(m[1], base);
      const bron = a && diepte < 4 ? await haalCss(a) : null;
      if (!bron) {
        if (a) t = t.replace(m[0], () => `@import url("${a}")${m[2]};`);
        continue;
      }
      const { media, steun, laag } = importRest(m[2]);
      const deel = omwikkel(
        await cssVanTekst(bron.tekst, bron.url, diepte + 1),
        media,
        steun,
        laag,
      );
      t = t.replace(m[0], () => deel);
    }
    return cssUrls(t, base, false);
  };
  const aantalRegels = (sheet) => {
    let n = 0;
    for (const r of sheet.cssRules) if (!(r instanceof CSSImportRule)) n++;
    return n;
  };
  // Zelfde aantal regels in de brontekst als in het blad van de browser: geen script heeft het
  // gewijzigd, en de opgehaalde tekst is echt dit blad.
  const zelfdeRegels = (brontekst, sheet) => {
    try {
      const proef = new CSSStyleSheet();
      proef.replaceSync(brontekst.replace(/@import\s[^;]*;/gi, ""));
      return proef.cssRules.length === aantalRegels(sheet);
    } catch {
      return false;
    }
  };
  const verwerk = async (taak) => {
    const sheet = taak.sheet;
    let leesbaar = !!sheet;
    if (sheet) {
      try {
        void sheet.cssRules;
      } catch {
        leesbaar = false;
      }
    }
    let bron = null;
    if (taak.bron === "style") bron = { tekst: taak.tekst, url: document.baseURI };
    else if (taak.bron === "link") bron = await haalCss(taak.href);
    if (bron && bron.tekst.trim() && (!leesbaar || zelfdeRegels(bron.tekst, sheet)))
      return cssVanTekst(bron.tekst, bron.url, 0);
    return leesbaar ? sheetTekst(sheet) : null;
  };
  const bladTekst = new Array(bladen.length).fill(null);
  await inRij(
    bladen.map((taak, i) => async () => {
      bladTekst[i] = await verwerk(taak);
    }),
  );
  if (extern.length) {
    await inRij(
      extern.map((x) => async () => {
        const b = await haalCss(x.url);
        x.tekst = b ? await cssVanTekst(b.tekst, b.url, 1) : null;
      }),
    );
    for (let i = 0; i < bladTekst.length; i++) {
      if (bladTekst[i] && bladTekst[i].indexOf("@@IMP:") >= 0) {
        bladTekst[i] = bladTekst[i].replace(/@@IMP:(\d+)@@/g, (m, n) =>
          extern[+n].tekst !== null ? extern[+n].tekst : `@import url("${extern[+n].url}");`,
        );
      }
    }
  }
  // In paginavolgorde in de lijst; een blad dat niet te lezen was, blijft een gewone link.
  const bladLink = bladen.map((taak, i) => {
    const media =
      taak.media && !/^(all)?$/i.test(taak.media.trim()) ? ` media="${escAttr(taak.media)}"` : "";
    if (bladTekst[i] !== null)
      return `<link rel="stylesheet" href="@@CSS:${voegToe(bladTekst[i])}@@"${media}>`;
    if (taak.bron !== "link") return "";
    stats.onleesbareCss.push(taak.href);
    return `<link rel="stylesheet" href="${escAttr(taak.href)}"${media}>`;
  });

  const spriteHtml = new Map(); // wortel → markup
  if (sprites.length) {
    await inRij(
      sprites.map((s, i) => async () => {
        const r = await haal(s.url);
        if (!r) return;
        const doc = new DOMParser().parseFromString(await r.text(), "image/svg+xml");
        for (const { wortel: w, id } of s.nodig.values()) {
          const bron = doc.getElementById(id);
          if (!bron) continue;
          const kopie = bron.cloneNode(true);
          kopie.setAttribute("id", `ctk${i}-${id}`);
          for (const n of [kopie, ...kopie.querySelectorAll("*")])
            for (const a of [...n.attributes]) if (/^on/i.test(a.name)) n.removeAttribute(a.name);
          for (const n of kopie.querySelectorAll("script, foreignObject")) n.remove();
          spriteHtml.set(
            w,
            (spriteHtml.get(w) || "") + new XMLSerializer().serializeToString(kopie),
          );
        }
      }),
    );
  }

  if (INSLUITEN && bestanden.length) {
    // Fonts die de browser geladen heeft maar niet in zijn lijst toont: die van een stylesheet
    // op een andere host, of alles als de lijst vol was. Per @font-face van een geladen
    // familie, gewicht en stijl de eerste bron in een formaat dat browsers kennen.
    const gewicht = (w) =>
      String(w || "normal")
        .trim()
        .toLowerCase()
        .replace(/\bnormal\b/, "400")
        .replace(/\bbold\b/, "700");
    const geladenFonts = new Set(
      [...document.fonts]
        .filter((f) => f.status === "loaded")
        .map((f) =>
          [
            f.family.replace(/["']/g, "").trim().toLowerCase(),
            gewicht(f.weight),
            (f.style || "normal").toLowerCase(),
          ].join("|"),
        ),
    );
    const veld = (blok, naam) => {
      const m = new RegExp(naam + "\\s*:\\s*([^;}]+)", "i").exec(blok);
      return m ? m[1].replace(/["']/g, "").trim() : "";
    };
    for (const css of sheets) {
      for (const m of css.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
        const bronnen = [
          ...m[1].matchAll(/url\("@@RES:(\d+)@@"\)(?:\s*format\(["']?([a-z0-9-]+))?/gi),
        ];
        if (!bronnen.length || bronnen.some((b) => gebruikt.has(bestanden[+b[1]].url))) continue;
        if (volledig && eigen(bestanden[+bronnen[0][1]].url)) continue;
        const face = [
          veld(m[1], "font-family").toLowerCase(),
          gewicht(veld(m[1], "font-weight")),
          (veld(m[1], "font-style") || "normal").toLowerCase(),
        ].join("|");
        if (!geladenFonts.has(face)) continue;
        const beste =
          bronnen.find((b) => /^(woff2|woff|truetype|opentype)$/i.test(b[2] || "")) ||
          bronnen.find((b) => /\.(woff2?|ttf|otf)(?:$|[?#])/i.test(bestanden[+b[1]].url)) ||
          bronnen[0];
        bestanden[+beste[1]].altijd = true;
      }
    }
    let over = MAX_TOTAAL;
    const taak = (b) => async () => {
      if (!b.altijd && !gebruikt.has(b.url)) return; // staat in de CSS maar wordt hier niet getoond
      const r = await haal(b.url);
      if (!r) {
        stats.bestanden.niet_opgehaald++;
        return;
      }
      const blob = await r.blob();
      let type = (blob.type || "").split(";")[0].toLowerCase();
      const ext = (/\.([a-z0-9]{2,5})(?:$|[?#])/i.exec(b.url.replace(/^[^?#]*\//, "")) || [])[1];
      if (!/^(image|font)\//.test(type) && !/font/.test(type))
        type = MIME[(ext || "").toLowerCase()] || "";
      if (!type) {
        stats.bestanden.niet_opgehaald++;
        return;
      }
      if (blob.size > MAX_BESTAND || blob.size > over) {
        stats.bestanden.te_groot++;
        return;
      }
      over -= blob.size;
      b.data = await new Promise((ok) => {
        const f = new FileReader();
        f.onload = () => ok(String(f.result).replace(/^data:[^;,]*/, "data:" + type));
        f.onerror = () => ok(null);
        f.readAsDataURL(blob);
      });
      if (b.data) {
        stats.bestanden.ingesloten++;
        stats.bestanden.bytes += blob.size;
      }
    };
    // Eerst wat het uitzicht bepaalt (fonts en iconen uit de CSS), dan de afbeeldingen in de pagina.
    await inRij(
      [
        ...bestanden.filter((b) => b.soort === "css"),
        ...bestanden.filter((b) => b.soort !== "css"),
      ].map(taak),
    );
  }
  const leeg = (b) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${b.w || 1}" height="${b.h || 1}"/>`)}`;
  const vul = (s) =>
    s.replace(/@@(IMG|RES):(\d+)@@/g, (m, soort, n) => {
      const b = bestanden[+n];
      if (b.data) return b.data;
      return soort === "IMG" ? leeg(b) : wis(b.url);
    });
  snapshot = vul(snapshot)
    .replace(/@@BLAD:(\d+)@@/g, (m, n) => bladLink[+n])
    .replace(/@@SPR:(\d+)@@/g, (m, n) =>
      spriteHtml.has(+n)
        ? `<svg data-ct-sprites="1" xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">${spriteHtml.get(+n)}</svg>`
        : "",
    );
  for (let i = 0; i < sheets.length; i++) sheets[i] = vul(sheets[i]);
  stats.stylesheets = sheets.length;

  return {
    versie: VERSIE,
    snapshot,
    sheets,
    info,
    stats,
    elementen: MET_ELEMENTEN ? elementen : [],
    kleuren: {
      achtergrond: topKleuren(kleur.achtergrond),
      tekst: topKleuren(kleur.tekst),
      rand: topKleuren(kleur.rand),
    },
  };
}
"""
# --- einde pagina.js ---
# Playwright roept dit aan met de opties; de functie zelf heet cssthemaVastleggen.
VERZAMEL_AANROEP = "(opts) => {\n" + VERZAMEL_JS + "\nreturn cssthemaVastleggen(opts);\n}"

# ---------------------------------------------------------------------------------------
# Diensten ophalen
# ---------------------------------------------------------------------------------------

THEMA_LINK_RE = re.compile(r"""(?:href|src)=\\?["']([^"'\\]+?\.(?:css|js))\\?["']""")


def _http_json(url: str, data: dict[str, Any] | None = None, token: str | None = None) -> Any:
    headers = {"Accept": "application/json"}
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=body, headers=headers)
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode())


def npm_diensten(npm_url: str, gebruiker: str | None) -> list[dict[str, Any]]:
    """Alle ingeschakelde proxy hosts uit Nginx Proxy Manager (via de NPM-api)."""
    base = npm_url.rstrip("/")
    gebruiker = gebruiker or os.environ.get("NPM_GEBRUIKER") or input("NPM e-mailadres: ").strip()
    wachtwoord = os.environ.get("NPM_WACHTWOORD") or getpass.getpass("NPM wachtwoord (wordt niet bewaard): ")
    try:
        tok = _http_json(f"{base}/api/tokens", {"identity": gebruiker, "secret": wachtwoord})
    except urllib.error.HTTPError as e:
        sys.exit(f"Inloggen bij NPM mislukt ({e.code}). Klopt het adres ({base}) en je wachtwoord?")
    except (urllib.error.URLError, OSError) as e:
        sys.exit(f"NPM niet bereikbaar op {base}: {e}. Gebruik het adres van de NPM-beheerpagina, bv. http://192.0.2.10:81")
    if isinstance(tok, dict) and tok.get("requires_2fa"):
        tok = npm_2fa(base, tok.get("challenge_token", ""))
    token = tok.get("token") if isinstance(tok, dict) else None
    if not token:
        sys.exit("NPM gaf geen token terug. Gebruik dan --lijst met een bestand vol URL's.")
    hosts = _http_json(f"{base}/api/nginx/proxy-hosts", token=token)
    diensten = []
    for h in hosts:
        if not h.get("enabled", True):
            continue
        domeinen = [d for d in h.get("domain_names", []) if "*" not in d]
        if not domeinen:
            continue
        schema = "https" if h.get("certificate_id") else "http"
        adv = h.get("advanced_config") or ""
        # Alleen wat we nodig hebben: de ruwe Advanced-config kan geheimen bevatten.
        links = sorted(set(THEMA_LINK_RE.findall(adv))) if "sub_filter" in adv else []
        diensten.append({
            "naam": domeinen[0],
            "url": f"{schema}://{domeinen[0]}/",
            "domeinen": domeinen,
            "authentik": "goauthentik" in adv,
            "thema_links": links,
        })
    diensten.sort(key=lambda d: d["naam"])
    return diensten


def npm_2fa(base: str, challenge: str) -> Any:
    """Tweestapsverificatie van NPM: de code uit je authenticator-app (of een herstelcode)."""
    for poging in range(3):
        code = (os.environ.get("NPM_CODE") if poging == 0 else None) or input("NPM-code uit je authenticator-app: ")
        code = code.strip().replace(" ", "")
        try:
            return _http_json(f"{base}/api/tokens/2fa", {"challenge_token": challenge, "code": code})
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 403) and poging < 2:
                print("Die code klopt niet (of is verlopen). Probeer de volgende.")
                continue
            sys.exit(f"Tweestapsverificatie bij NPM mislukt ({e.code}).")
    sys.exit("Tweestapsverificatie bij NPM mislukt.")


def lijst_diensten(pad: Path) -> list[dict[str, Any]]:
    diensten = []
    for regel in pad.read_text(encoding="utf-8").splitlines():
        regel = regel.split("#", 1)[0].strip()
        if not regel:
            continue
        if "://" not in regel:
            regel = "https://" + regel
        host = urlsplit(regel).netloc
        diensten.append({"naam": host, "url": regel, "domeinen": [host], "authentik": False, "thema_links": []})
    return diensten


def diensten_laden(args: argparse.Namespace) -> list[dict[str, Any]]:
    cache = args.map / "diensten.json"
    if args.npm:
        diensten = npm_diensten(args.npm, args.npm_gebruiker)
    elif args.lijst:
        diensten = lijst_diensten(args.lijst)
    elif cache.exists():
        diensten = json.loads(cache.read_text(encoding="utf-8"))
    else:
        sys.exit("Geef --npm http://IP-VAN-NPM:81 of --lijst diensten.txt (één URL per regel).")
    cache.write_text(json.dumps(diensten, indent=2, ensure_ascii=False), encoding="utf-8")
    alleen = [p.strip().lower() for p in (args.alleen or "").split(",") if p.strip()]
    overslaan = [p.strip().lower() for p in (args.overslaan or "").split(",") if p.strip()]
    gekozen = [
        d for d in diensten
        if (not alleen or any(p in d["naam"].lower() for p in alleen))
        and not any(p in d["naam"].lower() for p in overslaan)
    ]
    print(f"{len(gekozen)} diensten (van {len(diensten)} in diensten.json)")
    return gekozen


def thema_hosts(diensten: list[dict[str, Any]], extra: list[str]) -> list[str]:
    hosts = set(extra)
    for d in diensten:
        for link in d.get("thema_links", []):
            if "://" in link:
                hosts.add(urlsplit(link).netloc)
    return sorted(h for h in hosts if h)


# ---------------------------------------------------------------------------------------
# Browser
# ---------------------------------------------------------------------------------------


async def browser_starten(pw: Any, args: argparse.Namespace, headless: bool) -> BrowserContext:
    args.profiel.mkdir(parents=True, exist_ok=True)
    try:
        return await pw.chromium.launch_persistent_context(
            str(args.profiel),
            channel="chromium",
            headless=headless,
            viewport=DESKTOP,
            locale="en-US",
            color_scheme="dark" if args.kleurschema == "donker" else "light",
            ignore_https_errors=True,
            service_workers="block",
        )
    except PlaywrightError as e:
        if not headless and ("display" in str(e).lower() or "xserver" in str(e).lower()):
            sys.exit("Deze stap opent een browservenster: start hem op een computer met scherm.")
        if "Executable doesn't exist" in str(e):
            sys.exit("Chromium ontbreekt: python -m playwright install chromium")
        raise


def diensten_pagina(map_: Path, diensten: list[dict[str, Any]]) -> Path:
    rijen = "\n".join(
        f'<li><a href="{html.escape(d["url"])}" target="_blank">{html.escape(d["naam"])}</a>'
        + (' <span>Authentik</span>' if d.get("authentik") else "")
        + "</li>"
        for d in diensten
    )
    pad = map_ / "diensten.html"
    pad.write_text(
        "<!doctype html><meta charset=utf-8><title>Diensten</title>"
        "<style>body{font:15px system-ui;background:#1b1b1b;color:#ddd;margin:2rem}"
        "a{color:#9cf}li{margin:.3rem 0}span{font-size:12px;color:#999;border:1px solid #555;"
        "border-radius:4px;padding:0 4px}</style>"
        "<h1>Diensten</h1><p>Open een dienst, log in waar nodig (Authentik en de eigen login van de app), "
        "en sluit het tabblad. Log niet in op wachtwoordkluizen. Klaar? Sluit de browser of druk Enter in de terminal.</p>"
        f"<ol>{rijen}</ol>",
        encoding="utf-8",
    )
    return pad


async def wacht_op_enter_of_sluiten(ctx: BrowserContext, vraag: str) -> str | None:
    """Enter-tekst uit de terminal, of None als de browser gesloten werd."""
    loop = asyncio.get_running_loop()
    klaar: asyncio.Future[str | None] = loop.create_future()

    def lees() -> None:
        try:
            t = input(vraag)
        except EOFError:
            t = "q"
        loop.call_soon_threadsafe(lambda: klaar.done() or klaar.set_result(t))

    threading.Thread(target=lees, daemon=True).start()
    ctx.on("close", lambda *_: klaar.done() or klaar.set_result(None))
    return await klaar


async def wacht_rustig(page: Page) -> None:
    try:
        await page.wait_for_load_state("networkidle", timeout=10_000)
    except PlaywrightTimeout:
        pass
    try:
        await page.evaluate(DOM_RUSTIG_JS)
    except PlaywrightError:
        pass
    await page.wait_for_timeout(500)


async def screenshot(page: Page, pad: Path) -> None:
    try:
        hoogte = await page.evaluate(PAGINA_HOOGTE_JS)
    except PlaywrightError:
        hoogte = 0
    vp = page.viewport_size or DESKTOP
    if hoogte > MAX_HOOGTE:
        await page.screenshot(path=str(pad), type="jpeg", quality=JPEG_KWALITEIT, full_page=True,
                              clip={"x": 0, "y": 0, "width": vp["width"], "height": MAX_HOOGTE})
    else:
        await page.screenshot(path=str(pad), type="jpeg", quality=JPEG_KWALITEIT, full_page=True)


def slug(tekst: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", tekst.lower()).strip("-")
    return s[:60] or "start"


# ---------------------------------------------------------------------------------------
# Geheimen uit URL's halen en de zips nakijken (lekscan)
# ---------------------------------------------------------------------------------------

# Query-parameters die een sleutel of sessie dragen: Plex (X-Plex-Token), Jellyfin/Emby
# (api_key, X-Emby-Token), OAuth (access_token, code, state), ondertekende URL's (sig, X-Amz-*).
GEHEIME_PARAMS = (
    "token", "access_token", "refresh_token", "id_token", "auth_token", "authtoken",
    "api_key", "apikey", "api-key", "x-api-key", "key", "x-plex-token", "x-emby-token",
    "x-emby-authorization", "x-mediabrowser-token", "auth", "authorization", "sig",
    "signature", "x-amz-signature", "x-amz-credential", "x-amz-security-token", "session",
    "sessionid", "session_id", "sid", "jwt", "secret", "client_secret", "password", "passwd",
    "pwd", "code", "state", "ticket", "csrf", "csrf_token", "_csrf", "xsrf", "_token",
)
_PARAM_RE = re.compile(
    r"((?:[?&#;]|&amp;)(?:" + "|".join(re.escape(n) for n in GEHEIME_PARAMS) + r")=)([^&#\s\"'<>;)\\]+)",
    re.IGNORECASE,
)
# Gebruiker en wachtwoord in een URL (https://jonas:geheim@host/).
_USERINFO_RE = re.compile(r"(\b[a-z][a-z0-9+.-]*://)[^/\s\"'<>@:]+:[^/\s\"'<>@]+@", re.IGNORECASE)
WEG = "xxx"


def wis_tokens(tekst: str) -> str:
    """Vervangt de waarde van geheime query-parameters en wachtwoorden in URL's door xxx."""
    tekst = _PARAM_RE.sub(lambda m: m.group(1) + WEG, tekst)
    return _USERINFO_RE.sub(lambda m: m.group(1) + WEG + "@", tekst)


def schrijf_tekst(pad: Path, tekst: str) -> None:
    pad.write_text(wis_tokens(tekst), encoding="utf-8", errors="replace")


def schrijf_json(pad: Path, data: Any, indent: int | None = 1) -> None:
    schrijf_tekst(pad, json.dumps(data, indent=indent, ensure_ascii=False))


# Wat er na het wissen nooit in een zip hoort. De lekscan noemt alleen bestand en soort, nooit
# de waarde zelf.
LEK_PATRONEN = (
    ("token in URL", re.compile(
        r"(?:[?&#;]|&amp;)(?:" + "|".join(re.escape(n) for n in GEHEIME_PARAMS) + r")=(?!xxx(?![^&#\s\"'<>;)\\]))[^&#\s\"'<>;)\\]+",
        re.IGNORECASE)),
    ("wachtwoord in URL", re.compile(r"\b[a-z][a-z0-9+.-]*://(?!xxx@)[^/\s\"'<>@:]+:[^/\s\"'<>@]+@", re.IGNORECASE)),
    ("JWT", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")),
    ("private key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("Bearer-token", re.compile(r"\bBearer\s+[A-Za-z0-9._~+/-]{20,}")),
    ("GitHub-token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36}\b")),
    ("AWS-sleutel", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Slack-token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
)
TEKST_EXT = (".html", ".json", ".css", ".txt", ".js", ".svg")


def lekscan(zip_pad: Path) -> list[tuple[str, str]]:
    """(bestand, soort) voor elk geheim dat nog in de zip staat."""
    vondsten: list[tuple[str, str]] = []
    with zipfile.ZipFile(zip_pad) as z:
        for naam in z.namelist():
            if not naam.lower().endswith(TEKST_EXT):
                continue
            tekst = z.read(naam).decode("utf-8", errors="replace")
            for soort, patroon in LEK_PATRONEN:
                if patroon.search(tekst):
                    vondsten.append((naam, soort))
    return vondsten


def is_authentik_login(url: str) -> bool:
    """Doorgestuurd naar de login van Authentik (forward auth)?"""
    return "outpost.goauthentik.io" in url or "/if/flow/" in urlsplit(url).path


# ---------------------------------------------------------------------------------------
# Eén pagina vastleggen
# ---------------------------------------------------------------------------------------


async def pagina_vastleggen(
    page: Page, doel: Path, uit: Path, hosts: list[str], args: argparse.Namespace,
    csp_fouten: list[str], extra_info: dict[str, Any],
) -> dict[str, Any]:
    """Legt de huidige toestand van `page` vast in `doel` (zonder te herladen)."""
    doel.mkdir(parents=True, exist_ok=True)
    thema = await page.evaluate(THEMA_STATUS_JS, {"hosts": hosts})
    heeft_thema = bool(thema["links"] or thema["scripts"])
    if heeft_thema:
        await screenshot(page, doel / "met-thema.jpg")

    await page.evaluate(THEMA_SCHAKELAAR_JS, {"hosts": hosts, "aan": False})
    await page.wait_for_timeout(700)
    data = await page.evaluate(
        VERZAMEL_AANROEP,
        {"themaHosts": hosts, "anoniem": args.anoniem, "insluiten": not args.zonder_bestanden},
    )
    await screenshot(page, doel / "origineel.jpg")
    await page.evaluate(THEMA_SCHAKELAAR_JS, {"hosts": hosts, "aan": True})

    # CSS naar _css/<hash>.css; de snapshot linkt ernaar.
    css_map = uit / "_css"
    css_map.mkdir(parents=True, exist_ok=True)
    namen = []
    for tekst in data["sheets"]:
        h = hashlib.sha256(tekst.encode("utf-8", "replace")).hexdigest()[:16]
        bestand = css_map / f"{h}.css"
        if not bestand.exists():
            schrijf_tekst(bestand, tekst)
        namen.append(f"{h}.css")
    diepte = len(doel.relative_to(uit).parts)
    prefix = "../" * diepte + "_css/"
    snapshot = re.sub(r"@@CSS:(\d+)@@", lambda m: prefix + namen[int(m.group(1))], data["snapshot"])
    schrijf_tekst(doel / "snapshot.html", snapshot)
    schrijf_json(doel / "css.json", sorted(set(namen)), indent=None)
    schrijf_json(doel / "elementen.json", data["elementen"])
    schrijf_json(doel / "kleuren.json", data["kleuren"])

    vp = page.viewport_size or DESKTOP
    try:
        await page.set_viewport_size(MOBIEL)
        await page.wait_for_timeout(1000)
        await screenshot(page, doel / "mobiel.jpg")
    finally:
        await page.set_viewport_size(vp)

    info = {
        **data["info"],
        **extra_info,
        "thema": {**thema, "csp_fouten": csp_fouten[:10]},
        "stats": data["stats"],
        "vastgelegd": datetime.now().astimezone().isoformat(timespec="seconds"),
    }
    schrijf_json(doel / "info.json", info)
    return info


def csp_luisteraar(page: Page) -> list[str]:
    fouten: list[str] = []

    def op_console(msg: Any) -> None:
        t = msg.text
        if "Content Security Policy" in t or "Content-Security-Policy" in t:
            fouten.append(t[:400])

    page.on("console", op_console)
    return fouten


# Opnames waarbij de app niet (goed) antwoordde: een goede vorige opname blijft dan staan.
MISLUKT = frozenset({"fout", "geen-html", "authentik-login", "leeg"})
# Een opname die het bewaren waard is: een echte pagina (ook een inlogscherm).
BRUIKBAAR = frozenset({"ok", "inlogpagina"})
_HEAD_RE = re.compile(r"<head\b.*?</head\s*>", re.IGNORECASE | re.DOTALL)
_STYLE_RE = re.compile(r"<(style|script|noscript)\b.*?</\1\s*>", re.IGNORECASE | re.DOTALL)
_TAG_RE = re.compile(r"<[^>]*>")
_INHOUD_RE = re.compile(r"<(?:img|svg|canvas|input|button|select|textarea|video|iframe|object)\b", re.IGNORECASE)


def is_leeg(snapshot: str) -> bool:
    """Een pagina zonder zichtbare tekst en zonder beeld of invoerveld (SPA nog niet geladen)."""
    body = _STYLE_RE.sub("", _HEAD_RE.sub("", snapshot))
    if _INHOUD_RE.search(body):
        return False
    tekst = html.unescape(_TAG_RE.sub(" ", body))
    return not tekst.strip()


# Wat een tweede poging waard is: een time-out, een lege pagina (app nog aan het laden), een
# 5xx van de proxy. Niet: authentik-login (eerst inloggen) of geen-html.
POGINGEN = 3  # één keer plus twee keer opnieuw
WACHT_TUSSEN_POGINGEN = 5  # s; 5 s, dan 10 s


def opnieuw_proberen(status: str | None) -> bool:
    return status in ("fout", "leeg") or bool(status and re.fullmatch(r"http-5\d\d", status))


def is_mislukt(status: str | None) -> bool:
    return status in MISLUKT or bool(status and re.fullmatch(r"http-5\d\d", status))


def _status_van(map_: Path) -> str | None:
    try:
        info = json.loads((map_ / "info.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    status = info.get("status") if isinstance(info, dict) else None
    return status if isinstance(status, str) else None


def opname_vervangen(doel: Path, nieuw: Path) -> bool:
    """Zet de nieuwe opname op de plaats van de vorige, behalve als de nieuwe mislukt of leeg is
    en de vorige goed was: dan blijft de vorige staan. True = de vorige is behouden."""
    if doel.exists() and is_mislukt(_status_van(nieuw)) and _status_van(doel) in BRUIKBAAR:
        shutil.rmtree(nieuw, ignore_errors=True)
        return True
    if doel.exists():
        shutil.rmtree(doel)
    nieuw.rename(doel)
    return False


async def dienst_vastleggen(
    ctx: BrowserContext, dienst: dict[str, Any], uit: Path, hosts: list[str],
    args: argparse.Namespace, sem: asyncio.Semaphore,
) -> dict[str, Any]:
    naam = dienst["naam"]
    doel = uit / slug(naam) / "start"
    samenvatting: dict[str, Any] = {"naam": naam, "url": dienst["url"], "map": f"{slug(naam)}/start"}
    if (doel / "info.json").exists() and not args.opnieuw:
        oud = json.loads((doel / "info.json").read_text(encoding="utf-8"))
        # Een vorige keer mislukt (fout, leeg, http-5xx)? Dan nu opnieuw proberen.
        if not opnieuw_proberen(oud.get("status")):
            return {**samenvatting, "status": oud.get("status", "ok"), "titel": oud.get("titel", ""),
                    "frameworks": oud.get("frameworks", []), "thema": oud.get("thema", {}), "overgeslagen": True}
    # Eerst in een aparte map: een mislukte of lege nieuwe opname mag een goede vorige niet
    # overschrijven. Dezelfde diepte als `start`, zodat de links naar ../../_css/ kloppen.
    nieuw = uit / slug(naam) / ".start-nieuw"
    shutil.rmtree(nieuw, ignore_errors=True)
    pogingen = max(1, getattr(args, "pogingen", POGINGEN))
    async with sem:
        for poging in range(1, pogingen + 1):
            shutil.rmtree(nieuw, ignore_errors=True)
            r = await _dienst_openen(ctx, dienst, nieuw, uit, hosts, args, samenvatting)
            if poging == pogingen or not opnieuw_proberen(r["status"]):
                break
            wacht = WACHT_TUSSEN_POGINGEN * poging
            print(f"      {naam}: {r['status']}, poging {poging + 1}/{pogingen} over {wacht} s")
            await asyncio.sleep(wacht)
        if poging > 1:
            r["pogingen"] = poging
    if opname_vervangen(doel, nieuw):
        oud = json.loads((doel / "info.json").read_text(encoding="utf-8"))
        r = {**samenvatting, "status": oud.get("status", "ok"), "titel": oud.get("titel", ""),
             "frameworks": oud.get("frameworks", []), "thema": oud.get("thema", {}),
             "fout": f"nieuwe opname {r['status']}, vorige behouden. {r.get('fout', '')}".strip(),
             "behouden": True}
    return r


async def _dienst_openen(
    ctx: BrowserContext, dienst: dict[str, Any], doel: Path, uit: Path, hosts: list[str],
    args: argparse.Namespace, samenvatting: dict[str, Any],
) -> dict[str, Any]:
    naam = dienst["naam"]
    page = await ctx.new_page()
    csp = csp_luisteraar(page)
    t0 = time.monotonic()
    try:
        resp = await page.goto(dienst["url"], wait_until="load", timeout=45_000)
        await wacht_rustig(page)
        headers = resp.headers if resp else {}
        http_status = resp.status if resp else None
        ctype = headers.get("content-type", "")
        extra = {
            "dienst": naam,
            "start_url": dienst["url"],
            "http_status": http_status,
            "headers": {k: headers[k] for k in ("content-security-policy", "x-frame-options", "server", "x-powered-by", "content-type") if k in headers},
            "npm": {"authentik": dienst.get("authentik", False), "thema_links": dienst.get("thema_links", [])},
        }
        if ctype and "html" not in ctype:
            status = "geen-html"
            doel.mkdir(parents=True, exist_ok=True)
            schrijf_json(doel / "info.json", {**extra, "status": status})
            return {**samenvatting, "status": status, "titel": ctype}
        if is_authentik_login(page.url):
            status = "authentik-login"
            doel.mkdir(parents=True, exist_ok=True)
            await screenshot(page, doel / "origineel.jpg")
            schrijf_json(doel / "info.json", {**extra, "status": status, "url": page.url})
            return {**samenvatting, "status": status, "titel": await page.title()}
        info = await pagina_vastleggen(page, doel, uit, hosts, args, csp, extra)
        if info.get("inlogpagina"):
            status = "inlogpagina"
        elif http_status and http_status >= 400:
            status = "http-" + str(http_status)
        elif is_leeg((doel / "snapshot.html").read_text(encoding="utf-8", errors="replace")):
            status = "leeg"
        else:
            status = "ok"
        info["status"] = status
        info["duur_s"] = round(time.monotonic() - t0, 1)
        schrijf_json(doel / "info.json", info)
        return {**samenvatting, "status": status, "titel": info.get("titel", ""),
                "frameworks": info.get("frameworks", []), "thema": info.get("thema", {})}
    except Exception as e:  # noqa: BLE001 - één kapotte dienst mag de rest niet stoppen
        doel.mkdir(parents=True, exist_ok=True)
        fout = f"{type(e).__name__}: {str(e).splitlines()[0][:300] if str(e) else ''}"
        schrijf_json(doel / "info.json", {"dienst": naam, "status": "fout", "fout": fout})
        return {**samenvatting, "status": "fout", "fout": fout}
    finally:
        await page.close()


# ---------------------------------------------------------------------------------------
# Overzicht en zips
# ---------------------------------------------------------------------------------------


def overzicht_schrijven(uit: Path, resultaten: list[dict[str, Any]]) -> None:
    oud: dict[str, Any] = {}
    pad = uit / "overzicht.json"
    if pad.exists():
        for r in json.loads(pad.read_text(encoding="utf-8")):
            oud[r["naam"]] = r
    for r in resultaten:
        oud[r["naam"]] = r
    alles = sorted(oud.values(), key=lambda r: r["naam"])
    schrijf_json(pad, alles)

    def rij(r: dict[str, Any]) -> str:
        m = r.get("map", "")
        thema = r.get("thema") or {}
        geladen = [link for link in thema.get("links", []) if link.get("geladen")]
        thema_txt = ("ja" if geladen else ("geblokkeerd" if thema.get("links") else "-"))
        if thema.get("csp_fouten"):
            thema_txt += " (CSP)"
        img = f'<a href="{m}/origineel.jpg"><img src="{m}/origineel.jpg" loading="lazy"></a>' if (uit / m / "origineel.jpg").exists() else ""
        img2 = f'<a href="{m}/met-thema.jpg"><img src="{m}/met-thema.jpg" loading="lazy"></a>' if (uit / m / "met-thema.jpg").exists() else ""
        snap = f'<a href="{m}/snapshot.html">snapshot</a>' if (uit / m / "snapshot.html").exists() else ""
        return (f"<tr><td><a href=\"{html.escape(r['url'])}\">{html.escape(r['naam'])}</a><br><small>{html.escape(r.get('titel') or '')}</small></td>"
                f"<td class=s-{html.escape(r['status'])}>{html.escape(r['status'])}<br><small>{html.escape(r.get('fout', ''))}</small></td>"
                f"<td>{html.escape(', '.join(r.get('frameworks') or []))}</td><td>{thema_txt}</td><td>{img}</td><td>{img2}</td><td>{snap}</td></tr>")

    schrijf_tekst(
        uit / "overzicht.html",
        "<!doctype html><meta charset=utf-8><title>Vastgelegde diensten</title><style>"
        "body{font:14px system-ui;background:#1b1b1b;color:#ddd;margin:1.5rem}a{color:#9cf}"
        "table{border-collapse:collapse}td,th{border-bottom:1px solid #333;padding:.4rem;vertical-align:top;text-align:left}"
        "img{width:220px;border:1px solid #444}.s-ok{color:#8d8}.s-fout,.s-authentik-login{color:#f88}.s-inlogpagina{color:#fc6}.s-leeg{color:#f88}"
        "small{color:#999}</style><h1>Vastgelegde diensten</h1>"
        f"<p>{len(alles)} diensten. Status <b>authentik-login</b> of <b>inlogpagina</b>: log in met "
        "<code>python vastleggen.py login</code> en draai <code>alles --opnieuw --alleen naam</code>.</p>"
        "<table><tr><th>Dienst</th><th>Status</th><th>Frameworks</th><th>Thema</th><th>Origineel</th><th>Met thema</th><th></th></tr>"
        + "\n".join(rij(r) for r in alles) + "</table>",
    )


def inpakken(uit: Path, deelgrootte_mb: int) -> list[Path]:
    """Zip-delen van max. deelgrootte_mb. Elke pagina (info.json, snapshot, screenshots) zit met
    haar CSS in één deel; wordt een deel te groot, dan begint er automatisch een nieuw."""
    limiet = int(deelgrootte_mb * 1024 * 1024 * 0.98)  # marge voor zip-koppen
    for oud in uit.parent.glob(f"{uit.name}-deel*.zip"):
        oud.unlink()

    def zichtbaar(f: Path) -> bool:
        # `.start-nieuw` = een opname die nog liep of afgebroken werd: niet meesturen.
        return not any(deel.startswith(".") for deel in f.relative_to(uit).parts)

    # Eenheden: elke paginamap (met info.json), en losse bestanden van een dienst apart.
    paginas = sorted(
        {f.parent for f in uit.rglob("info.json") if zichtbaar(f) and f.parent.parent != uit}
    )
    delen: list[Path] = []
    te_groot: list[str] = []
    zf: zipfile.ZipFile | None = None
    css_in_deel: set[str] = set()
    paginas_in_deel = 0

    def voeg_toe(z: zipfile.ZipFile, bron: Path, naam: str) -> None:
        # Tekst gaat nog eens door wis_tokens: ook mappen van een oudere versie van dit script.
        if bron.suffix.lower() in TEKST_EXT:
            z.writestr(naam, wis_tokens(bron.read_text(encoding="utf-8", errors="replace")))
        else:
            z.write(bron, naam)

    def nieuw_deel() -> zipfile.ZipFile:
        nonlocal css_in_deel, paginas_in_deel
        if zf is not None:
            zf.close()
        pad = uit.parent / f"{uit.name}-deel{len(delen) + 1}.zip"
        delen.append(pad)
        css_in_deel = set()
        paginas_in_deel = 0
        z = zipfile.ZipFile(pad, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6)
        for naam in ("overzicht.html", "overzicht.json"):
            if (uit / naam).exists():
                voeg_toe(z, uit / naam, f"{uit.name}/{naam}")
        return z

    def css_van(pagina: Path) -> list[Path]:
        try:
            namen = json.loads((pagina / "css.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []
        return [uit / "_css" / n for n in namen if isinstance(n, str) and (uit / "_css" / n).is_file()]

    for pagina in paginas:
        bestanden = sorted(f for f in pagina.iterdir() if f.is_file())
        css = css_van(pagina)
        if zf is None:
            zf = nieuw_deel()
        # Bovengrens: ongecomprimeerd (JPEG's krimpen niet, tekst wel).
        nodig = sum(f.stat().st_size for f in bestanden) + sum(
            c.stat().st_size for c in css if c.name not in css_in_deel)
        if paginas_in_deel and zf.fp is not None and zf.fp.tell() + nodig > limiet:
            zf = nieuw_deel()
        for f in bestanden:
            voeg_toe(zf, f, f"{uit.name}/{f.relative_to(uit).as_posix()}")
        for c in css:
            if c.name not in css_in_deel:
                voeg_toe(zf, c, f"{uit.name}/_css/{c.name}")
                css_in_deel.add(c.name)
        paginas_in_deel += 1
        if zf.fp is not None and zf.fp.tell() > limiet:
            te_groot.append(pagina.relative_to(uit).as_posix())
            # Deze pagina staat alleen in haar deel; de volgende krijgt een nieuw.
            zf = nieuw_deel()
    if zf is not None:
        zf.close()
    # Een deel met alleen het overzicht (na een te grote pagina) is overbodig.
    if len(delen) > 1 and paginas_in_deel == 0:
        delen.pop().unlink()
    for pagina in te_groot:
        print(f"Let op: {pagina} alleen is al groter dan {deelgrootte_mb} MB; dat deel blijft groter.")
    return delen


# ---------------------------------------------------------------------------------------
# Commando's
# ---------------------------------------------------------------------------------------


async def cmd_login(args: argparse.Namespace) -> None:
    diensten = diensten_laden(args)
    pagina = diensten_pagina(args.map, diensten)
    async with async_playwright() as pw:
        ctx = await browser_starten(pw, args, headless=False)
        page = ctx.pages[0] if ctx.pages else await ctx.new_page()
        await page.goto(pagina.resolve().as_uri())
        print("\nEr staat een browservenster open met al je diensten.")
        print("Log in op Authentik en op de apps met een eigen login. Niet op wachtwoordkluizen.")
        print(f"Je logins blijven in {args.profiel} (deel die map met niemand).")
        await wacht_op_enter_of_sluiten(ctx, "Klaar? Druk Enter (of sluit de browser). ")
        try:
            await ctx.close()
        except PlaywrightError:
            pass
    print("Opgeslagen. Volgende stap: python vastleggen.py alles")


async def cmd_alles(args: argparse.Namespace) -> None:
    diensten = diensten_laden(args)
    hosts = thema_hosts(diensten, args.thema_host or [])
    if hosts:
        print("Thema-host(s): " + ", ".join(hosts))
    args.uit.mkdir(parents=True, exist_ok=True)
    resultaten: list[dict[str, Any]] = []
    sem = asyncio.Semaphore(max(1, args.parallel))
    async with async_playwright() as pw:
        ctx = await browser_starten(pw, args, headless=not args.zichtbaar)
        try:
            taken = [asyncio.ensure_future(dienst_vastleggen(ctx, d, args.uit, hosts, args, sem)) for d in diensten]
            for i, taak in enumerate(asyncio.as_completed(taken), 1):
                r = await taak
                resultaten.append(r)
                extra = r.get("fout", "") or r.get("titel", "")
                print(f"[{i:>3}/{len(diensten)}] {r['status']:<16} {r['naam']}  {extra[:70]}")
                if i % 10 == 0:
                    overzicht_schrijven(args.uit, resultaten)
        finally:
            overzicht_schrijven(args.uit, resultaten)
            await ctx.close()
    tel: dict[str, int] = {}
    for r in resultaten:
        tel[r["status"]] = tel.get(r["status"], 0) + 1
    print("\nKlaar: " + ", ".join(f"{v}x {k}" for k, v in sorted(tel.items())))
    behouden = [r["naam"] for r in resultaten if r.get("behouden")]
    if behouden:
        print(f"{len(behouden)} dienst(en) mislukt of leeg; de vorige goede opname bleef staan: " + ", ".join(behouden[:10]))
    if tel.get("authentik-login") or tel.get("inlogpagina"):
        print("Diensten met 'authentik-login' of 'inlogpagina' zagen alleen een loginscherm.")
        print("  Log in met: python vastleggen.py login")
        print("  en herhaal die: python vastleggen.py alles --opnieuw --alleen naam1,naam2")
    afronden(args)


async def cmd_handmatig(args: argparse.Namespace) -> None:
    diensten = diensten_laden(args) if (args.npm or args.lijst or (args.map / "diensten.json").exists()) else []
    hosts = thema_hosts(diensten, args.thema_host or [])
    args.uit.mkdir(parents=True, exist_ok=True)
    resultaten: list[dict[str, Any]] = []
    async with async_playwright() as pw:
        ctx = await browser_starten(pw, args, headless=False)
        csp: dict[Page, list[str]] = {}

        def nieuwe_pagina(p: Page) -> None:
            csp[p] = csp_luisteraar(p)

        ctx.on("page", nieuwe_pagina)
        for p in ctx.pages:
            nieuwe_pagina(p)
        start = ctx.pages[0] if ctx.pages else await ctx.new_page()
        if diensten:
            await start.goto(diensten_pagina(args.map, diensten).resolve().as_uri())
        print("\nOpen een pagina, zet hem in de toestand die je wil (menu open, dialoog open, ...)")
        print("en druk Enter in deze terminal om het actieve tabblad vast te leggen. q + Enter = stoppen.")
        while True:
            antwoord = await wacht_op_enter_of_sluiten(ctx, "Enter = vastleggen, q = stoppen: ")
            if antwoord is None or antwoord.strip().lower() == "q":
                break
            page = await actief_tabblad(ctx)
            if page is None or page.url.startswith(("about:", "file:", "chrome:")):
                print("  Geen dienst in het actieve tabblad.")
                continue
            deel = urlsplit(page.url)
            naam = deel.netloc
            pad = slug((deel.path + " " + deel.fragment).strip(" /")) or "start"
            doel = args.uit / slug(naam) / pad
            n = 2
            while (doel / "info.json").exists():
                doel = args.uit / slug(naam) / f"{pad}-{n}"
                n += 1
            try:
                info = await pagina_vastleggen(page, doel, args.uit, hosts, args, csp.get(page, []),
                                               {"dienst": naam, "handmatig": True})
                info["status"] = "inlogpagina" if info.get("inlogpagina") else "ok"
                schrijf_json(doel / "info.json", info)
                print(f"  Vastgelegd: {doel.relative_to(args.uit)}  ({info.get('titel', '')[:60]})")
                resultaten.append({"naam": f"{naam} {doel.name}", "url": page.url, "map": doel.relative_to(args.uit).as_posix(),
                                   "status": info["status"], "titel": info.get("titel", ""),
                                   "frameworks": info.get("frameworks", []), "thema": info.get("thema", {})})
            except Exception as e:  # noqa: BLE001
                print(f"  Mislukt: {type(e).__name__}: {str(e).splitlines()[0][:200] if str(e) else ''}")
        overzicht_schrijven(args.uit, resultaten)
        try:
            await ctx.close()
        except PlaywrightError:
            pass
    afronden(args)


async def actief_tabblad(ctx: BrowserContext) -> Page | None:
    zichtbaar = None
    for p in reversed(ctx.pages):
        try:
            s = await p.evaluate(ACTIEF_JS)
        except PlaywrightError:
            continue
        if s["focus"]:
            return p
        if s["zichtbaar"] and zichtbaar is None:
            zichtbaar = p
    return zichtbaar


def afronden(args: argparse.Namespace) -> None:
    if args.geen_zip:
        return
    delen = inpakken(args.uit, args.deelgrootte)
    print(f"\nResultaat: {args.uit.resolve()}  (open overzicht.html)")
    for d in delen:
        print(f"  {d.name}  {d.stat().st_size / 1024 / 1024:.1f} MB")
    vondsten = [(d, naam, soort) for d in delen for naam, soort in lekscan(d)]
    if vondsten:
        print(f"\nLekscan: {len(vondsten)} mogelijk geheim(en) in de zips:")
        for d, naam, soort in vondsten[:50]:
            print(f"  {d.name}: {naam}  ({soort})")
        if not args.lekscan_negeren:
            for d in delen:
                d.unlink()
            print("De zip-delen zijn verwijderd. Kijk die bestanden na (of sla de dienst over met")
            print("--overslaan) en maak ze opnieuw met: python vastleggen.py inpakken")
            print("Zeker dat het geen geheim is? python vastleggen.py inpakken --lekscan-negeren")
            sys.exit(2)
        print("--lekscan-negeren: de zip-delen blijven staan.")
    elif delen:
        print("Lekscan: geen tokens of sleutels gevonden.")
    if delen:
        print("Upload de zip-delen in de cssthema-thread.")


def main() -> None:
    p = argparse.ArgumentParser(
        description="Legt de webinterface van al je diensten vast voor een thema per dienst.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="Voorbeeld:\n  python vastleggen.py login --npm http://192.0.2.10:81\n  python vastleggen.py alles\n  python vastleggen.py handmatig",
    )
    p.add_argument("commando", choices=["login", "alles", "handmatig", "inpakken"])
    p.add_argument("--npm", help="adres van de NPM-beheerpagina, bv. http://192.0.2.10:81")
    p.add_argument("--npm-gebruiker", help="e-mailadres voor NPM (anders gevraagd)")
    p.add_argument("--lijst", type=Path, help="tekstbestand met één URL per regel (in plaats van --npm)")
    p.add_argument("--alleen", help="alleen diensten waarvan de naam dit bevat (komma-gescheiden)")
    p.add_argument("--overslaan", help="diensten overslaan waarvan de naam dit bevat (komma-gescheiden)")
    p.add_argument("--opnieuw", action="store_true", help="ook diensten die al vastgelegd zijn opnieuw doen")
    p.add_argument("--pogingen", type=int, default=POGINGEN, help=f"pogingen per dienst bij fout, lege pagina of 5xx (standaard {POGINGEN})")
    p.add_argument("--parallel", type=int, default=3, help="aantal diensten tegelijk (standaard 3)")
    p.add_argument("--thema-host", action="append", help="host van je thema-bestanden, bv. css.example.com (wordt anders uit NPM gehaald)")
    p.add_argument("--anoniem", action="store_true", help="alle tekst vervangen door xxx (structuur en stijl blijven)")
    p.add_argument("--zonder-bestanden", action="store_true", help="afbeeldingen en fonts niet in de snapshot zetten (kleinere zips; de preview toont ze dan niet)")
    p.add_argument("--kleurschema", choices=["licht", "donker"], default="licht", help="prefers-color-scheme van de browser")
    p.add_argument("--zichtbaar", action="store_true", help="'alles' met browservenster (om te kijken wat er gebeurt)")
    p.add_argument("--map", type=Path, default=Path("."), help="werkmap (diensten.json, profiel, resultaat)")
    p.add_argument("--profiel", type=Path, help="browserprofiel met je logins (standaard <map>/cssthema-profiel)")
    p.add_argument("--uit", type=Path, help="resultaatmap (standaard <map>/vastgelegd)")
    p.add_argument("--deelgrootte", type=int, default=DEELGROOTTE_MB, help="max. grootte per zip-deel in MB")
    p.add_argument("--geen-zip", action="store_true", help="geen zip-delen maken")
    p.add_argument("--lekscan-negeren", action="store_true", help="zip-delen houden, ook als de lekscan iets vindt")
    args = p.parse_args()
    for stroom in (sys.stdout, sys.stderr):
        try:
            stroom.reconfigure(errors="replace")  # type: ignore[union-attr]
        except (AttributeError, ValueError):
            pass
    args.map.mkdir(parents=True, exist_ok=True)
    args.profiel = args.profiel or args.map / "cssthema-profiel"
    args.uit = args.uit or args.map / "vastgelegd"

    if args.commando == "inpakken":
        afronden(args)
        return
    commando = {"login": cmd_login, "alles": cmd_alles, "handmatig": cmd_handmatig}[args.commando]
    try:
        asyncio.run(commando(args))
    except KeyboardInterrupt:
        print("\nGestopt. Wat al klaar was staat in de resultaatmap; 'alles' gaat de volgende keer verder.")


if __name__ == "__main__":
    main()
