/*
 * Circuit: de sporen van een printplaat achter de pagina, met lichtpulsen die erover lopen.
 * Rond de muis lichten de sporen op en vertrekken er meer pulsen; een klik stuurt vanaf die
 * plek een stoot pulsen de sporen in. Past bij printplaat, matrix en oxocarbon.
 */
function () {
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
}
