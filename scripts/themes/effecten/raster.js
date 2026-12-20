/*
 * Synthwave-raster: een neonvloer die naar je toe schuift onder een gestreepte zon. Het
 * verdwijnpunt volgt de muis, snel bewegen geeft gas en een klik stuurt een lichtpuls over de
 * vloer. Past bij synthwave.
 */
function () {
  var N = 22;
  var vx = 0;
  var fase = 0;
  var pulsen = [];

  return {
    laag: "achter",
    zicht: 0.75,
    kleur: [255, 70, 200],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [255, 205, 90] : mix(k, [255, 210, 100], 0.65);
    },
    maat: function (e, eerste) {
      if (eerste) vx = e.W / 2;
    },
    stap: function (e, dt) {
      var m = e.muis;
      var tx = e.W / 2 + (m.binnen ? (m.x - e.W / 2) * 0.3 : 0);
      vx += (tx - vx) * (1 - Math.pow(0.96, dt));
      fase = (fase + 0.01 * dt * (1 + Math.min(m.snel, 40) / 12)) % 1;
      var w = 0;
      for (var i = 0; i < pulsen.length; i++) {
        pulsen[i] -= 0.35 * dt;
        if (pulsen[i] > 0.6) pulsen[w++] = pulsen[i];
      }
      pulsen.length = w;
    },
    teken: function (e, ctx) {
      var W = e.W;
      var H = e.H;
      var hor = Math.round(H * 0.62);
      var k = e.licht ? mix(e.kleur, ZWART, 0.3) : e.kleur;
      var k2 = e.kleur2;
      var i;
      ctx.clearRect(0, 0, W, H);
      // de zon, met strepen eruit gesneden
      var zr = Math.min(W, H) * 0.18;
      var zy = hor - zr * 0.25;
      var g = ctx.createLinearGradient(0, zy - zr, 0, zy + zr);
      g.addColorStop(0, rgba(k2, 0.95));
      g.addColorStop(1, rgba(k, 0.9));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(vx, zy, zr, 0, TAU);
      ctx.fill();
      for (i = 0; i < 7; i++) ctx.clearRect(vx - zr - 1, zy + zr * (0.02 + i * 0.14), zr * 2 + 2, 1.5 + i * 1.3);
      ctx.clearRect(0, hor, W, H - hor);
      // gloed op de horizon
      var hg = ctx.createLinearGradient(0, hor - 50, 0, hor + 24);
      hg.addColorStop(0, rgba(k, 0));
      hg.addColorStop(0.7, rgba(k, 0.4));
      hg.addColorStop(1, rgba(k, 0));
      ctx.fillStyle = hg;
      ctx.fillRect(0, hor - 50, W, 74);
      // lengtelijnen naar het verdwijnpunt
      var vg = ctx.createLinearGradient(0, hor, 0, H);
      vg.addColorStop(0, rgba(k, 0));
      vg.addColorStop(0.25, rgba(k, 0.5));
      vg.addColorStop(1, rgba(k, 0.95));
      ctx.strokeStyle = vg;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      var stap = (W / 12) * 1.6;
      for (i = -18; i <= 18; i++) {
        ctx.moveTo(vx, hor);
        ctx.lineTo(vx + i * stap, H);
      }
      ctx.stroke();
      // dwarslijnen die naar je toe schuiven
      for (i = 1; i <= N; i++) {
        var D = i - fase;
        if (D < 0.15) continue;
        var y = hor + (H - hor) / D;
        if (y > H + 2) continue;
        var a = Math.pow(1 - D / N, 1.6);
        ctx.strokeStyle = rgba(k, 0.9 * a);
        ctx.lineWidth = 1 + a;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
      ctx.lineWidth = 3;
      for (i = 0; i < pulsen.length; i++) {
        var yp = hor + (H - hor) / pulsen[i];
        ctx.strokeStyle = rgba(k2, Math.pow(1 - pulsen[i] / N, 0.8));
        ctx.beginPath();
        ctx.moveTo(0, yp);
        ctx.lineTo(W, yp);
        ctx.stroke();
      }
    },
    klik: function () {
      if (pulsen.length < 6) pulsen.push(N);
    },
  };
}
