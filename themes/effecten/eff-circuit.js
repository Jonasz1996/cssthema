/*
 * eff-circuit.js - effect van cssthema
 *
 * Circuit: de sporen van een printplaat achter de pagina, met lichtpulsen die erover lopen.
 * Rond de muis lichten de sporen op en vertrekken er meer pulsen; een klik stuurt vanaf die
 * plek een stoot pulsen de sporen in. Past bij printplaat, matrix en oxocarbon.
 *
 * Laden: op de pagina Hosts als script bij een host, los van de thema's (CSS) en naast
 * algemeen.js (het netwerk blijft). Meer dan één effect per host kan.
 * Uit: :root { --eff-circuit: 0; } (dit effect) of :root { --eff: none; } (alle effecten).
 * Kleur: het accent van de kleurvariant (alg-var-*, eigen-var-*), anders de eigen kleur van
 * het effect; zelf kiezen met --eff-kleur en --eff-kleur-2 (r, g, b). Verder --eff-dichtheid
 * en --eff-snelheid (0.1 tot 3, ook per effect: --eff-circuit-dichtheid) en --eff-zicht
 * (doorzichtigheid van de laag, 0 tot 1; ook --eff-circuit-zicht).
 * Bij prefers-reduced-motion één stilstaand beeld (of niets). Draait niet in iframes, en
 * staat stil als het tabblad verborgen is of de app het hele venster bedekt.
 *
 * Gemaakt met scripts/themes/effecten.py uit scripts/themes/effecten/kern.js en circuit.js;
 * pas die aan, niet dit bestand.
 */
