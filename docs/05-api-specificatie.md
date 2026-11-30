# 05 — API-specificatie

> Status: **goedgekeurd** · Versie 0.2 · 2026-10-05
> REST · JSON · OpenAPI 3.1 (door FastAPI gegenereerd op `/api/v1/openapi.json`, Swagger UI op `/api/docs`, ReDoc op `/api/redoc`)

## 1. Algemene conventies

| Onderwerp | Afspraak |
|---|---|
| Basis-URL | `https://cssthema.domain.be/api/v1` |
| Versiebeheer | Major in pad (`/v1`). Additieve wijzigingen zonder nieuwe versie; breaking → `/v2` met 6 maanden overlap. |
| Authenticatie | Sessiecookie `cssthema_session` (browser) **of** `Authorization: Bearer ct_…` (API-key). |
| CSRF | Op `POST/PUT/PATCH/DELETE` weigert de api verzoeken van een andere pagina: `Sec-Fetch-Site` anders dan `same-origin`/`none`, of (zonder Fetch Metadata, bv. gewone http naar een IP) een `Origin` die niet de eigen host is (`Host` of `PUBLIC_BASE_URL`) → `403 csrf_failed`. Zonder beide headers (curl, scripts) gaat het door. Vanaf fase 3 bij cookie-auth bovendien header `X-CSRF-Token` verplicht (waarde uit cookie `cssthema_csrf`). |
| Toegang via de proxy | nginx van cssthema serveert `/api/` (en het dashboard) alleen voor de hostnamen in `DASHBOARD_HOST`; een andere `Host` krijgt `404 not_found`. Daar aanvaardt nginx elk verzoek op `/api/`, lezen en schrijven, alleen van `TRUSTED_PROXIES` (Nginx Proxy Manager) en van de machine zelf; anders `403 proxy_required` (zie docs/ops/installatie-debian.md § 4, *Wie mag de api gebruiken*). De publieke endpoints (§ 4.11) staan op elke host. |
| Content-Type | `application/json; charset=utf-8`, uploads `multipart/form-data`. |
| Namen | JSON-velden `snake_case`; ID's als UUID-strings; tijden ISO 8601 UTC (`2026-10-05T12:00:00Z`). |
| Paginering | Cursor-gebaseerd: `?limit=50&cursor=<opaque>` → `{ "items": [...], "next_cursor": "…" | null }`. Max. `limit` 200. |
| Sorteren/filteren | `?sort=-updated_at&service_id=…&q=…&status=published`. |
| Concurrency | Muteerbare resources geven `ETag`; wijzigingen vereisen `If-Match` (anders `428`), mismatch → `412`. |
| Idempotentie | `POST` met bijwerkingen accepteert `Idempotency-Key` header (24 u bewaard in Redis). |
| Asynchroon | Lange acties geven `202 Accepted` + `{ "job": Job }` + header `Location: /api/v1/jobs/{id}`. |
| Rate limit headers | `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (IETF draft); bij `429` ook `Retry-After`. |
| Request-ID | `X-Request-ID` (meegegeven of gegenereerd), altijd terug in response en in foutbody. |

## 2. Foutmodel (RFC 9457 Problem Details)

`Content-Type: application/problem+json`

```json
{
  "type": "https://cssthema.dev/problems/theme-lint-failed",
  "title": "CSS bevat fouten",
  "status": 422,
  "detail": "Publiceren geweigerd: 1 fout gevonden.",
  "instance": "/api/v1/themes/0192…/publish",
  "code": "theme_lint_failed",
  "request_id": "b1c2…",
  "errors": [
    { "line": 14, "column": 3, "rule": "external-url", "severity": "error",
      "message": "url() naar https://evil.example is niet toegestaan" }
  ]
}
```

| HTTP | `code` | Wanneer |
|---|---|---|
| 400 | `bad_request` | Onleesbare body (geen geldige JSON); zonder `errors[]` |
| 401 | `unauthenticated` | Geen/ongeldige sessie of key |
| 403 | `forbidden` | Rol/scope onvoldoende |
| 403 | `csrf_failed` | Verzoek van een andere pagina (`Sec-Fetch-Site`/`Origin`, § 1); vanaf fase 3 ook: CSRF-token ontbreekt/onjuist |
| 403 | `proxy_required` | Verzoek op `/api/` (lezen of schrijven) dat niet via de reverse proxy komt (nginx, bron niet in `TRUSTED_PROXIES`) |
| 404 | `not_found` | Resource bestaat niet (of is soft-deleted voor niet-admins); van nginx: `/api/` op een host die niet in `DASHBOARD_HOST` staat |
| 409 | `slug_conflict` | Slug al in gebruik |
| 409 | `state_conflict` | Actie niet mogelijk in huidige status (bv. rollback naar live versie) |
| 409 | `script_conflict` | Script met die naam bestaat al (upload zonder `replace`) |
| 409 | `host_conflict` | Die hostnaam heeft al een koppeling (§ 4.6b) |
| 412 | `precondition_failed` | `If-Match` komt niet overeen (iemand anders heeft gewijzigd) — body bevat huidige `etag` en `updated_by` |
| 413 | `payload_too_large` | CSS > limiet, script > 512 KB, upload > 25 MB |
| 415 | `unsupported_media_type` | Verkeerd uploadformaat |
| 422 | `validation_error` | Pydantic-validatie (veldfouten in `errors[]` met `loc`) |
| 422 | `theme_lint_failed` | CSS-security-/syntaxfouten bij publiceren |
| 422 | `url_not_allowed` | URL valt buiten SSRF-allowlist |
| 422 | `invalid_script_name` | Scriptnaam past niet in `/<naam>.js` of is gereserveerd |
| 428 | `precondition_required` | `If-Match` ontbreekt |
| 429 | `rate_limited` | Te veel verzoeken |
| 502 | `upstream_error` | Doel-app, NPM of AI-provider gaf fout |
| 503 | `ai_disabled` / `ai_budget_exceeded` | Geen provider of maandbudget op |
| 503 | `storage_unavailable` | `CSS_FILES_DIR` ontbreekt of is niet schrijfbaar/leesbaar voor de api (uitleg in `detail`) |
| 500 | `storage_error` | Onverwachte fout van het bestandssysteem (bv. schijf vol), zonder stacktrace |
| 500 | `internal_error` | Onverwacht; details alleen in logs |

## 3. Kern-schema's

```yaml
User:        { id, email, display_name, role: admin|editor|viewer, is_active, last_login_at, created_at }
Me:          User + { permissions: [string], auth_method: oidc|break_glass|api_key }

