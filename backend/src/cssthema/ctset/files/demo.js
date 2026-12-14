/* demo.js: the theme picker of demo.html (uses window.CTThema from ct-thema.js). */
(function () {
  "use strict";
  var kies = document.getElementById("kies");
  var naam = document.getElementById("tn");
  if (!kies || !window.CTThema) return;
  window.CTThema.lijst.forEach(function (slug) {
    var optie = document.createElement("option");
    optie.value = optie.textContent = slug;
    kies.appendChild(optie);
  });
  kies.value = window.CTThema.huidig();
  naam.textContent = kies.value;
  kies.addEventListener("change", function () {
    window.CTThema.zet(kies.value);
    naam.textContent = kies.value;
  });
})();
