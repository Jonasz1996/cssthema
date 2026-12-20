/*
 * Sneeuw: vlokken vallen en dwarrelen. De muis blaast ze opzij en neemt ze mee in haar
 * beweging, een klik geeft een windstoot. Past bij de kleurvarianten ijs en kerst.
 */
function () {
  var V = [];
  var wind = 0;

  function vlok(e, boven) {
    var g = Math.random();
    var r = 0.8 + g * g * 2.8;
    return {
      x: Math.random() * e.W,
      y: boven ? -6 - Math.random() * 40 : Math.random() * e.H,
      r: r,
      laag: r < 1.5 ? 0 : r < 2.4 ? 1 : 2,
      vy: 0.3 + r * 0.3 + Math.random() * 0.2,
      ux: 0,
      uy: 0,
      f: Math.random() * TAU,
      fs: rnd(0.01, 0.035),
    };
  }

  return {
    laag: "achter",
    zicht: 0.9,
    kleur: [235, 242, 255],
    maat: function (e) {
      var n = e.aantal(4800, 420);
      while (V.length < n) V.push(vlok(e, false));
      V.length = n;
    },
    stap: function (e, dt) {
      var m = e.muis;
      var demp = Math.pow(0.95, dt);
      wind += (Math.sin(e.t * 0.002) * 0.3 - wind) * 0.01 * dt;
      for (var i = 0; i < V.length; i++) {
        var p = V[i];
        p.f += p.fs * dt;
        if (m.binnen) {
          var dx = p.x - m.x;
          var dy = p.y - m.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 22500) {
            var d = Math.sqrt(d2) || 1;
            var k = 1 - d / 150;
            p.ux += ((dx / d) * k * 0.5 + m.vx * k * 0.06) * dt;
            p.uy += ((dy / d) * k * 0.35 + m.vy * k * 0.04) * dt;
          }
        }
        p.ux *= demp;
        p.uy *= demp;
        p.x += (p.ux + wind * (0.5 + p.r * 0.3) + Math.sin(p.f) * 0.4) * dt;
        p.y += (p.vy + p.uy) * dt;
        if (p.y > e.H + 6 || p.y < -80) V[i] = vlok(e, true);
        else if (p.x < -8) p.x += e.W + 16;
        else if (p.x > e.W + 8) p.x -= e.W + 16;
      }
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      var c = e.licht ? mix(e.kleur, [60, 80, 115], 0.7) : mix(e.kleur, WIT, 0.65);
      var alfa = e.licht ? [0.3, 0.42, 0.55] : [0.55, 0.8, 0.95];
      ctx.fillStyle = rgba(c, 1);
      for (var l = 0; l < 3; l++) {
        ctx.globalAlpha = alfa[l];
        ctx.beginPath();
        for (var i = 0; i < V.length; i++) {
          var p = V[i];
          if (p.laag !== l) continue;
          ctx.moveTo(p.x + p.r, p.y);
          ctx.arc(p.x, p.y, p.r, 0, TAU);
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
    klik: function (e, x, y) {
      for (var i = 0; i < V.length; i++) {
        var p = V[i];
        var dx = p.x - x;
        var dy = p.y - y;
        var d2 = dx * dx + dy * dy;
        if (d2 < 78400) {
          var d = Math.sqrt(d2) || 1;
          var k = 1 - d / 280;
          p.ux += (dx / d) * k * 7;
          p.uy += (dy / d) * k * 5 - k * 2;
        }
      }
    },
  };
}