ApiKey:      { id, name, prefix, scopes: [Scope], expires_at?, last_used_at?, revoked_at?, created_at }
ApiKeyCreated: ApiKey + { secret: "ct_8f2a91bd_…" }        # alleen in create-response
Scope:       themes:read | themes:write | themes:publish | services:read | services:write |
             discovery:run | ai:generate | audit:read | snapshots:push
             # snapshots:push alleen: de key mag enkel POST /agent-snapshots (ClusterForge, § 4.6d)

Service:     { id, slug, name, type: ServiceType, base_url, login_url?, favicon_url?, source,
               tags: [string], last_crawled_at?, theme_count, latest_snapshot?: SnapshotSummary,
               created_at, updated_at }
ServiceCreate: { name, base_url, login_url?, type?: ServiceType (default: auto-detect), tags? }
ServiceUpdate: partial ServiceCreate

SnapshotSummary: { id, service_id, page_kind, url, title, origin, class_count, id_count,
                   variable_count, has_shadow_dom, framework_hints: [string], created_at }
Snapshot:    SnapshotSummary + { final_url, http_status, components: [Component],
                                 css_variables: {name: {value, defined_in, count}},
                                 colors: {hex: {count, properties}}, stylesheets: [{url, size}] }
Component:   { type: header|sidebar|nav|main|table|form|button|dialog|login_form|card|other,
               selector, confidence: 0..1, children: [Component] }
Selector:    { kind: class|id|css_variable, name, occurrences, in_shadow_dom }

Screenshot:  { id, service_id, snapshot_id?, theme_version_id?, viewport: desktop|tablet|mobile,
               page_kind, width, height, image_url, thumb_url, created_at }

Palette:     { id, slug, name, tokens: {string: string}, is_builtin, theme_count, created_at }

Theme:       { id, slug, name, description?, service_id?, palette_id?, status: draft|published|archived,
               tags, published_version?: VersionSummary, latest_version_number,
               draft_dirty: bool,            # draft verschilt van gepubliceerde bron
               draft_updated_at?, draft_updated_by?: UserRef,
               public_url, created_by: UserRef, created_at, updated_at }
ThemeCreate: { name, slug?, description?, service_id?, palette_id?, tags?,
               template?: { kind: empty|theme|generation|version, id? } }
ThemeUpdate: { name?, description?, service_id?, palette_id?, tags?, slug? }   # slug-wijziging: oude slug 301 (90 d)
Draft:       { css: string, updated_at, updated_by: UserRef, lock_version }
LintResult:  { ok: bool, errors: [LintIssue], warnings: [LintIssue], size_bytes, unmatched_selectors: [string] }
LintIssue:   { line, column, rule, severity: error|warning, message }

VersionSummary: { id, version_number, source: manual|rollback|import|duplicate|ai, message?,
                  sha256, size_bytes, created_by: UserRef, created_at, is_live }
Version:     VersionSummary + { css_source, css_compiled, source_version_number?, lint_warnings }
VersionDiff: { from, to, unified: string, stats: { added, removed } }

