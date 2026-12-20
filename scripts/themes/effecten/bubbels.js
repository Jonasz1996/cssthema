/*
 * Bubbels: luchtbellen stijgen wiebelend op. De muis duwt ze opzij, wie er snel doorheen gaat
 * laat ze knappen, en een klik laat de bellen rond de muis ploppen en blaast er nieuwe. Past
 * bij oceaan.
 */
function () {
  var B = [];
  var P = [];

  function bel(e, onder, x, y, r) {
    r = r || 3 + Math.pow(Math.random(), 2) * 17;
    return {
      x: x !== undefined ? x : Math.random() * e.W,
      y: y !== undefined ? y : onder ? e.H + r + Math.random() * 60 : Math.random() * e.H,
      r: r,
      vy: rnd(0.35, 0.8) + r * 0.025,
      f: Math.random() * TAU,
      fs: rnd(0.02, 0.05),
      amp: rnd(0.25, 0.7),
      ux: 0,
      uy: 0,
    };
  }

  function plop(b) {
    if (P.length < 60) P.push({ x: b.x, y: b.y, r: b.r, t: 0 });
  }

  return {
    laag: "achter",
    zicht: 0.9,
    kleur: [150, 215, 255],
    maat: function (e) {
      var n = e.aantal(22000, 120);
      while (B.length < n) B.push(bel(e, false));
      B.length = n;
    },
    stap: function (e, dt) {
      var m = e.muis;
      var demp = Math.pow(0.94, dt);
      for (var i = 0; i < B.length; i++) {
        var b = B[i];
        b.f += b.fs * dt;
        if (m.binnen) {
          var dx = b.x - m.x;
          var dy = b.y - m.y;
          var d = Math.sqrt(dx * dx + dy * dy) || 1;
          var bereik = b.r + 55;
          if (d < b.r + 6 && m.snel > 6) {
            plop(b);
            B[i] = bel(e, true);
            continue;
          }
          if (d < bereik) {
            var k = 1 - d / bereik;
            b.ux += (dx / d) * k * 0.6 * dt;
            b.uy += (dy / d) * k * 0.6 * dt;
          }
        }
        b.ux *= demp;
        b.uy *= demp;
        b.x += (Math.sin(b.f) * b.amp + b.ux) * dt;
        b.y += (b.uy - b.vy) * dt;
        if (b.y < -b.r - 10) B[i] = bel(e, true);
        else if (b.x < -b.r - 20) b.x = e.W + b.r;
        else if (b.x > e.W + b.r + 20) b.x = -b.r;
      }
      var w = 0;
      for (var j = 0; j < P.length; j++) {
        P[j].t += dt;
        if (P[j].t < 22) P[w++] = P[j];
      }
      P.length = w;
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      var k = e.licht ? mix(e.kleur, ZWART, 0.45) : e.kleur;
      var vul = rgba(k, 0.07);
      var rand = rgba(k, 0.5);
      var glans = rgba(WIT, e.licht ? 0.9 : 0.55);
      ctx.lineWidth = 1;
      for (var i = 0; i < B.length; i++) {
        var b = B[i];
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, TAU);
        ctx.fillStyle = vul;
        ctx.fill();
        ctx.strokeStyle = rand;
        ctx.stroke();
        if (b.r > 4) {
          ctx.beginPath();
          ctx.arc(b.x - b.r * 0.15, b.y - b.r * 0.15, b.r * 0.62, Math.PI * 1.05, Math.PI * 1.45);
          ctx.strokeStyle = glans;
          ctx.stroke();
        }
      }
      for (var j = 0; j < P.length; j++) {
        var p = P[j];
        var rest = 1 - p.t / 22;
        var R = p.r + p.t * 1.3;
        ctx.strokeStyle = rgba(k, 0.6 * rest);
        ctx.beginPath();
        ctx.arc(p.x, p.y, R, 0, TAU);
        ctx.stroke();
        ctx.fillStyle = rgba(k, 0.8 * rest);
        for (var s = 0; s < 6; s++) {
          var h = (s * TAU) / 6 + p.r;
          ctx.fillRect(p.x + Math.cos(h) * R * 1.35 - 1, p.y + Math.sin(h) * R * 1.35 - 1, 2, 2);
        }
      }
    },
    klik: function (e, x, y) {
      for (var i = 0; i < B.length; i++) {
        var dx = B[i].x - x;
        var dy = B[i].y - y;
        if (dx * dx + dy * dy < 8100) {
          plop(B[i]);
          B[i] = bel(e, true);
        }
      }
      for (var j = 0; j < 7; j++) {
        var nieuw = bel(e, false, x + rnd(-14, 14), y + rnd(-10, 10), rnd(2.5, 7));
        nieuw.ux = rnd(-1.5, 1.5);
        B.push(nieuw);
      }
      var max = Math.round(e.aantal(22000, 120) * 1.3);
      if (B.length > max) B.splice(0, B.length - max);
    },
  };
}
