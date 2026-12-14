/**
 * Vertalingen per taal en per namespace (`<taal>/<namespace>.json`). Elke namespace is een
 * eigen bestand zodat verschillende features tegelijk sleutels kunnen toevoegen zonder
 * merge-conflicten. `src/lib/i18n.ts` voegt ze samen tot één platte map met sleutels
 * `<namespace>.<sleutel>` (bv. `nav.themes`).
 *
 * Een nieuwe namespace toevoegen: het bestand in `en/` (en de andere talen) aanmaken en
 * hieronder in `en` opnemen; andere talen worden vanzelf gevonden. Engels is de bron van de sleutels (type `MessageKey`); de test
 * `i18n.test.ts` controleert dat het Nederlands dezelfde sleutels heeft.
 */
import enAuth from "./en/auth.json";
import enBeheer from "./en/beheer.json";
import enUsers from "./en/users.json";
import enCommon from "./en/common.json";
import enDashboard from "./en/dashboard.json";
import enEditor from "./en/editor.json";
import enHosts from "./en/hosts.json";
import enImport from "./en/import.json";
import enNav from "./en/nav.json";
import enOver from "./en/over.json";
import enPalettes from "./en/palettes.json";
import enServices from "./en/services.json";
import enThemaset from "./en/themaset.json";
import enThemes from "./en/themes.json";
import enVersions from "./en/versions.json";

export const en = {
  common: enCommon,
  nav: enNav,
  dashboard: enDashboard,
  themes: enThemes,
  editor: enEditor,
  versions: enVersions,
  palettes: enPalettes,
  import: enImport,
  hosts: enHosts,
  services: enServices,
  auth: enAuth,
  beheer: enBeheer,
  users: enUsers,
  over: enOver,
  themaset: enThemaset,
};

export type Namespaces = typeof en;
export type NamespaceName = keyof Namespaces & string;

/** Een taal: per namespace de teksten; mag sleutels missen (terugval op Engels). */
export type Catalog = { [N in NamespaceName]?: Partial<Record<keyof Namespaces[N], string>> };

/**
 * Alle talen, gevonden in de mappen naast dit bestand (`<taal>/<namespace>.json`). Een taal
 * toevoegen = een map met de vertaalde bestanden maken, met `common.languageName` (de naam van
 * de taal in die taal) en `common.switchToThis`; verder niets. Engels is de bron van de sleutels.
 */
const files = import.meta.glob<Record<string, string>>("./*/*.json", {
  eager: true,
  import: "default",
});

export const catalogs: Record<string, Catalog> = { en };
for (const [path, messages] of Object.entries(files)) {
  const match = /^\.\/([a-z]{2,3}(?:-[A-Z]{2})?)\/([a-z]+)\.json$/.exec(path);
  if (!match || match[1] === "en") continue;
  const [, language, namespace] = match as unknown as [string, string, string];
  const catalog = (catalogs[language] ??= {}) as Record<string, Record<string, string>>;
  catalog[namespace] = messages;
}

/** Het Nederlands (voor de tests die beide talen vergelijken). */
export const nl = catalogs.nl as Catalog;
