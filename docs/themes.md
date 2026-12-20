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

## Ready-made themes, colors and effects

The repository comes with a theme library in [`themes/`](https://github.com/jbogaert-labs/cssthema/tree/main/themes) that you upload on **Import**:

- **General theme**: `algemeen.css` (or its lighter modules) works on almost any app, with the
  network background of `algemeen.js` that follows the mouse.
- **Color variants**: 46 dark palettes (`alg-var-nord`, `alg-var-tokyonight`, `alg-var-matrix`,
  `alg-var-kerst` ...) plus a light and an automatic variant. Pick one per host in the **Color**
  column on **Hosts**; the network stays grey.
- **Own themes** for Vault-X, ClusterForge, the media platform, Lokale AI, ModLab and the pentest
  interface (`eigen-*`), with the same palettes as `eigen-var-*`.
- **Effects**: 22 scripts that react to the mouse, such as snow, stars, matrix rain, fireflies,
  northern lights, a synthwave grid, sparks, rain with an umbrella around the cursor,
  fireworks, a school of fish, circuit-board traces, a radar, a cursor trail and tilting cards
  (`eff-*`).

CSS and JS stay separate: on **Hosts** a host gets its themes (look and colors) and its scripts
(network and effects) independently, while the rule in the proxy stays the same for every host.
More in the [theme library README](https://github.com/jbogaert-labs/cssthema/blob/main/themes/README.md).

## Getting a theme started

- **Import** existing CSS files, or a page by URL or upload, on **Import** and **Services**.
- **Services** keeps a snapshot of each app's page (HTML and CSS, without scripts), so the
  editor can preview against the real markup.

### Cloning a page with your browser

The best way to bring in a page is **Services › Clone with your browser**: you capture it the way
you see it, signed in and after JavaScript, with the menu or dialog open that you want to style.
This also works for apps behind Authentik and for apps that build everything with JavaScript.

1. Drag the **cssthema clone** button to your bookmarks bar.
2. Open the page of the app and click the bookmark. A panel appears top right.
3. Choose **Save to cssthema**: a window of the dashboard stores the page with your own session
   (the bookmark holds no password or API key). If that does not work (pop-ups blocked, or the
   app does not allow a window to another site), choose **Download** and upload the
   `.cssthema.json` file under **Upload a web page**.

The app's CSS, images and fonts come along, so the preview looks the same. Scripts, passwords and
what you typed into fields do not. If a bookmark does nothing on a page, paste the script
(**Copy script** button) into the browser console (F12).

A page fetched by its URL or by ClusterForge only sees the server's HTML: for an app that builds
its page with JavaScript that is an empty page. It gets the status **empty page**; capture it with
the bookmark instead.
- Optional plugins add AI proposals, version detection after an app update and a contrast check.

Apps change their markup when they update. **Hosts › Check all** and the version detection
point out which themes need a look.
