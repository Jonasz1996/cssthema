# cssthema

cssthema gives all your self-hosted apps one look. You design a theme once in the dashboard,
with a live preview of the real app, and your reverse proxy (for example Nginx Proxy Manager)
injects it into every app with a single line. No app needs to be changed or rebuilt.

![Dashboard](../assets/dashboard.jpg)

## What it does

- **One house style for every app**: a general theme plus an optional theme per app, stacked
  per host.
- **Live editor** with a preview of the app's own page, drafts and published versions, and
  history.
- **Hosts page** that shows which theme each proxy host gets, and checks whether the theme
  still works after an app update.
- **Plugins** you can switch on or off: notifications, version detection, contrast check,
  About & updates, and more.
- **Accounts with password and MFA**, optionally Authentik (OIDC) as an extra login.
- **English and Dutch**, per user, with a default per installation. Adding a language is adding
  one translation file.

## Get started

1. [Install](install.md) with Docker or on Debian without Docker.
2. Log in with the first admin account and set your own password and MFA.
3. Put the line from the **Hosts** page in your reverse proxy.

Questions? See the [FAQ](faq.md).