Generation:  { id, service_id, snapshot_id, preset, palette_id?, instruction?, engine: ai|palette_mapping,
               provider?, model?, status, variables, overrides: [Override], css?,
               validation: { matched, unmatched: [string], lint: [LintIssue] },
               usage?: { input_tokens, output_tokens, cost_usd }, accepted_theme_id?, job_id, created_at }
Override:    { component, selector, declarations: {property: value}, matched: bool }

Job:         { id, type, status: queued|running|succeeded|failed|cancelled, progress: 0..100,
               message?, result?: object, error?: string, created_by?: UserRef,
               created_at, started_at?, finished_at? }

AuditEntry:  { id, at, actor: UserRef|ApiKeyRef, action, entity_type, entity_id?, ip, request_id, changes }
```

## 4. Endpoints

Legenda kolom **Rol**: V = Viewer, E = Editor, A = Admin (en hoger); P = publiek.

### 4.1 Auth & gebruikers

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| GET | `/auth/login?next=/editor/…` | P | Start OIDC (302 naar Authentik) | 302 |
| GET | `/auth/callback` | P | OIDC callback, zet sessie | 302, 400 (state/nonce fout) |
| POST | `/auth/break-glass` | P | `{ password }` → sessie (alleen als ingeschakeld, streng rate-limited 5/15 min) | 204, 401, 404 (uit) |
| POST | `/auth/logout` | V | Sessie verwijderen (+ RP-initiated logout URL) | 200 `{ logout_url }` |
| GET | `/auth/me` | V | Huidige gebruiker + permissies | 200 `Me`, 401 |
| GET | `/users` | A | Lijst | 200 `Page<User>` |
| PATCH | `/users/{id}` | A | `{ role?, role_override?, is_active? }` | 200, 404, 409 (laatste admin) |

### 4.2 API-keys

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| GET | `/api-keys?user_id=` | V (eigen) / A (alle) | Lijst | 200 `Page<ApiKey>` |
| POST | `/api-keys` | V | `{ name, scopes, expires_at? }` — scopes ⊆ rol | 201 `ApiKeyCreated`, 422 |
| DELETE | `/api-keys/{id}` | V (eigen) / A | Intrekken | 204, 404 |

### 4.3 Services

> Fase 1 heeft hiervan alleen `GET /services` en `DELETE /services/{id}`, gevuld uit de zips van `vastleggen.py`: zie § 4.6c. De rest is ontwerp.

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| GET | `/services?q=&type=&tag=` | V | Lijst | 200 `Page<Service>` |
| POST | `/services` | E | Aanmaken | 201 `Service`, 409, 422 |
| GET | `/services/{id}` | V | Detail | 200, 404 |
| PATCH | `/services/{id}` | E | Wijzigen (`If-Match`) | 200, 412, 422 |
| DELETE | `/services/{id}` | A | Soft delete (thema's blijven, ontkoppeld) | 204 |
| POST | `/services/{id}/crawl` | E | `{ pages: [home,login], screenshots: true }` | 202 `Job` |
| GET | `/services/{id}/snapshots?page_kind=` | V | Snapshots | 200 `Page<SnapshotSummary>` |
| GET | `/services/{id}/screenshots?viewport=&themed=` | V | Screenshots | 200 `Page<Screenshot>` |
| GET | `/services/{id}/selectors?q=&kind=&limit=` | V | Autocomplete uit laatste snapshots | 200 `[Selector]` |
| GET | `/services/{id}/injection?theme_id=&method=` | V | Gegenereerde snippets (`npm_subfilter`, `stylus`, `userscript`, `native`) | 200 `{ method, title, steps: [string], snippet, language }[]` |
| POST | `/services/{id}/injection/test` | E | `{ theme_id }` — controleert live injectie | 202 `Job` |

### 4.4 Import en snapshots

> Fase 1 importeert snapshots alleen uit de zips van `vastleggen.py` (`POST /captures`) en heeft `GET /snapshots/{id}/document` in een eigen vorm: zie § 4.6c. De rest is ontwerp.

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| POST | `/imports/url` | E | `{ url, service_id? \| new_service?: ServiceCreate, page_kind, download_assets: true, screenshots: true, use_credentials: false }` | 202 `Job`, 422 `url_not_allowed` |
| POST | `/imports/html` | E | multipart: `file`, `service_id`, `page_kind`, `base_url?` | 202 `Job`, 413, 415 |
| GET | `/snapshots/{id}` | V | Analyse-detail | 200 `Snapshot` |
| GET | `/snapshots/{id}/document` | V | Gesaneerde HTML voor preview (`text/html`, strikte CSP-header; de preview zet dezelfde CSP als `<meta>` in de srcdoc, zie docs/02 § 4.2) | 200 |
| GET | `/snapshots/{id}/assets/{sha256}` | V | Asset (cache immutable) | 200, 404 |
| GET | `/snapshots/{id}/selectors?kind=&q=` | V | Alle selectors | 200 `Page<Selector>` |
| DELETE | `/snapshots/{id}` | E | Verwijderen | 204 |
| GET | `/screenshots/{id}/image?size=full\|thumb` | V | WebP | 200 |

### 4.5 Discovery

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| POST | `/discovery/npm` | E | `{ include_disabled: false, screenshots: true }` (NPM-credentials uit instellingen) | 202 `Job`, 503 (NPM niet geconfigureerd) |
| POST | `/discovery/urls` | E | `{ urls: [ {url, name?, type?} ] }` of multipart bestand | 202 `Job` |
| GET | `/discovery/runs` | V | Historie | 200 `Page<Run>` |
| GET | `/discovery/runs/{id}/candidates` | V | Kandidaten | 200 `[Candidate]` |
| POST | `/discovery/runs/{id}/apply` | E | `{ accept: [{candidate_id, name?, type?}], ignore: [id] }` | 200 `{ created: [Service], updated: [Service] }` |

### 4.6 Thema's

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| GET | `/themes?q=&service_id=&palette_id=&status=&tag=` | V | Lijst | 200 `Page<Theme>` |
| POST | `/themes` | E | Aanmaken | 201 `Theme`, 409 `slug_conflict` |
| GET | `/themes/{id}` | V | Detail (`ETag`) | 200, 404 |
| PATCH | `/themes/{id}` | E | Metadata (`If-Match`) | 200, 409, 412 |
| DELETE | `/themes/{id}` | E (eigen) / A | Soft delete; `?hard=true` alleen A | 204 |
| POST | `/themes/{id}/restore` | A | Herstel soft delete | 200 |
| GET | `/themes/{id}/draft` | V | Draft (`ETag: "lv-12"`) | 200 `Draft` |
| PUT | `/themes/{id}/draft` | E | `{ css }` met `If-Match` — autosave | 200 `Draft`, 412 (body: huidige draft-meta), 413 |
| POST | `/themes/{id}/lint` | V | `{ css? }` (default: draft) → lint + selector-match | 200 `LintResult` |
| POST | `/themes/{id}/publish` | E | `{ message?, expected_lock_version }` | 201 `Version`, 409, 412, 422 `theme_lint_failed` |
| POST | `/themes/{id}/duplicate` | E | `{ name, slug?, service_id? }` | 201 `Theme` |
| GET | `/themes/{id}/versions` | V | Historie | 200 `Page<VersionSummary>` |
| GET | `/themes/{id}/versions/{n}` | V | Eén versie | 200 `Version` |
| GET | `/themes/{id}/diff?from=6&to=draft` | V | Diff (`n` of `draft`) | 200 `VersionDiff` |
| POST | `/themes/{id}/rollback` | E | `{ version_number, message? }` → nieuwe live versie | 201 `Version`, 409 (al live) |
| POST | `/themes/{id}/draft/reset` | E | Draft terugzetten naar versie `{ version_number }` zonder publiceren | 200 `Draft` |
| GET | `/themes/{id}/export?format=css\|bundle&version=` | V | `css` → `text/css` download; `bundle` → `application/zip` | 200 |
| POST | `/themes/import` | E | multipart `file` (`.css` / `.cssthema.zip`), `on_conflict: rename\|new_version\|fail`, `service_id?` | 201 `Theme`, 409, 422 |
| GET | `/themes/local-files` | V | Handgemaakte `*.css` in `CSS_FILES_DIR` (native install: `/var/lib/cssthema/css-files`): `[{name, slug, size_bytes, modified_at, importable, reason?, theme_id?}]` | 200 |
| POST | `/themes/local-files/import` | E | `{ names, publish: true, archive: true }` → per bestand een thema (v1 bron `import`, live bij `publish`); daarna verplaatst naar `.geimporteerd/`, zodat nginx naar de api doorvalt | 200 `{ imported: [Theme + source_file, archive_error?], skipped: [{name, reason}] }`, 422 |

Preciseringen (fase 1, 2026-10-05):
- ETag van thema en draft is `"lv-<lock_version>"`; `Theme` bevat ook `lock_version`, `draft_size_bytes`, `shadowed_by_file` (er staat een handgemaakt bestand met deze naam in `CSS_FILES_DIR`, dat nginx vóór het thema serveert) en `deleted_at`.
- `If-Match` is verplicht (428) bij `PATCH /themes/{id}`, `PUT …/draft`, `POST …/draft/reset` en `POST …/rollback`; bij `DELETE` wordt een meegestuurde `If-Match` gecontroleerd.
- Publiceren zonder wijziging t.o.v. de live versie → 409 `state_conflict`. Rollback lint de doelversie opnieuw.
- `GET …/export?format=css` zonder live versie → 409 (gebruik `version=n`).
- `POST /themes/import`: `publish` weggelaten = `.css` niet publiceren, bundel publiceert zijn `live_version`; `on_conflict=new_version` geeft 200 (bestaand thema).
- `GET /palettes` en `GET /themes/local-files` geven een lijst, geen `Page`.
- `GET /api/v1/dashboard` → `{ themes_total, themes_published, themes_draft_dirty, themes_deleted, palettes_total, recent: [Theme], local_files: {dir, total, importable} }`.
- Fase 1 heeft nog geen login: alle verzoeken gelden als de ingebouwde gebruiker *Beheerder* (admin). Fase 3 vervangt dat door OIDC.

### 4.6a Thema-scripts

Scripts (bv. `algemeen.js`, de netwerkachtergrond die NPM met `sub_filter` naast de CSS in apps laadt) zijn gewone bestanden `<naam>.js` in `CSS_FILES_DIR`, die nginx publiek op `/<naam>.js` serveert. Geen database, versies of linter: een upload is meteen live.

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| GET | `/scripts` | V | Scripts in de map (alleen gewone bestanden met een naam die nginx serveert; geen verborgen bestanden, mappen of symlinks): `[ScriptFile]`, gesorteerd op naam. Ontbreekt de map, dan `[]` | 200, 503 |
| POST | `/scripts` | E | multipart `file` (`.js`, ≤ 512 KB, UTF-8 zonder NUL), `name?` (standaard de bestandsnaam zonder `.js`; genormaliseerd zoals een slug), `replace=false` | 201 `ScriptFile` (nieuw), 200 (vervangen), 409 `script_conflict` / `state_conflict`, 413, 415, 422 `invalid_script_name` / `validation_error`, 500 `storage_error`, 503 `storage_unavailable` |
| GET | `/scripts/{name}?download=` | V | Inhoud als `text/javascript; charset=utf-8`; met `download=1` als bijlage | 200, 404 |
| DELETE | `/scripts/{name}` | E | Verplaatst naar `.scripts-archief/` (niet echt wissen) | 204, 404 |

```yaml
ScriptFile: { name, filename, size_bytes, modified_at, url,   # url = PUBLIC_BASE_URL + /<name>.js
              sha256?, world_readable }                       # world_readable: anders 403 via nginx
