/*
 * eff-radar.js - effect van cssthema
 *
 * Radar: een radarscherm achter de pagina, met ringen, een draaiende straal en stipjes die
 * oplichten als de straal voorbijkomt. De ring op de afstand van de muis schuift mee en de
 * straal pingt ook de cursor; een klik zet er een doelwit bij dat een paar rondes blijft
 * staan. Past bij matrix, limoen en noorderlicht.
 *
 * Laden: op de pagina Hosts als script bij een host, los van de thema's (CSS) en naast
 * algemeen.js (het netwerk blijft). Meer dan één effect per host kan.
 * Uit: :root { --eff-radar: 0; } (dit effect) of :root { --eff: none; } (alle effecten).
 * Kleur: het accent van de kleurvariant (alg-var-*, eigen-var-*), anders de eigen kleur van
 * het effect; zelf kiezen met --eff-kleur en --eff-kleur-2 (r, g, b). Verder --eff-dichtheid
 * en --eff-snelheid (0.1 tot 3, ook per effect: --eff-radar-dichtheid) en --eff-zicht
 * (doorzichtigheid van de laag, 0 tot 1; ook --eff-radar-zicht).
 * Bij prefers-reduced-motion één stilstaand beeld (of niets). Draait niet in iframes, en
 * staat stil als het tabblad verborgen is of de app het hele venster bedekt.
 *
 * Gemaakt met scripts/themes/effecten.py uit scripts/themes/effecten/kern.js en radar.js;
 * pas die aan, niet dit bestand.
 */
