# API layer

[Nederlands](README.nl.md)

Typed access to `/api/v1` for the features. `schema.d.ts` is generated (`make openapi`), never edit
it by hand; `types.ts` gives short names for it (`Theme`, `Draft`, `Version`, `Palette`, `Locked<T>`, …).

## `client.ts`

| Export                                                                           | What                                                                                                                 |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `api`                                                                            | openapi-fetch client (on POST/PUT/PATCH/DELETE it sends `X-CSRF-Token` from cookie `cssthema_csrf`, if present)      |
| `send(api.GET(…))`                                                               | `{ data, response }`; every error becomes `ApiError` (an `AbortError` stays an `AbortError`)                         |
| `sendLocked(call, fallback?)`                                                    | `Locked<T> = { data, etag, lockVersion }` from `ETag: "lv-<n>"` (otherwise `lock_version` from the body)             |
| `lockEtag(n)`, `parseLockEtag(s)`, `ifMatch(n)`, `readLock(res, body)`           | `"lv-<n>"` helpers (`W/"lv-n"` counts too)                                                                           |
| `ApiError`                                                                       | `status` (0 = network), `code`, `title`, `detail`, `message`, `errors[]`, `current` (on 412), `requestId`, `problem` |
| `isApiError`, `isPreconditionFailed`, `isNetworkError`, `isAbortError`           | type guards                                                                                                          |
| `lintIssuesOf(err)`, `fieldErrorsOf(err)`                                        | lint errors from 422 `theme_lint_failed`; field errors from 422 `validation_error`                                   |
| `toFormData`, `multipart<B>(fields)`                                             | multipart upload (`{ blob, filename }` for an explicit file name)                                                    |
| `sendDownload(call, fallbackName)`, `filenameFromContentDisposition`, `saveBlob` | downloads                                                                                                            |
| `shouldRetry`                                                                    | `retry` for queries: only network/502/503/504, at most 2 times                                                       |

Texts: `message` is the server's text, in the user's language (`Accept-Language`). For a text of
your own, translate on `code` (`network_error`, `precondition_failed`, `slug_conflict`,
`state_conflict`, `theme_lint_failed`, …).

## Hooks (`queries/`)

Query keys live in `queries/keys.ts` (`themeKeys`, `paletteKeys`, `scriptKeys`, `dashboardKeys`);
mutations update the cache themselves (`queries/cache.ts`). Every mutating call that moves the lock
returns `Locked<T>`: keep `lockVersion` and send it with the next change. Read hooks optionally
take `{ enabled, staleTime, refetchInterval }`; a `null`/`undefined` id means "do not load yet".

- `themes.ts`: `useThemes`, `useThemesInfinite` (+ `flattenPages` from `options.ts`), `useTheme`,
  `useCreateTheme`, `useUpdateTheme`, `useDeleteTheme`, `useRestoreTheme`, `useDuplicateTheme`,
  `useExportTheme`, `useImportTheme`, `useLocalFiles`, `useImportLocalFiles`.
- `editor.ts`: `useDraft`, `useSaveDraft`, `useLint`, `usePublishTheme`, `useVersions`,
  `useVersionsInfinite`, `useVersion`, `useDiff`, `useRollback`, `useResetDraft`.
- `palettes.ts`: `usePalettes`, `usePalette`. `dashboard.ts`: `useDashboard`. `health.ts`: `useHealth`.
- `scripts.ts` (theme scripts, `/<name>.js` from the css-files folder): `useScripts`,
  `useScriptContent` (text), `useUploadScript` (`{ data, created }`; 409 `script_conflict` without
  `replace`), `useDeleteScript`, `useDownloadScript`. If `useScriptContent`, `useDeleteScript` or
  `useDownloadScript` returns 404 (`isScriptGone`: for example deleted by hand), the script also
  disappears from the list.

Every hook also has a plain async function (`fetchTheme`, `saveDraft`, `lintTheme`, …) and, where
useful, query options (`themeQueries`, `editorQueries`, `paletteQueries`, `dashboardQueries`) for
`prefetchQuery`/`ensureQueryData`.

Editor conventions: `useDraft` never reloads by itself (`staleTime: Infinity`); after an autosave
the saved draft is in the cache. So use `data.css` as the initial value, not as a controlled
value. Only rollback and an import with `new_version` reload the draft. `useSaveDraft` also runs
offline (`networkMode: "always"`) and then fails right away with `network_error`, so the editor
can buffer itself.

## Tests (`testing/`)

Tests only: `createFetchMock()` (routes per method/path, `calls`, `callsTo`, `unhandled`), `json`,
`problem`, `etag`, `noContent`; fixtures `makeTheme`, `makeDraft`, `makeVersion`, `makePalette`,
`makeScript`, `makeDashboard`, … and `createTestQueryClient` / `createQueryWrapper` for
`renderHook`. Examples: `tests/unit/api-*.test.tsx`.