```

- Naam: 2 tot 64 tekens `[a-z0-9-]`, begint en eindigt met een letter of cijfer (dezelfde regex als de location in nginx). `preview-bridge` is gereserveerd (script van het dashboard). Een pad (`../x`, `a/b`) of verborgen naam (`.x`) → 422 `invalid_script_name`.
- Bestanden worden atomisch geschreven (tijdelijk bestand, fsync, rename) met modus `0644`, ongeacht de umask. Vervangen kopieert de vorige versie eerst naar `.scripts-archief/<naam>.<YYYYMMDDTHHMMSSZ>.js`. Een symlink of map met dezelfde naam wordt nooit overschreven (409 `state_conflict`).
- Audit-log: `script.upload` (`{name, file, size_bytes, sha256, replaced, archived_as}`) en `script.delete` (`{name, archived_as}`), met `entity_type: script`.

### 4.6b Host-koppelingen (pagina Hosts)

Elke proxy host in NPM laadt met dezelfde regel `PUBLIC_BASE_URL/host/$host.css` en `.js` (docs/ops/installatie-debian.md § 4). Een koppeling zegt welke thema's (`styles`, in volgorde) en scripts een hostnaam krijgt; `*` geldt voor elke host zonder eigen koppeling.

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| GET | `/hosts` | V | Alle koppelingen, `*` eerst: `[HostBinding]` | 200 |
| POST | `/hosts` | E | `HostBindingInput` | 201 `HostBinding`, 409 `host_conflict`, 422 |
| PUT | `/hosts/{id}` | E | `HostBindingInput` (alles vervangen) | 200 `HostBinding`, 404, 409 `host_conflict`, 422 |
| DELETE | `/hosts/{id}` | E | Koppeling weg; de host volgt dan `*` | 204, 404 |
| GET | `/hosts/options` | V | Te kiezen thema's en scripts, en de NPM-regel ingevuld met `PUBLIC_BASE_URL`: `{ styles, scripts, snippet, snippet_own_domain, … }` | 200 |
| GET | `/hosts/npm-config?hostname=&variant=` | V | Vast Advanced-blok voor één host: een link per thema en script van zijn koppeling (of `*`). `variant`: `main`, `own_domain`, `own_domain_script` | 200 `HostNpmConfig { hostname, matched, styles, scripts, fingerprint, block, reason }`, 400 (`*` of geen hostnaam), 422 |
| GET | `/hosts/npm-config/overview` | V | Alle koppelingen voor `regel.py --per-app` | 200 `{ public_base_url, default, hosts: [{ hostname, enabled, styles, scripts, fingerprint }], excluded_hosts }` |
| POST | `/hosts/import` | E | `{ text, replace: false }`: een NPM-config met `# <host>` boven elke `sub_filter` (zoals `themes/hosts-modules.conf`) | 200 `{ created, updated, unchanged: [hostname], skipped: [{line, reason}] }` |
| GET | `/hosts/health` | V | Per host: laatst geladen, ontbrekende thema's of scripts, laatste controle | 200 `{ hosts: [HostHealth], check_running, check_started_at, check_finished_at }` |
| POST | `/hosts/check` | E | Elke host met een eigen koppeling controleren (op de achtergrond; ook elke dag om 06:15 door de worker) | 202 `{ started }` |
| DELETE | `/hosts/seen/{hostname}` | E | Host uit *laatst geladen* halen | 204 |

