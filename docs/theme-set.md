# Shared theme set

!!! warning "Experimental"
    The shared theme set is a plugin marked *Experimental*. Token names, theme names and the
    proxy block may still change before 1.0. Feedback is welcome.

The shared theme set is one set of colour tokens (`--ct-*`) and six built-in themes that your
**own** web apps can use. You inject it with one reverse-proxy block per host. The user picks a
theme once and every app on the same domain follows, because the choice is stored in a cookie on
the parent domain.

![The Shared theme set page](assets/screenshots/theme-set.png)

It is the easiest way to try cssthema without writing any CSS: open the demo page, switch themes,
then add the block to one of your apps.

## What is in the set

cssthema serves everything under `/ct/`:

| File | What it is |
|---|---|
| `ct-tokens.css` | The token schema with the values of the dark theme: colours (`--ct-bg`, `--ct-surface`, `--ct-fg`, `--ct-muted`, `--ct-accent`, `--ct-success`, `--ct-warning`, `--ct-danger`, `--ct-info`), derived shades, background, glass, fonts, radius, shadow and motion. |
| `ct-themas.css` | The six built-in themes (`auto`, `donker` dark, `licht` light, `hoog-contrast` high contrast, `wolk` night cloud, `terminal`) plus every cssthema palette as an extra theme. |
| `ct-thema.js` | Picks and remembers the theme and sets `<html data-ct-thema="…">`. |
| `ct-base.css` | Optional `.ct-*` classes (panels, buttons, badges, tables, alerts) for new screens. |
| `adapters/<app>.css` | Maps an app's own CSS variables to the `--ct-*` tokens. |
| `eigen/<name>.css` / `.js` | A published cssthema theme or a script, as an extra per host. |
| `themas/index.json` | The list of themes. |
| `demo.html` | A sample app built only on the tokens, with a theme picker. |

Every theme gets a WCAG AA contrast check (4.5:1) on the **Theme set** page; for `auto` for both
the dark and the light variant.

## Try it

1. Turn on the plugin: **Admin › Plugins › Shared theme set**.
2. Open **Theme set › Try the demo page** (or `/ct/demo.html` on the dashboard address) and
   switch themes at the top right.

![The demo page in the night cloud theme](assets/screenshots/theme-set-demo.png)

## Inject it with Nginx Proxy Manager

1. On **Theme set › Settings**, set the **cookie domain** (for example `.example.com`, so all
   apps under it share the choice) and, if NPM cannot reach the public CSS address, the
   **source address** NPM fetches `/ct/` from.
2. **Add host**: the proxy host name, the default theme, optionally *fixed* (the user cannot
   switch, handy for a kiosk screen), an adapter and extra CSS/JS.
3. Click **NPM block** and paste it in NPM › Proxy Host › **Advanced** (server level, never
   inside a `location /`).

The block adds a `location /_ct/` that proxies to cssthema, so the files come from the **same
origin** as the app and its Content-Security-Policy needs no change. It inserts the tags with one
`sub_filter` before `</head>`. It replaces the general `# cssthema` block of the **Hosts** page
on that host, because nginx accepts only one `sub_filter` on `</head>` per server; turn on **Also load this host's alg-\* themes** to keep the Hosts-page themes in the
same line.

The block looks like this (copy the real one from the page, it is filled in for your host):

```nginx
location ^~ /_ct/ {
    limit_except GET HEAD { deny all; }
    proxy_set_header Cookie "";
    proxy_set_header Authorization "";
    proxy_hide_header Set-Cookie;
    proxy_pass https://css.example.com/ct/;
}
sub_filter '</head>' '<link rel="stylesheet" href="/_ct/ct-tokens.css"><link rel="stylesheet" href="/_ct/ct-themas.css"><script src="/_ct/ct-thema.js" data-bron="npm" data-domein=".example.com" data-standaard="wolk"></script></head>';
sub_filter_once on;
```

With plain nginx the same lines go in the `server` block of the app.

## Which theme wins

1. A **fixed** theme (`data-vast="1"`) always wins.
2. Then the **user's choice**: cookie `ct_thema` on the cookie domain, otherwise
   `localStorage`.
3. Then the **default of the proxy** (`data-standaard` on the script that NPM inserts).
4. Then the **default of the app** itself.
5. Otherwise `auto`, which follows the light/dark setting of the device.

From JavaScript: `CTThema.zet("licht")`, `CTThema.huidig()` and `CTThema.lijst`.

## Use it in your own app

An app that is built on the tokens keeps working without cssthema or the proxy: copy
`ct-tokens.css`, `ct-themas.css` and `ct-thema.js` into the app and load them in `<head>`:

```html
<link rel="stylesheet" href="ct-tokens.css">
<link rel="stylesheet" href="ct-themas.css">
<script src="ct-thema.js" data-domein=".example.com" data-standaard="donker"></script>
```

Use `var(--ct-bg)`, `var(--ct-fg)`, `var(--ct-accent)` and so on in your CSS. When the proxy also
injects the set, the proxy settings win and the cssthema version of the files is used.

For an existing app with its own variables, write an **adapter**: a theme named
`ct-adapter-<app>` in cssthema, published, that maps the app's variables to the tokens. It is
served as `/ct/adapters/<app>.css` and can be chosen per host.
