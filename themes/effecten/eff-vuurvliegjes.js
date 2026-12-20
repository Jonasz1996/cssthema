/*
 * eff-vuurvliegjes.js - effect van cssthema
 *
 * Vuurvliegjes: zachte lichtjes die rondzweven en knipperen. In de buurt van de muis vliegen
 * ze mee in een zwerm rond de cursor, een klik jaagt ze uiteen. Past bij bos.
 *
 * Laden: op de pagina Hosts als script bij een host, los van de thema's (CSS) en naast
 * algemeen.js (het netwerk blijft). Meer dan één effect per host kan.
 * Uit: :root { --eff-vuurvliegjes: 0; } (dit effect) of :root { --eff: none; } (alle effecten).
 * Kleur: het accent van de kleurvariant (alg-var-*, eigen-var-*), anders de eigen kleur van
 * het effect; zelf kiezen met --eff-kleur en --eff-kleur-2 (r, g, b). Verder --eff-dichtheid
 * en --eff-snelheid (0.1 tot 3, ook per effect: --eff-vuurvliegjes-dichtheid) en --eff-zicht
 * (doorzichtigheid van de laag, 0 tot 1; ook --eff-vuurvliegjes-zicht).
 * Bij prefers-reduced-motion één stilstaand beeld (of niets). Draait niet in iframes, en
 * staat stil als het tabblad verborgen is of de app het hele venster bedekt.
 *
 * Gemaakt met scripts/themes/effecten.py uit scripts/themes/effecten/kern.js en vuurvliegjes.js;
 * pas die aan, niet dit bestand.
 */
(function () {
  "use strict";

  var BESTAND = "eff-vuurvliegjes";
  var DEFS = {};

  DEFS["vuurvliegjes"] = function () {
    var F = [];
    var sprite = null;

    function maakSprite(e) {
      sprite = document.createElement("canvas");
      sprite.width = 64;
      sprite.height = 64;
      var c = sprite.getContext("2d");
      var k = e.licht ? mix(e.kleur, ZWART, 0.35) : e.kleur;
      var g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, rgba(e.licht ? k : mix(k, WIT, 0.7), 1));
      g.addColorStop(0.12, rgba(k, 0.95));
      g.addColorStop(0.4, rgba(k, 0.28));
      g.addColorStop(1, rgba(k, 0));
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 64);
    }

    function vlieg(e) {
      return {
        x: Math.random() * e.W,
        y: Math.random() * e.H,
        a: Math.random() * TAU,
        v: rnd(0.25, 0.6),
        f: Math.random() * TAU,
        fs: rnd(0.03, 0.07),
        baan: Math.random() * TAU,
        r: rnd(25, 95),
        ux: 0,
        uy: 0,
        s: rnd(14, 26),
      };
    }

    return {
      laag: "achter",
      zicht: 1,
      kleur: [215, 255, 110],
      kleurWissel: maakSprite,
      maat: function (e) {
        if (!sprite) maakSprite(e);
        var n = e.aantal(24000, 90);
        while (F.length < n) F.push(vlieg(e));
        F.length = n;
      },
      stap: function (e, dt) {
        var m = e.muis;
        var demp = Math.pow(0.93, dt);
        for (var i = 0; i < F.length; i++) {
          var p = F[i];
          p.a += (Math.random() - 0.5) * 0.3 * dt;
          p.f += p.fs * dt;
          var vx = Math.cos(p.a) * p.v;
          var vy = Math.sin(p.a) * p.v;
          if (m.binnen) {
            var dx = m.x - p.x;
            var dy = m.y - p.y;
            var d = Math.sqrt(dx * dx + dy * dy);
            if (d < 280) {
              // naar een eigen plek in een baan rond de muis
              var hoek = e.t * 0.025 + p.baan;
              var k = (1 - d / 280) * 0.045;
              vx += (m.x + Math.cos(hoek) * p.r - p.x) * k;
              vy += (m.y + Math.sin(hoek) * p.r * 0.75 - p.y) * k;
            }
          }
          p.ux *= demp;
          p.uy *= demp;
          p.x += (vx + p.ux) * dt;
          p.y += (vy + p.uy) * dt;
          if (p.x < -30) p.x = e.W + 30;
          else if (p.x > e.W + 30) p.x = -30;
          if (p.y < -30) p.y = e.H + 30;
          else if (p.y > e.H + 30) p.y = -30;
        }
      },
      teken: function (e, ctx) {
        ctx.clearRect(0, 0, e.W, e.H);
        ctx.globalCompositeOperation = e.licht ? "source-over" : "lighter";
        for (var i = 0; i < F.length; i++) {
          var p = F[i];
          var g = Math.sin(p.f);
          g = g > 0 ? g * g : 0;
          var s = p.s * (0.7 + 0.5 * g);
          ctx.globalAlpha = 0.15 + 0.85 * g;
          ctx.drawImage(sprite, p.x - s / 2, p.y - s / 2, s, s);
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      },
      klik: function (e, x, y) {
        for (var i = 0; i < F.length; i++) {
          var p = F[i];
          var dx = p.x - x;
          var dy = p.y - y;
          var d = Math.sqrt(dx * dx + dy * dy) || 1;
          if (d < 320) {
            var k = 1 - d / 320;
            p.ux += (dx / d) * k * 9;
            p.uy += (dy / d) * k * 9;
          }
        }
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
