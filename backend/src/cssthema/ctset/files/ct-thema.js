/* ct-thema.js — kies en onthoud het ct-thema, gedeeld tussen alle eigen apps (v1).
   Bron: cssthema (plugin "Gedeelde themaset", /ct/ct-thema.js). Apps bundelen een kopie.

   - Zet <html data-ct-thema="...">.
   - Voorrang: (1) data-vast="1" wint altijd; (2) de keuze van de gebruiker (cookie ct_thema
     op het hoofddomein, anders localStorage); (3) de standaard van NPM (het script dat NPM
     invoegt, data-bron="npm"); (4) de standaard van de app zelf (data-standaard op het eigen
     script); (5) "auto".
   - Werkt zonder netwerk en zonder cssthema: elke app bundelt deze set zelf. Laden NPM en de
     app allebei dit script, dan geldt de instelling van NPM (wie als tweede komt, voegt samen).
   Gebruik:  <script src="ct-thema.js" data-domein=".example.org" data-standaard="wolk"></script>
             CTThema.zet('wolk');  CTThema.huidig();  CTThema.lijst  */
(function () {
  var s = document.currentScript, d = (s && s.dataset) || {};
  var LIJST = ["auto", "donker", "licht", "hoog-contrast", "wolk", "terminal"]; /*ct-lijst*/
  var nieuw = { npm: d.bron === "npm", std: d.standaard || "", vast: d.vast === "1", dom: d.domein || "" };
  var oud = window.CTThema && window.CTThema._cfg;
  var cfg = nieuw;
  if (oud) {
    // NPM gaat voor de app; binnen dezelfde bron wint wat het laatst kwam.
    cfg = oud.npm && !nieuw.npm ? oud : nieuw;
    if (!cfg.std) cfg.std = (cfg === oud ? nieuw : oud).std;
    if (!cfg.dom) cfg.dom = (cfg === oud ? nieuw : oud).dom;
  }
  var GELDIG = /^[a-z0-9][a-z0-9-]{0,62}$/;
  function geldig(t) { return typeof t === "string" && GELDIG.test(t) ? t : null; }
  function leesCookie() {
    var m = document.cookie.match(/(?:^|; )ct_thema=([^;]+)/);
    try { return m && geldig(decodeURIComponent(m[1])); } catch (e) { return null; }
  }
  function standaard() { return geldig(cfg.std) || "auto"; }
  function huidig() {
    if (cfg.vast) return standaard();
    var t = null;
    try { t = geldig(localStorage.getItem("ct-thema")); } catch (e) {}
    return leesCookie() || t || standaard();
  }
  function pas(t) {
    var r = document.documentElement;
    r.setAttribute("data-ct-thema", t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) { var bg = getComputedStyle(r).getPropertyValue("--ct-bg").trim(); if (bg) m.content = bg; }
  }
  function zet(t) {
    t = geldig(t);
    if (cfg.vast || !t) return;
    try { localStorage.setItem("ct-thema", t); } catch (e) {}
    document.cookie = "ct_thema=" + encodeURIComponent(t) + "; path=/; max-age=31536000; SameSite=Lax" +
      (cfg.dom ? "; domain=" + cfg.dom : "") + (location.protocol === "https:" ? "; Secure" : "");
    pas(t);
    dispatchEvent(new CustomEvent("ct-thema", { detail: t }));
  }
  pas(huidig());
  if (!oud && window.matchMedia) {
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", function () {
      var ct = window.CTThema || { huidig: huidig };
      if (ct.huidig() === "auto") dispatchEvent(new CustomEvent("ct-thema", { detail: "auto" }));
    });
  }
  window.CTThema = { zet: zet, huidig: huidig, lijst: LIJST, vast: cfg.vast, _cfg: cfg };
})();
