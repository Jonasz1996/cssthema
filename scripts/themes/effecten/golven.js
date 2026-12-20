/*
 * Golven: een zee onderaan het scherm, in vier lagen die langs elkaar schuiven. Onder de muis
 * komt het water omhoog en snel bewegen maakt de zee ruwer; een klik laat een steentje vallen
 * dat opspat en een golf naar links en rechts stuurt. Past bij oceaan, koraal en ijs.
 */
function () {
  var LAGEN = 4;
  var P = [];
  var D = [];
  var S = [];
  var gx = 0;
  var ga = 0;
  var ruw = 0;

  // de waterlijn van laag b op x: twee golven, de bult onder de muis en de golven van een plons
  function hoogte(e, b, x) {
    var kant = b % 2 ? -1 : 1;
    var y =
      e.H * (0.8 + b * 0.052) -
      e.H *
        (0.012 + b * 0.004) *
        (1 + ruw * 1.2) *
        (Math.sin(x * (0.011 - b * 0.0012) + e.t * (0.018 + b * 0.004) * kant + b * 1.7) * 0.62 +
          Math.sin(x * 0.027 + e.t * 0.011 + b * 0.9) * 0.38);
    var dx = x - gx;
    var breed = e.W * 0.07;
    y -= ga * Math.exp(-(dx * dx) / (2 * breed * breed)) * e.H * (0.03 + b * 0.008);
    for (var i = 0; i < P.length; i++) {
      var c = Math.abs(x - P[i].x) - P[i].l * 4;
      y -= Math.exp(-(c * c) / 2600) * 16 * Math.exp(-P[i].l / 70) * ((b + 2) / 5);
    }
    return y;
  }

  function plons(e, x) {
    var y = hoogte(e, LAGEN - 1, x);
    if (P.length < 5) P.push({ x: x, l: 0 });
    for (var i = 0; i < 12 && D.length < 80; i++) {
      D.push({ x: x, y: y, vx: rnd(-2.4, 2.4), vy: -rnd(2.5, 6.5), l: 0, L: rnd(30, 55), r: rnd(1, 2.2) });
    }
  }

  return {
    laag: "achter",
    zicht: 0.9,
    kleur: [70, 160, 220],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [200, 240, 255] : mix(k, WIT, 0.6);
    },
    maat: function (e, eerste) {
      if (eerste) gx = e.W / 2;
    },
    stap: function (e, dt) {
      var m = e.muis;
      var i;
      var w = 0;
      // dichter bij het water tilt de muis het hoger op
      var nabij = m.binnen ? klem(1 - (e.H * 0.8 - m.y) / (e.H * 0.6), 0.25, 1) : 0;
      gx += ((m.binnen ? m.x : e.W / 2) - gx) * (1 - Math.pow(0.94, dt));
      ga += (nabij - ga) * (1 - Math.pow(0.97, dt));
      ruw += (Math.min(m.snel, 30) / 30 - ruw) * (1 - Math.pow(0.985, dt));
      for (i = 0; i < P.length; i++) {
        P[i].l += dt;
        if (P[i].l < 260) P[w++] = P[i];
      }
      P.length = w;
      w = 0;
      for (i = 0; i < S.length; i++) {
        var s = S[i];
        s.vy += 0.35 * dt;
        s.y += s.vy * dt;
        if (s.y >= hoogte(e, LAGEN - 1, s.x)) plons(e, s.x);
        else S[w++] = s;
      }
      S.length = w;
      w = 0;
      for (i = 0; i < D.length; i++) {
        var d = D[i];
        d.l += dt;
        if (d.l > d.L) continue;
        d.vy += 0.25 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        D[w++] = d;
      }
      D.length = w;
    },
    teken: function (e, ctx) {
      var i;
      ctx.clearRect(0, 0, e.W, e.H);
      var k = e.licht ? mix(e.kleur, ZWART, 0.25) : e.kleur;
      var k2 = e.licht ? mix(e.kleur, ZWART, 0.45) : e.kleur2;
      ctx.lineJoin = "round";
      for (var b = 0; b < LAGEN; b++) {
        // één pad voor het vlak en de kam: de zijkanten en de bodem vallen buiten beeld
        ctx.beginPath();
        ctx.moveTo(-12, e.H + 12);
        for (var x = -12; x <= e.W + 12; x += 8) ctx.lineTo(x, hoogte(e, b, x));
        ctx.lineTo(e.W + 12, e.H + 12);
        ctx.closePath();
        ctx.fillStyle = rgba(k, (e.licht ? 0.07 : 0.1) + b * 0.045);
        ctx.fill();
        ctx.strokeStyle = rgba(k2, 0.2 + b * 0.1);
        ctx.lineWidth = 1 + b * 0.25;
        ctx.stroke();
      }
      ctx.fillStyle = rgba(k2, 0.9);
      for (i = 0; i < S.length; i++) {
        ctx.beginPath();
        ctx.arc(S[i].x, S[i].y, 2.4, 0, TAU);
        ctx.fill();
      }
      for (i = 0; i < D.length; i++) {
        ctx.globalAlpha = (1 - D[i].l / D[i].L) * 0.85;
        ctx.beginPath();
        ctx.arc(D[i].x, D[i].y, D[i].r, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    klik: function (e, x, y) {
      if (y < hoogte(e, LAGEN - 1, x) - 6) {
        if (S.length < 6) S.push({ x: x, y: y, vy: 0.5 });
      } else plons(e, x);
    },
  };
}
