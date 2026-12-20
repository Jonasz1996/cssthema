/*
 * Stroming: honderden deeltjes volgen een onzichtbare stroming en laten een zijden spoor na dat
 * langzaam uitdooft. Rond de muis draait de stroom in een kolk die met haar beweging meegaat, en
 * een klik blaast de deeltjes uit elkaar. Past bij nightowl, amethist en poimandres.
 */
function () {
  var P = [];

  // de richting van de stroming op een plek: een paar trage golven door elkaar
  function richting(x, y, t) {
    return (
      Math.sin(x * 0.0031 + t * 0.0007) * 1.7 +
      Math.cos(y * 0.0042 - t * 0.0009) * 1.7 +
      Math.sin((x + y) * 0.0019 + t * 0.0005) * 1.2
    );
  }

  function deeltje(e, p) {
    p = p || { c: Math.random() < 0.3 ? 1 : 0 };
    p.x = Math.random() * e.W;
    p.y = Math.random() * e.H;
    p.px = p.x;
    p.py = p.y;
    p.ux = 0;
    p.uy = 0;
    p.l = 0;
    p.L = rnd(140, 380);
    p.v = rnd(0.6, 1.4);
    return p;
  }

  return {
    laag: "achter",
    zicht: 0.8,
    kleur: [110, 190, 255],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [190, 130, 255] : mix(k, WIT, 0.5);
    },
    maat: function (e) {
      var n = e.aantal(2600, 520);
      while (P.length < n) {
        // elk een eigen leeftijd, zodat ze niet allemaal tegelijk opnieuw beginnen
        var p = deeltje(e);
        p.l = Math.random() * p.L;
        P.push(p);
      }
      P.length = n;
    },
    stap: function (e, dt) {
      var m = e.muis;
      var demp = Math.pow(0.93, dt);
      for (var i = 0; i < P.length; i++) {
        var p = P[i];
        p.l += dt;
        if (p.l > p.L || p.x < -20 || p.y < -20 || p.x > e.W + 20 || p.y > e.H + 20) {
          deeltje(e, p);
          continue;
        }
        var h = richting(p.x, p.y, e.t);
        var vx = Math.cos(h) * 1.5 * p.v;
        var vy = Math.sin(h) * 1.5 * p.v;
        if (m.binnen) {
          var dx = p.x - m.x;
          var dy = p.y - m.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 32400) {
            // een kolk rond de muis, die de stroom ook meeneemt in haar beweging
            var d = Math.sqrt(d2) || 1;
            var k = 1 - d / 180;
            vx += ((-dy / d) * 2 - (dx / d) * 0.3 + m.vx * 0.08) * k;
            vy += ((dx / d) * 2 - (dy / d) * 0.3 + m.vy * 0.08) * k;
          }
        }
        p.ux *= demp;
        p.uy *= demp;
        p.px = p.x;
        p.py = p.y;
        p.x += (vx + p.ux) * dt;
        p.y += (vy + p.uy) * dt;
      }
    },
    teken: function (e, ctx) {
      // de sporen laten uitdoven: de canvas is doorzichtig, dus wegvagen in plaats van overschilderen
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0," + (1 - Math.pow(0.93, e.dt)).toFixed(3) + ")";
      ctx.fillRect(0, 0, e.W, e.H);
      ctx.globalCompositeOperation = e.licht ? "source-over" : "lighter";
      ctx.lineWidth = 1.2;
      ctx.lineCap = "round";
      // per kleur één pad: twee keer tekenen in plaats van honderden keren
      for (var c = 0; c < 2; c++) {
        var k = c ? e.kleur2 : e.kleur;
        ctx.strokeStyle = rgba(e.licht ? mix(k, ZWART, 0.35) : k, e.licht ? 0.5 : 0.42);
        ctx.beginPath();
        for (var i = 0; i < P.length; i++) {
          var p = P[i];
          if (p.c !== c) continue;
          ctx.moveTo(p.px, p.py);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      ctx.globalCompositeOperation = "source-over";
    },
    // van elk deeltje een stukje van zijn baan
    stil: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      ctx.lineWidth = 1.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (var c = 0; c < 2; c++) {
        var k = c ? e.kleur2 : e.kleur;
        ctx.strokeStyle = rgba(e.licht ? mix(k, ZWART, 0.35) : k, 0.32);
        ctx.beginPath();
        for (var i = 0; i < P.length; i++) {
          if (P[i].c !== c) continue;
          var x = P[i].x;
          var y = P[i].y;
          ctx.moveTo(x, y);
          for (var s = 0; s < 40; s++) {
            var h = richting(x, y, 0);
            x += Math.cos(h) * 3;
            y += Math.sin(h) * 3;
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }
    },
    klik: function (e, x, y) {
      for (var i = 0; i < P.length; i++) {
        var dx = P[i].x - x;
        var dy = P[i].y - y;
        var d2 = dx * dx + dy * dy;
        if (d2 < 57600) {
          var d = Math.sqrt(d2) || 1;
          var k = 1 - d / 240;
          P[i].ux += (dx / d) * k * 9;
          P[i].uy += (dy / d) * k * 9;
        }
      }
    },
  };
}
