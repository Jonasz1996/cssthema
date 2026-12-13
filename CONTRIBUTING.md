# Contributing

Thanks for helping! A few rules keep cssthema easy to run and to review.

- **One change per pull request**, with a short test list (at most five steps) in the
  description. The PR template shows the headings.
- **New features are plugins**: they can be switched off in *Admin › Plugins*, and nothing of
  them runs in the core when they are off (`backend/src/cssthema/plugins/__init__.py`,
  [docs/ops/plugins.md](docs/ops/plugins.md)).
- **No hard-coded texts** in the dashboard: add keys to `frontend/src/locales/en/*.json` and the
  other languages ([docs/ops/talen.md](docs/ops/talen.md)).
- **No secrets, own domains or internal IP addresses** in code, tests or docs: use `example.com`
  and `192.0.2.x`. A test checks this.
- Run `make lint typecheck test` (and `make openapi` when the API changes) before you push.
- Note user-visible changes under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md).

Security problems: see [SECURITY.md](SECURITY.md).