(function () {
  "use strict";

  var BESTAND = "eff-radar";
  var DEFS = {};

  DEFS["radar"] = function () {
    var STAP = 90;
    var SPAN = 0.85;
    var C = [];
    var D = [];
    var K = [];
    var basis = null;
    var cx = 0;
    var cy = 0;
    var R = 0;
    var hoek = 0;
    var vorig = 0;
    // de muis, op de plek waar de straal haar het laatst zag
    var cursor = { x: 0, y: 0, a: 0 };

    function contact(e) {
      return {
        x: Math.random() * e.W,
        y: Math.random() * e.H,
        vx: rnd(-0.12, 0.12),
        vy: rnd(-0.12, 0.12),
        r: rnd(2, 3.4),
        a: 0,
      };
    }

    // kwam de straal in dit beeld over (x, y)?
    function geraakt(x, y) {
      var h = Math.atan2(y - cy, x - cx) - vorig;
      h -= Math.floor(h / TAU) * TAU;
      return h < hoek - vorig;
    }

    // het vaste scherm één keer tekenen: ringen, een kruis en gradenstreepjes
    function tekenBasis(e) {
      if (!basis) basis = document.createElement("canvas");
      basis.width = Math.round(e.W * e.dpr);
      basis.height = Math.round(e.H * e.dpr);
      var c = basis.getContext("2d");
      var k = e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur;
      c.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
      c.clearRect(0, 0, e.W, e.H);
      c.lineWidth = 1;
      c.strokeStyle = rgba(k, e.licht ? 0.2 : 0.14);
      c.beginPath();
      for (var r = STAP; r < R; r += STAP) {
        c.moveTo(cx + r, cy);
        c.arc(cx, cy, r, 0, TAU);
      }
      c.moveTo(0, cy);
      c.lineTo(e.W, cy);
      c.moveTo(cx, 0);
      c.lineTo(cx, e.H);
      c.stroke();
      // op de buitenste ring die nog helemaal past
      var rand = Math.floor((Math.min(e.W, e.H) / 2 - 6) / STAP) * STAP;
      if (rand <= 0) return;
      c.strokeStyle = rgba(k, e.licht ? 0.34 : 0.26);
      c.beginPath();
      for (var g = 0; g < 72; g++) {
        var h = (g / 72) * TAU;
        var lang = g % 6 === 0 ? 9 : 4;
        c.moveTo(cx + Math.cos(h) * rand, cy + Math.sin(h) * rand);
        c.lineTo(cx + Math.cos(h) * (rand - lang), cy + Math.sin(h) * (rand - lang));
      }
      c.stroke();
    }

    function schilder(e, ctx) {
      var m = e.muis;
      var i;
      ctx.clearRect(0, 0, e.W, e.H);
      if (basis) ctx.drawImage(basis, 0, 0, e.W, e.H);
      var k = e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur;
      var k2 = e.licht ? mix(e.kleur, ZWART, 0.6) : e.kleur2;
      var sterk = e.licht ? 0.16 : 0.2;
      // de nagloed achter de straal: helder vlak achter de straal, daarna snel zwakker
      if (ctx.createConicGradient) {
        var g = ctx.createConicGradient(hoek - SPAN, cx, cy);
        g.addColorStop(0, rgba(k, 0));
        g.addColorStop((SPAN * 0.45) / TAU, rgba(k, sterk * 0.1));
        g.addColorStop((SPAN * 0.8) / TAU, rgba(k, sterk * 0.4));
        g.addColorStop(SPAN / TAU, rgba(k, sterk));
        g.addColorStop(1, rgba(k, sterk));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, R, hoek - SPAN, hoek);
        ctx.closePath();
        ctx.fill();
      } else {
        // zonder kegelverloop: waaiers over elkaar, elk tot aan de straal, zodat er geen naden zijn
        for (i = 0; i < 16; i++) {
          ctx.fillStyle = rgba(k, sterk * (Math.pow((i + 1) / 16, 2.4) - Math.pow(i / 16, 2.4)));
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, R, hoek - SPAN + (SPAN * i) / 16, hoek);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.strokeStyle = rgba(k2, e.licht ? 0.5 : 0.6);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(hoek) * R, cy + Math.sin(hoek) * R);
      ctx.stroke();
      ctx.lineWidth = 1;
      // de afstandsring van de muis
      if (m.binnen && !e.still) {
        ctx.strokeStyle = rgba(k, e.licht ? 0.42 : 0.34);
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.sqrt((m.x - cx) * (m.x - cx) + (m.y - cy) * (m.y - cy)), 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = rgba(k2, 1);
      ctx.strokeStyle = rgba(k2, 1);
      for (i = 0; i < C.length; i++) {
        var c = C[i];
        if (c.a < 0.03) continue;
        ctx.globalAlpha = c.a;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, TAU);
        ctx.fill();
        if (c.a > 0.8) {
          // net gezien: een kringetje
          ctx.globalAlpha = (c.a - 0.8) * 3;
          ctx.beginPath();
          ctx.arc(c.x, c.y, c.r + (1 - c.a) * 60, 0, TAU);
          ctx.stroke();
        }
      }
      // doelwitten van een klik: een vierkantje met een stip
      for (i = 0; i < D.length; i++) {
        if (D[i].a < 0.03) continue;
        ctx.globalAlpha = D[i].a;
        ctx.strokeRect(D[i].x - 5, D[i].y - 5, 10, 10);
        ctx.fillRect(D[i].x - 1.5, D[i].y - 1.5, 3, 3);
      }
      // de cursor: vier hoekjes rond de plek waar de straal haar zag
      if (cursor.a > 0.03) {
        ctx.globalAlpha = cursor.a;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (i = 0; i < 4; i++) {
          var sx = i % 2 ? 1 : -1;
          var sy = i < 2 ? -1 : 1;
          ctx.moveTo(cursor.x + sx * 11, cursor.y + sy * 5);
          ctx.lineTo(cursor.x + sx * 11, cursor.y + sy * 11);
          ctx.lineTo(cursor.x + sx * 5, cursor.y + sy * 11);
        }
        ctx.stroke();
        ctx.lineWidth = 1;
      }
      for (i = 0; i < K.length; i++) {
        ctx.globalAlpha = (1 - K[i].r / K[i].max) * 0.7;
        ctx.beginPath();
        ctx.arc(K[i].x, K[i].y, K[i].r, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    return {
      laag: "achter",
      zicht: 0.8,
      kleur: [60, 255, 130],
      kleur2: function (k, natuurlijk) {
        return natuurlijk ? [215, 255, 225] : mix(k, WIT, 0.6);
      },
      kleurWissel: tekenBasis,
      maat: function (e) {
        cx = e.W / 2;
        cy = e.H / 2;
        R = Math.sqrt(cx * cx + cy * cy) + 4;
        var n = e.aantal(60000, 36);
        while (C.length < n) C.push(contact(e));
        C.length = n;
        for (var i = 0; i < C.length; i++) {
          if (C[i].x > e.W || C[i].y > e.H) {
            C[i].x = Math.random() * e.W;
            C[i].y = Math.random() * e.H;
          }
        }
        tekenBasis(e);
      },
      stap: function (e, dt) {
        var m = e.muis;
        var i;
        var w = 0;
        vorig = hoek;
        hoek += 0.018 * dt;
        if (hoek > TAU) {
          hoek -= TAU;
          vorig -= TAU;
        }
        var demp = Math.pow(0.988, dt);
        for (i = 0; i < C.length; i++) {
          var c = C[i];
          c.x += c.vx * dt;
          c.y += c.vy * dt;
          if (c.x < 0) c.x += e.W;
          else if (c.x > e.W) c.x -= e.W;
          if (c.y < 0) c.y += e.H;
          else if (c.y > e.H) c.y -= e.H;
          if (geraakt(c.x, c.y)) c.a = 1;
          else c.a *= demp;
        }
        for (i = 0; i < D.length; i++) {
          var d = D[i];
          if (geraakt(d.x, d.y)) {
            d.a = 1;
            d.rondes--;
          } else d.a *= demp;
          if (d.rondes > 0 || d.a > 0.03) D[w++] = d;
        }
        D.length = w;
        if (m.binnen && geraakt(m.x, m.y)) {
          cursor.x = m.x;
          cursor.y = m.y;
          cursor.a = 1;
        } else cursor.a *= demp;
        w = 0;
        for (i = 0; i < K.length; i++) {
          K[i].r += 3 * dt;
          if (K[i].r < K[i].max) K[w++] = K[i];
        }
        K.length = w;
      },
      teken: schilder,
      // de straal schuin omhoog en elk stipje ergens in zijn nagloed
      stil: function (e, ctx) {
        hoek = 5.4;
        vorig = 5.4;
        for (var i = 0; i < C.length; i++) C[i].a = rnd(0.15, 1);
        schilder(e, ctx);
      },
      klik: function (e, x, y) {
        if (D.length >= 8) D.shift();
        D.push({ x: x, y: y, a: 1, rondes: 4 });
        if (K.length < 6) K.push({ x: x, y: y, r: 4, max: 90 });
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
