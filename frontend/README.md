# cssthema — frontend

[Nederlands](README.nl.md)

React 19 + TypeScript (Vite, Tailwind 4, TanStack Query), in the style of aiverslag
(`src/components/ui/README.md`). Texts in `src/locales/{nl,en}/`.

```bash
pnpm install
pnpm dev            # http://localhost:5173, proxies /api, /healthz, /readyz and /<slug>.css to :8000
                    # (another api: VITE_BACKEND_URL=http://localhost:8011 pnpm dev)
pnpm lint && pnpm exec prettier --check . && pnpm typecheck && pnpm test && pnpm build
```

## End-to-end tests (`pnpm e2e`)

Playwright tests in `tests/e2e/` against the **production build**: the acceptance flow of phase 1
(docs/07 § 4: create theme → type CSS → autosave → publish → `/<slug>.css` 200 + ETag →
`If-None-Match` → 304 → rollback → new ETag), the conflict dialog, deleting and restoring,
importing a hand-made file and upload, theme scripts (upload a `.js`, copy URL, replace after the
question, delete) and a smoke test (pages, Monaco workers from `/assets/`, preview, mobile
without horizontal scroll).

Needed: PostgreSQL and Redis (as for the backend tests) and `uv` for the backend. `pnpm e2e`
starts by itself:

- the api on port **8020** (`alembic upgrade head` + uvicorn, `CSS_FILES_DIR=test-results/css-files`);
- `vite build` + `vite preview` on **4173**, with a proxy to the api for `/api`, `/healthz`,
  `/readyz` and the public CSS paths.

```bash
pnpm exec playwright install chromium        # once (or: PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chrome)
pnpm e2e                                     # DATABASE_URL / REDIS_URL override the localhost default
pnpm e2e --headed tests/e2e/conflict.spec.ts # one file, with a visible browser
E2E_BASE_URL=http://localhost:8080 pnpm e2e  # against a running stack (docker compose, nginx)
```

If something already runs on 8020/4173, it is reused (except in CI). The tests create themes and
scripts named `e2e-…` and delete them afterwards (themes for good, scripts to
`.scripts-archief/`): **never run them against production**. Through `vite preview`,
`/<name>.js` does not exist (only nginx serves scripts); with `E2E_BASE_URL` the script test also
checks that URL. On a failure, screenshot and trace are in `test-results/e2e/`
(`pnpm exec playwright show-trace <trace.zip>`).

## Theme tests (`pnpm e2e:themes`)

`themes/algemeen.js` with `algemeen.css` and every app theme, and every effect from
`themes/effecten/`, on a test page without api or dashboard (`tests/themes/`). Fails on a console
or JavaScript error.
