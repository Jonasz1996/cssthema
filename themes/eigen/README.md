# Own themes

[Nederlands](README.nl.md)

Themes for Jonas' own applications, in the style of aiverslag: a dark gradient, the network that
follows the mouse, glass cards and grey buttons with a glow, no scan lines. Unlike the `alg-*`
themes they are **standalone**: they do not need `algemeen.css` or `alg-kern`.

| File | What |
|---|---|
| `eigen-vaultx.css` | Vault-X (React, variables on `:root`) |
| `eigen-clusterforge.css` | ClusterForge (Next.js, Tailwind 4) |
| `eigen-media.css` | Media platform (React, tokens in `web/src/tokens.css`; light, dark and system) |
| `eigen-lokale-ai.css` | Lokale AI (`lokaleai/static/app.css`, ten variables on `:root`) |
| `eigen-modlab.css` | ModLab (`ui/*.html`, both generations of variables; the orange becomes the accent) |
| `eigen-pentest.css` | Pentest interface (Jinja templates with fixed colors; the client report stays light) |
| `eigen-aiverslag.css` | AI-verslag GUI V2 (variables on `:root`; its own network, no scanlines) |
| `eigen-cssthema.css` | The cssthema dashboard itself (the `--ct-*` tokens) |
| `varianten/eigen-var-*.css` | Color variants of all own themes (see below) |
| `eigen-gloed.js` | JS overlay: a soft glow under the mouse on cards and buttons |
| `../algemeen.js` | JS overlay: the network behind the app, with lines to the mouse (always grey) |
| `../effecten/eff-*.js` | Extra JS effects that follow the mouse (snow, stars, matrix ...), see [effecten/README.md](../effecten/README.md) |

The Homepage does not need an own theme: it already has the aiverslag style and takes a theme
from cssthema itself (*Settings › Appearance › Theme from cssthema*, for example
`https://css.example.com/alg-var-tokyonight.css`). So every `alg-var-*` works there.

All own themes are built on the source code of the app, not on a running installation (only
tested on screen with recreated pages). If something looks different after logging in, adjust
the block of that app.

## Using them

You pick CSS (the themes) and JS (the scripts) separately, per host, on the **Hosts** page of
the dashboard. In NPM every proxy host has the same rule; nothing changes there.

1. Dashboard › **Import** › **Upload**: the `themes/eigen/` folder (or the single files, also
   from `varianten/`), `themes/algemeen.js` and the effects you want from `themes/effecten/`,
   with **Yes, publish** and **New version of the existing theme**.
2. **Hosts** › the host of the app › theme `eigen-<app>` (optionally with a color in the
   **Color** column), scripts `algemeen` and `eigen-gloed` (and optionally an `eff-*`):

   | Host (example) | Theme | Scripts |
   |---|---|---|
   | `vaultx.example.com` | `eigen-vaultx` | none (see below) |
   | `clusterforge.example.com` | `eigen-clusterforge` | `algemeen`, `eigen-gloed` |
   | `media.example.com` | `eigen-media` | `algemeen`, `eigen-gloed` |
   | `lokaleai.example.com` | `eigen-lokale-ai` | `algemeen`, `eigen-gloed` |
   | `modlab.example.com` | `eigen-modlab` | `algemeen`, `eigen-gloed` |
   | `pentest.example.com` | `eigen-pentest` | `algemeen`, `eigen-gloed` |
   | `aiverslag.example.com` | `eigen-aiverslag` | `eigen-gloed` (has its own network) |
   | `cssthema.example.com` | `eigen-cssthema` | `eigen-gloed` (has its own network) |

3. Ctrl+F5 in the app.

- ClusterForge: turn on the dark theme in ClusterForge (button top right or Settings › Dark).
- Vault-X refuses stylesheets from another domain (CSP `style-src 'self'`): load the theme
  there through `/alg-thema/` as with `alg-vaultx.css`, and without scripts: a password vault
  gets no JavaScript from cssthema.
- Pentest: if you consider the interface sensitive, leave out the scripts; the theme works
  without them (then without network and mouse glow).

## Color variants

Every own theme colors with the same `--eigen-*` tokens. A variant from `varianten/` only
overrides those tokens and loads **last**, after `eigen-<app>`. On the *Hosts* page you pick it
in the **Color** column: for a host with an `eigen-*` theme it sets `eigen-var-<name>`, for the
others `alg-var-<name>`. The network of `algemeen.js` stays grey.

Dark: `nord`, `dracula`, `catppuccin`, `gruvbox`, `oceaan` (ocean), `tokyonight`, `solarized`,
`onedark`, `monokai`, `rosepine`, `everforest`, `kanagawa`, `ayu`, `github`, `material`,
`nightowl`, `palenight`, `horizon`, `cobalt`, `zenburn`, `oxocarbon`, `poimandres`, `flexoki`,
`synthwave`, `cyberpunk`, `matrix`, `amber`, `bos` (forest), `zonsondergang` (sunset), `sakura`,
`vulkaan` (volcano), `amethist` (amethyst), `ijs` (ice), `oled`, `kosmos` (cosmos),
`noorderlicht` (northern lights), `kerst` (Christmas), `woestijn` (desert), `storm`, `koffie`
(coffee), `middernacht` (midnight), `koraal` (coral), `robijn` (ruby), `limoen` (lime),
`printplaat` (circuit board), `halloween`. Light: `eigen-var-licht` (white glass, dark text,
without network).

The same palettes exist as `alg-var-*` for the general theme. They come from
`scripts/themes/varianten.py`: add a palette there and run the script; it keeps text, links and
buttons at a contrast of at least 4.5:1, and `--check` verifies that the files are up to date.

## Made by a script

You do not write the `eigen-<app>.css` files by hand: `scripts/themes/eigen.py` builds them from
two kinds of sources in `scripts/themes/eigen/`.

- **The style** (`stijlen/glas/`), the same for every app: `tokens.css` (the `--eigen-*` tokens),
  `basis.css` (background, mouse glow, selection) and `rollen.css`, with a building block per
  kind of element: `@rol glas`, `@rol knop` (button), `@rol veld` (field), `@rol titel` ...
- **The projects** (`projecten/<app>.css`), the elements of each app: plain CSS with that app's
  selectors and variables, with `@tokens;`, `@basis;` and `@rol <name>;` where the style goes.

```sh
python3 scripts/themes/eigen.py              # rebuild all own themes
python3 scripts/themes/eigen.py --check      # does themes/eigen/ match the sources?
python3 scripts/themes/eigen.py --stijl new --uit /tmp/try   # preview a new style
```

- **Big GUI update in an app** (other classes or variables): edit `projecten/<app>.css` and run
  the script.
- **New design for all apps**: copy `stijlen/glas/` to `stijlen/<new>/`, give the roles and the
  base the new look (same role names) and run `--stijl <new>`: every own theme gets that style at
  once. Colors for `alg-var-*` and `eigen-var-*` come from `scripts/themes/varianten.py`, so a new
  palette lands in the general theme and in all own themes at the same time.
- **A new own app**: a new file in `projecten/`, with that app's elements and the roles; no fixed
  colors, then the variants work by themselves.

## Adjusting

- Colors: the `--eigen-*` tokens (in `stijlen/glas/tokens.css`), or an `eigen-var-*` after it.
- Glow: `:root { --eigen-gloed: ".card, .btn"; }` picks the elements; `none` turns it off.
  `--eigen-gloed-kleur` and `--eigen-gloed-maat` set color and size.
- Network off: `:root { --alg-netwerk: 0; }`. A color after all:
  `:root { --alg-netwerk-kleur: 136, 192, 208; }`.
