/**
 * cssthema kloon — het venster dat een vastgelegde pagina ontvangt en bewaart.
 *
 * De bladwijzer (`bladwijzer.js`) opent dit venster vanaf de pagina van een app en geeft de
 * pagina door met `postMessage`. Dit script bewaart ze als snapshot met de sessie van het
 * dashboard (`POST /api/v1/pages`, hetzelfde als Services › Webpagina uploaden): in de
 * bladwijzer zit dus geen wachtwoord of API-key.
 *
 * nginx levert `/kloon/` zonder Cross-Origin-Opener-Policy (anders is `window.opener` weg) en
 * met een eigen, strenge CSP; daarom is dit een los, klein document en niet het dashboard zelf.
 *
 * Wat hier binnenkomt, komt van een andere site. Regels:
 * - alleen berichten van het venster dat dit venster opende (`window.opener`);
 * - de host van de snapshot is de origin van de afzender, niet wat het bestand beweert;
 * - bewaren zonder vragen alleen met de sleutel van deze browser (in de bladwijzer gezet door
 *   het dashboard, `localStorage`), anders eerst een klik op Opslaan. Zo kan een willekeurige
 *   site die dit venster opent niets in cssthema zetten;
 * - de server haalt scripts en handlers uit de pagina, zoals bij elke upload.
 */
