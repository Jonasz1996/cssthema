/*
 * Mist: mistbanken drijven traag over het scherm, onderaan het dichtst. Rond de muis trekt de
 * mist open en blijft er een spoor achter dat langzaam weer dichtloopt; snel bewegen roert
 * erin en een klik blaast een gat. Past bij halloween, storm en zenburn.
 */
function () {
  var S = 4;
  var B = [];
  var G = [];
  var laag = null;
  var lc = null;
  var wolk = null;
  var gat = null;
  var deken = null;
  var w = 0;
  var h = 0;
  var lx = null;
  var ly = null;

  // een zachte vlek mist in de kleur van het effect, de deken die onderaan hangt, en een zwarte
  // vlek om gaten mee te maken
  function maakSprites(e) {
    var k = e.licht ? mix(e.kleur2, [105, 115, 130], 0.6) : e.kleur2;
    if (lc) {
      deken = lc.createLinearGradient(0, h * 0.4, 0, h);
      deken.addColorStop(0, rgba(k, 0));
      deken.addColorStop(0.6, rgba(k, 0.1));
      deken.addColorStop(1, rgba(k, 0.24));
    }
    wolk = document.createElement("canvas");
    wolk.width = 128;
    wolk.height = 128;
    var c = wolk.getContext("2d");
    var g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, rgba(k, 1));
    g.addColorStop(0.35, rgba(k, 0.55));
    g.addColorStop(0.7, rgba(k, 0.14));
    g.addColorStop(1, rgba(k, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
    if (gat) return;
    gat = document.createElement("canvas");
    gat.width = 64;
    gat.height = 64;
    c = gat.getContext("2d");
    g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(0.45, "rgba(0,0,0,0.75)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  }

  function bank(e, links) {
    var r = rnd(150, 330);
    return {
      x: links ? -r : Math.random() * (e.W + r * 2) - r,
      y: e.H * (1 - Math.pow(Math.random(), 1.7) * 0.95),
      r: r,
      vx: rnd(0.08, 0.3),
      a: rnd(0.07, 0.17),
      f: Math.random() * TAU,
      fs: rnd(0.004, 0.011),
      ux: 0,
      uy: 0,
    };
  }

  function prik(c, x, y, r, a) {
    c.globalAlpha = a;
    c.drawImage(gat, (x - r) / S, (y - r) / S, (r * 2) / S, (r * 2) / S);
  }

  return {
    laag: "achter",
    zicht: 0.8,
    fps: 30,
    kleur: [200, 210, 225],
    // de mist zelf: de kleur van het thema, vergrijsd
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? k : mix(k, [205, 210, 220], 0.55);
    },
    kleurWissel: maakSprites,
    maat: function (e) {
      // op een kwart van de resolutie: zachter en veel goedkoper
      w = Math.ceil(e.W / S);
      h = Math.ceil(e.H / S);
      if (!laag) laag = document.createElement("canvas");
      laag.width = w;
      laag.height = h;
      lc = laag.getContext("2d");
      maakSprites(e);
      var n = e.aantal(32000, 64);
      while (B.length < n) B.push(bank(e, false));
      B.length = n;
    },
    stap: function (e, dt) {
      var m = e.muis;
      var i;
      var n = 0;
      var demp = Math.pow(0.95, dt);
      for (i = 0; i < B.length; i++) {
        var b = B[i];
        b.f += b.fs * dt;
        if (m.binnen && m.snel > 2) {
          // roeren: een snelle muis neemt de mist in de buurt mee
          var dx = b.x - m.x;
          var dy = b.y - m.y;
          var bereik = b.r + 120;
          if (dx * dx + dy * dy < bereik * bereik) {
            b.ux += m.vx * 0.004 * dt;
            b.uy += m.vy * 0.004 * dt;
          }
        }
        b.ux *= demp;
        b.uy *= demp;
        b.x += (b.vx + b.ux) * dt;
        b.y += (Math.sin(b.f) * 0.06 + b.uy) * dt;
        if (b.x - b.r > e.W) B[i] = bank(e, true);
      }
      // het spoor van de muis: om de 70 pixels een gat dat weer dichtloopt
      if (!m.binnen) lx = null;
      else if (lx === null || (m.x - lx) * (m.x - lx) + (m.y - ly) * (m.y - ly) > 4900) {
        lx = m.x;
        ly = m.y;
        if (G.length < 16) G.push({ x: m.x, y: m.y, r: 115, a: 0.7, groei: 0, dooft: 0.97 });
      }
      for (i = 0; i < G.length; i++) {
        var g = G[i];
        g.r += g.groei * dt;
        g.a *= Math.pow(g.dooft, dt);
        if (g.a > 0.03) G[n++] = g;
      }
      G.length = n;
    },
    teken: function (e, ctx) {
      if (!lc) return;
      var m = e.muis;
      var i;
      lc.globalCompositeOperation = "source-over";
      lc.clearRect(0, 0, w, h);
      // de deken ademt traag
      lc.globalAlpha = 0.85 + 0.15 * Math.sin(e.t * 0.004);
      lc.fillStyle = deken;
      lc.fillRect(0, h * 0.4, w, h * 0.6);
      for (i = 0; i < B.length; i++) {
        var b = B[i];
        // een platte vlek: een bank, geen bol
        var r = (b.r * (1 + Math.sin(b.f * 1.3) * 0.08)) / S;
        lc.globalAlpha = b.a * (0.8 + 0.2 * Math.sin(b.f));
        lc.drawImage(wolk, b.x / S - r, b.y / S - r * 0.5, r * 2, r);
      }
      lc.globalCompositeOperation = "destination-out";
      if (m.binnen && !e.still) prik(lc, m.x, m.y, 130, 0.9);
      for (i = 0; i < G.length; i++) prik(lc, G[i].x, G[i].y, G[i].r, G[i].a);
      lc.globalAlpha = 1;
      lc.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, e.W, e.H);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(laag, 0, 0, w * S, h * S);
    },
    klik: function (e, x, y) {
      if (G.length < 20) G.push({ x: x, y: y, r: 60, a: 1, groei: 3.5, dooft: 0.965 });
    },
  };
}
