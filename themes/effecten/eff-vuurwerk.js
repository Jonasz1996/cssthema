/*
 * eff-vuurwerk.js - effect van cssthema
 *
 * Vuurwerk: af en toe stijgt een pijl op die openspat in gekleurde vonken; die waaieren uit,
 * vallen en doven. De pijlen mikken op de buurt van de muis, en een klik naast een knop of
 * link schiet er zelf een af die op die plek ontploft. Past bij middernacht, kosmos en oled.
 *
 * Laden: op de pagina Hosts als script bij een host, los van de thema's (CSS) en naast
 * algemeen.js (het netwerk blijft). Meer dan één effect per host kan.
 * Uit: :root { --eff-vuurwerk: 0; } (dit effect) of :root { --eff: none; } (alle effecten).
 * Kleur: het accent van de kleurvariant (alg-var-*, eigen-var-*), anders de eigen kleur van
 * het effect; zelf kiezen met --eff-kleur en --eff-kleur-2 (r, g, b). Verder --eff-dichtheid
 * en --eff-snelheid (0.1 tot 3, ook per effect: --eff-vuurwerk-dichtheid) en --eff-zicht
 * (doorzichtigheid van de laag, 0 tot 1; ook --eff-vuurwerk-zicht).
 * Bij prefers-reduced-motion één stilstaand beeld (of niets). Draait niet in iframes, en
 * staat stil als het tabblad verborgen is of de app het hele venster bedekt.
 *
 * Gemaakt met scripts/themes/effecten.py uit scripts/themes/effecten/kern.js en vuurwerk.js;
 * pas die aan, niet dit bestand.
 */
