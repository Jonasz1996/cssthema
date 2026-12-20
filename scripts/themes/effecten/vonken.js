/*
 * Vonken: gloeiende vonken stijgen op van onderaan en flakkeren. Rond de muis wervelen ze in de
 * warmte, een snelle beweging trekt een vonkenspoor en een klik geeft een vonkenregen. Past bij
 * vulkaan en amber.
 */
function () {
  var P = [];
  var MAX = 420;
  var aanvoer = 0;
  var spoor = 0;
  var TINTEN = 6;
  var sprites = [];

  // een gloeiende vonk per tint, van wit-geel (net geboren) naar de kleur van het effect
  function maakSprites(e) {
    sprites = [];
    var k = e.licht ? mix(e.kleur, ZWART, 0.25) : e.kleur;
    var k2 = e.licht ? e.kleur : e.kleur2;
    for (var i = 0; i < TINTEN; i++) {
      var c = mix(k2, k, i / (TINTEN - 1));
      var s = document.createElement("canvas");
      s.width = 32;
      s.height = 32;
      var sc = s.getContext("2d");
      var g = sc.createRadialGradient(16, 16, 0, 16, 16, 16);
      g.addColorStop(0, rgba(mix(c, WIT, 0.3), 1));
      g.addColorStop(0.22, rgba(c, 0.95));
      g.addColorStop(0.32, rgba(c, 0.22));
      g.addColorStop(1, rgba(c, 0));
      sc.fillStyle = g;
      sc.fillRect(0, 0, 32, 32);
      sprites.push(s);
    }
  }

  function vonk(x, y, vx, vy, L) {
    return { x: x, y: y, vx: vx, vy: vy, l: 0, L: L, r: rnd(0.7, 2.1), f: Math.random() * TAU };
  }

  function vul(e) {
    P = [];
    var n = e.aantal(7000, 260);
    for (var i = 0; i < n; i++) {
      var v = vonk(Math.random() * e.W, Math.random() * e.H, rnd(-0.3, 0.3), -rnd(0.7, 2.2), rnd(160, 360));
      v.l = Math.random() * v.L * 0.8;
      P.push(v);
    }
  }

  return {
    laag: "achter",
    zicht: 0.95,
    kleur: [255, 110, 30],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [255, 236, 170] : mix(k, [255, 240, 190], 0.6);
    },
    kleurWissel: maakSprites,
    maat: function (e, eerste) {
      if (!sprites.length) maakSprites(e);
      if (eerste) vul(e);
    },
    stap: function (e, dt) {
      var m = e.muis;
      var i;
      // aanvoer van onderaan: gemiddeld zoveel als er bij een levensduur van 260 beelden horen
      aanvoer += (e.aantal(7000, 260) / 260) * dt;
      while (aanvoer >= 1) {
        aanvoer -= 1;
        if (P.length < MAX) P.push(vonk(Math.random() * e.W, e.H + 6, rnd(-0.3, 0.3), -rnd(0.7, 2.2), rnd(160, 360)));
      }
      // een vonkenspoor achter een snelle muis
      if (m.binnen && m.snel > 3) {
        spoor += Math.min(4, m.snel / 8) * dt;
        while (spoor >= 1) {
          spoor -= 1;
          if (P.length < MAX) {
            P.push(vonk(m.x, m.y, -m.vx * 0.15 + rnd(-0.8, 0.8), -m.vy * 0.15 + rnd(-1.2, 0.2), rnd(40, 90)));
          }
        }
      } else spoor = 0;
      var demp = Math.pow(0.985, dt);
      var w = 0;
      for (i = 0; i < P.length; i++) {
        var p = P[i];
        p.l += dt;
        if (p.l > p.L || p.y < -30) continue;
        p.vy -= 0.006 * dt;
        p.vx += Math.sin(p.f + p.l * 0.06) * 0.012 * dt;
        if (m.binnen) {
          var dx = p.x - m.x;
          var dy = p.y - m.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 25600) {
            // warmte rond de muis: een draaikolk die omhoog trekt
            var d = Math.sqrt(d2) || 1;
            var k = 1 - d / 160;
            p.vx += ((-dy / d) * 0.22 + (dx / d) * 0.05) * k * dt;
            p.vy += ((dx / d) * 0.22 - 0.1) * k * dt;
          }
        }
        p.vx *= demp;
        p.vy *= demp;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        P[w++] = p;
      }
      P.length = w;
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      ctx.globalCompositeOperation = e.licht ? "source-over" : "lighter";
      for (var i = 0; i < P.length; i++) {
        var p = P[i];
        var q = p.l / p.L;
        var a = (1 - q) * (0.65 + 0.35 * Math.sin(p.f + p.l * 0.35));
        var s = p.r * 6.4 * (1 - q * 0.3);
        ctx.globalAlpha = a;
        ctx.drawImage(sprites[Math.min(TINTEN - 1, Math.floor((q / 0.25) * (TINTEN - 1)))], p.x - s / 2, p.y - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    },
    klik: function (e, x, y) {
      for (var i = 0; i < 40 && P.length < MAX; i++) {
        var h = Math.random() * TAU;
        var v = rnd(1.5, 6);
        P.push(vonk(x, y, Math.cos(h) * v, Math.sin(h) * v - 1, rnd(45, 100)));
      }
    },
  };
}
