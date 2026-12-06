/*
 * eigen-gloed.js - muisgloed op de kaarten van eigen apps (Vault-X, ClusterForge)
 *
 * Hoort bij de eigen thema's (themes/eigen/): het netwerk komt van algemeen.js, dit script legt
 * er een zachte gloed op die de muis volgt over kaarten en knoppen, zoals in aiverslag. Het zet
 * alleen twee CSS-variabelen op het element onder de muis (--eigen-mx, --eigen-my, in px); de
 * CSS van het thema tekent de gloed (radial-gradient), dus zonder thema doet dit niets.
 *
 * Welke elementen: wat de CSS noemt in  :root { --eigen-gloed: ".card, .btn"; }  (een
 * selector tussen aanhalingstekens). Uitzetten:  :root { --eigen-gloed: none; }
 * Bij prefers-reduced-motion: niets. Draait niet in iframes.
 */
(function () {
  "use strict";

  if (window.__eigenGloed) return;
  try {
    if (window.self !== window.top) return;
  } catch (e) {
    return;
  }
  var root = document.documentElement;
  if (!root || !window.requestAnimationFrame || !Element.prototype.closest) return;
  window.__eigenGloed = true;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var selector = null;
  var bezig = 0;
  var laatst = null;
  var punt = { x: 0, y: 0, el: null };

  // De selector uit --eigen-gloed: zonder aanhalingstekens, en een ongeldige negeren.
  function lees() {
    var v = getComputedStyle(root).getPropertyValue("--eigen-gloed").trim();
    v = v.replace(/^["']|["']$/g, "");
    if (!v || v === "none" || v === "0" || v === "uit") return null;
    try {
      document.querySelector(v);
      return v;
    } catch (e) {
      return null;
    }
  }

  function teken() {
    bezig = 0;
    var el = punt.el;
    if (laatst && laatst !== el) laatst.removeAttribute("data-eigen-gloed");
    laatst = el;
    if (!el) return;
    var r = el.getBoundingClientRect();
    el.style.setProperty("--eigen-mx", Math.round(punt.x - r.left) + "px");
    el.style.setProperty("--eigen-my", Math.round(punt.y - r.top) + "px");
    el.setAttribute("data-eigen-gloed", "");
  }

  function beweeg(e) {
    if (selector === null) return;
    var doel = e.target && e.target.closest ? e.target.closest(selector) : null;
    punt.x = e.clientX;
    punt.y = e.clientY;
    punt.el = doel;
    if (!bezig) bezig = window.requestAnimationFrame(teken);
  }

  function start() {
    selector = lees();
    document.addEventListener("pointermove", beweeg, { passive: true });
    root.addEventListener("pointerleave", function () {
      punt.el = null;
      if (!bezig) bezig = window.requestAnimationFrame(teken);
    });
    // De app kan het thema later laden of wisselen (SPA): af en toe opnieuw lezen.
    setInterval(function () {
      if (!document.hidden) selector = lees();
    }, 3000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
