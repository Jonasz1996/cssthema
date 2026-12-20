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