(function () {
  "use strict";

  var BRON = "cssthema-kloon";
  // Zoals CAPTURE_MAX_BYTES van de server (en client_max_body_size in nginx).
  var MAX_BYTES = 25 * 1024 * 1024;
  var SLEUTEL = "cssthema.kloon.sleutel";
  var TEKST = {
    nl: {
      wachten: "Wacht op de pagina van de bladwijzer…",
      ontvangen: "Pagina ontvangen. Bewaar ze als snapshot in cssthema.",
      bewaren: "Bezig met opslaan…",
      opgeslagen:
        "Opgeslagen: snapshot {pagina} van {host} ({sheets} stylesheets, {bestanden} afbeeldingen/fonts).",
      van: "Van",
      titel: "Titel",
      pagina: "Pagina",
      grootte: "Grootte",
      bewaar: "Opslaan in cssthema",
      opnieuw: "Opnieuw proberen",
      aanmelden: "Aanmelden bij cssthema",
      services: "Open in Services",
      sluit: "Sluiten",
      uitlegVraag:
        "Deze pagina kwam niet van de bladwijzer uit dit dashboard. Bewaar ze alleen als je ze zelf net hebt vastgelegd.",
      uitlegKlaar:
        "Kies de snapshot in de editor als preview: daar zie je het thema op deze pagina, en met de elementkiezer de selector en stijl van elk onderdeel.",
      geenOpener:
        "Dit venster hoort bij de bladwijzer uit Services › Kloon met je browser. Open een pagina van een app en klik daar op de bladwijzer.",
      ongeldig: "Dit is geen pagina van de cssthema-bladwijzer.",
      teGroot: "De pagina is {grootte}; cssthema neemt hoogstens {max} aan.",
      login:
        "Je bent niet (meer) aangemeld bij cssthema. Meld je aan in een ander tabblad en probeer opnieuw.",
      netwerk: "cssthema is niet bereikbaar. Probeer opnieuw.",
      ontbreekt: "Niet meegekomen: {lijst}",
      oud: "Deze bladwijzer is van een oudere versie: sleep de nieuwe uit Services naar je bladwijzerbalk.",
    },
    en: {
      wachten: "Waiting for the page from the bookmarklet…",
      ontvangen: "Page received. Save it as a snapshot in cssthema.",
      bewaren: "Saving…",
      opgeslagen:
        "Saved: snapshot {pagina} of {host} ({sheets} stylesheets, {bestanden} images/fonts).",
      van: "From",
      titel: "Title",
      pagina: "Page",
      grootte: "Size",
      bewaar: "Save to cssthema",
      opnieuw: "Try again",
      aanmelden: "Sign in to cssthema",
      services: "Open in Services",
      sluit: "Close",
      uitlegVraag:
        "This page did not come from the bookmarklet of this dashboard. Only save it if you have just captured it yourself.",
      uitlegKlaar:
        "Pick the snapshot as the preview in the editor: there you see the theme on this page, and with the element picker the selector and style of each part.",
      geenOpener:
        "This window belongs to the bookmarklet from Services › Clone with your browser. Open a page of an app and click the bookmarklet there.",
      ongeldig: "This is not a page from the cssthema bookmarklet.",
      teGroot: "The page is {grootte}; cssthema accepts at most {max}.",
      login: "You are not signed in to cssthema (any more). Sign in in another tab and try again.",
      netwerk: "cssthema cannot be reached. Try again.",
      ontbreekt: "Not included: {lijst}",
      oud: "This bookmarklet is from an older version: drag the new one from Services to your bookmarks bar.",
    },
  };
  // Versie van pagina.js die dit dashboard verwacht; een oudere bladwijzer werkt nog, met een hint.
  var VERSIE = 2;

  function opslag(naam) {
    try {
      return window.localStorage.getItem(naam);
    } catch {
      return null;
    }
  }

  function kiesTaal() {
    var keuze =
      opslag("cssthema.locale") ||
      opslag("cssthema.locale.standaard") ||
      navigator.language ||
      "en";
    return /^nl/i.test(keuze) ? "nl" : "en";
  }

  var taal = kiesTaal();
  var T = TEKST[taal];
  document.documentElement.lang = taal;

  function tekst(sleutel, waarden) {
    return T[sleutel].replace(/\{(\w+)\}/g, function (heel, naam) {
      return waarden && naam in waarden ? String(waarden[naam]) : heel;
    });
  }

  function grootte(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " kB";
    return (bytes / 1024 / 1024).toFixed(1) + " MB";
  }

  function el(id) {
    return document.getElementById(id);
  }

  function toon(id, zichtbaar, inhoud) {
    var element = el(id);
    element.hidden = !zichtbaar;
    if (inhoud !== undefined) element.textContent = inhoud;
  }

  function status(regel, goed) {
    var element = el("status");
    element.textContent = regel;
    element.className = goed ? "goed" : "";
  }

  function koekje(naam) {
    var delen = document.cookie.split(";");
    for (var i = 0; i < delen.length; i++) {
      var is = delen[i].indexOf("=");
      if (is < 0 || delen[i].slice(0, is).trim() !== naam) continue;
      try {
        return decodeURIComponent(delen[i].slice(is + 1).trim());
      } catch {
        return delen[i].slice(is + 1).trim();
      }
    }
    return null;
  }

  function schoneNaam(waarde) {
    return (
      String(waarde || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60) || "start"
    );
  }

  /** `https://app.example.com:8443` → `app.example.com`; null als het geen http(s)-origin is. */
  function hostVan(origin) {
    try {
      var url = new URL(origin);
      return /^https?:$/.test(url.protocol) && url.hostname ? url.hostname.toLowerCase() : null;
    } catch {
      return null;
    }
  }

  var afzender = window.opener;
  var pagina = null;
  var bezig = false;
  var roeper = null;

  // Waar het antwoord heen gaat: het venster en de origin van de laatste afzender.
  var kanaal = null;

  function meld(bericht) {
    if (!kanaal) return;
    try {
      kanaal.venster.postMessage(Object.assign({ bron: BRON }, bericht), kanaal.origin);
    } catch {
      // de pagina van de app is al weg
    }
  }

  function fout(regel, opnieuw) {
    bezig = false;
    status("");
    toon("fout", true, regel);
    toon("bewaar", false);
    toon("opnieuw", Boolean(opnieuw && pagina));
    meld({ type: "fout", tekst: regel });
  }

  function klaar(resultaat) {
    bezig = false;
    var host = String(resultaat.hostname || pagina.host);
    var naam = String(resultaat.page || pagina.naam);
    status(
      tekst("opgeslagen", {
        pagina: naam,
        host: host,
        sheets: Number(resultaat.stylesheets) || 0,
        bestanden: pagina.bestanden,
      }),
      true,
    );
    var ontbreekt = Array.isArray(resultaat.missing_stylesheets)
      ? resultaat.missing_stylesheets
      : [];
    toon(
      "let-op",
      ontbreekt.length > 0,
      tekst("ontbreekt", { lijst: ontbreekt.slice(0, 5).join(", ") }),
    );
    toon("fout", false);
    toon("bewaar", false);
    toon("opnieuw", false);
    toon("aanmelden", false);
    el("services").href = "/services?q=" + encodeURIComponent(host);
    toon("services", true, T.services);
    toon("sluit", true, T.sluit);
    toon("uitleg", true, T.uitlegKlaar);
    meld({ type: "opgeslagen", host: host, pagina: naam });
  }

  function bewaar() {
    if (!pagina || bezig) return;
    bezig = true;
    status(T.bewaren);
    toon("fout", false);
    toon("bewaar", false);
    toon("opnieuw", false);
    toon("aanmelden", false);
    var formulier = new FormData();
    formulier.append(
      "file",
      new Blob([pagina.bestand], { type: "application/json" }),
      pagina.host + "-" + pagina.naam + ".cssthema.json",
    );
    formulier.append("hostname", pagina.host);
    formulier.append("page", pagina.naam);
    var koppen = { Accept: "application/json", "Accept-Language": taal };
    var csrf = koekje("cssthema_csrf");
    if (csrf) koppen["X-CSRF-Token"] = csrf;
    fetch("/api/v1/pages", {
      method: "POST",
      body: formulier,
      credentials: "same-origin",
      redirect: "manual",
      headers: koppen,
    }).then(
      function (antwoord) {
        var soort = antwoord.headers.get("Content-Type") || "";
        var json = /json/i.test(soort);
        // De login van de reverse proxy (Authentik) of van cssthema zelf in plaats van de api.
        if (
          antwoord.type === "opaqueredirect" ||
          (antwoord.status >= 300 && antwoord.status < 400) ||
          antwoord.status === 401 ||
          (antwoord.ok && !json)
        ) {
          fout(T.login, true);
          toon("aanmelden", true, T.aanmelden);
          return;
        }
        antwoord.json().then(
          function (inhoud) {
            if (antwoord.ok) {
              klaar(inhoud || {});
              return;
            }
            var titel = inhoud && inhoud.title ? String(inhoud.title) : "HTTP " + antwoord.status;
            var detail = inhoud && inhoud.detail ? ": " + String(inhoud.detail) : "";
            fout((titel + detail).slice(0, 600), antwoord.status >= 500 || antwoord.status === 429);
          },
          function () {
            fout("HTTP " + antwoord.status, antwoord.status >= 500);
          },
        );
      },
      function () {
        fout(T.netwerk, true);
      },
    );
  }

  function ontvang(event) {
    var data = event.data;
    if (!afzender || event.source !== afzender) return;
    if (!data || data.bron !== BRON || data.type !== "pagina" || bezig) return;
    clearInterval(roeper);
    kanaal = { venster: event.source, origin: event.origin };
    var host = hostVan(event.origin);
    var inhoud = null;
    if (typeof data.bestand === "string" && host) {
      try {
        inhoud = JSON.parse(data.bestand);
      } catch {
        inhoud = null;
      }
    }
    if (
      !inhoud ||
      typeof inhoud !== "object" ||
      typeof inhoud.cssthema_kloon !== "number" ||
      typeof inhoud.snapshot !== "string" ||
      !Array.isArray(inhoud.sheets)
    ) {
      pagina = null;
      fout(T.ongeldig, false);
      return;
    }
    // Tekens zijn hoogstens drie bytes; de server telt precies.
    var bytes = new Blob([data.bestand]).size;
    var stats = inhoud.stats && inhoud.stats.bestanden;
    pagina = {
      host: host,
      naam: schoneNaam(data.naam || inhoud.pagina),
      bestand: data.bestand,
      bestanden: (stats && Number(stats.ingesloten)) || 0,
    };
    toon("van", true, event.origin);
    toon("titel", true, String(inhoud.titel || "").slice(0, 200) || "-");
    toon("pagina", true, pagina.naam);
    toon("grootte", true, grootte(bytes));
    toon("details", true);
    toon("fout", false);
    toon("let-op", inhoud.cssthema_kloon < VERSIE, T.oud);
    if (bytes > MAX_BYTES) {
      fout(tekst("teGroot", { grootte: grootte(bytes), max: grootte(MAX_BYTES) }), false);
      return;
    }
    var eigen = opslag(SLEUTEL);
    if (eigen && typeof data.sleutel === "string" && data.sleutel === eigen) {
      toon("uitleg", false);
      bewaar();
      return;
    }
    status(T.ontvangen);
    toon("bewaar", true, T.bewaar);
    toon("uitleg", true, T.uitlegVraag);
    el("bewaar").focus();
  }

  toon("van-label", true, T.van);
  toon("titel-label", true, T.titel);
  toon("pagina-label", true, T.pagina);
  toon("grootte-label", true, T.grootte);
  toon("opnieuw", false, T.opnieuw);
  el("bewaar").addEventListener("click", bewaar);
  el("opnieuw").addEventListener("click", bewaar);
  el("sluit").addEventListener("click", function () {
    window.close();
  });

  if (!afzender) {
    status(T.geenOpener);
    el("services").href = "/services";
    toon("services", true, T.services);
    return;
  }
  status(T.wachten);
  window.addEventListener("message", ontvang);
  // De pagina van de app weet niet wanneer dit venster luistert: herhalen tot ze antwoordt.
  var keren = 0;
  function roep() {
    keren += 1;
    if (keren > 600 || afzender.closed) {
      clearInterval(roeper);
      return;
    }
    try {
      afzender.postMessage({ bron: BRON, type: "klaar" }, "*");
    } catch {
      clearInterval(roeper);
    }
  }
  roeper = setInterval(roep, 500);
  roep();
})();