(function () {
  "use strict";

  var BESTAND = "eff-vuurwerk";
  var DEFS = {};

  DEFS["vuurwerk"] = function () {
    var GOUD = [255, 205, 96];
    var P = [];
    var R = [];
    var F = [];
    var MAX = 700;
    var volgende = 40;
    var rust = 0;
    var palet = [];
    var stijl = [];

    // feestkleuren op een grijs thema, anders tinten van de kleur van het thema
    function maakPalet(e) {
      var k = e.kleur;
      var k2 = e.kleur2;
      palet =
        k === GOUD
          ? [k, k2, [96, 214, 255], [150, 240, 120], [196, 150, 255], [255, 244, 214]]
          : [k, k2, mix(k, k2, 0.5), mix(k, [255, 240, 200], 0.7)];
      stijl = [];
      for (var i = 0; i < palet.length; i++) {
        if (e.licht) palet[i] = mix(palet[i], ZWART, 0.35);
        stijl.push(rgba(palet[i], 1));
      }
      // wat al in de lucht hangt, moet een kleur houden die nog bestaat
      var lijsten = [P, R, F];
      for (var l = 0; l < lijsten.length; l++) {
        for (var j = 0; j < lijsten[l].length; j++) lijsten[l][j].c %= palet.length;
      }
    }

    function tint() {
      return Math.floor(Math.random() * palet.length);
    }

    function pijl(e, tx, ty) {
      if (R.length >= 6) return;
      var x = klem(tx + rnd(-70, 70), 8, e.W - 8);
      R.push({ x: x, y: e.H + 6, px: x, py: e.H + 6, tx: tx, ty: ty, c: tint() });
    }

    // soort 0: een bol, 1: twee ringen in twee kleuren, 2: een treurwilg die lang nagloeit
    function knal(e, x, y, c, klein) {
      var soort = klein ? 0 : Math.floor(Math.random() * 3);
      var n = Math.round((klein ? 14 : soort === 2 ? 60 : 84) * Math.min(e.dichtheid, 1.6));
      var kracht = klein ? rnd(1.6, 2.4) : rnd(4.2, 6);
      var c2 = (c + 1 + Math.floor(Math.random() * (palet.length - 1))) % palet.length;
      for (var i = 0; i < n && P.length < MAX; i++) {
        var h = Math.random() * TAU;
        var z = soort === 1 ? 0 : rnd(-1, 1);
        var binnen = soort === 1 && i % 2 === 1;
        var v = Math.sqrt(1 - z * z) * kracht * rnd(0.94, 1.06) * (binnen ? 0.55 : 1);
        P.push({
          x: x,
          y: y,
          px: x,
          py: y,
          vx: Math.cos(h) * v,
          vy: Math.sin(h) * v,
          l: 0,
          L: soort === 2 ? rnd(80, 120) : rnd(48, 78),
          g: soort === 2 ? 0.075 : 0.045,
          c: binnen ? c2 : c,
          f: Math.random() * TAU,
        });
      }
      if (!klein && F.length < 8) F.push({ x: x, y: y, l: 0, c: c });
    }

    return {
      laag: "achter",
      zicht: 0.95,
      kleur: GOUD,
      kleur2: function (k, natuurlijk) {
        return natuurlijk ? [255, 96, 132] : mix(k, WIT, 0.55);
      },
      kleurWissel: maakPalet,
      maat: maakPalet,
      stap: function (e, dt) {
        var m = e.muis;
        var i;
        var w = 0;
        volgende -= dt;
        if (volgende <= 0) {
          // in de buurt van de muis als die er is, anders ergens in de bovenste helft
          if (m.binnen) {
            pijl(e, klem(m.x + rnd(-140, 140), 30, e.W - 30), klem(m.y + rnd(-110, 50), e.H * 0.08, e.H * 0.75));
          } else pijl(e, rnd(0.12, 0.88) * e.W, rnd(0.12, 0.5) * e.H);
          volgende = rnd(90, 230) / e.dichtheid;
        }
        for (i = 0; i < R.length; i++) {
          var r = R[i];
          r.px = r.x;
          r.py = r.y;
          r.y -= ((r.y - r.ty) * 0.055 + 1.6) * dt;
          r.x += (r.tx - r.x) * (1 - Math.pow(0.94, dt));
          if (r.y - r.ty < 4) knal(e, r.x, r.y, r.c, false);
          else R[w++] = r;
        }
        R.length = w;
        var demp = Math.pow(0.955, dt);
        w = 0;
        for (i = 0; i < P.length; i++) {
          var p = P[i];
          p.l += dt;
          if (p.l > p.L) continue;
          p.px = p.x;
          p.py = p.y;
          p.vx *= demp;
          p.vy = p.vy * demp + p.g * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          P[w++] = p;
        }
        P.length = w;
        w = 0;
        for (i = 0; i < F.length; i++) {
          F[i].l += dt;
          if (F[i].l < 14) F[w++] = F[i];
        }
        F.length = w;
        rust = P.length || R.length || F.length ? 0 : rust + dt;
      },
      teken: function (e, ctx) {
        if (rust > 45) {
          ctx.clearRect(0, 0, e.W, e.H);
          return;
        }
        // de sporen laten uitdoven: de canvas is doorzichtig, dus wegvagen in plaats van overschilderen
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = "rgba(0,0,0," + (1 - Math.pow(0.8, e.dt)).toFixed(3) + ")";
        ctx.fillRect(0, 0, e.W, e.H);
        ctx.globalCompositeOperation = e.licht ? "source-over" : "lighter";
        ctx.lineCap = "round";
        var i;
        // de flits van een knal (zwak: het beeld stapelt zich een paar beelden op)
        for (i = 0; i < F.length; i++) {
          var f = F[i];
          var fr = 26 + f.l * 7;
          var g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, fr);
          g.addColorStop(0, rgba(palet[f.c], (1 - f.l / 14) * 0.12));
          g.addColorStop(1, rgba(palet[f.c], 0));
          ctx.fillStyle = g;
          ctx.fillRect(f.x - fr, f.y - fr, fr * 2, fr * 2);
        }
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.9;
        for (i = 0; i < R.length; i++) {
          ctx.strokeStyle = stijl[R[i].c];
          ctx.beginPath();
          ctx.moveTo(R[i].px, R[i].py);
          ctx.lineTo(R[i].x, R[i].y);
          ctx.stroke();
        }
        ctx.lineWidth = 1.6;
        for (i = 0; i < P.length; i++) {
          var p = P[i];
          var q = p.l / p.L;
          var a = q < 0.65 ? 1 : (1 - q) / 0.35;
          // tegen het einde fonkelen ze
          if (q > 0.5 && Math.sin(p.l * 1.1 + p.f) < -0.3) a *= 0.3;
          ctx.globalAlpha = a;
          ctx.strokeStyle = stijl[p.c];
          ctx.beginPath();
          ctx.moveTo(p.px, p.py);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      },
      // drie knallen die net opengespat zijn
      stil: function (e, ctx) {
        var plek = [
          [0.24, 0.3, 0.2],
          [0.56, 0.2, 0.26],
          [0.8, 0.36, 0.17],
        ];
        ctx.clearRect(0, 0, e.W, e.H);
        ctx.lineCap = "round";
        ctx.lineWidth = 1.5;
        for (var b = 0; b < plek.length; b++) {
          var x = plek[b][0] * e.W;
          var y = plek[b][1] * e.H;
          var straal = plek[b][2] * Math.min(e.W, e.H);
          ctx.strokeStyle = stijl[b % stijl.length];
          ctx.fillStyle = stijl[(b + 1) % stijl.length];
          for (var i = 0; i < 44; i++) {
            var h = (i / 44) * TAU + b;
            var s = straal * (0.55 + 0.45 * (((i * 7) % 5) / 4));
            var ex = x + Math.cos(h) * s;
            var ey = y + Math.sin(h) * s + s * 0.12;
            ctx.globalAlpha = 0.55;
            ctx.beginPath();
            ctx.moveTo(x + Math.cos(h) * s * 0.35, y + Math.sin(h) * s * 0.35);
            ctx.quadraticCurveTo(x + Math.cos(h) * s * 0.8, y + Math.sin(h) * s * 0.8, ex, ey);
            ctx.stroke();
            ctx.globalAlpha = 0.9;
            ctx.fillRect(ex - 1.2, ey - 1.2, 2.4, 2.4);
          }
        }
        ctx.globalAlpha = 1;
      },
      klik: function (e, x, y, doel) {
        if (bedienbaar(doel)) knal(e, x, y, tint(), true);
        else pijl(e, x, y);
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
