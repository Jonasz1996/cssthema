/*
 * Zoeklicht: een zachte lichtvlek achter de pagina die de muis met wat vertraging volgt. Staat
 * de muis een tijd stil, dan gaat het licht zelf op zoek; een klik laat het even opflitsen.
 * Past bij woestijn, koffie en zonsondergang.
 */
function () {
  var x = 0;
  var y = 0;
  var flits = 0;

  return {
    laag: "achter",
    zicht: 1,
    kleur: [255, 232, 200],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? WIT : mix(k, WIT, 0.5);
    },
    maat: function (e, eerste) {
      if (eerste) {
        x = e.W / 2;
        y = e.H / 3;
      }
    },
    stap: function (e, dt) {
      var m = e.muis;
      var tx = m.x;
      var ty = m.y;
      if (!m.binnen || m.stil > 300) {
        tx = e.W * (0.5 + 0.32 * Math.cos(e.t * 0.004));
        ty = e.H * (0.45 + 0.25 * Math.sin(e.t * 0.0063));
      }
      var f = 1 - Math.pow(0.93, dt);
      x += (tx - x) * f;
      y += (ty - y) * f;
      flits *= Math.pow(0.9, dt);
    },
    teken: function (e, ctx) {
      ctx.clearRect(0, 0, e.W, e.H);
      var k = e.licht ? mix(e.kleur, [255, 180, 90], 0.6) : e.kleur;
      var R = Math.max(e.W, e.H) * 0.3 * (1 + flits * 0.35);
      var a = (e.licht ? 0.14 : 0.22) + flits * 0.15;
      var g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, rgba(k, a));
      g.addColorStop(0.4, rgba(k, a * 0.4));
      g.addColorStop(1, rgba(k, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, e.W, e.H);
      var r2 = R * 0.16;
      var g2 = ctx.createRadialGradient(x, y, 0, x, y, r2);
      g2.addColorStop(0, rgba(e.licht ? k : e.kleur2, (e.licht ? 0.12 : 0.2) + flits * 0.25));
      g2.addColorStop(1, rgba(e.licht ? k : e.kleur2, 0));
      ctx.fillStyle = g2;
      ctx.fillRect(x - r2, y - r2, r2 * 2, r2 * 2);
    },
    klik: function () {
      flits = 1;
    },
  };
}
