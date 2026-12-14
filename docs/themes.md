# Themes and palettes

## Themes

A theme is a CSS file with a name and a slug, for example `grafana` → `/grafana.css` on the
public CSS domain.

- **Draft and published**: you edit a draft; only **Publish** makes it live. Every publish is a
  new version, with a diff against the previous one and a one-click **rollback**.
- **Live editor**: Monaco with CSS autocomplete and linting, and a preview on a snapshot of the
  real app page (from **Services**) next to it.
- **Duplicate, export and import**: per theme, or all themes at once as one file.
- **Lint on publish**: syntax errors, `url()` or `@import` to a host outside the allowlist and
  script tricks (`expression(`, `javascript:`) are refused, with the line number.

## Palettes

A palette is a set of colours as `--ct-*` variables (`--ct-bg`, `--ct-surface`, `--ct-fg`,
`--ct-muted`, `--ct-accent`, …). A theme that uses those variables follows its palette: pick
another palette and every app with that theme changes colour at the same time.

cssthema has built-in palettes (Nord, Dracula, Catppuccin, Gruvbox, Solarized, Tokyo Night,
Terminal) and shows a WCAG contrast check for each. Duplicate a built-in palette to change it,
or import one as JSON.

Your own apps can use the same `--ct-*` tokens: see [Shared theme set](theme-set.md).

## Hosts: which app gets what

On the **Hosts** page every proxy host has a stack of themes, applied in order: usually a
general house style first, then the theme for that app. Hosts without their own row follow
`*`. The proxy loads `/host/<hostname>.css`, which is that stack in one file, with ETag and
caching.

## Getting a theme started

- **Import** existing CSS files, or a page by URL or upload, on **Import** and **Services**.
- **Services** keeps a snapshot of each app's page (HTML and CSS, without scripts), so the
  editor can preview against the real markup.
- Optional plugins add AI proposals, version detection after an app update and a contrast check.

Apps change their markup when they update. **Hosts › Check all** and the version detection
point out which themes need a look.
