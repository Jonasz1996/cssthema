/*
 * Regen: schuine regenstrepen met spatjes. Boven de muis hangt een onzichtbare paraplu waarop
 * de druppels uiteenspatten, de muis bepaalt de wind en een klik naast een knop of link laat
 * de bliksem inslaan. Past bij storm en tokyonight.
 */
function () {
  var D = [];
  var S = [];
  var wind = -1;
  var bliksem = null;
  var flits = 0;

  function druppel(e, boven) {
    var z = rnd(0.35, 1);
    return {
      x: rnd(-0.1, 1.1) * e.W,
      y: boven ? -rnd(10, e.H * 0.3) : Math.random() * e.H,
      z: z,
      v: 8 + z * 10,
      l: 7 + z * 15,
    };
  }

  function spat(x, y, n, k) {
    for (var i = 0; i < n && S.length < 300; i++) {
      S.push({ x: x, y: y, vx: rnd(-1.8, 1.8) * k, vy: -rnd(1, 3.2) * k, l: 0, L: rnd(12, 22) });
    }
  }

  // een gekartelde lijn van boven naar het klikpunt (middelpunt-verschuiving)
  function flitsPad(x, y) {
    var pts = [[x + rnd(-80, 80), -10], [x, y]];
    for (var ronde = 0; ronde < 5; ronde++) {
      var nieuw = [pts[0]];
      for (var i = 1; i < pts.length; i++) {
        var a = pts[i - 1];
        var b = pts[i];
        var lang = Math.abs(b[1] - a[1]);
        nieuw.push([(a[0] + b[0]) / 2 + rnd(-0.25, 0.25) * lang, (a[1] + b[1]) / 2], b);
      }
      pts = nieuw;
    }
    return pts;
  }

  function lijn(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }

  return {
    laag: "achter",
    zicht: 0.85,
    kleur: [170, 195, 235],
    kleur2: function () {
      return WIT;
    },
    maat: function (e) {
      var n = e.aantal(3300, 520);
      while (D.length < n) D.push(druppel(e, false));
      D.length = n;
    },
    stap: function (e, dt) {
      var m = e.muis;
      var i;
      var doel = m.binnen ? (m.x / e.W - 0.5) * -4 : -1;
      wind += (doel - wind) * (1 - Math.pow(0.98, dt));
      var R = 64;
      for (i = 0; i < D.length; i++) {
        var d = D[i];
        d.x += wind * d.z * dt;
        d.y += d.v * dt;
        if (m.binnen) {
          // de paraplu: een koepel net boven de cursor
          var dx = d.x - m.x;
          var dy = d.y - (m.y + 10);
          if (dy < 0 && dy > -R && dx * dx + dy * dy < R * R) {
            spat(d.x, d.y, 2, 0.8 + d.z * 0.4);
            D[i] = druppel(e, true);
            continue;
          }
        }
        if (d.y > e.H) {
          if (Math.random() < 0.25) spat(d.x, e.H - 2, 1, 0.6);
          D[i] = druppel(e, true);
        } else if (d.x < -40) d.x += e.W + 80;
        else if (d.x > e.W + 40) d.x -= e.W + 80;
      }
      var w = 0;
      for (i = 0; i < S.length; i++) {
        var s = S[i];
        s.l += dt;
        if (s.l > s.L) continue;
        s.vy += 0.22 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        S[w++] = s;
      }
      S.length = w;
      if (bliksem) {
        bliksem.l += dt;
        if (bliksem.l > 16) bliksem = null;
      }
      flits *= Math.pow(0.86, dt);
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      var k = e.licht ? mix(e.kleur, ZWART, 0.45) : mix(e.kleur, WIT, 0.35);
      var i;
      if (flits > 0.02) {
        ctx.fillStyle = rgba(e.licht ? WIT : e.kleur2, flits * 0.1);
        ctx.fillRect(0, 0, e.W, e.H);
      }
      ctx.lineCap = "round";
      for (var laag = 0; laag < 2; laag++) {
        ctx.strokeStyle = rgba(k, laag ? 0.6 : 0.32);
        ctx.lineWidth = laag ? 1.3 : 1;
        ctx.beginPath();
        for (i = 0; i < D.length; i++) {
          var d = D[i];
          if ((d.z > 0.68 ? 1 : 0) !== laag) continue;
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x - wind * d.z * (d.l / d.v), d.y - d.l);
        }
        ctx.stroke();
      }
      ctx.fillStyle = rgba(k, 0.7);
      for (i = 0; i < S.length; i++) {
        ctx.globalAlpha = 1 - S[i].l / S[i].L;
        ctx.fillRect(S[i].x - 0.8, S[i].y - 0.8, 1.6, 1.6);
      }
      ctx.globalAlpha = 1;
      if (bliksem) {
        var a = 1 - bliksem.l / 16;
        ctx.lineJoin = "round";
        ctx.strokeStyle = rgba(e.kleur2, a * 0.35);
        ctx.lineWidth = 6;
        lijn(ctx, bliksem.pts);
        ctx.strokeStyle = rgba(e.licht ? mix(k, ZWART, 0.3) : WIT, a);
        ctx.lineWidth = 1.8;
        lijn(ctx, bliksem.pts);
      }
    },
    klik: function (e, x, y, doel) {
      if (bedienbaar(doel)) {
        spat(x, y, 6, 1);
        return;
      }
      bliksem = { pts: flitsPad(x, y), l: 0 };
      flits = 1;
    },
  };
}
