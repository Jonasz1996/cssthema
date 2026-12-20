/*
 * Hexagon: een fijn raster van zeshoeken dat oplicht rond de muis en langzaam uitdooft, met
 * hier en daar een glinstering. Een klik zendt een golf door het raster. Past bij cyberpunk.
 */
function () {
  var R = 22;
  var X = [];
  var Y = [];
  var I = null;
  var actief = null;
  var A = [];
  var basis = null;
  var golven = [];
  var glint = 0;
  var CO = [];
  var SI = [];
  for (var hoek = 0; hoek < 6; hoek++) {
    CO.push(Math.cos((Math.PI / 3) * hoek - Math.PI / 6));
    SI.push(Math.sin((Math.PI / 3) * hoek - Math.PI / 6));
  }

  function zeshoek(c, x, y, r) {
    c.moveTo(x + r * CO[0], y + r * SI[0]);
    for (var q = 1; q < 6; q++) c.lineTo(x + r * CO[q], y + r * SI[q]);
    c.closePath();
  }

  // het vaste raster één keer tekenen; elk beeld kopieert het en tekent alleen wat oplicht
  function bouwBasis(e) {
    if (!basis) basis = document.createElement("canvas");
    basis.width = Math.round(e.W * e.dpr);
    basis.height = Math.round(e.H * e.dpr);
    var c = basis.getContext("2d");
    c.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
    c.clearRect(0, 0, e.W, e.H);
    c.strokeStyle = rgba(e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur, e.licht ? 0.14 : 0.1);
    c.lineWidth = 1;
    c.beginPath();
    for (var i = 0; i < X.length; i++) zeshoek(c, X[i], Y[i], R * 0.92);
    c.stroke();
  }

  function zet(i, v) {
    if (v <= I[i]) return;
    I[i] = v;
    if (!actief[i]) {
      actief[i] = 1;
      A.push(i);
    }
  }

  return {
    laag: "achter",
    zicht: 0.9,
    kleur: [0, 235, 255],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [255, 70, 200] : mix(k, WIT, 0.55);
    },
    kleurWissel: bouwBasis,
    maat: function (e) {
      var bw = Math.sqrt(3) * R;
      var bh = 1.5 * R;
      X = [];
      Y = [];
      for (var rij = 0; rij * bh < e.H + R; rij++) {
        for (var x = rij % 2 ? bw / 2 : 0; x < e.W + bw; x += bw) {
          X.push(x);
          Y.push(rij * bh);
        }
      }
      I = new Float32Array(X.length);
      actief = new Uint8Array(X.length);
      A = [];
      bouwBasis(e);
    },
    stap: function (e, dt) {
      var m = e.muis;
      var i;
      var j;
      var demp = Math.pow(0.935, dt);
      var w = 0;
      for (j = 0; j < A.length; j++) {
        i = A[j];
        I[i] *= demp;
        if (I[i] < 0.02) {
          I[i] = 0;
          actief[i] = 0;
        } else A[w++] = i;
      }
      A.length = w;
      if (m.binnen) {
        for (i = 0; i < X.length; i++) {
          var dx = X[i] - m.x;
          var dy = Y[i] - m.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 14400) {
            var k = 1 - Math.sqrt(d2) / 120;
            zet(i, k * k);
          }
        }
      }
      glint -= dt;
      if (glint <= 0 && X.length) {
        zet(Math.floor(Math.random() * X.length), rnd(0.3, 0.7));
        glint = rnd(4, 14);
      }
      w = 0;
      for (j = 0; j < golven.length; j++) {
        var g = golven[j];
        g.r += 7 * dt;
        var sterk = 0.85 * (1 - g.r / g.max);
        if (sterk <= 0.05) continue;
        golven[w++] = g;
        for (i = 0; i < X.length; i++) {
          var gx = X[i] - g.x;
          var gy = Y[i] - g.y;
          if (Math.abs(Math.sqrt(gx * gx + gy * gy) - g.r) < R) zet(i, sterk);
        }
      }
      golven.length = w;
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      if (basis) ctx.drawImage(basis, 0, 0, e.W, e.H);
      var k = e.licht ? mix(e.kleur, ZWART, 0.3) : e.kleur;
      var k2 = e.licht ? mix(e.kleur2, ZWART, 0.3) : e.kleur2;
      ctx.lineWidth = 1.2;
      for (var j = 0; j < A.length; j++) {
        var i = A[j];
        var v = I[i];
        ctx.beginPath();
        zeshoek(ctx, X[i], Y[i], R * 0.92);
        ctx.fillStyle = rgba(k, v * 0.22);
        ctx.fill();
        ctx.strokeStyle = rgba(v > 0.75 ? k2 : k, Math.min(1, v * 1.1));
        ctx.stroke();
      }
    },
    klik: function (e, x, y) {
      if (golven.length < 4) golven.push({ x: x, y: y, r: 0, max: Math.sqrt(e.W * e.W + e.H * e.H) * 0.6 });
    },
  };
}