(function () {
  "use strict";

  var BESTAND = "eff-circuit";
  var DEFS = {};

  DEFS["circuit"] = function () {
    var G = 26;
    var DX = [1, 1, 0, -1, -1, -1, 0, 1];
    var DY = [0, 1, 1, 1, 0, -1, -1, -1];
    var T = [];
    var P = [];
    var F = [];
    var basis = null;
    var wacht = 20;
    var p1 = [0, 0];
    var p2 = [0, 0];
    var p3 = [0, 0];

    function spoor(c, t) {
      c.moveTo(t.x[0], t.y[0]);
      for (var k = 1; k < t.x.length; k++) c.lineTo(t.x[k], t.y[k]);
    }

    function eilanden(c, t) {
      var n = t.x.length - 1;
      c.moveTo(t.x[0] + 3, t.y[0]);
      c.arc(t.x[0], t.y[0], 3, 0, TAU);
      c.moveTo(t.x[n] + 3, t.y[n]);
      c.arc(t.x[n], t.y[n], 3, 0, TAU);
    }

    // de vaste printplaat één keer tekenen; elk beeld kopieert haar en tekent alleen wat oplicht
    function tekenBasis(e) {
      var i;
      if (!basis) basis = document.createElement("canvas");
      basis.width = Math.round(e.W * e.dpr);
      basis.height = Math.round(e.H * e.dpr);
      var c = basis.getContext("2d");
      var k = e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur;
      c.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
      c.clearRect(0, 0, e.W, e.H);
      c.lineJoin = "round";
      c.lineWidth = 1.1;
      c.strokeStyle = rgba(k, e.licht ? 0.2 : 0.14);
      c.beginPath();
      for (i = 0; i < T.length; i++) spoor(c, T[i]);
      c.stroke();
      // de soldeereilandjes aan de uiteinden: een open ringetje
      c.globalCompositeOperation = "destination-out";
      c.beginPath();
      for (i = 0; i < T.length; i++) eilanden(c, T[i]);
      c.fill();
      c.globalCompositeOperation = "source-over";
      c.lineWidth = 1.3;
      c.strokeStyle = rgba(k, e.licht ? 0.34 : 0.26);
      c.stroke();
    }

    // sporen laten groeien over een raster: rechtdoor of 45 graden afslaan, nooit over elkaar
    function bouw(e) {
      var kol = Math.floor(e.W / G) + 1;
      var rij = Math.floor(e.H / G) + 1;
      var ox = (e.W - (kol - 1) * G) / 2;
      var oy = (e.H - (rij - 1) * G) / 2;
      var bezet = new Uint8Array(kol * rij);
      var schuin = new Uint8Array(kol * rij);
      var n = e.aantal(30000, 70);
      T = [];
      P = [];
      F = [];
      for (var poging = 0; poging < n * 8 && T.length < n; poging++) {
        var i = Math.floor(Math.random() * kol);
        var j = Math.floor(Math.random() * rij);
        if (bezet[j * kol + i]) continue;
        bezet[j * kol + i] = 1;
        var r = Math.floor(Math.random() * 8);
        var vorige = -1;
        var xs = [ox + i * G];
        var ys = [oy + j * G];
        var stappen = Math.floor(rnd(6, 22));
        for (var s = 0; s < stappen; s++) {
          var u = Math.random();
          var keuzes = [u < 0.74 ? r : u < 0.87 ? (r + 1) % 8 : (r + 7) % 8, r, (r + 1) % 8, (r + 7) % 8];
          var gekozen = -1;
          for (var c = 0; c < 4 && gekozen < 0; c++) {
            var q = keuzes[c];
            var ni = i + DX[q];
            var nj = j + DY[q];
            if (ni < 0 || nj < 0 || ni >= kol || nj >= rij || bezet[nj * kol + ni]) continue;
            if (DX[q] && DY[q]) {
              // twee schuine stukken in hetzelfde vakje zouden elkaar kruisen
              var vak = Math.min(j, nj) * kol + Math.min(i, ni);
              if (schuin[vak]) continue;
              schuin[vak] = 1;
            }
            gekozen = q;
          }
          if (gekozen < 0) break;
          i += DX[gekozen];
          j += DY[gekozen];
          bezet[j * kol + i] = 1;
          if (gekozen === vorige) {
            xs[xs.length - 1] = ox + i * G;
            ys[ys.length - 1] = oy + j * G;
          } else {
            xs.push(ox + i * G);
            ys.push(oy + j * G);
          }
          vorige = gekozen;
          r = gekozen;
        }
        var d = [0];
        for (var k = 1; k < xs.length; k++) {
          var lx = xs[k] - xs[k - 1];
          var ly = ys[k] - ys[k - 1];
          d.push(d[k - 1] + Math.sqrt(lx * lx + ly * ly));
        }
        if (d[d.length - 1] < G * 3) continue;
        T.push({ x: xs, y: ys, d: d, len: d[d.length - 1], gl: 0, bij: 0 });
      }
      tekenBasis(e);
    }

    // het punt op afstand s langs een spoor
    function punt(t, s, uit) {
      s = klem(s, 0, t.len);
      var k = 1;
      while (k < t.d.length - 1 && t.d[k] < s) k++;
      var f = (s - t.d[k - 1]) / (t.d[k] - t.d[k - 1] || 1);
      uit[0] = t.x[k - 1] + (t.x[k] - t.x[k - 1]) * f;
      uit[1] = t.y[k - 1] + (t.y[k] - t.y[k - 1]) * f;
    }

    // de kleinste afstand van (px, py) tot een spoor; t.bij wordt de plek langs het spoor
    function afstand(t, px, py) {
      var best = 1e12;
      for (var k = 1; k < t.x.length; k++) {
        var ax = t.x[k - 1];
        var ay = t.y[k - 1];
        var bx = t.x[k] - ax;
        var by = t.y[k] - ay;
        var f = klem(((px - ax) * bx + (py - ay) * by) / (bx * bx + by * by), 0, 1);
        var dx = px - ax - bx * f;
        var dy = py - ay - by * f;
        var d2 = dx * dx + dy * dy;
        if (d2 < best) {
          best = d2;
          t.bij = t.d[k - 1] + (t.d[k] - t.d[k - 1]) * f;
        }
      }
      return Math.sqrt(best);
    }

    function puls(t, s, kant) {
      if (P.length < 60) P.push({ t: t, s: s, kant: kant, v: rnd(2.6, 4.6) });
    }

    return {
      laag: "achter",
      zicht: 0.9,
      kleur: [80, 220, 160],
      kleur2: function (k, natuurlijk) {
        return natuurlijk ? [255, 215, 120] : mix(k, WIT, 0.65);
      },
      kleurWissel: tekenBasis,
      maat: bouw,
      stap: function (e, dt) {
        var m = e.muis;
        var i;
        var w = 0;
        for (i = 0; i < T.length; i++) {
          var t = T[i];
          var gloed = 0;
          if (m.binnen) {
            var d = afstand(t, m.x, m.y);
            if (d < 120) {
              gloed = 1 - d / 120;
              // onder de muis vertrekken er pulsen, vanaf de plek het dichtst bij de cursor
              if (gloed > 0.35 && Math.random() < 0.03 * dt) puls(t, t.bij, Math.random() < 0.5 ? 1 : -1);
            }
          }
          t.gl += (gloed - t.gl) * (1 - Math.pow(gloed > t.gl ? 0.7 : 0.94, dt));
        }
        wacht -= dt;
        if (wacht <= 0 && T.length) {
          var los = T[Math.floor(Math.random() * T.length)];
          if (Math.random() < 0.5) puls(los, 0, 1);
          else puls(los, los.len, -1);
          wacht = rnd(8, 34) / e.dichtheid;
        }
        for (i = 0; i < P.length; i++) {
          var p = P[i];
          p.s += p.v * p.kant * dt;
          if (p.s < 0 || p.s > p.t.len) {
            // aangekomen: het eilandje licht even op
            var n = p.s < 0 ? 0 : p.t.x.length - 1;
            if (F.length < 40) F.push({ x: p.t.x[n], y: p.t.y[n], l: 0 });
          } else P[w++] = p;
        }
        P.length = w;
        w = 0;
        for (i = 0; i < F.length; i++) {
          F[i].l += dt;
          if (F[i].l < 22) F[w++] = F[i];
        }
        F.length = w;
      },
      teken: function (e, ctx) {
        var i;
        ctx.clearRect(0, 0, e.W, e.H);
        if (basis) ctx.drawImage(basis, 0, 0, e.W, e.H);
        var k = e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur;
        var k2 = e.licht ? mix(e.kleur2, ZWART, 0.45) : e.kleur2;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.lineWidth = 1.4;
        for (i = 0; i < T.length; i++) {
          if (T[i].gl < 0.03) continue;
          ctx.strokeStyle = rgba(k, T[i].gl * 0.6);
          ctx.beginPath();
          spoor(ctx, T[i]);
          eilanden(ctx, T[i]);
          ctx.stroke();
        }
        // de pulsen: een kop met een korte staart die het spoor volgt
        ctx.lineWidth = 1.8;
        for (i = 0; i < P.length; i++) {
          var p = P[i];
          punt(p.t, p.s, p1);
          punt(p.t, p.s - p.kant * 14, p2);
          punt(p.t, p.s - p.kant * 30, p3);
          ctx.strokeStyle = rgba(k, 0.3);
          ctx.beginPath();
          ctx.moveTo(p3[0], p3[1]);
          ctx.lineTo(p2[0], p2[1]);
          ctx.stroke();
          ctx.strokeStyle = rgba(k, 0.75);
          ctx.beginPath();
          ctx.moveTo(p2[0], p2[1]);
          ctx.lineTo(p1[0], p1[1]);
          ctx.stroke();
          ctx.fillStyle = rgba(k2, 0.95);
          ctx.beginPath();
          ctx.arc(p1[0], p1[1], 1.9, 0, TAU);
          ctx.fill();
        }
        ctx.lineWidth = 1.3;
        for (i = 0; i < F.length; i++) {
          ctx.strokeStyle = rgba(k2, (1 - F[i].l / 22) * 0.8);
          ctx.beginPath();
          ctx.arc(F[i].x, F[i].y, 3 + F[i].l * 0.35, 0, TAU);
          ctx.stroke();
        }
      },
      klik: function (e, x, y) {
        for (var i = 0; i < T.length; i++) {
          if (afstand(T[i], x, y) < 170) {
            puls(T[i], T[i].bij, 1);
            puls(T[i], T[i].bij, -1);
            T[i].gl = 1;
          }
        }
        if (F.length < 40) F.push({ x: x, y: y, l: 0 });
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
