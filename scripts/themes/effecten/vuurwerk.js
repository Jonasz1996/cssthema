/*
 * Vuurwerk: af en toe stijgt een pijl op die openspat in gekleurde vonken; die waaieren uit,
 * vallen en doven. De pijlen mikken op de buurt van de muis, en een klik naast een knop of link
 * schiet er zelf een af die op die plek ontploft. Past bij middernacht, kosmos en oled.
 */
function () {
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
}
