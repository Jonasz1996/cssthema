"""Maakt kleurvarianten van het algemene thema (stappenplan C4): themes/varianten/alg-var-*.css,
en uit dezelfde paletten die van de eigen thema's: themes/eigen/varianten/eigen-var-*.css.

Een variant overschrijft alleen de `--alg-*`-tokens uit `:root` van algemeen.css (of de
`--eigen-*`-tokens van een eigen thema); laad hem als laatste (op de Hosts-pagina: onderaan
de lijst van een host, of bij `*` voor alles). Het netwerk van algemeen.js blijft grijs.
Knoppen en statusvlakken worden zo nodig donkerder gemaakt tot de tekst erop minstens 4.5:1
haalt (WCAG AA). `--check` controleert dat de bestanden up-to-date zijn (CI).

    python scripts/themes/varianten.py [--check]
"""

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / "themes" / "varianten"
EIGEN_TARGET = ROOT / "themes" / "eigen" / "varianten"

# Per variant: de bronkleuren van het palet; de rest wordt afgeleid.
PALETTES: dict[str, dict[str, str]] = {
    "nord": {
        "titel": "Nord (nordtheme.com)",
        "diep": "#242933",
        "basis": "#2e3440",
        "vlak": "#3b4252",
        "vlak2": "#434c5e",
        "tekst": "#d8dee9",
        "sterk": "#eceff4",
        "gedempt": "#a7b1c2",
        "link": "#88c0d0",
        "accent": "#88c0d0",
        "knop": "#5e81ac",
        "ok": "#a3be8c",
        "fout": "#bf616a",
        "waarschuwing": "#ebcb8b",
        "info": "#81a1c1",
    },
    "dracula": {
        "titel": "Dracula (draculatheme.com)",
        "diep": "#191a21",
        "basis": "#21222c",
        "vlak": "#282a36",
        "vlak2": "#343746",
        "tekst": "#f8f8f2",
        "sterk": "#ffffff",
        "gedempt": "#b2b8d6",
        "link": "#bd93f9",
        "accent": "#bd93f9",
        "knop": "#6272a4",
        "ok": "#50fa7b",
        "fout": "#ff5555",
        "waarschuwing": "#f1fa8c",
        "info": "#8be9fd",
    },
    "catppuccin": {
        "titel": "Catppuccin Mocha (catppuccin.com)",
        "diep": "#11111b",
        "basis": "#181825",
        "vlak": "#1e1e2e",
        "vlak2": "#313244",
        "tekst": "#cdd6f4",
        "sterk": "#ffffff",
        "gedempt": "#a6adc8",
        "link": "#89b4fa",
        "accent": "#cba6f7",
        "knop": "#7f6aa8",
        "ok": "#a6e3a1",
        "fout": "#f38ba8",
        "waarschuwing": "#f9e2af",
        "info": "#89dceb",
    },
    "gruvbox": {
        "titel": "Gruvbox dark (github.com/morhetz/gruvbox)",
        "diep": "#1d2021",
        "basis": "#282828",
        "vlak": "#32302f",
        "vlak2": "#3c3836",
        "tekst": "#ebdbb2",
        "sterk": "#fbf1c7",
        "gedempt": "#bdae93",
        "link": "#83a598",
        "accent": "#fe8019",
        "knop": "#7c6f64",
        "ok": "#b8bb26",
        "fout": "#fb4934",
        "waarschuwing": "#fabd2f",
        "info": "#83a598",
    },
    "oceaan": {
        "titel": "Oceaan (donkerblauw met cyaan accent)",
        "diep": "#050b14",
        "basis": "#0b1726",
        "vlak": "#102033",
        "vlak2": "#16304a",
        "tekst": "#d4e4f2",
        "sterk": "#ffffff",
        "gedempt": "#93abc2",
        "link": "#6fd3ff",
        "accent": "#38bdf8",
        "knop": "#1f6f99",
        "ok": "#6ee7a8",
        "fout": "#f78c8c",
        "waarschuwing": "#f5c46b",
        "info": "#7cc4ff",
    },
    "tokyonight": {
        "titel": "Tokyo Night (github.com/folke/tokyonight.nvim)",
        "diep": "#16161e",
        "basis": "#1a1b26",
        "vlak": "#1f2335",
        "vlak2": "#292e42",
        "tekst": "#c0caf5",
        "sterk": "#ffffff",
        "gedempt": "#a9b1d6",
        "link": "#7aa2f7",
        "accent": "#7aa2f7",
        "knop": "#3d59a1",
        "ok": "#9ece6a",
        "fout": "#f7768e",
        "waarschuwing": "#e0af68",
        "info": "#7dcfff",
    },
    "solarized": {
        "titel": "Solarized dark (ethanschoonover.com/solarized)",
        "diep": "#00212b",
        "basis": "#002b36",
        "vlak": "#073642",
        "vlak2": "#0d4250",
        "tekst": "#93a1a1",
        "sterk": "#fdf6e3",
        "gedempt": "#839496",
        "link": "#268bd2",
        "accent": "#2aa198",
        "knop": "#268bd2",
        "ok": "#859900",
        "fout": "#dc322f",
        "waarschuwing": "#b58900",
        "info": "#2aa198",
    },
    "onedark": {
        "titel": "One Dark (Atom)",
        "diep": "#1b1f27",
        "basis": "#21252b",
        "vlak": "#282c34",
        "vlak2": "#2c313c",
        "tekst": "#abb2bf",
        "sterk": "#ffffff",
        "gedempt": "#9da5b4",
        "link": "#61afef",
        "accent": "#61afef",
        "knop": "#4d78cc",
        "ok": "#98c379",
        "fout": "#e06c75",
        "waarschuwing": "#e5c07b",
        "info": "#56b6c2",
    },
    "monokai": {
        "titel": "Monokai",
        "diep": "#1e1f1c",
        "basis": "#272822",
        "vlak": "#2d2e27",
        "vlak2": "#3e3d32",
        "tekst": "#f8f8f2",
        "sterk": "#ffffff",
        "gedempt": "#a59f85",
        "link": "#66d9ef",
        "accent": "#a6e22e",
        "knop": "#75715e",
        "ok": "#a6e22e",
        "fout": "#f92672",
        "waarschuwing": "#e6db74",
        "info": "#66d9ef",
    },
    "rosepine": {
        "titel": "Rosé Pine (rosepinetheme.com)",
        "diep": "#191724",
        "basis": "#1f1d2e",
        "vlak": "#26233a",
        "vlak2": "#2a2740",
        "tekst": "#e0def4",
        "sterk": "#ffffff",
        "gedempt": "#908caa",
        "link": "#9ccfd8",
        "accent": "#ebbcba",
        "knop": "#907aa9",
        "ok": "#9ccfd8",
        "fout": "#eb6f92",
        "waarschuwing": "#f6c177",
        "info": "#c4a7e7",
    },
    "everforest": {
        "titel": "Everforest dark (github.com/sainnhe/everforest)",
        "diep": "#1e2326",
        "basis": "#272e33",
        "vlak": "#2e383c",
        "vlak2": "#374145",
        "tekst": "#d3c6aa",
        "sterk": "#fdf6e3",
        "gedempt": "#9da9a0",
        "link": "#7fbbb3",
        "accent": "#a7c080",
        "knop": "#5c7a5e",
        "ok": "#a7c080",
        "fout": "#e67e80",
        "waarschuwing": "#dbbc7f",
        "info": "#7fbbb3",
    },
    "kanagawa": {
        "titel": "Kanagawa (github.com/rebelot/kanagawa.nvim)",
        "diep": "#16161d",
        "basis": "#1f1f28",
        "vlak": "#2a2a37",
        "vlak2": "#363646",
        "tekst": "#dcd7ba",
        "sterk": "#ffffff",
        "gedempt": "#a6a69c",
        "link": "#7e9cd8",
        "accent": "#957fb8",
        "knop": "#54546d",
        "ok": "#98bb6c",
        "fout": "#ff5d62",
        "waarschuwing": "#e6c384",
        "info": "#7fb4ca",
    },
    "ayu": {
        "titel": "Ayu Mirage (github.com/ayu-theme)",
        "diep": "#1a1f29",
        "basis": "#1f2430",
        "vlak": "#242936",
        "vlak2": "#2d3343",
        "tekst": "#cccac2",
        "sterk": "#ffffff",
        "gedempt": "#8a9199",
        "link": "#73d0ff",
        "accent": "#ffcc66",
        "knop": "#4f6a8f",
        "ok": "#87d96c",
        "fout": "#f28779",
        "waarschuwing": "#ffd173",
        "info": "#5ccfe6",
    },
    "github": {
        "titel": "GitHub Dark",
        "diep": "#010409",
        "basis": "#0d1117",
        "vlak": "#161b22",
        "vlak2": "#21262d",
        "tekst": "#c9d1d9",
        "sterk": "#ffffff",
        "gedempt": "#8b949e",
        "link": "#58a6ff",
        "accent": "#58a6ff",
        "knop": "#238636",
        "ok": "#3fb950",
        "fout": "#f85149",
        "waarschuwing": "#d29922",
        "info": "#58a6ff",
    },
    "material": {
        "titel": "Material Ocean",
        "diep": "#090b10",
        "basis": "#0f111a",
        "vlak": "#1a1c25",
        "vlak2": "#232634",
        "tekst": "#a6accd",
        "sterk": "#ffffff",
        "gedempt": "#8f93a2",
        "link": "#82aaff",
        "accent": "#89ddff",
        "knop": "#3e4a8a",
        "ok": "#c3e88d",
        "fout": "#f07178",
        "waarschuwing": "#ffcb6b",
        "info": "#89ddff",
    },
    "nightowl": {
        "titel": "Night Owl (github.com/sdras/night-owl-vscode-theme)",
        "diep": "#010e1a",
        "basis": "#011627",
        "vlak": "#0b253a",
        "vlak2": "#1d3b53",
        "tekst": "#d6deeb",
        "sterk": "#ffffff",
        "gedempt": "#89a4bb",
        "link": "#82aaff",
        "accent": "#7fdbca",
        "knop": "#7e57c2",
        "ok": "#22da6e",
        "fout": "#ef5350",
        "waarschuwing": "#ffeb95",
        "info": "#82aaff",
    },
    "palenight": {
        "titel": "Palenight (github.com/whizkydee/vscode-palenight-theme)",
        "diep": "#1c1f2b",
        "basis": "#232738",
        "vlak": "#292d3e",
        "vlak2": "#313850",
        "tekst": "#bfc7d5",
        "sterk": "#ffffff",
        "gedempt": "#959dcb",
        "link": "#82aaff",
        "accent": "#c792ea",
        "knop": "#7e57c2",
        "ok": "#c3e88d",
        "fout": "#ff5572",
        "waarschuwing": "#ffcb6b",
        "info": "#89ddff",
    },
    "horizon": {
        "titel": "Horizon (github.com/jolaleye/horizon-theme-vscode)",
        "diep": "#16161c",
        "basis": "#1c1e26",
        "vlak": "#232530",
        "vlak2": "#2e303e",
        "tekst": "#d5d8da",
        "sterk": "#ffffff",
        "gedempt": "#a3a6b4",
        "link": "#3fc4de",
        "accent": "#e95678",
        "knop": "#b877db",
        "ok": "#29d398",
        "fout": "#f43e5c",
        "waarschuwing": "#fab795",
        "info": "#26bbd9",
    },
    "cobalt": {
        "titel": "Cobalt2 (github.com/wesbos/cobalt2-vscode)",
        "diep": "#0d1c29",
        "basis": "#122738",
        "vlak": "#193549",
        "vlak2": "#1f4662",
        "tekst": "#e1efff",
        "sterk": "#ffffff",
        "gedempt": "#aaaaaa",
        "link": "#9effff",
        "accent": "#ffc600",
        "knop": "#0088ff",
        "ok": "#3ad900",
        "fout": "#ff628c",
        "waarschuwing": "#ffc600",
        "info": "#80fcff",
    },
    "zenburn": {
        "titel": "Zenburn (github.com/bbatsov/zenburn-emacs)",
        "diep": "#2b2b2b",
        "basis": "#383838",
        "vlak": "#3f3f3f",
        "vlak2": "#494949",
        "tekst": "#dcdccc",
        "sterk": "#ffffef",
        "gedempt": "#989890",
        "link": "#8cd0d3",
        "accent": "#f0dfaf",
        "knop": "#5f7f5f",
        "ok": "#7f9f7f",
        "fout": "#cc9393",
        "waarschuwing": "#dfaf8f",
        "info": "#8cd0d3",
    },
    "oxocarbon": {
        "titel": "Oxocarbon (github.com/nyoom-engineering/oxocarbon.nvim)",
        "diep": "#131313",
        "basis": "#161616",
        "vlak": "#262626",
        "vlak2": "#393939",
        "tekst": "#dde1e6",
        "sterk": "#ffffff",
        "gedempt": "#a2a9b0",
        "link": "#78a9ff",
        "accent": "#3ddbd9",
        "knop": "#0f62fe",
        "ok": "#42be65",
        "fout": "#ee5396",
        "waarschuwing": "#f1c21b",
        "info": "#33b1ff",
    },
    "poimandres": {
        "titel": "Poimandres (github.com/drcmda/poimandres-theme)",
        "diep": "#13151c",
        "basis": "#171922",
        "vlak": "#1b1e28",
        "vlak2": "#303340",
        "tekst": "#a6accd",
        "sterk": "#e4f0fb",
        "gedempt": "#767c9d",
        "link": "#add7ff",
        "accent": "#5de4c7",
        "knop": "#42675a",
        "ok": "#5de4c7",
        "fout": "#d0679d",
        "waarschuwing": "#fffac2",
        "info": "#89ddff",
    },
    "flexoki": {
        "titel": "Flexoki dark (stephango.com/flexoki)",
        "diep": "#100f0f",
        "basis": "#1c1b1a",
        "vlak": "#282726",
        "vlak2": "#343331",
        "tekst": "#cecdc3",
        "sterk": "#fffcf0",
        "gedempt": "#878580",
        "link": "#4385be",
        "accent": "#3aa99f",
        "knop": "#24837b",
        "ok": "#879a39",
        "fout": "#d14d41",
        "waarschuwing": "#d0a215",
        "info": "#4385be",
    },
    "synthwave": {
        "titel": "Synthwave (neonroze en cyaan op paars)",
        "diep": "#1a1033",
        "basis": "#241b2f",
        "vlak": "#2a2139",
        "vlak2": "#34294f",
        "tekst": "#f0e6ff",
        "sterk": "#ffffff",
        "gedempt": "#b6a8d0",
        "link": "#ff7edb",
        "accent": "#ff7edb",
        "knop": "#a1338a",
        "ok": "#72f1b8",
        "fout": "#fe4450",
        "waarschuwing": "#fede5d",
        "info": "#36f9f6",
    },
    "cyberpunk": {
        "titel": "Cyberpunk (cyaan en geel op zwartblauw)",
        "diep": "#000b0e",
        "basis": "#05141a",
        "vlak": "#0a1f27",
        "vlak2": "#102c36",
        "tekst": "#d6f7ff",
        "sterk": "#ffffff",
        "gedempt": "#7fb7c4",
        "link": "#00f0ff",
        "accent": "#fcee0a",
        "knop": "#b0006b",
        "ok": "#00ff9f",
        "fout": "#ff003c",
        "waarschuwing": "#fcee0a",
        "info": "#00f0ff",
    },
    "matrix": {
        "titel": "Matrix (groene terminal)",
        "diep": "#000300",
        "basis": "#020a03",
        "vlak": "#061208",
        "vlak2": "#0b1d0e",
        "tekst": "#b8f5c0",
        "sterk": "#e8ffe8",
        "gedempt": "#6fbf7a",
        "link": "#39ff6a",
        "accent": "#00ff41",
        "knop": "#1f7a35",
        "ok": "#39ff6a",
        "fout": "#ff6b6b",
        "waarschuwing": "#e6e65c",
        "info": "#7de8ff",
    },
    "amber": {
        "titel": "Amber (oranje terminal)",
        "diep": "#0d0700",
        "basis": "#140b00",
        "vlak": "#1d1103",
        "vlak2": "#2a1a06",
        "tekst": "#ffd9a0",
        "sterk": "#fff3dc",
        "gedempt": "#c99a55",
        "link": "#ffb000",
        "accent": "#ffb000",
        "knop": "#8a5a00",
        "ok": "#c8d96a",
        "fout": "#ff7a5c",
        "waarschuwing": "#ffcc4d",
        "info": "#ffd27a",
    },
    "bos": {
        "titel": "Bos (donkergroen)",
        "diep": "#07110b",
        "basis": "#0c1a12",
        "vlak": "#11241a",
        "vlak2": "#183224",
        "tekst": "#d4ead9",
        "sterk": "#ffffff",
        "gedempt": "#93b59d",
        "link": "#7ad3a0",
        "accent": "#4ade80",
        "knop": "#2f7a4f",
        "ok": "#86efac",
        "fout": "#f78c8c",
        "waarschuwing": "#f5c46b",
        "info": "#7cc4ff",
    },
    "zonsondergang": {
        "titel": "Zonsondergang (oranje en roze op wijnrood)",
        "diep": "#140a12",
        "basis": "#1d0f1a",
        "vlak": "#2a1424",
        "vlak2": "#3a1b30",
        "tekst": "#fbe3ea",
        "sterk": "#ffffff",
        "gedempt": "#c79aae",
        "link": "#ff9e7a",
        "accent": "#ff7a59",
        "knop": "#a8325a",
        "ok": "#8fd6a4",
        "fout": "#ff6b81",
        "waarschuwing": "#ffc46b",
        "info": "#9cc9ff",
    },
    "sakura": {
        "titel": "Sakura (zachtroze)",
        "diep": "#170d14",
        "basis": "#21131c",
        "vlak": "#2b1925",
        "vlak2": "#3a2232",
        "tekst": "#f6e1ec",
        "sterk": "#ffffff",
        "gedempt": "#c8a2b6",
        "link": "#ffb7d5",
        "accent": "#f9a8d4",
        "knop": "#9d4a74",
        "ok": "#a7e3b5",
        "fout": "#ff8aa0",
        "waarschuwing": "#f5cf86",
        "info": "#a9c8ff",
    },
    "vulkaan": {
        "titel": "Vulkaan (lava op zwart)",
        "diep": "#0f0605",
        "basis": "#170a08",
        "vlak": "#22100c",
        "vlak2": "#321812",
        "tekst": "#f3ddd6",
        "sterk": "#ffffff",
        "gedempt": "#c09a8e",
        "link": "#ff8a5c",
        "accent": "#ff4d2e",
        "knop": "#a3361f",
        "ok": "#8fd6a4",
        "fout": "#ff6b6b",
        "waarschuwing": "#ffb347",
        "info": "#9cc9ff",
    },
    "amethist": {
        "titel": "Amethist (paars)",
        "diep": "#0e0a17",
        "basis": "#151023",
        "vlak": "#1d1630",
        "vlak2": "#281e42",
        "tekst": "#e6defa",
        "sterk": "#ffffff",
        "gedempt": "#ab9fcb",
        "link": "#c4a5ff",
        "accent": "#a78bfa",
        "knop": "#6d4fc2",
        "ok": "#86efac",
        "fout": "#fca5a5",
        "waarschuwing": "#fcd34d",
        "info": "#93c5fd",
    },
    "ijs": {
        "titel": "IJs (koel blauwgrijs)",
        "diep": "#0b1016",
        "basis": "#10171f",
        "vlak": "#16202b",
        "vlak2": "#1d2a38",
        "tekst": "#dce7f2",
        "sterk": "#ffffff",
        "gedempt": "#9fb3c8",
        "link": "#a5d8ff",
        "accent": "#a5d8ff",
        "knop": "#3d6a91",
        "ok": "#8fe3c0",
        "fout": "#f4a3a3",
        "waarschuwing": "#f2d08a",
        "info": "#a5d8ff",
    },
    "oled": {
        "titel": "OLED (puur zwart, spaart batterij)",
        "diep": "#000000",
        "basis": "#000000",
        "vlak": "#0a0a0a",
        "vlak2": "#141414",
        "tekst": "#e6e6e6",
        "sterk": "#ffffff",
        "gedempt": "#9a9a9a",
        "link": "#8ab4f8",
        "accent": "#8ab4f8",
        "knop": "#3c5a99",
        "ok": "#8fd6a4",
        "fout": "#e58b8b",
        "waarschuwing": "#e6b56b",
        "info": "#9cc9ff",
    },
    "kosmos": {
        "titel": "Kosmos (diep ruimteblauw)",
        "diep": "#05040f",
        "basis": "#0a0820",
        "vlak": "#120f2e",
        "vlak2": "#1b1740",
        "tekst": "#e4e2ff",
        "sterk": "#ffffff",
        "gedempt": "#a7a3d6",
        "link": "#9fa8ff",
        "accent": "#8b9bff",
        "knop": "#4b4fc4",
        "ok": "#8fe3b0",
        "fout": "#ff8fa3",
        "waarschuwing": "#ffd27a",
        "info": "#9cc9ff",
    },
    "noorderlicht": {
        "titel": "Noorderlicht (groen op nachtblauw)",
        "diep": "#030d10",
        "basis": "#061519",
        "vlak": "#0a1f25",
        "vlak2": "#102b33",
        "tekst": "#d6f5ee",
        "sterk": "#ffffff",
        "gedempt": "#8fc2b8",
        "link": "#6ff0c4",
        "accent": "#3dffb0",
        "knop": "#1f7a66",
        "ok": "#7dffc4",
        "fout": "#ff8fa3",
        "waarschuwing": "#ffd27a",
        "info": "#a5b4ff",
    },
    "kerst": {
        "titel": "Kerst (rood en goud op dennengroen)",
        "diep": "#07110a",
        "basis": "#0b1a10",
        "vlak": "#112417",
        "vlak2": "#19321f",
        "tekst": "#f2ecdc",
        "sterk": "#ffffff",
        "gedempt": "#b9c3ad",
        "link": "#ffd76a",
        "accent": "#e5484d",
        "knop": "#b3261e",
        "ok": "#8fd6a4",
        "fout": "#ff8a8a",
        "waarschuwing": "#f5cf6b",
        "info": "#9cc9ff",
    },
    "woestijn": {
        "titel": "Woestijn (zand en terracotta)",
        "diep": "#140d06",
        "basis": "#1d1309",
        "vlak": "#281a0e",
        "vlak2": "#352315",
        "tekst": "#f4e6d0",
        "sterk": "#fff8ee",
        "gedempt": "#c7ab88",
        "link": "#f2b36b",
        "accent": "#e8954a",
        "knop": "#9a5a1f",
        "ok": "#b5d98a",
        "fout": "#f08b72",
        "waarschuwing": "#f5cf6b",
        "info": "#9cc9ff",
    },
    "storm": {
        "titel": "Storm (leisteenblauw)",
        "diep": "#080b10",
        "basis": "#0e131b",
        "vlak": "#151c27",
        "vlak2": "#1e2735",
        "tekst": "#dbe4f0",
        "sterk": "#ffffff",
        "gedempt": "#9aa8bb",
        "link": "#9cc3ff",
        "accent": "#7aa7d9",
        "knop": "#3f5f8a",
        "ok": "#8fd6a4",
        "fout": "#f19999",
        "waarschuwing": "#e6c37a",
        "info": "#9cc9ff",
    },
    "koffie": {
        "titel": "Koffie (warm bruin)",
        "diep": "#100b08",
        "basis": "#17100c",
        "vlak": "#201712",
        "vlak2": "#2c2019",
        "tekst": "#eee0d2",
        "sterk": "#fffaf3",
        "gedempt": "#bba493",
        "link": "#d9a77a",
        "accent": "#c8915f",
        "knop": "#7a4e2d",
        "ok": "#a9d18e",
        "fout": "#f08f80",
        "waarschuwing": "#ecc679",
        "info": "#a9c8ff",
    },
    "middernacht": {
        "titel": "Middernacht (goud op nachtblauw)",
        "diep": "#04060f",
        "basis": "#080c1c",
        "vlak": "#0e1429",
        "vlak2": "#161e3a",
        "tekst": "#efe9dc",
        "sterk": "#fffaf0",
        "gedempt": "#b3ab9b",
        "link": "#f0cf7a",
        "accent": "#e8b84a",
        "knop": "#9a7420",
        "ok": "#8fd6a4",
        "fout": "#ff8a8a",
        "waarschuwing": "#ffb86b",
        "info": "#9cc9ff",
    },
    "koraal": {
        "titel": "Koraal (koraalroze en turkoois op diepzeegroen)",
        "diep": "#031216",
        "basis": "#061c22",
        "vlak": "#0a2a32",
        "vlak2": "#103a44",
        "tekst": "#dff3f2",
        "sterk": "#ffffff",
        "gedempt": "#8fb9bb",
        "link": "#5fe0d0",
        "accent": "#ff8a73",
        "knop": "#157f7a",
        "ok": "#a3e07a",
        "fout": "#ff6b81",
        "waarschuwing": "#ffd27a",
        "info": "#7cd4ff",
    },
    "robijn": {
        "titel": "Robijn (karmijnrood)",
        "diep": "#0d0406",
        "basis": "#16070b",
        "vlak": "#210b11",
        "vlak2": "#30111a",
        "tekst": "#f6e1e6",
        "sterk": "#ffffff",
        "gedempt": "#c69aa6",
        "link": "#ff8fa8",
        "accent": "#f0386b",
        "knop": "#b01846",
        "ok": "#8fd6a4",
        "fout": "#ff6b6b",
        "waarschuwing": "#ffc46b",
        "info": "#9cc9ff",
    },
    "limoen": {
        "titel": "Limoen (limoengroen op antraciet)",
        "diep": "#0a0b0a",
        "basis": "#101210",
        "vlak": "#171a17",
        "vlak2": "#202420",
        "tekst": "#e6ebe2",
        "sterk": "#ffffff",
        "gedempt": "#9aa394",
        "link": "#c5f26a",
        "accent": "#b6f03c",
        "knop": "#4d7a12",
        "ok": "#8fe38f",
        "fout": "#ff7a7a",
        "waarschuwing": "#ffd166",
        "info": "#8fd0ff",
    },
    "printplaat": {
        "titel": "Printplaat (goud en koper op soldeermaskergroen)",
        "diep": "#02100a",
        "basis": "#051a11",
        "vlak": "#08251a",
        "vlak2": "#0d3425",
        "tekst": "#dcefe2",
        "sterk": "#ffffff",
        "gedempt": "#8db89c",
        "link": "#f0c85a",
        "accent": "#e3b341",
        "knop": "#a8632a",
        "ok": "#6fe39a",
        "fout": "#ff7b6b",
        "waarschuwing": "#ffb454",
        "info": "#8fd0ff",
    },
    "halloween": {
        "titel": "Halloween (pompoenoranje en paars op zwart)",
        "diep": "#070509",
        "basis": "#0d0a12",
        "vlak": "#16111f",
        "vlak2": "#211a2e",
        "tekst": "#f0e6d8",
        "sterk": "#fff7ea",
        "gedempt": "#b3a5bd",
        "link": "#ffa64d",
        "accent": "#ff7a1a",
        "knop": "#6a3fa0",
        "ok": "#9be36b",
        "fout": "#ff5c6c",
        "waarschuwing": "#ffd166",
        "info": "#b79cff",
    },
}