```yaml
HostBindingInput: { hostname,            # kleine letters, of "*"
                    styles: [slug], scripts: [naam], enabled: true, note? }
HostBinding:      HostBindingInput + { id, css_url, js_url, created_at, updated_at }
HostHealth:       { hostname, bound, enabled, level: ok|warn|error|unknown, last_seen?,
                    missing_styles, missing_scripts,
                    check?: { level, code, detail, http_status?, checked_at } }
```

### 4.6c Diensten en snapshots uit vastleggen.py (fase 1)

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| POST | `/captures` | E | multipart `file`: een zip (of een deel) van `vastleggen.py`, ≤ 25 MB. Elke app wordt een dienst met zijn snapshots, CSS en screenshots in storage | 200 `{ services_created: [hostname], services_updated: [hostname], snapshots, without_snapshot, skipped: [{path, reason}] }`, 413 (nginx), 422 `validation_error` (geen geldige capture-zip, of groter dan 25 MB) |
| GET | `/services` | V | Diensten met hun snapshots, nieuwste eerst. Query `source=clusterforge` (alleen pagina's van ClusterForge) `changed_since=<ISO-tijd>` (een pagina veranderde sindsdien) en `node=<naam>` (pagina van de agent op die node, hoofdletters tellen niet, max. 120 tekens) | 200 `[ServiceSummary]` |
| DELETE | `/services/{id}` | E | Dienst verwijderen (met zijn snapshots uit de lijst) | 204, 404 |
| GET | `/snapshots/{id}/document` | V | HTML en stylesheets van een snapshot voor de preview in de editor (JSON) | 200 `{ id, service_id, hostname, title?, url, html, stylesheets: [string] }`, 404 |
| GET | `/assets/{id}` | V | Een screenshot uit een capture (`Cache-Control: private, max-age=86400, immutable`, `Content-Security-Policy: default-src 'none'; sandbox`) | 200 `image/*`, 404 |

```yaml
ServiceSummary:  { id, slug, name, hostname, base_url, snapshots: [SnapshotSummary] }
SnapshotSummary: { id, page, page_kind, title?, url, status?, has_document, frameworks,
                   class_count, has_shadow_dom, theme_links, csp_errors,
                   screenshots: {soort: url}, captured_at?, imported_at, agent?: AgentSource }
AgentSource:     { system: "clusterforge", app?, app_version?, node?, cluster?, path?,
                   checked_at?, changed_at? }   # alleen bij pagina's van ClusterForge
```

### 4.6d Pagina's van ClusterForge

De agent van ClusterForge haalt de pagina van zijn app op en levert ze aan (docs/ops/clusterforge-snapshots.md).

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| POST | `/agent-snapshots` | key `snapshots:push` (of E) | multipart `file` (zip: `index.html` + gelinkte CSS, ≤ 4 MB), `hostname`, `page` (`start`, `login`…), `app`, `app_version`, `node`, `cluster`, `path`. Maakt of werkt de snapshot `<page>` van die dienst bij; een andere inhoud bewaart de oude als `<page>-vorige` en start de drift-check van de hosts van de dienst. Scripts, `on*`-handlers en `javascript:`-links gaan eruit | 200 `{ snapshot_id, service_id, hostname, page, service_created, stylesheets, inlined_files, missing_stylesheets, detected_url?, unchanged }`, 401, 403 `forbidden_scope`, 409 `state_conflict` (al 20 agent-pagina's voor die dienst; bijwerken mag), 413, 422, 429 `rate_limited` (600 per 5 min per key, `Retry-After`) |
| GET | `/snapshots/{id}/changes` | V | Wat veranderde tegenover `<page>-vorige`: CSS-verschil (unified, één regel per CSS-regel, ≤ 200 000 tekens) en klassen die in de HTML bijkwamen of verdwenen. `ETag` uit de inhoud; `If-None-Match` geeft 304 zonder opnieuw te diffen | 200 `SnapshotChanges`, 304, 404 (geen vorige versie) |
| POST | `/services/agent-cleanup` | E | `{ days: 30 }` (7–3650): pagina's die ClusterForge zo lang niet meer controleerde weg, met hun `-vorige`; een lege dienst verdwijnt ook. Auditregel `service.agent_cleanup` | 200 `{ snapshots, services }`, 422 |

```yaml
SnapshotChanges: { snapshot_id, previous_id, previous_version?, version?, unified, added, removed,
                   truncated, classes_added: [string], classes_removed: [string] }
```

### 4.7 Paletten

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| GET | `/palettes` | V | Lijst (incl. ingebouwd) | 200 |
| POST | `/palettes` | E | `{ name, slug?, tokens }` | 201, 409, 422 |
| PATCH | `/palettes/{id}` | E | Niet voor ingebouwd (`409`) | 200 |
| DELETE | `/palettes/{id}` | E | Alleen als ongebruikt, anders 409 | 204 |
| POST | `/palettes/{id}/republish` | E | Herpubliceer alle gekoppelde thema's | 202 `Job` |

### 4.8 AI

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| GET | `/ai/presets` | V | Beschikbare presets + gekoppeld palet | 200 |
| GET | `/ai/status` | V | Provider, model, budget, verbruik deze maand | 200 |
| POST | `/ai/generations` | E | `{ service_id, snapshot_id?, presets: [string], instruction?, engine: ai\|palette_mapping, include_screenshots: true }` → één generatie per preset | 202 `{ generations: [Generation] }`, 503 |
| GET | `/ai/generations?service_id=` | V | Lijst | 200 |
| GET | `/ai/generations/{id}` | V | Detail | 200 |
| POST | `/ai/generations/{id}/accept` | E | `{ target: new_theme, name, slug? }` of `{ target: theme_draft, theme_id }` | 201 `Theme` / 200 `Draft` |
| POST | `/ai/generations/{id}/reject` | E | | 204 |
| POST | `/ai/generations/{id}/refine` | E | `{ instruction }` → nieuwe generatie (later) | 202 |

### 4.9 Jobs

| Methode | Pad | Rol | Beschrijving | Responses |
|---|---|---|---|---|
| GET | `/jobs?status=&type=` | V | Lijst | 200 |
| GET | `/jobs/{id}` | V | Detail | 200 `Job` |
| GET | `/jobs/{id}/events` | V | **SSE**: `event: progress` / `done` / `failed` met `Job` als data | 200 `text/event-stream` |
| POST | `/jobs/{id}/cancel` | E (eigen) / A | | 202, 409 |

### 4.10 Admin

| Methode | Pad | Rol | Beschrijving |
|---|---|---|---|
| GET | `/audit-logs?actor=&action=&entity_type=&entity_id=&from=&to=` | A (E: eigen) | Lijst, `?format=csv` voor export |
| GET | `/settings` | A | Alle instellingen (geheimen gemaskeerd: `"••••1234"`) |
| PUT | `/settings/{key}` | A | Instelling wijzigen (bv. `npm.connection`, `ai.provider`, `fetch.allowlist`) |
| POST | `/settings/npm/test` | A | Test NPM-verbinding → `{ ok, host_count }` |
| POST | `/settings/ai/test` | A | Test AI-provider → `{ ok, model }` |

### 4.11 Publieke endpoints (zonder `/api/v1`)

| Methode | Pad | Beschrijving | Headers |
|---|---|---|---|
| GET/HEAD | `/{slug}.css` | Gepubliceerde versie | `Content-Type: text/css; charset=utf-8`, `ETag`, `Last-Modified`, `Cache-Control: public, max-age=60, stale-while-revalidate=600, stale-if-error=86400`, `Access-Control-Allow-Origin: *`, `X-Cssthema-Version` |
| GET/HEAD | `/themes/{slug}.css` | Idem | idem |
| GET/HEAD | `/themes/{slug}@{n}.css` | Vaste versie | `Cache-Control: public, max-age=31536000, immutable` |
| GET/HEAD | `/host/{hostname}.css` | Alle thema's van de koppeling van die host, samengevoegd (§ 4.6b). Zonder eigen koppeling: `302` naar `*.css` (relatief, dus ook via `/alg-thema/host/`). Lege bundel als de koppeling uit staat, en altijd voor `DASHBOARD_HOST`, de host van `PUBLIC_BASE_URL` en `EXCLUDED_HOSTS` | `text/css`, `ETag`, `Cache-Control` zoals `/{slug}.css`, ook op de redirect |
| GET/HEAD | `/host/{hostname}.js` | Idem voor de scripts | `text/javascript` |
| GET | `/themes/{slug}.user.css` | Stylus UserCSS (met `@updateURL`, `@-moz-document domain(...)` op basis van service-URL) | `text/css` |
| GET | `/themes/{slug}.user.js` | Userscript (`@match` op service-URL, injecteert in document + shadow roots, haalt CSS met `?v=`) | `application/javascript` |
| GET | `/themes/{slug}.ha.yaml` | Home Assistant theme-YAML (variabelen) | `application/yaml` |
| GET | `/api/v1/public/injection-map.json` | `{ "pve.domain.be": "https://…/proxmox.css", … }` voor eigen extensie (later) | `application/json` |
| GET | `/healthz` | Liveness | 200 `ok` |
| GET | `/readyz` | DB + Redis bereikbaar | 200 / 503 |
| GET | `/metrics` | Prometheus (alleen intern netwerk, geblokkeerd in nginx voor extern) | |

Gedrag:
- `If-None-Match` met huidige ETag → `304 Not Modified` (zonder body).
- De `Cache-Control` hierboven is wat de api stuurt; de nginx-microcache gebruikt die. Browsers krijgen voor `/{slug}.css`, `/themes/{slug}.css` en `/host/…` van nginx `Cache-Control: public, no-cache, stale-if-error=86400` (bij `200` en `304`): ze vragen bij elke paginalaad na. `@{n}`, `404` en de redirect houden hun eigen header.
- `/host/{hostname}` met een ongeldige hostnaam → `404` (`/* cssthema: ongeldige hostnaam */`). Een aanvraag van `/host/<host>.css` die de api bereikt (door de microcache van nginx hooguit eens per minuut per host) telt als *laatst geladen* (§ 4.6b, `/hosts/health`).
- Onbekende/ongepubliceerde slug → `404`, body `/* cssthema: theme "x" not found */`, `Cache-Control: public, max-age=10`.
- Oude slug na hernoemen → `301` naar nieuwe slug (90 dagen).
- Query `?v=…` wordt genegeerd voor de inhoud maar maakt de URL uniek (cache-busting).

## 5. Voorbeelden

### 5.1 Autosave van de draft

```http
PUT /api/v1/themes/0192f7a8-…/draft HTTP/1.1
Cookie: cssthema_session=…
X-CSRF-Token: 9f1c…
If-Match: "lv-12"
Content-Type: application/json

{ "css": ".x-panel-header { background: var(--ct-surface); }" }
```

```http
HTTP/1.1 200 OK
ETag: "lv-13"
Content-Type: application/json

{ "css": "…", "updated_at": "2026-10-05T12:04:31Z",
  "updated_by": { "id": "…", "display_name": "Jonas" }, "lock_version": 13 }
```

Conflict:

```http
HTTP/1.1 412 Precondition Failed
Content-Type: application/problem+json

{ "type": "https://cssthema.dev/problems/precondition-failed", "status": 412,
  "code": "precondition_failed", "title": "Draft is intussen gewijzigd",
  "current": { "etag": "\"lv-14\"", "updated_by": { "display_name": "Anna" },
               "updated_at": "2026-10-05T12:04:29Z" } }
```

### 5.2 Publiceren

```http
POST /api/v1/themes/0192f7a8-…/publish
{ "message": "Sidebar donkerder", "expected_lock_version": 13 }
```

```http
HTTP/1.1 201 Created
Location: /api/v1/themes/0192f7a8-…/versions/8

{ "id": "…", "version_number": 8, "source": "manual", "message": "Sidebar donkerder",
  "sha256": "ab12…", "size_bytes": 3481, "is_live": true,
  "created_by": { "display_name": "Jonas" }, "created_at": "2026-10-05T12:05:02Z",
  "css_source": "…", "css_compiled": "…", "lint_warnings": [] }
```

### 5.3 Publieke CSS

```http
GET /proxmox-nord.css HTTP/1.1
If-None-Match: "sha256-ab12cd34ef56"
```

```http
HTTP/1.1 304 Not Modified
ETag: "sha256-ab12cd34ef56"
Cache-Control: public, max-age=60, stale-while-revalidate=600, stale-if-error=86400
```

### 5.4 Job volgen via SSE

```
GET /api/v1/jobs/0192…/events
Accept: text/event-stream

event: progress
data: {"id":"0192…","status":"running","progress":40,"message":"Assets downloaden (86/214)"}

event: done
data: {"id":"0192…","status":"succeeded","progress":100,"result":{"snapshot_id":"0192…"}}
```

## 6. OpenAPI-aanpak

- Bron van waarheid is de code: FastAPI-routers met Pydantic-modellen, `response_model`, expliciete `responses={412: {"model": Problem}, …}` per route en `tags` per module.
- `operation_id` = `<tag>_<actie>` (bv. `themes_publish`) → leesbare namen in de gegenereerde TypeScript-client.
- CI exporteert `openapi.json` naar `backend/openapi.json` en faalt als het bestand niet up-to-date is; de frontend genereert er `src/api/schema.d.ts` uit.
- Schemathesis draait in CI tegen alle endpoints (property-based contract tests).
- Breaking-change-detectie met `oasdiff` op PR's.
