/*
 * eff-kompas.js - effect van cssthema
 *
 * Kompas: een veld van naaldjes die allemaal naar de muis wijzen, zoals ijzervijlsel rond een
 * magneet; dichtbij zijn ze langer en helderder. Zonder muis wiegen ze als een graanveld. Een
 * klik stuurt een schokgolf door het veld waarop de naaldjes tollen. Past bij cobalt, storm en
 * flexoki.
 *
 * Laden: op de pagina Hosts als script bij een host, los van de thema's (CSS) en naast
 * algemeen.js (het netwerk blijft). Meer dan één effect per host kan.
 * Uit: :root { --eff-kompas: 0; } (dit effect) of :root { --eff: none; } (alle effecten).
 * Kleur: het accent van de kleurvariant (alg-var-*, eigen-var-*), anders de eigen kleur van
 * het effect; zelf kiezen met --eff-kleur en --eff-kleur-2 (r, g, b). Verder --eff-dichtheid
 * en --eff-snelheid (0.1 tot 3, ook per effect: --eff-kompas-dichtheid) en --eff-zicht
 * (doorzichtigheid van de laag, 0 tot 1; ook --eff-kompas-zicht).
 * Bij prefers-reduced-motion één stilstaand beeld (of niets). Draait niet in iframes, en
 * staat stil als het tabblad verborgen is of de app het hele venster bedekt.
 *
 * Gemaakt met scripts/themes/effecten.py uit scripts/themes/effecten/kern.js en kompas.js;
 * pas die aan, niet dit bestand.
 */
