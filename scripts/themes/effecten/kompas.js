/*
 * Kompas: een veld van naaldjes die allemaal naar de muis wijzen, zoals ijzervijlsel rond een
 * magneet; dichtbij zijn ze langer en helderder. Zonder muis wiegen ze als een graanveld. Een
 * klik stuurt een schokgolf door het veld waarop de naaldjes tollen. Past bij cobalt, storm en
 * flexoki.
 */
function () {
  var X = [];
  var Y = [];
  var HOEK = null;
  var DRAAI = null;
  var LANG = null;
  var BAND = null;
  var golven = [];

  // waar een naald naar wijst als er geen muis is: omhoog, wiegend
  function rust(x, y, t) {
    return Math.sin(x * 0.004 + t * 0.008) * 0.8 + Math.cos(y * 0.005 - t * 0.006) * 0.8 - Math.PI / 2;
  }

  return {
    laag: "achter",
    zicht: 0.85,
    kleur: [170, 190, 220],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [255, 110, 110] : mix(k, WIT, 0.6);
    },
    maat: function (e) {
      // meer dichtheid: een fijner raster
      var g = klem(34 / Math.sqrt(e.dichtheid), 18, 90);
      var kol = Math.floor(e.W / g) + 1;
      var rij = Math.floor(e.H / g) + 1;
      var ox = (e.W - (kol - 1) * g) / 2;
      var oy = (e.H - (rij - 1) * g) / 2;
      X = [];
      Y = [];
      for (var j = 0; j < rij; j++) {
        for (var i = 0; i < kol; i++) {
          X.push(ox + i * g);
          Y.push(oy + j * g);
        }
      }
      HOEK = new Float32Array(X.length);
      DRAAI = new Float32Array(X.length);
      LANG = new Float32Array(X.length);
      BAND = new Uint8Array(X.length);
      for (var n = 0; n < X.length; n++) {
        HOEK[n] = rust(X[n], Y[n], e.t);
        LANG[n] = 9;
      }
    },
    stap: function (e, dt) {
      var m = e.muis;
      var i;
      var w = 0;
      for (i = 0; i < golven.length; i++) {
        golven[i].r += 9 * dt;
        if (golven[i].r < golven[i].max) golven[w++] = golven[i];
      }
      golven.length = w;
      var demp = Math.pow(0.86, dt);
      var groei = 1 - Math.pow(0.85, dt);
      for (i = 0; i < X.length; i++) {
        var naar;
        var stijf = 0.05;
        var band = 0;
        var lang = 9;
        if (m.binnen) {
          var dx = m.x - X[i];
          var dy = m.y - Y[i];
          var d = Math.sqrt(dx * dx + dy * dy);
          naar = Math.atan2(dy, dx);
          // verder weg reageren ze trager: het richten loopt als een golf door het veld
          stijf = 0.09 / (1 + d / 260);
          if (d < 220) {
            var k = 1 - d / 220;
            lang = 9 + k * 7;
            band = k > 0.55 ? 2 : 1;
          }
        } else naar = rust(X[i], Y[i], e.t);
        for (var g = 0; g < golven.length; g++) {
          var gx = X[i] - golven[g].x;
          var gy = Y[i] - golven[g].y;
          var rand = Math.sqrt(gx * gx + gy * gy) - golven[g].r;
          if (rand > -30 && rand < 30) {
            // de schokgolf komt voorbij: een duw, om en om linksom en rechtsom
            DRAAI[i] += (i % 2 ? 0.09 : -0.09) * dt;
            band = 2;
          }
        }
        // een veertje naar de richting toe, langs de kortste kant
        var verschil = naar - HOEK[i];
        verschil -= Math.round(verschil / TAU) * TAU;
        DRAAI[i] = (DRAAI[i] + verschil * stijf * dt) * demp;
        HOEK[i] += DRAAI[i] * dt;
        LANG[i] += (lang - LANG[i]) * groei;
        BAND[i] = band;
      }
    },
    teken: function (e, ctx) {
      var i;
      var c;
      var s;
      ctx.clearRect(0, 0, e.W, e.H);
      var k = e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur;
      var k2 = e.licht ? mix(e.kleur2, ZWART, 0.3) : e.kleur2;
      var alfa = e.licht ? [0.32, 0.5, 0.8] : [0.28, 0.48, 0.85];
      ctx.lineCap = "round";
      // per band (ver, midden, dichtbij) één pad voor de naalden en één voor hun punten
      for (var b = 0; b < 3; b++) {
        ctx.strokeStyle = rgba(k, alfa[b]);
        ctx.lineWidth = 1 + b * 0.3;
        ctx.beginPath();
        for (i = 0; i < X.length; i++) {
          if (BAND[i] !== b) continue;
          c = Math.cos(HOEK[i]) * LANG[i];
          s = Math.sin(HOEK[i]) * LANG[i];
          ctx.moveTo(X[i] - c * 0.45, Y[i] - s * 0.45);
          ctx.lineTo(X[i] + c * 0.55, Y[i] + s * 0.55);
        }
        ctx.stroke();
        ctx.fillStyle = rgba(k2, alfa[b] + 0.12);
        ctx.beginPath();
        for (i = 0; i < X.length; i++) {
          if (BAND[i] !== b) continue;
          c = Math.cos(HOEK[i]) * LANG[i] * 0.55;
          s = Math.sin(HOEK[i]) * LANG[i] * 0.55;
          ctx.rect(X[i] + c - 1, Y[i] + s - 1, 2, 2);
        }
        ctx.fill();
      }
    },
    klik: function (e, x, y) {
      if (golven.length < 4) golven.push({ x: x, y: y, r: 0, max: Math.sqrt(e.W * e.W + e.H * e.H) * 0.7 });
    },
  };
}
