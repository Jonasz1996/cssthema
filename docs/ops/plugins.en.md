# Plugins

[Nederlands](plugins.md)

cssthema consists of a **core** that always works (themes and their versions, the editor, hosts,
scripts, viewing services and snapshots, signing in, API keys and audit) and **plugins** that you
turn on or off in **Admin › Plugins**. Everything is on by default; an update never turns
anything off.

| Plugin | Key | What |
|---|---|---|
| House style | `huisstijl` | House style on all hosts, theme package for Authentik, emails |
| Nginx Proxy Manager | `npm` | Read proxy hosts from NPM, fixed Advanced block per app |
| Host check and theme drift | `hostcontrole` | Background check, notification when an app update breaks the theme |
| AI suggestions | `ai` | CSS suggestion from Claude (needs `ANTHROPIC_API_KEY`) |
| ClusterForge link | `clusterforge` | Agents deliver the pages of their app |
| Importer | `importer` | Capture zips, saved web pages, URL, fetch again |
| Palettes | `paletten` | Color palettes as tokens |
| Local CSS files | `lokale-bestanden` | Import themes from the folder on the server |
| New app version | `versiedetectie` | Version change in agent snapshots, new rules the theme does not cover, automatic suggestion in the draft |
| Stack check | `stapelcontrole` | Warning on Hosts for scan lines, a second overlay or two base themes |
| Contrast check | `contrastcheck` | *Contrast* button in the editor preview: text below 4.5:1 (WCAG AA) with selector and colors |
| Notifications (ntfy) | `ntfy` | Own functional problems (theme breaks, publication does not reach the apps, Authentik link fails, error in worker/api) with a fixed problem ID and "Resolved"; infrastructure is reported by ClusterForge |
| About & updates | `updates` | Version/commit/build date, GitHub releases with release notes, docs and coffee link, self-update without ClusterForge |
| "NOT tested" marker | `ongetest` | Label and dashboard notice for themes with "NIET getest" in the header |
| Shared theme set | `themaset` | ct tokens and ct themes for all your own apps on `/ct/`, per host default theme/fixed theme/adapter/extras and the NPM block |

When a plugin is off:

- its buttons and navigation items disappear from the dashboard;
- its API routes answer `404` with code `plugin_uit` (for API keys too);
- the worker skips its jobs (for example the host check every 15 minutes);
- the core skips the plugin's steps (for example no version change stored on a push).

Data stays: turn it back on and everything is back. On a cluster a change applies on all nodes
within 5 seconds, without a restart. Every change goes into the audit (`settings.plugin_updated`).

**Fixed off through the environment:** `PLUGINS_UIT=ai,npm` (comma-separated keys) in the env
turns those plugins off; the screen then shows them greyed out. In ClusterForge the env is in
`/opt/cf-cssthema/files/.cf/cssthema.env`.

**Rule (6/12):** every new feature is a plugin right away. When it is off, the core does nothing
with it: no routes, no jobs, no computation, no buttons.

**For developers:** the registry is in `backend/src/cssthema/plugins/__init__.py`. A plugin names
the operation ids of its routes and the names of its worker jobs; a dependency on the protected API
router refuses them when the plugin is off. A new plugin = a line in `PLUGINS`, its key in
`PluginKey` (`frontend/src/api/queries/plugins.ts`) and `usePluginOn` around its buttons. Core
code that runs a step of a plugin first asks `await plugins.enabled(session, settings, "<key>")`.
The test `test_every_plugin_operation_exists` catches a typo in an operation id.
