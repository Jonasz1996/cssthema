/*
 * Vissen: een school visjes zwemt rond en blijft bij elkaar. Voor de muis schieten ze weg, en
 * een klik strooit wat voer waar ze op afkomen en van eten. Past bij oceaan en koraal.
 */
function () {
  var V = [];
  var K = [];
  var C = [];

  function vis(e) {
    var h = Math.random() * TAU;
    return {
      x: Math.random() * e.W,
      y: Math.random() * e.H,
      vx: Math.cos(h) * 1.2,
      vy: Math.sin(h) * 1.2,
      hx: Math.cos(h),
      hy: Math.sin(h),
      s: rnd(0.7, 1.3),
      f: Math.random() * TAU,
      schrik: 0,
      bont: Math.random() < 0.18,
    };
  }

  return {
    laag: "achter",
    zicht: 0.9,
    kleur: [140, 205, 240],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [255, 160, 110] : mix(k, WIT, 0.55);
    },
    maat: function (e) {
      var n = e.aantal(20000, 80);
      while (V.length < n) V.push(vis(e));
      V.length = n;
      for (var i = 0; i < V.length; i++) {
        if (V[i].x > e.W || V[i].y > e.H) {
          V[i].x = Math.random() * e.W;
          V[i].y = Math.random() * e.H;
        }
      }
    },
    stap: function (e, dt) {
      var m = e.muis;
      var i;
      var j;
      var dx;
      var dy;
      var d2;
      var d;
      var w = 0;
      // het voer zakt langzaam
      for (i = 0; i < K.length; i++) {
        var kr = K[i];
        kr.l += dt;
        kr.y += 0.35 * dt;
        kr.x += Math.sin(kr.l * 0.05 + kr.f) * 0.2 * dt;
        if (kr.l < 900 && kr.y < e.H + 6) K[w++] = kr;
      }
      K.length = w;
      w = 0;
      for (i = 0; i < C.length; i++) {
        C[i].r += 0.9 * dt;
        if (C[i].r < 24) C[w++] = C[i];
      }
      C.length = w;
      var demp = Math.pow(0.96, dt);
      var wend = 1 - Math.pow(0.8, dt);
      for (i = 0; i < V.length; i++) {
        var p = V[i];
        var ax = (Math.random() - 0.5) * 0.06;
        var ay = (Math.random() - 0.5) * 0.06;
        var cx = 0;
        var cy = 0;
        var mvx = 0;
        var mvy = 0;
        var n = 0;
        // de school: bij elkaar blijven, dezelfde kant op, en niet tegen elkaar aan
        for (j = 0; j < V.length; j++) {
          if (j === i) continue;
          var q = V[j];
          dx = q.x - p.x;
          dy = q.y - p.y;
          d2 = dx * dx + dy * dy;
          if (d2 > 4900) continue;
          n++;
          cx += q.x;
          cy += q.y;
          mvx += q.vx;
          mvy += q.vy;
          if (d2 < 900 && d2 > 0.01) {
            d = Math.sqrt(d2);
            ax -= (dx / d) * (1 - d / 30) * 0.14;
            ay -= (dy / d) * (1 - d / 30) * 0.14;
          }
        }
        if (n) {
          ax += (cx / n - p.x) * 0.0009 + (mvx / n - p.vx) * 0.035;
          ay += (cy / n - p.y) * 0.0009 + (mvy / n - p.vy) * 0.035;
        }
        // binnen het venster blijven
        if (p.x < 60) ax += (60 - p.x) * 0.002;
        else if (p.x > e.W - 60) ax -= (p.x - e.W + 60) * 0.002;
        if (p.y < 60) ay += (60 - p.y) * 0.002;
        else if (p.y > e.H - 60) ay -= (p.y - e.H + 60) * 0.002;
        // het dichtste kruimeltje voer
        var voer = -1;
        var vd2 = 67600;
        for (j = 0; j < K.length; j++) {
          dx = K[j].x - p.x;
          dy = K[j].y - p.y;
          d2 = dx * dx + dy * dy;
          if (d2 < vd2) {
            vd2 = d2;
            voer = j;
          }
        }
        if (voer >= 0) {
          if (vd2 < 64) {
            K.splice(voer, 1);
            p.schrik = Math.max(p.schrik, 0.5);
          } else {
            d = Math.sqrt(vd2);
            ax += ((K[voer].x - p.x) / d) * 0.1;
            ay += ((K[voer].y - p.y) / d) * 0.1;
            p.schrik = Math.max(p.schrik, 0.25);
          }
        }
        // weg van de muis; met voer in de buurt durven ze dichter
        if (m.binnen) {
          var bang = voer >= 0 ? 55 : 140;
          dx = p.x - m.x;
          dy = p.y - m.y;
          d2 = dx * dx + dy * dy;
          if (d2 < bang * bang) {
            d = Math.sqrt(d2) || 1;
            var k = 1 - d / bang;
            ax += (dx / d) * k * 0.55;
            ay += (dy / d) * k * 0.55;
            p.schrik = Math.max(p.schrik, k);
          }
        }
        p.vx += ax * dt;
        p.vy += ay * dt;
        var v = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 0.001;
        var vmax = (1.3 + p.schrik * 3.4) * (0.75 + p.s * 0.25);
        var vdoel = v > vmax ? vmax : v < 0.7 ? 0.7 : v;
        p.vx *= vdoel / v;
        p.vy *= vdoel / v;
        p.schrik *= demp;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        // de staart slaat sneller naarmate hij harder zwemt; de kop draait rustig mee
        p.f += (0.1 + vdoel * 0.16) * dt;
        p.hx += (p.vx / vdoel - p.hx) * wend;
        p.hy += (p.vy / vdoel - p.hy) * wend;
        var hl = Math.sqrt(p.hx * p.hx + p.hy * p.hy) || 1;
        p.hx /= hl;
        p.hy /= hl;
      }
    },
    teken: function (e, ctx) {
      var i;
      ctx.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
      ctx.clearRect(0, 0, e.W, e.H);
      var k1 = e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur;
      var k2 = e.licht ? mix(e.kleur2, ZWART, 0.35) : e.kleur2;
      ctx.fillStyle = rgba(k2, 0.85);
      for (i = 0; i < K.length; i++) ctx.fillRect(K[i].x - 1.3, K[i].y - 1.3, 2.6, 2.6);
      ctx.lineWidth = 1;
      for (i = 0; i < C.length; i++) {
        ctx.strokeStyle = rgba(k2, (1 - C[i].r / 24) * 0.6);
        ctx.beginPath();
        ctx.arc(C[i].x, C[i].y, C[i].r, 0, TAU);
        ctx.stroke();
      }
      var s1 = rgba(k1, 1);
      var s2 = rgba(k2, 1);
      for (i = 0; i < V.length; i++) {
        var p = V[i];
        var L = 8.5 * p.s;
        var slag = Math.sin(p.f) * L * 0.3;
        // de neus wijst langs de x-as: draaien en verplaatsen in één keer
        ctx.setTransform(e.dpr * p.hx, e.dpr * p.hy, -e.dpr * p.hy, e.dpr * p.hx, e.dpr * p.x, e.dpr * p.y);
        ctx.globalAlpha = (e.licht ? 0.5 : 0.42) + p.s * 0.32;
        ctx.fillStyle = p.bont ? s2 : s1;
        ctx.beginPath();
        ctx.moveTo(L, 0);
        ctx.quadraticCurveTo(L * 0.15, -L * 0.5, -L * 0.62, 0);
        ctx.quadraticCurveTo(L * 0.15, L * 0.5, L, 0);
        ctx.moveTo(-L * 0.5, 0);
        ctx.lineTo(-L * 1.12, -L * 0.36 + slag);
        ctx.lineTo(-L * 0.95, slag);
        ctx.lineTo(-L * 1.12, L * 0.36 + slag);
        ctx.closePath();
        ctx.fill();
      }
      ctx.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
      ctx.globalAlpha = 1;
    },
    klik: function (e, x, y) {
      for (var i = 0; i < 5 && K.length < 30; i++) {
        K.push({ x: x + rnd(-14, 14), y: y + rnd(-10, 10), l: 0, f: Math.random() * TAU });
      }
      if (C.length < 6) C.push({ x: x, y: y, r: 3 });
    },
  };
}
