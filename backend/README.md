# cssthema backend

[Nederlands](README.nl.md)

FastAPI API and arq worker. See `docs/02-technische-architectuur.md` (Dutch design document).

```bash
uv sync
uv run uvicorn cssthema.main:app --reload
uv run pytest
```

The database settings come from `POSTGRES_HOST`/`POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB`
(default `localhost`, `cssthema`, `cssthema`, `cssthema`) or from a single `DATABASE_URL`. From the
repo root `make migrate` reads the values from `.env`, with `localhost` as host; that way it works
against the dev stack of `make dev`. Integration tests run when `DATABASE_URL` is set
(`uv run pytest -m integration`).