WHITE = "#ffffff"
DARK = "#111111"


def rgb(color: str) -> tuple[int, int, int]:
    value = color.lstrip("#")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def hex_(r: float, g: float, b: float) -> str:
    return "#{:02x}{:02x}{:02x}".format(*(max(0, min(255, round(c))) for c in (r, g, b)))


def luminance(color: str) -> float:
    def channel(c: int) -> float:
        s = c / 255
        return s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4

    r, g, b = rgb(color)
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)


def contrast(a: str, b: str) -> float:
    la, lb = sorted((luminance(a), luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def mix(a: str, b: str, amount: float) -> str:
    ra, rb = rgb(a), rgb(b)
    return hex_(*(x + (y - x) * amount for x, y in zip(ra, rb, strict=True)))


def darken_for(background: str, text: str, minimum: float = 4.5) -> str:
    """`background` stap voor stap donkerder tot `text` erop minstens `minimum` haalt."""
    color = background
    for _ in range(40):
        if contrast(color, text) >= minimum:
            return color
        color = mix(color, "#000000", 0.05)
    return color


def lighten_for(color: str, background: str, minimum: float = 4.5) -> str:
    """Tekstkleur stap voor stap lichter tot ze op `background` minstens `minimum` haalt."""
    for _ in range(40):
        if contrast(color, background) >= minimum:
            return color
        color = mix(color, WHITE, 0.06)
    return color


def rgba(color: str, alpha: float) -> str:
    r, g, b = rgb(color)
    return f"rgba({r}, {g}, {b}, {alpha:g})"


def render(name: str, p: dict[str, str]) -> str:
    basis = p["basis"]
    # Leestekst moet ook op het lichtste vlak (vlak2) leesbaar blijven.
    tekst = lighten_for(p["tekst"], p["vlak2"], 7.0)
    gedempt = lighten_for(p["gedempt"], p["vlak2"], 4.5)
    link = lighten_for(p["link"], p["vlak2"], 4.5)
    knop = darken_for(p["knop"], WHITE)
    knop_hover = darken_for(mix(knop, WHITE, 0.08), WHITE)
    ok_vlak = darken_for(p["ok"], WHITE)
    fout_vlak = darken_for(p["fout"], WHITE)
    accent = ", ".join(str(c) for c in rgb(p["accent"]))
    status = {k: lighten_for(p[k], p["vlak2"], 4.5) for k in ("ok", "fout", "waarschuwing", "info")}
    tokens = {
        "--alg-achtergrond": (
            f"radial-gradient(circle, {p['vlak2']}, {p['vlak']}, {basis}, {p['diep']}) "
            "center / cover no-repeat fixed"
        ),
        "--alg-achtergrond-kleur": basis,
        "--alg-glas": rgba(p["vlak"], 0.8),
        "--alg-glas-sterk": rgba(p["vlak"], 0.95),
        "--alg-vlak": p["vlak"],
        "--alg-vlak-2": p["vlak2"],
        "--alg-paneel": rgba(p["sterk"], 0.04),
        "--alg-rij": rgba(p["sterk"], 0.05),
        "--alg-rij-hover": rgba(p["sterk"], 0.09),
        "--alg-rij-actief": rgba(p["accent"], 0.18),
        "--alg-zebra": rgba(p["sterk"], 0.025),
        "--alg-veld": rgba(p["diep"], 0.85),
        "--alg-autofill": p["basis"],
        "--alg-rand": rgba(p["tekst"], 0.1),
        "--alg-rand-sterk": rgba(p["tekst"], 0.17),
        "--alg-rand-hover": rgba(p["accent"], 0.45),
        "--alg-tekst": tekst,
        "--alg-tekst-sterk": p["sterk"],
        "--alg-gedempt": gedempt,
        "--alg-zwak": mix(gedempt, basis, 0.3),
        "--alg-placeholder": gedempt,
        "--alg-link": link,
        "--alg-link-hover": p["sterk"],
        "--alg-code": link,
        "--alg-knop": knop,
        "--alg-knop-hover": knop_hover,
        "--alg-gloed": f"0 0 22px {rgba(p['accent'], 0.3)}",
        "--alg-accent": accent,
        "--alg-focus-rand": p["accent"],
        "--alg-ok": status["ok"],
        "--alg-fout": status["fout"],
        "--alg-waarschuwing": status["waarschuwing"],
        "--alg-info": status["info"],
        "--alg-ok-vlak": ok_vlak,
        "--alg-fout-vlak": fout_vlak,
        "--alg-waarschuwing-vlak": p["waarschuwing"],
        "--alg-info-vlak": p["info"],
        "--alg-ok-tint": rgba(p["ok"], 0.12),
        "--alg-fout-tint": rgba(p["fout"], 0.12),
        "--alg-waarschuwing-tint": rgba(p["waarschuwing"], 0.12),
        "--alg-info-tint": rgba(p["info"], 0.12),
        "--alg-ok-rand": rgba(p["ok"], 0.35),
        "--alg-fout-rand": rgba(p["fout"], 0.35),
        "--alg-waarschuwing-rand": rgba(p["waarschuwing"], 0.35),
        "--alg-info-rand": rgba(p["info"], 0.35),
        "--alg-scrollbar": mix(p["vlak2"], p["tekst"], 0.25),
    }
    checks = {
        "tekst/vlak-2": contrast(tekst, p["vlak2"]),
        "knop": contrast(knop, WHITE),
        "knop-hover": contrast(knop_hover, WHITE),
        "ok-vlak": contrast(ok_vlak, WHITE),
        "fout-vlak": contrast(fout_vlak, WHITE),
        "waarschuwing-vlak": contrast(p["waarschuwing"], DARK),
        "info-vlak": contrast(p["info"], DARK),
    }
    lines = [
        f"/* alg-var-{name}.css: kleurvariant {p['titel']} van het algemene thema.",
        " * Gemaakt met scripts/themes/varianten.py; pas dat script aan, niet dit bestand.",
        " * Laad als laatste, na algemeen.css (of alg-kern + modules) en alg-<app>.css.",
        " * Contrast (WCAG): "
        + ", ".join(f"{label} {value:.1f}:1" for label, value in checks.items()),
        " */",
        ":root {",
        *(f"  {key}: {value};" for key, value in tokens.items()),
        "}",
        "",
    ]
    failing = [label for label, value in checks.items() if value < 4.5]
    if failing:
        raise SystemExit(f"{name}: te weinig contrast voor {', '.join(failing)}")
    return "\n".join(lines)


# Licht (B1): één lichte set die het algemene thema én de huisstijl licht maakt. Twee
# bestanden: alg-var-licht.css (altijd licht) en alg-var-auto.css (licht alleen als het toestel
# op licht staat: prefers-color-scheme). Waarden volgen de lichte scope uit algemeen.css (01).
LIGHT: dict[str, str] = {
    "--alg-netwerk": "0",
    "--alg-achtergrond": (
        "radial-gradient(circle at 50% 40%, #ffffff 0%, #f4f5f5 45%, #e6e8ea 100%) "
        "center / cover no-repeat fixed"
    ),
    "--alg-achtergrond-kleur": "#f4f5f5",
    "--alg-glas": "rgba(255, 255, 255, .92)",
    "--alg-glas-sterk": "rgba(255, 255, 255, .98)",
    "--alg-vlak": "#ffffff",
    "--alg-vlak-2": "#f0f1f2",
    "--alg-paneel": "rgba(0, 0, 0, .03)",
    "--alg-rij": "rgba(0, 0, 0, .04)",
    "--alg-rij-hover": "rgba(0, 0, 0, .07)",
    "--alg-rij-actief": "rgba(0, 0, 0, .1)",
    "--alg-zebra": "rgba(0, 0, 0, .025)",
    "--alg-veld": "#ffffff",
    "--alg-veld-uit": "rgba(0, 0, 0, .04)",
    "--alg-autofill": "#ffffff",
    "--alg-overlay": "rgba(0, 0, 0, .35)",
    "--alg-rand": "rgba(0, 0, 0, .1)",
    "--alg-rand-sterk": "rgba(0, 0, 0, .18)",
    "--alg-rand-hover": "rgba(0, 0, 0, .28)",
    "--alg-tekst": "#24292e",
    "--alg-tekst-sterk": "#111111",
    "--alg-gedempt": "#5f6368",
    "--alg-zwak": "#8a8e92",
    "--alg-placeholder": "#6b6f73",
    "--alg-link": "#1f62e0",
    "--alg-link-hover": "#1747a6",
    "--alg-code": "#24292e",
    "--alg-code-vlak": "rgba(0, 0, 0, .06)",
    "--alg-pre-vlak": "rgba(0, 0, 0, .04)",
    "--alg-knop": "#5a5e62",
    "--alg-knop-hover": "#45494d",
    "--alg-knop-tekst": "#ffffff",
    "--alg-knop-tekst-hover": "#ffffff",
    "--alg-knop-zacht": "rgba(0, 0, 0, .05)",
    "--alg-knop-zacht-hover": "rgba(0, 0, 0, .1)",
    "--alg-gloed": "0 0 0 transparent",
    "--alg-accent": "90, 90, 90",
    "--alg-focus-rand": "#111111",
    "--alg-ok": "#1d7a3e",
    "--alg-fout": "#b42318",
    "--alg-waarschuwing": "#8a5a00",
    "--alg-info": "#1f62e0",
    "--alg-ok-vlak": "#1d7a3e",
    "--alg-fout-vlak": "#b42318",
    "--alg-waarschuwing-vlak": "#f5c46b",
    "--alg-info-vlak": "#9cc9ff",
    "--alg-ok-tint": "rgba(29, 122, 62, .1)",
    "--alg-fout-tint": "rgba(180, 35, 24, .08)",
    "--alg-waarschuwing-tint": "rgba(245, 196, 107, .18)",
    "--alg-info-tint": "rgba(31, 98, 224, .08)",
    "--alg-ok-rand": "rgba(29, 122, 62, .35)",
    "--alg-fout-rand": "rgba(180, 35, 24, .35)",
    "--alg-waarschuwing-rand": "rgba(138, 90, 0, .35)",
    "--alg-info-rand": "rgba(31, 98, 224, .35)",
    "--alg-schaduw": "0 30px 80px rgba(0, 0, 0, .18)",
    "--alg-schaduw-midden": "0 10px 30px rgba(0, 0, 0, .12)",
    "--alg-schaduw-klein": "0 4px 14px rgba(0, 0, 0, .1)",
    "--alg-scrollbar": "#aaaaaa",
    # huisstijl-tokens (doen niets als de huisstijl niet geladen is)
    "--hs-kaart": "rgba(255, 255, 255, .95)",
    "--hs-kaart-kop": "rgba(0, 0, 0, .025)",
    "--hs-tegel": "rgba(0, 0, 0, .03)",
    "--hs-tegel-hover": "rgba(0, 0, 0, .06)",
    "--hs-tegel-rand": "rgba(0, 0, 0, .08)",
    "--hs-lijn": "rgba(0, 0, 0, .12)",
    "--hs-kop": "#555555",
    "--hs-titel": "#111111",
    "--hs-titel-gloed": "none",
    "--hs-schaduw-kaart": "0 14px 40px rgba(0, 0, 0, .12), inset 0 0 0 1px rgba(0, 0, 0, .05)",
    "--hs-schaduw-tegel": "0 4px 14px rgba(0, 0, 0, .08), inset 0 0 0 1px var(--hs-tegel-rand)",
    "--hs-knop": "#5a5e62",
    "--hs-knop-hover": "#45494d",
    "--hs-knop-gloed": "0 0 0 transparent",
    "--hs-selectie": "rgba(31, 98, 224, .2)",
}
LIGHT_CHECKS = {
    "tekst/vlak-2": ("--alg-tekst", "--alg-vlak-2"),
    "gedempt/vlak": ("--alg-gedempt", "--alg-vlak"),
    "link/vlak": ("--alg-link", "--alg-vlak"),
    "knop": ("--alg-knop", "--alg-knop-tekst"),
    "knop-hover": ("--alg-knop-hover", "--alg-knop-tekst"),
    "ok/vlak": ("--alg-ok", "--alg-vlak"),
    "fout/vlak": ("--alg-fout", "--alg-vlak"),
    "waarschuwing/vlak": ("--alg-waarschuwing", "--alg-vlak"),
    "kaartkop/vlak": ("--hs-kop", "--alg-vlak"),
}


def render_light(auto: bool) -> str:
    checks = {label: contrast(LIGHT[a], LIGHT[b]) for label, (a, b) in LIGHT_CHECKS.items()}
    failing = [label for label, value in checks.items() if value < 4.5]
    if failing:
        raise SystemExit(f"licht: te weinig contrast voor {', '.join(failing)}")
    name = "auto" if auto else "licht"
    what = (
        "licht als het toestel op licht staat, anders blijft het thema donker"
        if auto
        else "altijd licht"
    )
    body = [f"  {key}: {value};" for key, value in LIGHT.items()] + ["  color-scheme: light;"]
    rule = [":root {", *body, "}"]
    if auto:
        rule = [
            "@media (prefers-color-scheme: light) {",
            *("  " + line for line in rule),
            "}",
        ]
    lines = [
        f"/* alg-var-{name}.css: lichte variant van het algemene thema en de huisstijl, {what}.",
        " * Gemaakt met scripts/themes/varianten.py; pas dat script aan, niet dit bestand.",
        " * Laad als laatste, na algemeen.css (of alg-kern + modules), huisstijl en alg-<app>.css.",
        " * Regels van een app met vaste donkere kleuren volgen niet; die blijven donker.",
        " * Contrast (WCAG): "
        + ", ".join(f"{label} {value:.1f}:1" for label, value in checks.items()),
        " */",
        *rule,
        "",
    ]
    return "\n".join(lines)


def render_eigen(name: str, p: dict[str, str]) -> str:
    """Hetzelfde palet als `render`, voor de `--eigen-*`-tokens van themes/eigen/."""
    basis = p["basis"]
    tekst = lighten_for(p["tekst"], p["vlak2"], 7.0)
    gedempt = lighten_for(p["gedempt"], p["vlak2"], 4.5)
    link = lighten_for(p["link"], p["vlak2"], 4.5)
    knop = darken_for(p["knop"], WHITE)
    knop_hover = darken_for(mix(knop, WHITE, 0.08), WHITE)
    accent = ", ".join(str(c) for c in rgb(p["accent"]))
    status = {k: lighten_for(p[k], p["vlak2"], 4.5) for k in ("ok", "fout", "waarschuwing", "info")}
    tokens = {
        "--eigen-achtergrond": (
            f"radial-gradient(circle, {p['vlak2']}, {p['vlak']}, {basis}, {p['diep']}) "
            "center / cover no-repeat fixed"
        ),
        "--eigen-achtergrond-kleur": basis,
        "--eigen-vlak": p["vlak"],
        "--eigen-vlak-2": p["vlak2"],
        "--eigen-glas": rgba(mix(p["vlak"], p["diep"], 0.5), 0.8),
        "--eigen-glas-sterk": rgba(p["vlak"], 0.95),
        "--eigen-paneel": rgba(p["sterk"], 0.04),
        "--eigen-rij-hover": rgba(p["sterk"], 0.09),
        "--eigen-rij-actief": rgba(p["accent"], 0.18),
        "--eigen-veld": rgba(p["diep"], 0.85),
        "--eigen-overlay": rgba(p["diep"], 0.7),
        "--eigen-rand": rgba(p["tekst"], 0.1),
        "--eigen-rand-sterk": rgba(p["tekst"], 0.17),
        "--eigen-tekst": tekst,
        "--eigen-tekst-sterk": p["sterk"],
        "--eigen-gedempt": gedempt,
        "--eigen-link": link,
        "--eigen-accent": accent,
        "--eigen-focus": p["accent"],
        "--eigen-knop": knop,
        "--eigen-knop-hover": knop_hover,
        "--eigen-knop-tekst": WHITE,
        "--eigen-knop-zacht": rgba(p["sterk"], 0.06),
        "--eigen-knop-zacht-hover": rgba(p["sterk"], 0.12),
        "--eigen-pre": rgba(p["diep"], 0.55),
        "--eigen-selectie": rgba(p["accent"], 0.3),
        "--eigen-ok": status["ok"],
        "--eigen-fout": status["fout"],
        "--eigen-waarschuwing": status["waarschuwing"],
        "--eigen-info": status["info"],
        "--eigen-ok-tint": rgba(p["ok"], 0.12),
        "--eigen-fout-tint": rgba(p["fout"], 0.12),
        "--eigen-waarschuwing-tint": rgba(p["waarschuwing"], 0.12),
        "--eigen-info-tint": rgba(p["info"], 0.12),
        "--eigen-ok-rand": rgba(p["ok"], 0.35),
        "--eigen-fout-rand": rgba(p["fout"], 0.35),
        "--eigen-waarschuwing-rand": rgba(p["waarschuwing"], 0.35),
        "--eigen-info-rand": rgba(p["info"], 0.35),
        "--eigen-gloed-knop": f"0 0 22px {rgba(p['accent'], 0.35)}",
        "--eigen-titel-gloed": f"0 0 18px {rgba(p['accent'], 0.3)}",
        "--eigen-gloed-kleur": rgba(p["accent"], 0.09),
    }
    checks = {
        "tekst/vlak-2": contrast(tekst, p["vlak2"]),
        "gedempt/vlak-2": contrast(gedempt, p["vlak2"]),
        "link/vlak-2": contrast(link, p["vlak2"]),
        "knop": contrast(knop, WHITE),
        "knop-hover": contrast(knop_hover, WHITE),
    }
    return _eigen_file(name, p["titel"], tokens, checks)


# Licht voor de eigen thema's: wit glas op lichtgrijs, donkere tekst, netwerk uit.
EIGEN_LIGHT: dict[str, str] = {
    "--alg-netwerk": "0",
    "--eigen-achtergrond": (
        "radial-gradient(circle at 50% 40%, #ffffff 0%, #f4f5f5 45%, #e6e8ea 100%) "
        "center / cover no-repeat fixed"
    ),
    "--eigen-achtergrond-kleur": "#f4f5f5",
    "--eigen-vlak": "#ffffff",
    "--eigen-vlak-2": "#f0f1f2",
    "--eigen-glas": "rgba(255, 255, 255, .86)",
    "--eigen-glas-sterk": "rgba(255, 255, 255, .97)",
    "--eigen-paneel": "rgba(0, 0, 0, .03)",
    "--eigen-rij-hover": "rgba(0, 0, 0, .06)",
    "--eigen-rij-actief": "rgba(0, 0, 0, .1)",
    "--eigen-veld": "#ffffff",
    "--eigen-overlay": "rgba(0, 0, 0, .35)",
    "--eigen-rand": "rgba(0, 0, 0, .1)",
    "--eigen-rand-sterk": "rgba(0, 0, 0, .18)",
    "--eigen-tekst": "#24292e",
    "--eigen-tekst-sterk": "#111111",
    "--eigen-gedempt": "#5f6368",
    "--eigen-link": "#1f62e0",
    "--eigen-accent": "90, 90, 90",
    "--eigen-focus": "#111111",
    "--eigen-knop": "#5a5e62",
    "--eigen-knop-hover": "#45494d",
    "--eigen-knop-tekst": "#ffffff",
    "--eigen-knop-zacht": "rgba(0, 0, 0, .05)",
    "--eigen-knop-zacht-hover": "rgba(0, 0, 0, .1)",
    "--eigen-pre": "rgba(0, 0, 0, .05)",
    "--eigen-selectie": "rgba(31, 98, 224, .2)",
    "--eigen-ok": "#1d7a3e",
    "--eigen-fout": "#b42318",
    "--eigen-waarschuwing": "#8a5a00",
    "--eigen-info": "#1f62e0",
    "--eigen-ok-tint": "rgba(29, 122, 62, .1)",
    "--eigen-fout-tint": "rgba(180, 35, 24, .08)",
    "--eigen-waarschuwing-tint": "rgba(245, 196, 107, .18)",
    "--eigen-info-tint": "rgba(31, 98, 224, .08)",
    "--eigen-ok-rand": "rgba(29, 122, 62, .35)",
    "--eigen-fout-rand": "rgba(180, 35, 24, .35)",
    "--eigen-waarschuwing-rand": "rgba(138, 90, 0, .35)",
    "--eigen-info-rand": "rgba(31, 98, 224, .35)",
    "--eigen-schaduw": "0 18px 50px rgba(0, 0, 0, .16)",
    "--eigen-schaduw-klein": "0 4px 14px rgba(0, 0, 0, .08)",
    "--eigen-gloed-knop": "0 0 0 transparent",
    "--eigen-titel-gloed": "none",
    "--eigen-gloed-kleur": "rgba(0, 0, 0, .04)",
    "color-scheme": "light",
}
EIGEN_LIGHT_CHECKS = {
    "tekst/vlak-2": ("--eigen-tekst", "--eigen-vlak-2"),
    "gedempt/vlak": ("--eigen-gedempt", "--eigen-vlak"),
    "link/vlak": ("--eigen-link", "--eigen-vlak"),
    "knop": ("--eigen-knop", "--eigen-knop-tekst"),
    "knop-hover": ("--eigen-knop-hover", "--eigen-knop-tekst"),
    "ok/vlak": ("--eigen-ok", "--eigen-vlak"),
    "fout/vlak": ("--eigen-fout", "--eigen-vlak"),
    "waarschuwing/vlak": ("--eigen-waarschuwing", "--eigen-vlak"),
}


def render_eigen_light() -> str:
    checks = {
        label: contrast(EIGEN_LIGHT[a], EIGEN_LIGHT[b])
        for label, (a, b) in EIGEN_LIGHT_CHECKS.items()
    }
    return _eigen_file(
        "licht", "licht (wit glas, donkere tekst, zonder netwerk)", EIGEN_LIGHT, checks
    )


def _eigen_file(name: str, titel: str, tokens: dict[str, str], checks: dict[str, float]) -> str:
    failing = [label for label, value in checks.items() if value < 4.5]
    if failing:
        raise SystemExit(f"eigen-{name}: te weinig contrast voor {', '.join(failing)}")
    lines = [
        f"/* eigen-var-{name}.css: kleurvariant {titel} van de eigen thema's.",
        " * Gemaakt met scripts/themes/varianten.py; pas dat script aan, niet dit bestand.",
        " * Laad als laatste, na eigen-<app>.css (Vault-X, ClusterForge, media, Lokale AI,",
        " * ModLab, pentest). Overschrijft alleen de --eigen-*-tokens; het netwerk blijft grijs.",
        " * Contrast (WCAG): "
        + ", ".join(f"{label} {value:.1f}:1" for label, value in checks.items()),
        " */",
        ":root {",
        *(f"  {key}: {value};" for key, value in tokens.items()),
        "}",
        "",
    ]
    return "\n".join(lines)


def _sync(target: Path, pattern: str, expected: dict[str, str], check: bool) -> bool:
    """Schrijft `expected` naar `target` (of controleert het); True als alles klopt."""
    if check:
        stale = [
            n
            for n, text in expected.items()
            if not (target / n).is_file() or (target / n).read_text() != text
        ]
        extra = sorted(p.name for p in target.glob(pattern) if p.name not in expected)
        if stale or extra:
            print(f"{target.name}: verouderd: {stale}, overbodig: {extra}", file=sys.stderr)
            return False
        return True
    target.mkdir(parents=True, exist_ok=True)
    for old in target.glob(pattern):
        if old.name not in expected:
            old.unlink()
    for filename, text in expected.items():
        (target / filename).write_text(text)
        print(f"{filename}: {len(text)} bytes")
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="alleen controleren (CI)")
    args = parser.parse_args()
    expected = {f"alg-var-{name}.css": render(name, p) for name, p in PALETTES.items()}
    expected["alg-var-licht.css"] = render_light(auto=False)
    expected["alg-var-auto.css"] = render_light(auto=True)
    eigen = {f"eigen-var-{name}.css": render_eigen(name, p) for name, p in PALETTES.items()}
    eigen["eigen-var-licht.css"] = render_eigen_light()
    ok = _sync(TARGET, "alg-var-*.css", expected, args.check)
    ok = _sync(EIGEN_TARGET, "eigen-var-*.css", eigen, args.check) and ok
    if not ok:
        print("Draai: python scripts/themes/varianten.py", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
