# Privacy and telemetry

cssthema has **no telemetry**: it does not collect usage data and does not phone home.

It only connects to the outside world for things you switch on or open yourself:

| Connection | When |
| --- | --- |
| GitHub API (release check) | When an admin opens **About & updates** (cached for an hour). Change or disable the repository there. |
| Your apps | When you import a page or check a host. |
| ntfy, Authentik, Anthropic API | Only when you configure them. |

The themes are served from your own host; the apps of your visitors load nothing from third
parties unless your theme does so itself.
