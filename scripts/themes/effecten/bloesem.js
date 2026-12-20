/*
 * Bloesem: sakurablaadjes dwarrelen naar beneden en draaien om hun as. De muis maakt wind en
 * een kleine draaikolk, een klik blaast ze in het rond. Past bij sakura.
 */
function () {
  var B = [];

  function blad(e, boven) {
    var vr = rnd(-0.03, 0.03);
    return {
      x: rnd(-0.1, 1.05) * e.W,
      y: boven ? -rnd(10, 80) : Math.random() * e.H,
      s: rnd(5.5, 10.5),
      rot: Math.random() * TAU,
      vr: vr,
      vr0: vr,
      flip: Math.random() * TAU,
      vf: rnd(0.02, 0.05),
      vy: rnd(0.45, 1.05),
      vx: rnd(0.15, 0.6),
      ux: 0,
      uy: 0,
      tint: Math.random(),
    };
  }

  return {
    laag: "achter",
    zicht: 0.95,
    kleur: [255, 183, 213],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [255, 230, 240] : mix(k, WIT, 0.55);
    },
    maat: function (e) {
      var n = e.aantal(19000, 120);
      while (B.length < n) B.push(blad(e, false));
      B.length = n;
    },
    stap: function (e, dt) {
      var m = e.muis;
      var demp = Math.pow(0.95, dt);
      var bries = 0.55 + Math.sin(e.t * 0.003) * 0.35;
      for (var i = 0; i < B.length; i++) {
        var p = B[i];
        if (m.binnen) {
          var dx = p.x - m.x;
          var dy = p.y - m.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 32400) {
            // wegduwen, de beweging van de muis meegeven, en een draaikolk rond de cursor
            var d = Math.sqrt(d2) || 1;
            var k = 1 - d / 180;
            p.ux += ((dx / d) * 0.25 - (dy / d) * 0.35 + m.vx * 0.05) * k * dt;
            p.uy += ((dy / d) * 0.25 + (dx / d) * 0.35 + m.vy * 0.05) * k * dt;
          }
        }
        p.ux *= demp;
        p.uy *= demp;
        p.vr += (p.vr0 - p.vr) * 0.02 * dt;
        p.rot += p.vr * dt;
        p.flip += p.vf * dt;
        p.x += (p.vx * bries + p.ux + Math.sin(p.flip * 0.5) * 0.35) * dt;
        p.y += (p.vy + p.uy) * dt;
        if (p.y > e.H + 20 || p.x > e.W + 40 || p.y < -140 || p.x < -90) B[i] = blad(e, true);
      }
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      var k1 = e.licht ? mix(e.kleur, ZWART, 0.15) : e.kleur;
      var k2 = e.licht ? mix(e.kleur2, ZWART, 0.1) : e.kleur2;
      for (var i = 0; i < B.length; i++) {
        var p = B[i];
        var s = p.s;
        var plat = Math.abs(Math.cos(p.flip));
        ctx.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, 0.25 + 0.75 * plat);
        ctx.fillStyle = rgba(mix(k1, k2, p.tint * 0.6), 0.7 + 0.3 * plat);
        ctx.beginPath();
        ctx.moveTo(0, s);
        ctx.bezierCurveTo(s * 0.95, s * 0.55, s * 0.7, -s * 0.75, s * 0.18, -s * 0.95);
        ctx.lineTo(0, -s * 0.7);
        ctx.lineTo(-s * 0.18, -s * 0.95);
        ctx.bezierCurveTo(-s * 0.7, -s * 0.75, -s * 0.95, s * 0.55, 0, s);
        ctx.fill();
      }
      ctx.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
    },
    klik: function (e, x, y) {
      for (var i = 0; i < B.length; i++) {
        var p = B[i];
        var dx = p.x - x;
        var dy = p.y - y;
        var d2 = dx * dx + dy * dy;
        if (d2 < 90000) {
          var d = Math.sqrt(d2) || 1;
          var k = 1 - d / 300;
          p.ux += ((dx / d) * 6 - (dy / d) * 4) * k;
          p.uy += ((dy / d) * 6 + (dx / d) * 4) * k - k * 2;
          p.vr += rnd(-0.12, 0.12) * k;
        }
      }
    },
  };
}
