/*
 * Spoor: een komeetstaart van lichtjes achter de muisaanwijzer en een kring met sterretjes bij
 * elke klik. Ligt boven de pagina (klikken gaan er gewoon door) en tekent alleen terwijl er
 * iets beweegt. Past bij elke kleurvariant.
 */
function () {
  var P = [];
  var K = [];
  var lx = null;
  var ly = null;

  function deeltje(x, y, vx, vy, L) {
    return { x: x, y: y, vx: vx, vy: vy, l: 0, L: L, r: rnd(1.6, 3.6), h: Math.random() };
  }

  return {
    laag: "voor",
    zicht: 0.9,
    kleur: [140, 200, 255],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [255, 150, 230] : mix(k, WIT, 0.6);
    },
    bewegen: function (e, x, y) {
      if (lx === null) {
        lx = x;
        ly = y;
        return;
      }
      var dx = x - lx;
      var dy = y - ly;
      var d = Math.sqrt(dx * dx + dy * dy) || 1;
      var n = Math.min(10, Math.floor(d / 6));
      for (var i = 1; i <= n; i++) {
        var f = i / n;
        P.push(
          deeltje(lx + dx * f, ly + dy * f, rnd(-0.6, 0.6) - (dx / d) * 0.4, rnd(-0.6, 0.6) - (dy / d) * 0.4, rnd(22, 46)),
        );
      }
      lx = x;
      ly = y;
      if (P.length > 300) P.splice(0, P.length - 300);
    },
    stap: function (e, dt) {
      if (!e.muis.binnen) lx = ly = null;
      var w = 0;
      for (var i = 0; i < P.length; i++) {
        var p = P[i];
        p.l += dt;
        if (p.l > p.L) continue;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 0.015 * dt;
        P[w++] = p;
      }
      P.length = w;
      w = 0;
      for (var j = 0; j < K.length; j++) {
        K[j].r += 2.4 * dt;
        if (K[j].r < 46) K[w++] = K[j];
      }
      K.length = w;
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      if (!P.length && !K.length) return;
      ctx.globalCompositeOperation = e.licht ? "source-over" : "lighter";
      var k = e.licht ? mix(e.kleur, ZWART, 0.35) : e.kleur;
      var k2 = e.licht ? mix(e.kleur2, ZWART, 0.35) : e.kleur2;
      for (var i = 0; i < P.length; i++) {
        var p = P[i];
        var q = p.l / p.L;
        ctx.fillStyle = rgba(mix(k, k2, p.h), (1 - q) * 0.95);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (1 - q * 0.7), 0, TAU);
        ctx.fill();
      }
      ctx.lineWidth = 2;
      for (var j = 0; j < K.length; j++) {
        ctx.strokeStyle = rgba(k2, (1 - K[j].r / 46) * 0.8);
        ctx.beginPath();
        ctx.arc(K[j].x, K[j].y, K[j].r, 0, TAU);
        ctx.stroke();
      }
      ctx.globalCompositeOperation = "source-over";
    },
    klik: function (e, x, y) {
      K.push({ x: x, y: y, r: 4 });
      for (var i = 0; i < 14; i++) {
        var h = (i / 14) * TAU;
        var v = rnd(1.5, 3.2);
        P.push(deeltje(x, y, Math.cos(h) * v, Math.sin(h) * v, rnd(26, 40)));
      }
    },
    slaapt: function () {
      return !P.length && !K.length;
    },
    stopt: function () {
      P.length = 0;
      K.length = 0;
      lx = ly = null;
    },
  };
}
