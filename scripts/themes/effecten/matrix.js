/*
 * Matrix: digitale regen van tekens in kolommen. Bij de muis valt de regen sneller en lichten
 * de koppen wit op; een klik laat de regen vanaf die plek opnieuw vallen. Past bij matrix en
 * amber.
 */
function () {
  var K = [];
  var fs = 16;
  var TEKENS = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789Z:=*+-<>";

  function teken1() {
    return TEKENS.charAt(Math.floor(Math.random() * TEKENS.length));
  }

  function opnieuw(c, e, eerste) {
    c.y = eerste ? -rnd(0, e.H / fs) : -rnd(2, 30);
    c.v = rnd(0.2, 0.55);
    c.rij = -1;
    c.sprong = false;
  }

  function lettertype(ctx) {
    ctx.font = fs + "px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
  }

  return {
    laag: "achter",
    zicht: 0.6,
    kleur: [70, 255, 120],
    kleur2: function (k) {
      return mix(k, WIT, 0.75);
    },
    maat: function (e) {
      fs = e.W < 700 ? 14 : 16;
      var n = Math.ceil(e.W / fs);
      K = [];
      for (var i = 0; i < n; i++) {
        var c = { x: i * fs + fs / 2, ch: "" };
        opnieuw(c, e, true);
        K.push(c);
      }
    },
    stap: function (e, dt) {
      var m = e.muis;
      for (var i = 0; i < K.length; i++) {
        var c = K[i];
        var snel = m.binnen && Math.abs(c.x - m.x) < 100 ? 2.6 : 1;
        c.y += c.v * snel * dt;
        if (c.y * fs > e.H && Math.random() < 0.02 * dt) opnieuw(c, e, false);
      }
    },
    teken: function (e, ctx) {
      // vervagen: de canvas is doorzichtig, dus wegvagen in plaats van overschilderen
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0," + (1 - Math.pow(0.94, e.dt)).toFixed(3) + ")";
      ctx.fillRect(0, 0, e.W, e.H);
      ctx.globalCompositeOperation = "source-over";
      lettertype(ctx);
      var m = e.muis;
      var gewoon = rgba(e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur, 0.9);
      var kop = rgba(e.licht ? mix(e.kleur, ZWART, 0.6) : e.kleur2, 1);
      for (var i = 0; i < K.length; i++) {
        var c = K[i];
        var rij = Math.floor(c.y);
        if (rij <= c.rij || rij < 0 || rij * fs > e.H + fs) continue;
        if (c.sprong) c.sprong = false;
        else {
          // de vorige kop wordt een gewoon teken, en een gemiste rij wordt opgevuld
          ctx.fillStyle = gewoon;
          if (c.rij >= 0) {
            ctx.clearRect(c.x - fs / 2, c.rij * fs, fs, fs);
            ctx.fillText(c.ch, c.x, c.rij * fs);
          }
          for (var r = Math.max(c.rij + 1, 0); r < rij; r++) ctx.fillText(teken1(), c.x, r * fs);
        }
        c.ch = teken1();
        var y = rij * fs;
        var bij = m.binnen && Math.abs(c.x - m.x) < 70 && Math.abs(y - m.y) < 120;
        ctx.fillStyle = bij ? (e.licht ? rgba(ZWART, 1) : rgba(WIT, 1)) : kop;
        ctx.fillText(c.ch, c.x, y);
        c.rij = rij;
      }
    },
    stil: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      lettertype(ctx);
      for (var i = 0; i < K.length; i++) {
        var kopRij = Math.floor(rnd(0, e.H / fs));
        var lang = Math.floor(rnd(6, 24));
        for (var r = Math.max(0, kopRij - lang); r <= kopRij; r++) {
          ctx.fillStyle = rgba(r === kopRij ? e.kleur2 : e.kleur, (1 - (kopRij - r) / lang) * 0.9);
          ctx.fillText(teken1(), K[i].x, r * fs);
        }
      }
    },
    klik: function (e, x, y) {
      for (var i = 0; i < K.length; i++) {
        var c = K[i];
        var dx = Math.abs(c.x - x);
        if (dx < 160) {
          c.y = y / fs - (dx / fs) * 0.4;
          c.rij = Math.floor(c.y) - 1;
          c.v = rnd(0.35, 0.7);
          c.sprong = true;
        }
      }
    },
  };
}
