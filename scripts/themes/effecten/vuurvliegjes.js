/*
 * Vuurvliegjes: zachte lichtjes die rondzweven en knipperen. In de buurt van de muis vliegen
 * ze mee in een zwerm rond de cursor, een klik jaagt ze uiteen. Past bij bos.
 */
function () {
  var F = [];
  var sprite = null;

  function maakSprite(e) {
    sprite = document.createElement("canvas");
    sprite.width = 64;
    sprite.height = 64;
    var c = sprite.getContext("2d");
    var k = e.licht ? mix(e.kleur, ZWART, 0.35) : e.kleur;
    var g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, rgba(e.licht ? k : mix(k, WIT, 0.7), 1));
    g.addColorStop(0.12, rgba(k, 0.95));
    g.addColorStop(0.4, rgba(k, 0.28));
    g.addColorStop(1, rgba(k, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  }

  function vlieg(e) {
    return {
      x: Math.random() * e.W,
      y: Math.random() * e.H,
      a: Math.random() * TAU,
      v: rnd(0.25, 0.6),
      f: Math.random() * TAU,
      fs: rnd(0.03, 0.07),
      baan: Math.random() * TAU,
      r: rnd(25, 95),
      ux: 0,
      uy: 0,
      s: rnd(14, 26),
    };
  }

  return {
    laag: "achter",
    zicht: 1,
    kleur: [215, 255, 110],
    kleurWissel: maakSprite,
    maat: function (e) {
      if (!sprite) maakSprite(e);
      var n = e.aantal(24000, 90);
      while (F.length < n) F.push(vlieg(e));
      F.length = n;
    },
    stap: function (e, dt) {
      var m = e.muis;
      var demp = Math.pow(0.93, dt);
      for (var i = 0; i < F.length; i++) {
        var p = F[i];
        p.a += (Math.random() - 0.5) * 0.3 * dt;
        p.f += p.fs * dt;
        var vx = Math.cos(p.a) * p.v;
        var vy = Math.sin(p.a) * p.v;
        if (m.binnen) {
          var dx = m.x - p.x;
          var dy = m.y - p.y;
          var d = Math.sqrt(dx * dx + dy * dy);
          if (d < 280) {
            // naar een eigen plek in een baan rond de muis
            var hoek = e.t * 0.025 + p.baan;
            var k = (1 - d / 280) * 0.045;
            vx += (m.x + Math.cos(hoek) * p.r - p.x) * k;
            vy += (m.y + Math.sin(hoek) * p.r * 0.75 - p.y) * k;
          }
        }
        p.ux *= demp;
        p.uy *= demp;
        p.x += (vx + p.ux) * dt;
        p.y += (vy + p.uy) * dt;
        if (p.x < -30) p.x = e.W + 30;
        else if (p.x > e.W + 30) p.x = -30;
        if (p.y < -30) p.y = e.H + 30;
        else if (p.y > e.H + 30) p.y = -30;
      }
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      ctx.globalCompositeOperation = e.licht ? "source-over" : "lighter";
      for (var i = 0; i < F.length; i++) {
        var p = F[i];
        var g = Math.sin(p.f);
        g = g > 0 ? g * g : 0;
        var s = p.s * (0.7 + 0.5 * g);
        ctx.globalAlpha = 0.15 + 0.85 * g;
        ctx.drawImage(sprite, p.x - s / 2, p.y - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    },
    klik: function (e, x, y) {
      for (var i = 0; i < F.length; i++) {
        var p = F[i];
        var dx = p.x - x;
        var dy = p.y - y;
        var d = Math.sqrt(dx * dx + dy * dy) || 1;
        if (d < 320) {
          var k = 1 - d / 320;
          p.ux += (dx / d) * k * 9;
          p.uy += (dy / d) * k * 9;
        }
      }
    },
  };
}
