# Eigen thema's

Thema's voor Jonas' eigen applicaties, in de stijl van aiverslag: donker verloop, het netwerk dat
de muis volgt, glazen kaarten en grijze knoppen met gloed, geen scanlijnen. Anders dan de
`alg-*`-thema's staan ze **op zichzelf**: ze hebben `algemeen.css` of `alg-kern` niet nodig.

| Bestand | Wat |
|---|---|
| `eigen-vaultx.css` | Vault-X (React, variabelen op `:root`) |
| `eigen-clusterforge.css` | ClusterForge (Next.js, Tailwind 4) |
| `eigen-gloed.js` | JS-overlay: zachte gloed onder de muis op kaarten en knoppen |
| `../algemeen.js` | JS-overlay: het netwerk achter de app, met lijnen naar de muis |

## In gebruik nemen

1. Dashboard › **Import** › **Uploaden**: de map `themes/eigen/` (of de losse bestanden) plus
   `themes/algemeen.js`, met **Ja, publiceren** en **Nieuwe versie van het bestaande thema**.
2. **Hosts** › de host van de app (bv. `vaultx.jbogaert.be`) › thema's `eigen-vaultx`, scripts
   `algemeen.js` en `eigen-gloed.js`. Voor ClusterForge: `eigen-clusterforge` met dezelfde twee
   scripts.
3. Ctrl+F5 in de app.

ClusterForge: zet in ClusterForge het donkere thema aan (knop rechtsboven of Instellingen ›
Donker). Vault-X weigert stylesheets van een ander domein (CSP `style-src 'self'`): laad het
thema daar via `/alg-thema/` zoals bij `alg-vaultx.css`.

## Aanpassen

- Kleuren: de `--eigen-*`-tokens bovenaan elk bestand (zelfde grijzen als `algemeen.css`).
- Gloed: `:root { --eigen-gloed: ".card, .btn"; }` kiest de elementen; `none` zet hem uit.
  `--eigen-gloed-kleur` en `--eigen-gloed-maat` regelen kleur en grootte.
- Netwerk uit: `:root { --alg-netwerk: 0; }`.
- Een nieuwe eigen app: kopieer het tokenblok en de achtergrond uit een van de twee, en zet de
  kleuren van de app (variabelen of klassen) op de tokens.
