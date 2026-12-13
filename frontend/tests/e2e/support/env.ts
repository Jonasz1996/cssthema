import { fileURLToPath } from "node:url";

const apiPort = Number(process.env.E2E_API_PORT ?? 8020);
const webPort = Number(process.env.E2E_WEB_PORT ?? 4173);
const loginApiPort = Number(process.env.E2E_LOGIN_API_PORT ?? 8021);
const loginWebPort = Number(process.env.E2E_LOGIN_WEB_PORT ?? 4174);

/** Instellingen van de e2e-run; gedeeld door `playwright.config.ts` en de tests. */
export const E2E = {
  apiPort,
  webPort,
  loginApiPort,
  loginWebPort,
  /**
   * Tweede api met `AUTH_MODE=lokaal` (login verplicht, ook op het LAN) en een eigen preview
   * ervoor (R2-7). Alleen voor `login.spec.ts`; niet als `E2E_BASE_URL` gezet is.
   */
  loginBaseURL: `http://localhost:${loginWebPort}`,
  loginApiURL: `http://127.0.0.1:${loginApiPort}`,
  /** Waar de browser en `request` naartoe gaan (SPA + proxy naar de api). */
  baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${webPort}`,
  /** De api rechtstreeks (alleen gebruikt om te starten en te wachten). */
  apiURL: `http://127.0.0.1:${apiPort}`,
  /**
   * `CSS_FILES_DIR` van de api die de config zelf start. De import-test vraagt de map aan de
   * api (`GET /api/v1/dashboard`), zodat hij ook werkt met een api die al draaide.
   */
  cssFilesDir:
    process.env.E2E_CSS_FILES_DIR ??
    fileURLToPath(new URL("../../../test-results/css-files", import.meta.url)),
  /** `STORAGE_DIR` van de api (snapshots en hun bestanden uit de upload-tests). */
  storageDir: fileURLToPath(new URL("../../../test-results/storage", import.meta.url)),
} as const;

/** Omgeving van de tweede api (login verplicht) én van `cssthema-account` in `login.spec.ts`. */
export const LOGIN_API_ENV: Record<string, string> = {
  DATABASE_URL:
    process.env.DATABASE_URL ?? "postgresql+asyncpg://cssthema:cssthema@localhost:5432/cssthema",
  REDIS_URL: process.env.REDIS_URL ?? "redis://localhost:6379/0",
  AUTH_MODE: "lokaal",
  // Alleen voor de test; nooit een echte sleutel.
  SECRET_KEY: "e2e-login-0000000000000000000000000000000000000000000000000000000000",
  PUBLIC_BASE_URL: `http://localhost:${loginWebPort}`,
  CSS_FILES_DIR: E2E.cssFilesDir,
  STORAGE_DIR: E2E.storageDir,
  CSS_REFRESH_URL: "",
  LOG_JSON: "false",
  LOG_LEVEL: "WARNING",
  DEFAULT_LANGUAGE: "nl",
};
