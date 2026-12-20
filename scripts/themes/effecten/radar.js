/*
 * Radar: een radarscherm achter de pagina, met ringen, een draaiende straal en stipjes die
 * oplichten als de straal voorbijkomt. De ring op de afstand van de muis schuift mee en de
 * straal pingt ook de cursor; een klik zet er een doelwit bij dat een paar rondes blijft staan.
 * Past bij matrix, limoen en noorderlicht.
 */
function () {
  var STAP = 90;
  var SPAN = 0.85;
  var C = [];
  var D = [];
  var K = [];
  var basis = null;
  var cx = 0;
  var cy = 0;
  var R = 0;
  var hoek = 0;
  var vorig = 0;
  // de muis, op de plek waar de straal haar het laatst zag
  var cursor = { x: 0, y: 0, a: 0 };

  function contact(e) {
    return {
      x: Math.random() * e.W,
      y: Math.random() * e.H,
      vx: rnd(-0.12, 0.12),
      vy: rnd(-0.12, 0.12),
      r: rnd(2, 3.4),
      a: 0,
    };
  }

  // kwam de straal in dit beeld over (x, y)?
  function geraakt(x, y) {
    var h = Math.atan2(y - cy, x - cx) - vorig;
    h -= Math.floor(h / TAU) * TAU;
    return h < hoek - vorig;
  }

  // het vaste scherm één keer tekenen: ringen, een kruis en gradenstreepjes
  function tekenBasis(e) {
    if (!basis) basis = document.createElement("canvas");
    basis.width = Math.round(e.W * e.dpr);
    basis.height = Math.round(e.H * e.dpr);
    var c = basis.getContext("2d");
    var k = e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur;
    c.setTransform(e.dpr, 0, 0, e.dpr, 0, 0);
    c.clearRect(0, 0, e.W, e.H);
    c.lineWidth = 1;
    c.strokeStyle = rgba(k, e.licht ? 0.2 : 0.14);
    c.beginPath();
    for (var r = STAP; r < R; r += STAP) {
      c.moveTo(cx + r, cy);
      c.arc(cx, cy, r, 0, TAU);
    }
    c.moveTo(0, cy);
    c.lineTo(e.W, cy);
    c.moveTo(cx, 0);
    c.lineTo(cx, e.H);
    c.stroke();
    // op de buitenste ring die nog helemaal past
    var rand = Math.floor((Math.min(e.W, e.H) / 2 - 6) / STAP) * STAP;
    if (rand <= 0) return;
    c.strokeStyle = rgba(k, e.licht ? 0.34 : 0.26);
    c.beginPath();
    for (var g = 0; g < 72; g++) {
      var h = (g / 72) * TAU;
      var lang = g % 6 === 0 ? 9 : 4;
      c.moveTo(cx + Math.cos(h) * rand, cy + Math.sin(h) * rand);
      c.lineTo(cx + Math.cos(h) * (rand - lang), cy + Math.sin(h) * (rand - lang));
    }
    c.stroke();
  }

  function schilder(e, ctx) {
    var m = e.muis;
    var i;
    ctx.clearRect(0, 0, e.W, e.H);
    if (basis) ctx.drawImage(basis, 0, 0, e.W, e.H);
    var k = e.licht ? mix(e.kleur, ZWART, 0.4) : e.kleur;
    var k2 = e.licht ? mix(e.kleur, ZWART, 0.6) : e.kleur2;
    var sterk = e.licht ? 0.16 : 0.2;
    // de nagloed achter de straal: helder vlak achter de straal, daarna snel zwakker
    if (ctx.createConicGradient) {
      var g = ctx.createConicGradient(hoek - SPAN, cx, cy);
      g.addColorStop(0, rgba(k, 0));
      g.addColorStop((SPAN * 0.45) / TAU, rgba(k, sterk * 0.1));
      g.addColorStop((SPAN * 0.8) / TAU, rgba(k, sterk * 0.4));
      g.addColorStop(SPAN / TAU, rgba(k, sterk));
      g.addColorStop(1, rgba(k, sterk));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, R, hoek - SPAN, hoek);
      ctx.closePath();
      ctx.fill();
    } else {
      // zonder kegelverloop: waaiers over elkaar, elk tot aan de straal, zodat er geen naden zijn
      for (i = 0; i < 16; i++) {
        ctx.fillStyle = rgba(k, sterk * (Math.pow((i + 1) / 16, 2.4) - Math.pow(i / 16, 2.4)));
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, R, hoek - SPAN + (SPAN * i) / 16, hoek);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.strokeStyle = rgba(k2, e.licht ? 0.5 : 0.6);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(hoek) * R, cy + Math.sin(hoek) * R);
    ctx.stroke();
    ctx.lineWidth = 1;
    // de afstandsring van de muis
    if (m.binnen && !e.still) {
      ctx.strokeStyle = rgba(k, e.licht ? 0.42 : 0.34);
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.sqrt((m.x - cx) * (m.x - cx) + (m.y - cy) * (m.y - cy)), 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = rgba(k2, 1);
    ctx.strokeStyle = rgba(k2, 1);
    for (i = 0; i < C.length; i++) {
      var c = C[i];
      if (c.a < 0.03) continue;
      ctx.globalAlpha = c.a;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, TAU);
      ctx.fill();
      if (c.a > 0.8) {
        // net gezien: een kringetje
        ctx.globalAlpha = (c.a - 0.8) * 3;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r + (1 - c.a) * 60, 0, TAU);
        ctx.stroke();
      }
    }
    // doelwitten van een klik: een vierkantje met een stip
    for (i = 0; i < D.length; i++) {
      if (D[i].a < 0.03) continue;
      ctx.globalAlpha = D[i].a;
      ctx.strokeRect(D[i].x - 5, D[i].y - 5, 10, 10);
      ctx.fillRect(D[i].x - 1.5, D[i].y - 1.5, 3, 3);
    }
    // de cursor: vier hoekjes rond de plek waar de straal haar zag
    if (cursor.a > 0.03) {
      ctx.globalAlpha = cursor.a;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (i = 0; i < 4; i++) {
        var sx = i % 2 ? 1 : -1;
        var sy = i < 2 ? -1 : 1;
        ctx.moveTo(cursor.x + sx * 11, cursor.y + sy * 5);
        ctx.lineTo(cursor.x + sx * 11, cursor.y + sy * 11);
        ctx.lineTo(cursor.x + sx * 5, cursor.y + sy * 11);
      }
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    for (i = 0; i < K.length; i++) {
      ctx.globalAlpha = (1 - K[i].r / K[i].max) * 0.7;
      ctx.beginPath();
      ctx.arc(K[i].x, K[i].y, K[i].r, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  return {
    laag: "achter",
    zicht: 0.8,
    kleur: [60, 255, 130],
    kleur2: function (k, natuurlijk) {
      return natuurlijk ? [215, 255, 225] : mix(k, WIT, 0.6);
    },
    kleurWissel: tekenBasis,
    maat: function (e) {
      cx = e.W / 2;
      cy = e.H / 2;
      R = Math.sqrt(cx * cx + cy * cy) + 4;
      var n = e.aantal(60000, 36);
      while (C.length < n) C.push(contact(e));
      C.length = n;
      for (var i = 0; i < C.length; i++) {
        if (C[i].x > e.W || C[i].y > e.H) {
          C[i].x = Math.random() * e.W;
          C[i].y = Math.random() * e.H;
        }
      }
      tekenBasis(e);
    },
    stap: function (e, dt) {
      var m = e.muis;
      var i;
      var w = 0;
      vorig = hoek;
      hoek += 0.018 * dt;
      if (hoek > TAU) {
        hoek -= TAU;
        vorig -= TAU;
      }
      var demp = Math.pow(0.988, dt);
      for (i = 0; i < C.length; i++) {
        var c = C[i];
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        if (c.x < 0) c.x += e.W;
        else if (c.x > e.W) c.x -= e.W;
        if (c.y < 0) c.y += e.H;
        else if (c.y > e.H) c.y -= e.H;
        if (geraakt(c.x, c.y)) c.a = 1;
        else c.a *= demp;
      }
      for (i = 0; i < D.length; i++) {
        var d = D[i];
        if (geraakt(d.x, d.y)) {
          d.a = 1;
          d.rondes--;
        } else d.a *= demp;
        if (d.rondes > 0 || d.a > 0.03) D[w++] = d;
      }
      D.length = w;
      if (m.binnen && geraakt(m.x, m.y)) {
        cursor.x = m.x;
        cursor.y = m.y;
        cursor.a = 1;
      } else cursor.a *= demp;
      w = 0;
      for (i = 0; i < K.length; i++) {
        K[i].r += 3 * dt;
        if (K[i].r < K[i].max) K[w++] = K[i];
      }
      K.length = w;
    },
    teken: schilder,
    // de straal schuin omhoog en elk stipje ergens in zijn nagloed
    stil: function (e, ctx) {
      hoek = 5.4;
      vorig = 5.4;
      for (var i = 0; i < C.length; i++) C[i].a = rnd(0.15, 1);
      schilder(e, ctx);
    },
    klik: function (e, x, y) {
      if (D.length >= 8) D.shift();
      D.push({ x: x, y: y, a: 1, rondes: 4 });
      if (K.length < 6) K.push({ x: x, y: y, r: 4, max: 90 });
    },
  };
}
