/*
 * Noorderlicht: golvende lichtgordijnen in de bovenste helft van het scherm. Waar de muis is,
 * buigt het licht op en wordt het helderder; een klik laat het even opflakkeren. Past bij nord
 * en noorderlicht (samen met sterren).
 */
function () {
  var S = 4;
  var laag = null;
  var lc = null;
  var masker = null;
  var mc = null;
  var md = null;
  var w = 0;
  var h = 0;
  var gx = 0;
  var ga = 0;
  var flits = 0;

  function bult(x) {
    var dx = x - gx;
    var breed = w * 0.14;
    return ga * Math.exp(-(dx * dx) / (2 * breed * breed));
  }

  return {
    laag: "achter",
    zicht: 0.85,
    fps: 30,
    kleur: [70, 255, 170],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [150, 90, 255] : mix(k, [170, 110, 255], 0.55);
    },
    maat: function (e, eerste) {
      // op een kwart van de resolutie: zachter en veel goedkoper
      w = Math.ceil(e.W / S);
      h = Math.ceil(e.H / S);
      if (!laag) {
        laag = document.createElement("canvas");
        masker = document.createElement("canvas");
      }
      laag.width = w;
      laag.height = h;
      lc = laag.getContext("2d");
      masker.width = w;
      masker.height = 1;
      mc = masker.getContext("2d");
      md = mc.createImageData(w, 1);
      if (eerste) gx = w / 2;
    },
    stap: function (e, dt) {
      var m = e.muis;
      gx += ((m.binnen ? m.x / S : w / 2) - gx) * (1 - Math.pow(0.96, dt));
      ga += ((m.binnen ? 1 : 0) - ga) * (1 - Math.pow(0.97, dt));
      flits *= Math.pow(0.95, dt);
    },
    teken: function (e, ctx) {
      if (!lc) return;
      var t = e.t;
      var x;
      lc.globalCompositeOperation = "source-over";
      lc.clearRect(0, 0, w, h);
      lc.globalCompositeOperation = e.licht ? "source-over" : "lighter";
      // drie gordijnen: een golvende onderrand, licht dat naar boven uitdooft
      for (var b = 0; b < 3; b++) {
        var basis = h * (0.3 + b * 0.09);
        var hoog = h * (0.26 + b * 0.05);
        var c = mix(e.kleur, e.kleur2, b / 2);
        if (e.licht) c = mix(c, ZWART, 0.25);
        var g = lc.createLinearGradient(0, basis - hoog * 1.15, 0, basis + h * 0.1);
        g.addColorStop(0, rgba(c, 0));
        g.addColorStop(0.5, rgba(c, 0.22));
        g.addColorStop(0.8, rgba(c, 0.7));
        g.addColorStop(0.9, rgba(mix(c, WIT, 0.45), 0.95));
        g.addColorStop(1, rgba(c, 0));
        lc.fillStyle = g;
        lc.beginPath();
        var onder = [];
        for (x = 0; x <= w + 4; x += 4) {
          var bu = bult(x);
          var y =
            basis +
            Math.sin(x * 0.02 + t * 0.006 * (1 + b * 0.35) + b * 2.1) * h * 0.06 +
            Math.sin(x * 0.047 - t * 0.0045 + b) * h * 0.03 -
            bu * h * 0.08;
          onder.push(x, y);
          var boven = y - hoog * (0.8 + bu * 0.4);
          if (x === 0) lc.moveTo(x, boven);
          else lc.lineTo(x, boven);
        }
        for (var i = onder.length - 2; i >= 0; i -= 2) lc.lineTo(onder[i], onder[i + 1] + h * 0.04);
        lc.closePath();
        lc.fill();
      }
      // stralen: helderheid per kolom, en meer licht bij de muis
      var d = md.data;
      for (x = 0; x < w; x++) {
        // brede golven plus fijne verticale stralen
        var a =
          0.4 +
          0.22 * Math.sin(x * 0.09 + t * 0.012) +
          0.15 * Math.sin(x * 0.023 - t * 0.008) +
          0.18 * Math.sin(x * 0.61 - t * 0.03) +
          0.12 * Math.sin(x * 1.37 + t * 0.05) +
          bult(x) * 0.45 +
          flits * 0.5;
        d[x * 4 + 3] = Math.round(klem(a, 0, 1) * (e.licht ? 160 : 230));
      }
      mc.putImageData(md, 0, 0);
      lc.globalCompositeOperation = "destination-in";
      lc.drawImage(masker, 0, 0, w, h);
      lc.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, e.W, e.H);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(laag, 0, 0, w * S, h * S);
    },
    klik: function () {
      flits = 1;
    },
  };
}
