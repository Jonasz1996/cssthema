import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { installStaleChunkReload } from "./app/stale-chunk";
import { installStyleNonce } from "./lib/csp";
import { installCtTheme } from "./lib/ct-thema";
import "./styles/globals.css";

// CSP zonder 'unsafe-inline': stijlblokken van bibliotheken (Monaco) krijgen de nonce.
installStyleNonce();
// Oude chunk na een update (404): één keer herladen, daarna toont de route een melding.
installStaleChunkReload();
// Gekozen ct-thema (cookie ct_thema of localStorage) vóór de eerste render.
installCtTheme();

const container = document.getElementById("root");
if (!container) throw new Error("#root element missing");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
