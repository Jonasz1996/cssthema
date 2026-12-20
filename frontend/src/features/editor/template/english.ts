/**
 * Het CSS-template (`generate.ts`) in het Engels: de commentaar, de omschrijving achter elke
 * variabele en de namen van de variabelen (`--tpl-achtergrond` → `--tpl-background`). Het
 * template wordt in het Nederlands gebouwd; voor een Engelse (of andere) gebruiker vertaalt
 * `toEnglish` het resultaat en lijnt het de `:root`-regels opnieuw uit.
 */

const NAMES: Readonly<Record<string, string>> = {
  achtergrond: "background",
  tekst: "text",
  accent: "accent",
  link: "link",
  "kop-achtergrond": "header-background",
  "kop-tekst": "header-text",
  "zijbalk-achtergrond": "sidebar-background",
  "zijbalk-tekst": "sidebar-text",
  "paneel-achtergrond": "panel-background",
  "paneel-tekst": "panel-text",
  titel: "heading",
  rand: "border",
  "knop-achtergrond": "button-background",
  "knop-tekst": "button-text",
  "knop-rand": "button-border",
  "invoer-achtergrond": "input-background",
  "invoer-tekst": "input-text",
  "invoer-rand": "input-border",
  "tabel-kop-achtergrond": "table-header-background",
  "tabel-kop-tekst": "table-header-text",
  "tabel-achtergrond": "table-background",
  "tabel-rand": "table-border",
  "voet-achtergrond": "footer-background",
  "voet-tekst": "footer-text",
  gedempt: "muted",
};

const LABELS: Readonly<Record<string, string>> = {
  "achtergrond van de pagina": "page background",
  tekst: "text",
  "accent (hoofdknop, actieve link)": "accent (main button, active link)",
  links: "links",
  kopbalk: "header bar",
  "tekst in de kopbalk": "text in the header bar",
  "navigatie / zijbalk": "navigation / sidebar",
  "tekst in navigatie / zijbalk": "text in navigation / sidebar",
  "kaarten / panelen": "cards / panels",
  "tekst in kaarten / panelen": "text in cards / panels",
  "titels (h1–h4)": "headings (h1–h4)",
  "randen en lijnen": "borders and lines",
  knoppen: "buttons",
  "tekst op knoppen": "text on buttons",
  "rand van knoppen": "button border",
  invoervelden: "input fields",
  "tekst in invoervelden": "text in input fields",
  "rand van invoervelden": "input field border",
  tabelkoppen: "table headers",
  "tekst in tabelkoppen": "text in table headers",
  tabelcellen: "table cells",
  "rand van tabellen": "table border",
  voettekst: "footer",
  "tekst in de voettekst": "text in the footer",
  "placeholders, minder belangrijke tekst": "placeholders, less important text",
};

const LINES: Readonly<Record<string, string>> = {
  " * Pas alleen de kleuren in :root aan: alle regels hieronder verwijzen ernaar.":
    " * Only change the colors in :root: every rule below refers to them.",
  " * Een waarde var(--tpl-…) betekent: had op de pagina dezelfde kleur. Vervang ze door een":
    " * A value var(--tpl-…) means: it had the same color on the page. Replace it with a color",
  " * eigen kleur om dat onderdeel los te kleuren.": " * of its own to color that part separately.",
  "/* Basis: de elementen van de pagina */": "/* Base: the elements of the page */",
  "/* Classes en id's van deze pagina (meest voorkomend eerst) */":
    "/* Classes and ids of this page (most common first) */",
};

const VARIABLE = /--tpl-([a-z0-9-]+)/g;
const ROOT_LINE = /^ {2}--tpl-([a-z0-9-]+):\s*(.*?); \/\* (.*) \*\/$/;

function name(dutch: string): string {
  if (NAMES[dutch]) return NAMES[dutch];
  const color = /^kleur-(\d+)$/.exec(dutch);
  return color ? `color-${color[1]}` : dutch;
}

function label(dutch: string): string {
  if (LABELS[dutch]) return LABELS[dutch];
  return dutch.startsWith("o.a. ") ? `e.g. ${dutch.slice(5)}` : dutch;
}

/** Het Nederlandse template (uit `generateTemplate`) in het Engels. */
export function toEnglish(css: string): string {
  const lines = css.split("\n").map((line) => {
    if (LINES[line]) return LINES[line];
    if (line.startsWith("/* CSS-template uit ")) {
      return `/* CSS template from ${line.slice("/* CSS-template uit ".length)}`;
    }
    return line;
  });
  // De :root-regels: naam, waarde en omschrijving vertalen, daarna opnieuw uitlijnen.
  const rows: { at: number; name: string; value: string; label: string }[] = [];
  lines.forEach((line, at) => {
    const match = ROOT_LINE.exec(line);
    if (match) {
      rows.push({
        at,
        name: name(match[1]!),
        value: match[2]!.replace(VARIABLE, (_, n: string) => `--tpl-${name(n)}`),
        label: label(match[3]!),
      });
    }
  });
  const longest = Math.max(0, ...rows.map((row) => row.name.length));
  for (const row of rows) {
    lines[row.at] =
      `  --tpl-${row.name}:${" ".repeat(longest - row.name.length + 1)}${row.value}; /* ${row.label} */`;
  }
  return lines
    .map((line, at) =>
      rows.some((row) => row.at === at)
        ? line
        : line.replace(VARIABLE, (_, n: string) => `--tpl-${name(n)}`),
    )
    .join("\n");
}