(function () {
  "use strict";

  var BESTAND = "eff-kompas";
  var DEFS = {};

  DEFS["kompas"] = function () {
    var X = [];
    var Y = [];
    var HOEK = null;
    var DRAAI = null;
    var LANG = null;
    var BAND = null;
    var golven = [];

    // waar een naald naar wijst als er geen muis is: omhoog, wiegend
    function rust(x, y, t) {
      return Math.sin(x * 0.004 + t * 0.008) * 0.8 + Math.cos(y * 0.005 - t * 0.006) * 0.8 - Math.PI / 2;
    }

    return {
      laag: "achter",
      zicht: 0.85,
      kleur: [170, 190, 220],
      kleur2: function (k, natuurlijk) {
        return natuurlijk ? [255, 110, 110] : mix(k, WIT, 0.6);
      },
      maat: function (e) {
        // meer dichtheid: een fijner raster
        var g = klem(34 / Math.sqrt(e.dichtheid), 18, 90);
        var kol = Math.floor(e.W / g) + 1;
        var rij = Math.floor(e.H / g) + 1;
        var ox = (e.W - (kol - 1) * g) / 2;
        var oy = (e.H - (rij - 1) * g) / 2;
        X = [];
        Y = [];
        for (var j = 0; j < rij; j++) {
          for (var i = 0; i < kol; i++) {
            X.push(ox + i * g);
            Y.push(oy + j * g);
          }
        }
        HOEK = new Float32Array(X.length);
        DRAAI = new Float32Array(X.length);
        LANG = new Float32Array(X.length);
        BAND = new Uint8Array(X.length);
        for (var n = 0; n < X.length; n++) {
          HOEK[n] = rust(X[n], Y[n], e.t);
          LANG[n] = 9;
        }
      },
      stap: function (e, dt) {
        var m = e.muis;
        var i;
        var w = 0;
        for (i = 0; i < golven.length; i++) {
          golven[i].r += 9 * dt;
          if (golven[i].r < golven[i].max) golven[w++] = golven[i];
        }
        golven.length = w;
        var demp = Math.pow(0.86, dt);
        var groei = 1 - Math.pow(0.85, dt);
        for (i = 0; i < X.length; i++) {
          var naar;
          var stijf = 0.05;
          var band = 0;
          var lang = 9;
          if (m.binnen) {
            var dx = m.x - X[i];
            var dy = m.y - Y[i];
            var d = Math.sqrt(dx * dx + dy * dy);
            naar = Math.atan2(dy, dx);
            // verder weg reageren ze trager: het richten loopt als een golf door het veld
            stijf = 0.09 / (1 + d / 260);
            if (d < 220) {
              var k = 1 - d / 220;
              lang = 9 + k * 7;
              band = k > 0.55 ? 2 : 1;
            }
          } else naar = rust(X[i], Y[i], e.t);
          for (var g = 0; g < golven.length; g++) {
            var gx = X[i] - golven[g].x;
            var gy = Y[i] - golven[g].y;
            var rand = Math.sqrt(gx * gx + gy * gy) - golven[g].r;
            if (rand > -30 && rand < 30) {
              // de schokgolf komt voorbij: een duw, om en om linksom en rechtsom
              DRAAI[i] += (i % 2 ? 0.09 : -0.09) * dt;
              band = 2;
            }
          }
          // een veertje naar de richting toe, langs de kortste kant
          var verschil = naar - HOEK[i];
          verschil -= Math.round(verschil / TAU) * TAU;
          DRAAI[i] = (DRAAI[i] + verschil * stijf * dt) * demp;
          HOEK[i] += DRAAI[i] * dt;
          LANG[i] += (lang - LANG[i]) * groei;
          BAND[i] = band;
        }
      },
      teken: function (e, ctx) {
        var i;
        var c;
        var s;
        ctx.clearRect(0, 0, e.W, e.H);
        var k = e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur;
        var k2 = e.licht ? mix(e.kleur2, ZWART, 0.3) : e.kleur2;
        var alfa = e.licht ? [0.32, 0.5, 0.8] : [0.28, 0.48, 0.85];
        ctx.lineCap = "round";
        // per band (ver, midden, dichtbij) één pad voor de naalden en één voor hun punten
        for (var b = 0; b < 3; b++) {
          ctx.strokeStyle = rgba(k, alfa[b]);
          ctx.lineWidth = 1 + b * 0.3;
          ctx.beginPath();
          for (i = 0; i < X.length; i++) {
            if (BAND[i] !== b) continue;
            c = Math.cos(HOEK[i]) * LANG[i];
            s = Math.sin(HOEK[i]) * LANG[i];
            ctx.moveTo(X[i] - c * 0.45, Y[i] - s * 0.45);
            ctx.lineTo(X[i] + c * 0.55, Y[i] + s * 0.55);
          }
          ctx.stroke();
          ctx.fillStyle = rgba(k2, alfa[b] + 0.12);
          ctx.beginPath();
          for (i = 0; i < X.length; i++) {
            if (BAND[i] !== b) continue;
            c = Math.cos(HOEK[i]) * LANG[i] * 0.55;
            s = Math.sin(HOEK[i]) * LANG[i] * 0.55;
            ctx.rect(X[i] + c - 1, Y[i] + s - 1, 2, 2);
          }
          ctx.fill();
        }
      },
      klik: function (e, x, y) {
        if (golven.length < 4) golven.push({ x: x, y: y, r: 0, max: Math.sqrt(e.W * e.W + e.H * e.H) * 0.7 });
      },
    };
  };

  var root = document.documentElement;
  if (!root || !window.requestAnimationFrame) return;
  try {
    if (window.self !== window.top) return;
  } catch (x) {
    return;
  }
  // Hetzelfde script twee keer geïnjecteerd (NPM): maar één keer draaien.
  var VLAG = "__cssthema_" + BESTAND.replace(/-/g, "_");
  if (window[VLAG]) return;
  window[VLAG] = true;

  var FRAME_MS = 1000 / 60;
  var KIJK_MS = 2000;
  var PUNTEN = [
    [0.5, 0.5],
    [0.15, 0.15],
    [0.85, 0.15],
    [0.15, 0.85],
    [0.85, 0.85],
  ];
  var MEDIA = /^(IMG|VIDEO|IFRAME|OBJECT|EMBED)$/;
  var WIT = [255, 255, 255];
  var ZWART = [0, 0, 0];
  var TAU = Math.PI * 2;
  var motion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  var still = motion ? motion.matches : false;
  var muis = { x: -9999, y: -9999, vx: 0, vy: 0, tijd: 0, binnen: false };
  var lopend = [];

  function rnd(a, b) {
    return a + Math.random() * (b - a);
  }

  function klem(x, a, b) {
    return x < a ? a : x > b ? b : x;
  }

  function mix(a, b, f) {
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }

  function rgba(c, a) {
    return (
      "rgba(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + "," +
      klem(a, 0, 1).toFixed(3) + ")"
    );
  }

  function css(naam) {
    return getComputedStyle(root).getPropertyValue(naam).trim();
  }

  function zonderQuotes(v) {
    return v.replace(/^["']|["']$/g, "").trim();
  }

  function isUit(v) {
    v = zonderQuotes(v).toLowerCase();
    return v === "0" || v === "uit" || v === "none" || v === "geen";
  }

  function getal(naam, standaard, min, max) {
    var v = parseFloat(css(naam));
    return isNaN(v) ? standaard : klem(v, min, max);
  }

  // "r, g, b", "#rgb", "#rrggbb" of "rgb(a)(...)" naar [r, g, b]; doorzichtig of onbekend: null
  function kleurUit(v) {
    v = zonderQuotes(v || "");
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
    if (m) {
      var h = m[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    m = /^(?:rgba?\()?\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+)(%?))?\s*\)?$/.exec(v);
    if (!m) return null;
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
    return [Math.min(255, +m[1]), Math.min(255, +m[2]), Math.min(255, +m[3])];
  }

  function grijs(c) {
    return Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 28;
  }

  // Kleuren: --eff-kleur, anders het accent van de variant of het thema (als dat een kleur is,
  // geen grijs), anders de natuurlijke kleur van het effect. Licht: de achtergrond van het thema.
  function leesKleuren(def) {
    var eigen = kleurUit(css("--eff-kleur"));
    var thema =
      kleurUit(css("--alg-netwerk-kleur")) || kleurUit(css("--eigen-accent")) || kleurUit(css("--alg-accent"));
    var natuurlijk = !eigen && !(thema && !grijs(thema));
    var k = eigen || (natuurlijk ? def.kleur || [220, 220, 220] : thema);
    var k2 = kleurUit(css("--eff-kleur-2")) || (def.kleur2 ? def.kleur2(k, natuurlijk) : mix(k, WIT, 0.5));
    var bg =
      kleurUit(css("--eff-achtergrond")) ||
      kleurUit(css("--eigen-achtergrond-kleur")) ||
      kleurUit(css("--alg-achtergrond-kleur")) ||
      (document.body ? kleurUit(getComputedStyle(document.body).backgroundColor) : null) ||
      kleurUit(getComputedStyle(root).backgroundColor);
    var licht = bg ? (0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]) / 255 > 0.55 : false;
    return { kleur: k, kleur2: k2, licht: licht };
  }

  // Een vaste canvas van de app zelf over (bijna) het hele venster (de Homepage, allow,
  // aiverslag): dan geen effect erachter. Het netwerk en de effecten zelf tellen niet.
  function appCanvas() {
    var lijst = document.getElementsByTagName("canvas");
    for (var i = 0; i < lijst.length; i++) {
      var c = lijst[i];
      if (c.id === "alg-netwerk" || c.hasAttribute("data-cssthema-laag")) continue;
      var stijl = getComputedStyle(c);
      if (stijl.position !== "fixed" || stijl.visibility === "hidden" || stijl.display === "none") continue;
      var r = c.getBoundingClientRect();
      var w = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0);
      var h = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
      if (w >= window.innerWidth * 0.9 && h >= window.innerHeight * 0.9) return true;
    }
    return false;
  }

  function dicht(el) {
    if (MEDIA.test(el.tagName)) return true;
    var m = /^rgba?\(([^)]*)\)$/.exec(getComputedStyle(el).backgroundColor);
    if (!m) return false;
    var d = m[1].split(/[\s,/]+/);
    return d.length < 4 || parseFloat(d[3]) >= 1;
  }

  // Ligt er op elk punt iets ondoorzichtigs boven de achtergrond (body en html niet meegeteld)?
  function bedekt() {
    if (!document.elementsFromPoint) return false;
    for (var i = 0; i < PUNTEN.length; i++) {
      var stapel = document.elementsFromPoint(PUNTEN[i][0] * window.innerWidth, PUNTEN[i][1] * window.innerHeight);
      var raak = false;
      for (var j = 0; j < stapel.length && !raak; j++) {
        if (stapel[j] === root || stapel[j] === document.body) break;
        raak = dicht(stapel[j]);
      }
      if (!raak) return false;
    }
    return true;
  }

  // Een knop, link of veld: grote klik-effecten (bliksem) slaan die over.
  function bedienbaar(el) {
    return !!(
      el &&
      el.closest &&
      el.closest("a, button, input, select, textarea, label, summary, [role='button'], [contenteditable='true']")
    );
  }

  // Uit met :root { --eff: none; } (alle effecten) of { --eff-<naam>: 0; } (alleen dit).
  function gewenst(naam) {
    return !isUit(css("--eff")) && !isUit(css("--eff-" + naam));
  }

  function muisNaar(e) {
    var m = e.muis;
    var stil = muis.tijd ? (performance.now() - muis.tijd) / FRAME_MS : 1e9;
    var f = Math.pow(0.85, Math.max(0, stil));
    m.x = muis.x;
    m.y = muis.y;
    m.binnen = muis.binnen;
    m.vx = muis.vx * f;
    m.vy = muis.vy * f;
    m.snel = Math.sqrt(m.vx * m.vx + m.vy * m.vy);
    m.stil = stil;
  }

  function maak(naam) {
    var def = DEFS[naam]();
    var e = {
      naam: naam,
      W: 0,
      H: 0,
      dpr: 1,
      t: 0,
      dt: 1,
      still: still,
      licht: false,
      kleur: def.kleur || [220, 220, 220],
      kleur2: def.kleur || [220, 220, 220],
      dichtheid: 1,
      snelheid: 1,
      muis: { x: -9999, y: -9999, vx: 0, vy: 0, snel: 0, stil: 1e9, binnen: false },
      canvas: null,
      ctx: null,
      css: css,
      aantal: function (per, max) {
        var n = Math.round(((e.W * e.H) / per) * e.dichtheid);
        return Math.max(1, Math.min(Math.round(max * e.dichtheid), n));
      },
    };
    if (def.laag !== "geen") {
      var canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      canvas.setAttribute("data-cssthema-effect", naam);
      canvas.setAttribute("data-cssthema-laag", def.laag);
      canvas.style.cssText =
        "position:fixed;left:0;top:0;pointer-events:none;display:block;z-index:" +
        (def.laag === "voor" ? "2147483000" : "-1") +
        ";opacity:var(--eff-" + naam + "-zicht,var(--eff-zicht," + (def.zicht || 1) + "))";
      root.appendChild(canvas);
      var ctx = canvas.getContext("2d");
      if (!ctx) {
        root.removeChild(canvas);
        return null;
      }
      e.canvas = canvas;
      e.ctx = ctx;
    }
    var inst = {
      naam: naam,
      def: def,
      e: e,
      frame: 0,
      vorige: 0,
      verborgen: false,
      slaapt: false,
      actief: true,
      sleutel: "",
    };
    // boven ~110 Hz om het andere beeld, zoals algemeen.js; een traag effect (fps: 30) nog minder
    var minMs = def.fps ? (1000 / def.fps) * 0.9 : FRAME_MS * 0.55;
    inst.lus = function lus(ts) {
      inst.frame = window.requestAnimationFrame(lus);
      if (inst.vorige && ts - inst.vorige < minMs) return;
      var dt = inst.vorige ? Math.min((ts - inst.vorige) / FRAME_MS, 3) : 1;
      inst.vorige = ts;
      beeld(inst, dt * e.snelheid);
      if (def.slaapt && def.slaapt(e)) {
        stop(inst);
        inst.slaapt = true;
      }
    };
    lopend.push(inst);
    instellingen(inst, true);
    maat(inst, true);
    inst.verborgen = verborgenNu(inst);
    draai(inst);
    return inst;
  }

  function instellingen(inst, eerste) {
    var e = inst.e;
    var def = inst.def;
    var k = leesKleuren(def);
    var d = getal("--eff-" + inst.naam + "-dichtheid", getal("--eff-dichtheid", 1, 0.1, 3), 0.1, 3);
    var s = getal("--eff-" + inst.naam + "-snelheid", getal("--eff-snelheid", 1, 0.1, 3), 0.1, 3);
    var sleutel = k.kleur.join() + "|" + k.kleur2.join() + "|" + k.licht;
    var kleurNieuw = sleutel !== inst.sleutel;
    var dichtNieuw = d !== e.dichtheid;
    inst.sleutel = sleutel;
    e.kleur = k.kleur;
    e.kleur2 = k.kleur2;
    e.licht = k.licht;
    e.snelheid = s;
    e.dichtheid = d;
    if (def.herlees) def.herlees(e);
    if (eerste) return;
    if (kleurNieuw && def.kleurWissel) def.kleurWissel(e);
    if (dichtNieuw) maat(inst, false);
    if ((kleurNieuw || dichtNieuw) && still) draai(inst);
  }

  // Canvas op de maat van het venster (innerHeight: 100vh is op een gsm zonder adresbalk).
  function maat(inst, eerste) {
    var e = inst.e;
    e.W = window.innerWidth;
    e.H = window.innerHeight;
    if (e.canvas) {
      e.dpr = Math.min(window.devicePixelRatio || 1, 2);
      e.canvas.width = Math.round(e.W * e.dpr);
      e.canvas.height = Math.round(e.H * e.dpr);
      e.canvas.style.width = e.W + "px";
      e.canvas.style.height = e.H + "px";
      e.ctx.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
    }
    if (inst.def.maat) inst.def.maat(e, eerste);
  }

  function verborgenNu(inst) {
    var c = inst.e.canvas;
    if (!c) return false;
    if (getComputedStyle(c).display === "none") return true;
    if (inst.def.laag === "voor") return false;
    return appCanvas() || bedekt();
  }

  function beeld(inst, dt) {
    var e = inst.e;
    e.dt = dt;
    e.t += dt;
    muisNaar(e);
    inst.def.stap(e, dt);
    if (e.ctx) inst.def.teken(e, e.ctx);
  }

  function stilBeeld(inst) {
    var e = inst.e;
    var def = inst.def;
    if (def.laag === "voor" || def.laag === "geen") {
      if (def.stopt) def.stopt(e);
      if (e.ctx) e.ctx.clearRect(0, 0, e.W, e.H);
      return;
    }
    muisNaar(e);
    e.dt = 1;
    if (def.stil) def.stil(e, e.ctx);
    else {
      def.stap(e, 1);
      def.teken(e, e.ctx);
    }
  }

  function stop(inst) {
    if (inst.frame) window.cancelAnimationFrame(inst.frame);
    inst.frame = 0;
    inst.vorige = 0;
  }

  function draai(inst) {
    stop(inst);
    inst.slaapt = false;
    if (!inst.actief || inst.verborgen) return;
    if (still) stilBeeld(inst);
    else if (!document.hidden) inst.frame = window.requestAnimationFrame(inst.lus);
  }

  function weg(inst) {
    inst.actief = false;
    stop(inst);
    if (inst.def.stopt) inst.def.stopt(inst.e);
    var c = inst.e.canvas;
    if (c && c.parentNode) c.parentNode.removeChild(c);
    var i = lopend.indexOf(inst);
    if (i >= 0) lopend.splice(i, 1);
  }

  function wek(inst) {
    if (inst.slaapt && inst.actief && !inst.verborgen && !still) draai(inst);
  }

  // Elke KIJK_MS: wat moet er (nog) draaien, andere kleuren of dichtheid, en is het zichtbaar?
  function kijk() {
    if (document.hidden) return;
    for (var naam in DEFS) {
      if (!Object.prototype.hasOwnProperty.call(DEFS, naam) || !gewenst(naam)) continue;
      var loopt = false;
      for (var j = 0; j < lopend.length; j++) if (lopend[j].naam === naam) loopt = true;
      if (!loopt) maak(naam);
    }
    for (var i = lopend.length - 1; i >= 0; i--) {
      var inst = lopend[i];
      if (!gewenst(inst.naam)) {
        weg(inst);
        continue;
      }
      instellingen(inst, false);
      var nu = verborgenNu(inst);
      if (nu && inst.e.ctx && appCanvas()) inst.e.ctx.clearRect(0, 0, inst.e.W, inst.e.H);
      if (nu !== inst.verborgen) {
        inst.verborgen = nu;
        draai(inst);
      }
    }
  }

  function opBeweging(ev) {
    var nu = performance.now();
    var x = ev.clientX;
    var y = ev.clientY;
    if (muis.binnen && muis.tijd) {
      var stappen = Math.max((nu - muis.tijd) / FRAME_MS, 0.5);
      muis.vx = muis.vx * 0.5 + ((x - muis.x) / stappen) * 0.5;
      muis.vy = muis.vy * 0.5 + ((y - muis.y) / stappen) * 0.5;
    } else {
      muis.vx = 0;
      muis.vy = 0;
    }
    muis.x = x;
    muis.y = y;
    muis.tijd = nu;
    muis.binnen = true;
    for (var i = 0; i < lopend.length; i++) {
      var inst = lopend[i];
      if (inst.def.bewegen && !still && !inst.verborgen) {
        muisNaar(inst.e);
        inst.def.bewegen(inst.e, x, y, ev.target);
      }
      wek(inst);
    }
  }

  function opKlik(ev) {
    if (ev.button !== undefined && ev.button > 0) return;
    if (!muis.binnen) {
      muis.x = ev.clientX;
      muis.y = ev.clientY;
      muis.tijd = performance.now();
      muis.binnen = true;
    }
    for (var i = 0; i < lopend.length; i++) {
      var inst = lopend[i];
      if (inst.def.klik && !still && !inst.verborgen) {
        muisNaar(inst.e);
        inst.def.klik(inst.e, ev.clientX, ev.clientY, ev.target);
        wek(inst);
      }
    }
  }

  function muisWeg() {
    muis.binnen = false;
    muis.x = -9999;
    muis.y = -9999;
  }

  function start() {
    kijk();
    window.setInterval(kijk, KIJK_MS);
    window.addEventListener("pointermove", opBeweging, { passive: true });
    window.addEventListener("pointerdown", opKlik, { passive: true });
    root.addEventListener("pointerleave", muisWeg);
    window.addEventListener("blur", muisWeg);
    var wacht = 0;
    window.addEventListener("resize", function () {
      clearTimeout(wacht);
      wacht = setTimeout(function () {
        for (var i = 0; i < lopend.length; i++) {
          maat(lopend[i], false);
          draai(lopend[i]);
        }
      }, 150);
    });
    document.addEventListener("visibilitychange", function () {
      var i;
      if (document.hidden) {
        for (i = 0; i < lopend.length; i++) stop(lopend[i]);
        return;
      }
      kijk();
      for (i = 0; i < lopend.length; i++) if (!lopend[i].frame) draai(lopend[i]);
    });
    if (motion && motion.addEventListener) {
      motion.addEventListener("change", function (ev) {
        still = ev.matches;
        for (var i = 0; i < lopend.length; i++) {
          lopend[i].e.still = still;
          draai(lopend[i]);
        }
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
