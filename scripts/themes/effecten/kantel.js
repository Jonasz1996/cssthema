/*
 * Kantelen: kaarten en panelen kantelen licht mee met de muis, alsof ze naar je toe draaien.
 * Geen canvas. Welke elementen: :root { --eff-kantel: ".card, .panel"; }, de hoek in graden
 * met --eff-kantel-max (standaard 5). Grote vlakken en een kaart waarin je typt blijven stil.
 */
function () {
  var STANDAARD = ".card, .panel, .plugin-card, .tegel, .stat, .tile, .login-card, section.rounded-lg";
  var sel = null;
  var max = 5;
  var actief = null;
  var terug = [];

  function zet(s) {
    s.el.style.transform =
      (s.oud ? s.oud + " " : "") +
      "perspective(900px) rotateX(" + s.rx.toFixed(2) + "deg) rotateY(" + s.ry.toFixed(2) + "deg)";
  }

  function kies(doel) {
    if (!sel || !doel || !doel.closest) return null;
    var el = doel.closest(sel);
    if (!el) return null;
    var r = el.getBoundingClientRect();
    if (r.width > window.innerWidth * 0.7 || r.height > window.innerHeight * 0.75 || r.width < 40) return null;
    var f = document.activeElement;
    if (f && f !== document.body && el.contains(f) && (/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) || f.isContentEditable)) {
      return null;
    }
    return el;
  }

  return {
    laag: "geen",
    herlees: function (e) {
      var v = zonderQuotes(e.css("--eff-kantel"));
      if (isUit(v)) sel = null;
      else {
        v = v || STANDAARD;
        try {
          document.querySelector(v);
          sel = v;
        } catch (x) {
          sel = null;
        }
      }
      var m = parseFloat(e.css("--eff-kantel-max"));
      max = isNaN(m) ? 5 : klem(m, 0, 20);
    },
    bewegen: function (e, x, y, doel) {
      var el = kies(doel);
      if (actief && actief.el !== el) {
        terug.push(actief);
        actief = null;
      }
      if (!el) return;
      if (!actief) {
        // veerde hij nog terug? dan verder vanaf daar
        for (var i = 0; i < terug.length; i++) {
          if (terug[i].el === el) {
            actief = terug.splice(i, 1)[0];
            break;
          }
        }
        if (!actief) actief = { el: el, oud: el.style.transform || "", rx: 0, ry: 0, tx: 0, ty: 0 };
      }
      var r = el.getBoundingClientRect();
      actief.tx = -((y - r.top) / r.height - 0.5) * 2 * max;
      actief.ty = ((x - r.left) / r.width - 0.5) * 2 * max;
    },
    stap: function (e, dt) {
      var f = 1 - Math.pow(0.82, dt);
      if (actief && (!e.muis.binnen || !document.contains(actief.el))) {
        terug.push(actief);
        actief = null;
      }
      if (actief) {
        actief.rx += (actief.tx - actief.rx) * f;
        actief.ry += (actief.ty - actief.ry) * f;
        zet(actief);
      }
      var w = 0;
      for (var i = 0; i < terug.length; i++) {
        var s = terug[i];
        s.rx -= s.rx * f;
        s.ry -= s.ry * f;
        if (Math.abs(s.rx) < 0.05 && Math.abs(s.ry) < 0.05) s.el.style.transform = s.oud;
        else {
          zet(s);
          terug[w++] = s;
        }
      }
      terug.length = w;
    },
    teken: function () {},
    slaapt: function () {
      return !actief && !terug.length;
    },
    stopt: function () {
      if (actief) terug.push(actief);
      for (var i = 0; i < terug.length; i++) terug[i].el.style.transform = terug[i].oud;
      actief = null;
      terug.length = 0;
    },
  };
}
