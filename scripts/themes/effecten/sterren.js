/*
 * Sterren: een sterrenhemel in drie lagen die meeschuift met de muis. Rond de muis lichten de
 * sterren op en verbinden ze zich tot een sterrenbeeld; af en toe een vallende ster, en een
 * klik schiet er zelf een weg. Past bij kosmos en noorderlicht.
 */
function () {
  var S = [];
  var V = [];
  var ox = 0;
  var oy = 0;
  var volgende = 240;
  var buren = [];

  function ster(e) {
    var d = Math.random();
    d = d < 0.55 ? 0.25 : d < 0.85 ? 0.55 : 1;
    return {
      x: Math.random() * e.W,
      y: Math.random() * e.H,
      d: d,
      r: d === 1 ? rnd(1.1, 2) : d > 0.5 ? rnd(0.75, 1.3) : rnd(0.5, 0.9),
      f: Math.random() * TAU,
      fs: rnd(0.02, 0.07),
      a: rnd(0.55, 1),
    };
  }

  function schiet(x, y) {
    var hoek = rnd(0.3, 0.7) * Math.PI;
    var v = rnd(9, 14);
    V.push({ x: x, y: y, vx: Math.cos(hoek) * v, vy: Math.sin(hoek) * v, l: 0, L: rnd(40, 70) });
  }

  return {
    laag: "achter",
    zicht: 1,
    kleur: [225, 232, 255],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [255, 236, 200] : mix(k, WIT, 0.6);
    },
    maat: function (e) {
      var n = e.aantal(3000, 650);
      while (S.length < n) S.push(ster(e));
      S.length = n;
      for (var i = 0; i < S.length; i++) {
        if (S[i].x > e.W || S[i].y > e.H) {
          S[i].x = Math.random() * e.W;
          S[i].y = Math.random() * e.H;
        }
      }
    },
    stap: function (e, dt) {
      var m = e.muis;
      var tx = m.binnen ? (m.x - e.W / 2) * -0.05 : 0;
      var ty = m.binnen ? (m.y - e.H / 2) * -0.05 : 0;
      var f = 1 - Math.pow(0.97, dt);
      ox += (tx - ox) * f;
      oy += (ty - oy) * f;
      volgende -= dt;
      if (volgende <= 0) {
        schiet(rnd(0.2, 0.95) * e.W, rnd(0, 0.35) * e.H);
        volgende = rnd(420, 900);
      }
      var w = 0;
      for (var i = 0; i < V.length; i++) {
        var v = V[i];
        v.x += v.vx * dt;
        v.y += v.vy * dt;
        v.l += dt;
        if (v.l < v.L) V[w++] = v;
      }
      V.length = w;
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      var m = e.muis;
      var c = e.licht ? mix(e.kleur, ZWART, 0.55) : mix(e.kleur, WIT, 0.55);
      var R = 150;
      var i;
      buren.length = 0;
      ctx.fillStyle = rgba(c, 1);
      for (i = 0; i < S.length; i++) {
        var s = S[i];
        var x = s.x + ox * s.d;
        var y = s.y + oy * s.d;
        if (x < 0) x += e.W;
        else if (x > e.W) x -= e.W;
        if (y < 0) y += e.H;
        else if (y > e.H) y -= e.H;
        var a = s.a * (0.6 + 0.4 * Math.sin(e.t * s.fs + s.f));
        var r = s.r;
        if (m.binnen) {
          var dx = x - m.x;
          var dy = y - m.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < R * R) {
            var k = 1 - Math.sqrt(d2) / R;
            a = Math.min(1, a + k * 0.8);
            r += k * 0.9;
            if (s.d > 0.3 && buren.length < 32) buren.push(x, y);
          }
        }
        ctx.globalAlpha = a * (e.licht ? 0.7 : 1);
        if (r < 1.1) ctx.fillRect(x - r, y - r, r * 2, r * 2);
        else {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.fill();
        }
      }
      // het sterrenbeeld rond de muis
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1;
      for (var p = 0; p < buren.length; p += 2) {
        for (var q = p + 2; q < buren.length; q += 2) {
          var bx = buren[p] - buren[q];
          var by = buren[p + 1] - buren[q + 1];
          var bd = Math.sqrt(bx * bx + by * by);
          if (bd < 110) {
            ctx.strokeStyle = rgba(e.kleur2, (1 - bd / 110) * (e.licht ? 0.35 : 0.5));
            ctx.beginPath();
            ctx.moveTo(buren[p], buren[p + 1]);
            ctx.lineTo(buren[q], buren[q + 1]);
            ctx.stroke();
          }
        }
      }
      // vallende sterren
      ctx.lineWidth = 1.6;
      for (i = 0; i < V.length; i++) {
        var v = V[i];
        var rest = 1 - v.l / v.L;
        var lx = v.x - v.vx * 9;
        var ly = v.y - v.vy * 9;
        var g = ctx.createLinearGradient(v.x, v.y, lx, ly);
        g.addColorStop(0, rgba(e.licht ? c : WIT, 0.9 * rest));
        g.addColorStop(1, rgba(e.kleur2, 0));
        ctx.strokeStyle = g;
        ctx.beginPath();
        ctx.moveTo(v.x, v.y);
        ctx.lineTo(lx, ly);
        ctx.stroke();
      }
    },
    klik: function (e, x, y) {
      schiet(x, y);
    },
  };
}
