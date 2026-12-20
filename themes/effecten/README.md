# Effects

[Nederlands](README.nl.md)

JS effects for any app behind cssthema, in the spirit of the network of `algemeen.js`: they
react to the mouse (and to a click or tap). Each effect is its own script, separate from the
themes: the CSS sets the look and colors, the script adds the movement. The network of
`algemeen.js` stays; an effect comes on top of it.

| Script | Effect | Mouse | Click | Fits |
|---|---|---|---|---|
| `eff-sneeuw` | snow drifting down | blows the flakes aside and carries them along | a gust of wind | `ijs`, `kerst` |
| `eff-sterren` | starry sky in three layers | parallax; stars light up and form a constellation around the mouse | a shooting star | `kosmos`, `noorderlicht` |
| `eff-matrix` | digital rain of characters | rain falls faster, heads light up white | the rain restarts from there | `matrix`, `amber` |
| `eff-vuurvliegjes` | blinking fireflies | they swarm around the cursor | they scatter | `bos` |
| `eff-bubbels` | rising bubbles | pushes them aside; moving fast pops them | pops the nearby bubbles, blows new ones | `oceaan` |
| `eff-bloesem` | sakura petals | wind and a small whirlwind | blows them around | `sakura` |
| `eff-aurora` | northern lights in the top half | the light bends up and brightens | a flare | `nord`, `noorderlicht` |
| `eff-raster` | synthwave floor under a striped sun | the vanishing point follows; moving fast speeds up | a light pulse across the floor | `synthwave` |
| `eff-hexagon` | a grid of hexagons | lights up around the mouse and fades | a wave through the grid | `cyberpunk` |
| `eff-vonken` | glowing sparks rising | they swirl in the heat; moving fast leaves a trail of sparks | a shower of sparks | `vulkaan`, `amber` |
| `eff-regen` | slanting rain with splashes | an invisible umbrella above the cursor; the mouse sets the wind | lightning (not on a button or link) | `storm`, `tokyonight` |
| `eff-zoeklicht` | a soft spotlight behind the page | follows with a delay; searches by itself when the mouse rests | a flash | `woestijn`, `koffie`, `zonsondergang` |
| `eff-vuurwerk` | fireworks: rockets that burst into colored sparks | the rockets aim near the cursor | fires one that bursts right there (on a button or link just a few sparks) | `middernacht`, `kosmos`, `oled` |
| `eff-vissen` | a school of small fish | they dart away from the cursor | drops food that they come and eat | `oceaan`, `koraal` |
| `eff-golven` | a sea along the bottom, in four layers | the water rises under the mouse; moving fast makes the sea rougher | a pebble that splashes and sends out waves | `oceaan`, `koraal`, `ijs` |
| `eff-circuit` | circuit-board traces with light pulses | traces near the mouse light up and send out pulses | a burst of pulses from that spot | `printplaat`, `matrix`, `oxocarbon` |
| `eff-radar` | a radar screen with a rotating beam and blips | the range ring follows the mouse; the beam pings the cursor | a target that stays for a few sweeps | `matrix`, `limoen`, `noorderlicht` |
| `eff-stroming` | particles that follow a flow and leave silky trails | a whirlpool around the cursor | blows the particles apart | `nightowl`, `amethist`, `poimandres` |
| `eff-mist` | fog banks drifting by | the fog opens around the mouse and closes again; moving fast stirs it | blows a hole | `halloween`, `storm`, `zenburn` |
| `eff-kompas` | a field of needles, like iron filings around a magnet | they all point at the mouse | a shock wave that sets them spinning | `cobalt`, `storm`, `flexoki` |
| `eff-spoor` | a comet trail behind the pointer | the trail itself | a ring with sparkles | any variant |
| `eff-kantel` | cards tilt along with the mouse (no canvas) | the card under the mouse turns toward you | | any variant |

All except `eff-spoor` and `eff-kantel` draw **behind** the page, like the network. `eff-spoor`
draws on top of it (clicks go straight through); `eff-kantel` turns the cards themselves.

## Using them

1. Dashboard › **Import** › **Upload**: the files from this folder (with **Yes, publish** and
   **New version of the existing theme**). Every `.js` becomes a script with the same name.
2. **Hosts** › a host (or `*`) › scripts: add for example `eff-sneeuw`, next to `algemeen`. More
   than one effect per host works (`eff-aurora` with `eff-sterren`, or any effect with
   `eff-spoor` and `eff-kantel`).
3. Ctrl+F5 in the app.

The NPM rule stays the same for every host. Not on a password vault or another app where you
type secrets (see *One rule for all hosts* in [../README.md](../README.md)).

## Color

An effect takes the accent of the color variant on that host (`alg-var-*` or `eigen-var-*`); on
a grey theme without a variant it uses its own colors (white snow, green matrix, pink blossom
...). On a light variant it switches to darker tones by itself. Choosing yourself, in a theme or
in the CSS of a host:

```css
:root {
  --eff-kleur: 136, 192, 208;   /* main color (r, g, b or #hex) */
  --eff-kleur-2: 255, 255, 255; /* second color, where the effect uses one */
}
```

## Settings

All in CSS, for example in a variant or a small theme of your own on that host:

| Variable | What |
|---|---|
| `--eff: none` | all effects off |
| `--eff-<name>: 0` | one effect off, for example `--eff-sneeuw: 0` |
| `--eff-dichtheid`, `--eff-<name>-dichtheid` | amount, 0.1 to 3 (default 1) |
| `--eff-snelheid`, `--eff-<name>-snelheid` | speed, 0.1 to 3 (default 1) |
| `--eff-zicht`, `--eff-<name>-zicht` | opacity of the layer, 0 to 1 |
| `--eff-kantel` | which elements tilt (selector), default cards and panels; `none` turns it off |
| `--eff-kantel-max` | maximum tilt in degrees (default 5) |

Example: no effects on phones, and less snow everywhere else:

```css
@media (pointer: coarse) { :root { --eff: none; } }
:root { --eff-sneeuw-dichtheid: 0.6; }
```

## Good to know

- **prefers-reduced-motion**: a still image (or nothing for `eff-spoor` and `eff-kantel`).
- Nothing runs in an iframe, and an effect pauses when the tab is hidden, when the app covers
  the whole window, or when the app draws its own canvas over the window (the Homepage, allow,
  aiverslag).
- Every effect checks every two seconds whether its CSS changed (color, on/off, amount): a
  different variant takes effect without reloading.
- Cost: about as much as the network of `algemeen.js` (measured 15 to 55 ms of script per second
  on a 1280×800 window, without GPU); the heaviest (`eff-aurora` and `eff-mist`) draw at 30
  frames per second.
- `eff-kantel` leaves large areas alone and does not tilt a card while you type in it.

## Making or changing an effect

The scripts here are generated: change `scripts/themes/effecten/<name>.js` (one effect) or
`scripts/themes/effecten/kern.js` (what all effects share: canvas, mouse, loop, colors, still
image) and run `python scripts/themes/effecten.py`; `--check` verifies that this folder is up to
date. A new `<name>.js` there becomes `eff-<name>.js` here, and the theme test
(`pnpm e2e:themes`) checks every effect automatically.
