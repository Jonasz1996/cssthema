import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, Fragment, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { api, isApiError, send } from "@/api/client";
import { useUrlText } from "@/lib/use-url-text";
import {
  API_KEY_SCOPES,
  type ApiKey,
  type ApiKeyCreated,
  type ApiKeyScope,
  type AuditEntry,
  useApiKeys,
  downloadAuditCsv,
  useAudit,
  useCreateApiKey,
  useMeta,
  useRenameApiKey,
  useRevokeApiKey,
  useSystemInfo,
} from "@/api/queries/security";
import {
  Button,
  Callout,
  Category,
  Checkbox,
  Code,
  ConfirmDialog,
  Empty,
  Field,
  Input,
  Loading,
  PageHeader,
  PasswordInput,
  Table,
  type TableColumn,
  Tag,
  toast,
} from "@/components/ui";
import {
  type AuthState,
  type OwnLogin,
  logout,
  useAuthState,
  useRecentLogins,
  useSetAuthState,
} from "@/features/auth/queries";
import { PasswordStrength } from "@/features/auth/PasswordStrength";
import { formatBytes } from "@/features/themes/lib/format";
import { intlLocale, type MessageKey, useI18n } from "@/lib/i18n";
import { dateInDays, EXPIRY_PRESETS, isStaleKey, STALE_DAYS } from "./api-keys";
import { AuthentikSection } from "./AuthentikSection";
import { NtfySection } from "./NtfySection";
import { LanguageSection } from "./LanguageSection";
import { OverSection } from "./OverSection";
import { PluginsSection } from "./PluginsSection";
import { systemInfoText } from "./system-text";
import { copyText } from "@/features/themes/lib/clipboard";
import { cn } from "@/lib/utils";

/** Datum en tijd in de taal van de interface (nl-BE: 14/12/2026 00:32:49), niet die van de browser. */
function when(value: string | null | undefined): string {
  return value ? new Date(value).toLocaleString(intlLocale()) : "";
}

function errorText(error: unknown): string {
  if (isApiError(error)) return error.detail ?? error.title;
  return error instanceof Error ? error.message : String(error);
}

/** Beheer: versie, API-keys (aanmaken, intrekken) en het logboek (audit-log). */
export function SettingsPage() {
  const { t } = useI18n();
  const meta = useMeta();
  // De commit staat alleen in de systeeminfo (Admin): /meta is publiek.
  const commit = useSystemInfo().data?.commit_short;
  return (
    <section>
      <PageHeader title={t("beheer.title")} hint={t("beheer.hint")} />
      <Category title={t("beheer.version")}>
        <div className="px-3.5 pb-3">
          {meta.data ? (
            <span data-testid="app-version">
              {t("beheer.versionLine", {
                version: commit ? `${meta.data.version} · ${commit}` : meta.data.version,
                environment: meta.data.environment,
              })}
            </span>
          ) : (
            <Loading />
          )}
        </div>
      </Category>
      <AccountSection />
      <LanguageSection />
      <SystemSection />
      <AuthentikSection />
      <NtfySection />
      <PluginsSection />
      <OverSection />
      <ApiKeysSection />
      <AuditSection />
    </section>
  );
}

function ApiKeysSection() {
  const { t, tc } = useI18n();
  const keys = useApiKeys();
  const create = useCreateApiKey();
  const revoke = useRevokeApiKey();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<ApiKeyScope[]>(["themes:read"]);
  const [expires, setExpires] = useState("");
  const [created, setCreated] = useState<ApiKeyCreated | null>(null);
  const [toRevoke, setToRevoke] = useState<ApiKey | null>(null);
  // Hernoemen (R10-6): één key tegelijk, in de cel zelf.
  const rename = useRenameApiKey();
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const saveRename = (event: FormEvent) => {
    event.preventDefault();
    if (!renaming) return;
    const next = renaming.name.trim();
    if (!next) return;
    rename.mutate(
      { keyId: renaming.id, name: next },
      {
        onSuccess: () => {
          setRenaming(null);
          toast.ok(t("beheer.renamed", { name: next }));
        },
        onError: (error) => toast.err(errorText(error)),
      },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate(
      {
        name: name.trim(),
        scopes,
        expires_at: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
      },
      {
        onSuccess: (key) => {
          setCreated(key);
          setName("");
        },
        onError: (error) => toast.err(errorText(error)),
      },
    );
  };

  const toggle = (scope: ApiKeyScope, on: boolean) =>
    setScopes((current) => (on ? [...current, scope] : current.filter((s) => s !== scope)));

  const columns: TableColumn<ApiKey>[] = [
    {
      key: "name",
      header: t("beheer.name"),
      cell: (key) =>
        renaming?.id === key.id ? (
          <form onSubmit={saveRename} className="flex items-center gap-1.5">
            <Input
              value={renaming.name}
              onChange={(event) => setRenaming({ id: key.id, name: event.target.value })}
              onKeyDown={(event) => event.key === "Escape" && setRenaming(null)}
              maxLength={80}
              autoFocus
              aria-label={t("beheer.renameLabel", { name: key.name })}
              className="max-w-[200px] py-1"
              disabled={rename.isPending}
            />
            <Button type="submit" size="sm" disabled={rename.isPending || !renaming.name.trim()}>
              {t("beheer.renameSave")}
            </Button>
            <Button type="button" variant="mini" onClick={() => setRenaming(null)}>
              {t("beheer.renameCancel")}
            </Button>
          </form>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            {key.name}
            {!key.revoked_at && (
              <Button
                variant="mini"
                onClick={() => setRenaming({ id: key.id, name: key.name })}
                aria-label={t("beheer.rename", { name: key.name })}
                title={t("beheer.rename", { name: key.name })}
              >
                ✎
              </Button>
            )}
          </span>
        ),
    },
    { key: "prefix", header: t("beheer.prefix"), cell: (key) => <Code>ct_{key.prefix}_…</Code> },
    { key: "scopes", header: t("beheer.scopes"), cell: (key) => key.scopes.join(", ") },
    {
      key: "status",
      header: t("beheer.status"),
      cell: (key) =>
        key.revoked_at ? (
          <Tag tone="err">{t("beheer.revoked")}</Tag>
        ) : key.expires_at && new Date(key.expires_at) < new Date() ? (
          <Tag tone="mid">{t("beheer.expired")}</Tag>
        ) : isStaleKey(key) ? (
          <Tag tone="mid" title={t("beheer.staleHint", { days: STALE_DAYS })}>
            {t("beheer.stale", { days: STALE_DAYS })}
          </Tag>
        ) : (
          <Tag tone="ok">{t("beheer.active")}</Tag>
        ),
    },
    { key: "used", header: t("beheer.lastUsed"), cell: (key) => when(key.last_used_at) },
    { key: "created", header: t("beheer.createdAt"), cell: (key) => when(key.created_at) },
    {
      key: "actions",
      header: "",
      cell: (key) =>
        key.revoked_at ? null : (
          <Button variant="danger" size="sm" onClick={() => setToRevoke(key)}>
            {t("beheer.revoke")}
          </Button>
        ),
    },
  ];

  return (
    <Category title={t("beheer.apiKeys")} meta={t("beheer.apiKeysHint")}>
      <div className="px-3.5 pb-3">
        {created && (
          <Callout tone="ok">
            {t("beheer.created")}
            <br />
            <Code data-testid="api-key-secret">{created.secret}</Code>
          </Callout>
        )}
        <form onSubmit={submit} className="mb-3 flex flex-wrap items-end gap-3">
          <Field label={t("beheer.name")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </Field>
          <Field label={t("beheer.expires")}>
            <Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
          </Field>
          {/* R17-8: snelkeuze voor de vervaldatum. */}
          <div role="group" aria-label={t("beheer.expiresPresets")} className="flex gap-1 pb-1">
            {EXPIRY_PRESETS.map((days) => (
              <Button
                key={days}
                type="button"
                variant="mini"
                aria-pressed={expires === dateInDays(days)}
                onClick={() => setExpires(dateInDays(days))}
              >
                {t("beheer.expiresInDays", { days })}
              </Button>
            ))}
          </div>
          <fieldset className="m-0 flex flex-wrap gap-3 border-0 p-0">
            <legend className="sr-only">{t("beheer.scopes")}</legend>
            {API_KEY_SCOPES.map((scope) => (
              <Checkbox
                key={scope}
                label={scope}
                checked={scopes.includes(scope)}
                onChange={(e) => toggle(scope, e.target.checked)}
              />
            ))}
          </fieldset>
          <Button
            type="submit"
            size="sm"
            disabled={create.isPending || !name.trim() || scopes.length === 0}
          >
            {t("beheer.create")}
          </Button>
        </form>
        {keys.isPending ? (
          <Loading />
        ) : keys.isError ? (
          <Callout tone="err">{errorText(keys.error)}</Callout>
        ) : (
          <>
            {keys.data.some((key) => isStaleKey(key)) && (
              <Callout tone="mid" data-stale-keys="">
                {tc("beheer.staleCallout", keys.data.filter((key) => isStaleKey(key)).length, {
                  days: STALE_DAYS,
                })}
              </Callout>
            )}
            <Table
              columns={columns}
              rows={keys.data}
              rowKey={(key) => key.id}
              empty={t("beheer.noKeys")}
              caption={t("beheer.apiKeys")}
            />
          </>
        )}
      </div>
      <ConfirmDialog
        open={toRevoke !== null}
        title={t("beheer.revoke")}
        tone="danger"
        confirmLabel={t("beheer.revoke")}
        busy={revoke.isPending}
        onCancel={() => setToRevoke(null)}
        onConfirm={() =>
          toRevoke &&
          revoke.mutate(toRevoke.id, {
            onSettled: () => setToRevoke(null),
            onError: (error) => toast.err(errorText(error)),
          })
        }
      >
        {toRevoke && t("beheer.revokeConfirm", { name: toRevoke.name })}
      </ConfirmDialog>
    </Category>
  );
}

/** De audit-log als CSV downloaden, gefilterd op actie en periode (R3-10). */
const LOGIN_LABELS: Record<string, MessageKey> = {
  "account.login": "beheer.loginOk",
  "account.oidc_login": "beheer.loginOidc",
  "account.login_denied": "beheer.loginDenied",
  "account.oidc_denied": "beheer.loginDenied",
  "account.logout_everywhere": "beheer.loginLogoutEverywhere",
  "account.sso_linked": "beheer.loginSsoLinked",
  "account.sso_unlinked": "beheer.loginSsoUnlinked",
  "account.sso_denied": "beheer.loginSsoDenied",
};

/** De laatste aanmeldingen van je account (R5-4): onbekend IP of geweigerd = opletten. */
function RecentLogins({ events }: { events: OwnLogin[] }) {
  const { t } = useI18n();
  return (
    <div className="px-3.5 pb-3">
      <h3 className="m-0 mb-1 text-[12.5px] font-bold text-muted">{t("beheer.recentLogins")}</h3>
      <ul className="m-0 list-none p-0 text-[12.5px]" data-testid="recent-logins">
        {events.map((event) => (
          <li
            key={`${event.at}-${event.action}`}
            className={cn("flex gap-3", event.action.endsWith("denied") && "text-err")}
          >
            <time dateTime={event.at} className="w-44 flex-none text-dim">
              {when(event.at)}
            </time>
            <span className="min-w-0 flex-1">
              {LOGIN_LABELS[event.action] ? t(LOGIN_LABELS[event.action]!) : event.action}
            </span>
            <Code>{event.ip ?? "—"}</Code>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Mijn account: "Overal afmelden" maakt elke sessie van dit account ongeldig (R4-7). */
function AccountSection() {
  const { t } = useI18n();
  const client = useQueryClient();
  const { data } = useAuthState();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const signedIn = Boolean(data?.user) && data?.mode !== "geen";
  const logins = useRecentLogins(signedIn);
  if (!data?.user || data.mode === "geen") return null;
  const mode = data.mode;
  return (
    <Category title={t("beheer.account")}>
      <div className="flex flex-wrap items-center gap-2.5 px-3.5 pb-3">
        <span className="min-w-0 flex-1 text-[13px]">
          {t("beheer.accountLine", { name: data.user.email ?? data.user.display_name })}
        </span>
        <Button variant="alt" size="sm" onClick={() => setConfirming(true)}>
          <span aria-hidden>⏏</span> {t("beheer.logoutEverywhere")}
        </Button>
      </div>
      <SsoLink state={data} />
      {logins.data && logins.data.length > 0 && <RecentLogins events={logins.data} />}
      <ConfirmDialog
        open={confirming}
        title={t("beheer.logoutEverywhere")}
        tone="danger"
        confirmLabel={t("beheer.logoutEverywhere")}
        busy={busy}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await logout(client, mode, { everywhere: true });
          } catch (error) {
            toast.err(errorText(error));
            setBusy(false);
            setConfirming(false);
          }
        }}
      >
        {t("beheer.logoutEverywhereConfirm")}
      </ConfirmDialog>
    </Category>
  );
}

const SSO_ERRORS = [
  "al_gekoppeld",
  "verlopen",
  "geweigerd",
  "provider_onbereikbaar",
  "ander_account",
] as const;

/**
 * Authentik koppelen of ontkoppelen (SSO-principe, S4): altijd expliciet, na wachtwoord en
 * MFA-code. Het resultaat komt terug als `?sso=gekoppeld` of `?sso_fout=<code>`.
 */
function SsoLink({ state }: { state: AuthState }) {
  const { t } = useI18n();
  const setState = useSetAuthState();
  const [params, setParams] = useSearchParams();
  const [action, setAction] = useState<"link" | "unlink" | null>(null);
  const [choosePassword, setChoosePassword] = useState(() => params.get("sso") === "bevestigd");
  const [newPassword, setNewPassword] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const result = params.get("sso");
  const failure = params.get("sso_fout");

  useEffect(() => {
    if (!result && !failure) return;
    if (result === "gekoppeld") toast.ok(t("beheer.ssoDone"));
    if (failure) {
      const known = SSO_ERRORS.find((item) => item === failure);
      toast.err(known ? t(`beheer.ssoError_${known}`) : t("beheer.ssoError_other"));
    }
    const next = new URLSearchParams(params);
    next.delete("sso");
    next.delete("sso_fout");
    setParams(next, { replace: true });
  }, [result, failure, params, setParams, t]);

  if (!state.sso_available) {
    // Altijd zichtbaar, zodat je ziet waarom er (nog) niet gekoppeld kan worden.
    if (!state.local_login) return null;
    return (
      <div className="flex flex-wrap items-center gap-2.5 px-3.5 pb-3" data-testid="sso-link">
        <span className="min-w-0 flex-1 text-[12.5px] text-muted">
          <b className="text-heading">{t("beheer.ssoTitle")}:</b> {t("beheer.ssoOff")}
        </span>
        <Button variant="alt" size="sm" disabled data-testid="sso-link-button">
          {t("beheer.ssoLink")}
        </Button>
      </div>
    );
  }
  const close = () => {
    setAction(null);
    setPassword("");
    setCode("");
    setError(null);
    setBusy(false);
  };
  const body = { password, code: code.trim() || null };

  return (
    <div className="flex flex-wrap items-center gap-2.5 px-3.5 pb-3" data-testid="sso-link">
      <span className="min-w-0 flex-1 text-[12.5px] text-muted">
        <b className="text-heading">{t("beheer.ssoTitle")}:</b>{" "}
        {!state.local_login
          ? t("beheer.ssoViaAuthentikNoLocal")
          : state.sso_linked
            ? t("beheer.ssoLinked")
            : t("beheer.ssoNotLinked")}
      </span>
      {!state.local_login && (
        <Button
          variant="alt"
          size="sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const { data } = await send(api.POST("/api/v1/auth/sso/reauth"));
              window.location.assign(data.redirect_to);
            } catch (err) {
              toast.err(errorText(err));
              setBusy(false);
            }
          }}
        >
          {t("beheer.ssoLocalSetup")}
        </Button>
      )}
      <ConfirmDialog
        open={choosePassword}
        title={t("beheer.ssoLocalTitle")}
        tone="primary"
        confirmLabel={t("beheer.ssoLocalSave")}
        busy={busy}
        onCancel={() => {
          setChoosePassword(false);
          setNewPassword("");
          setError(null);
        }}
        onConfirm={async () => {
          setBusy(true);
          setError(null);
          try {
            const { data } = await send(
              api.POST("/api/v1/auth/local/enable", { body: { new_password: newPassword } }),
            );
            setChoosePassword(false);
            setNewPassword("");
            setState(data);
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <p className="mt-0">{t("beheer.ssoLocalText")}</p>
        <Field label={t("beheer.ssoPassword")}>
          <PasswordInput
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />
        </Field>
        <PasswordStrength password={newPassword} />
        {error && (
          <Callout tone="err" role="alert" className="mt-3">
            {error}
          </Callout>
        )}
      </ConfirmDialog>
      {state.local_login && (
        <Button
          variant="alt"
          size="sm"
          onClick={() => setAction(state.sso_linked ? "unlink" : "link")}
          data-testid="sso-link-button"
        >
          {state.sso_linked ? t("beheer.ssoUnlink") : t("beheer.ssoLink")}
        </Button>
      )}
      <ConfirmDialog
        open={action !== null}
        title={action === "unlink" ? t("beheer.ssoUnlink") : t("beheer.ssoLink")}
        tone={action === "unlink" ? "danger" : "primary"}
        confirmLabel={action === "unlink" ? t("beheer.ssoUnlink") : t("beheer.ssoLink")}
        busy={busy}
        onCancel={close}
        onConfirm={async () => {
          setBusy(true);
          setError(null);
          try {
            if (action === "link") {
              const { data } = await send(api.POST("/api/v1/auth/sso/link", { body }));
              window.location.assign(data.redirect_to);
              return;
            }
            const { data } = await send(api.POST("/api/v1/auth/sso/unlink", { body }));
            setState(data);
            toast.ok(t("beheer.ssoUnlinkedDone"));
            close();
          } catch (err) {
            setError(errorText(err));
            setCode("");
            setBusy(false);
          }
        }}
      >
        <p className="mt-0">
          {action === "unlink" ? t("beheer.ssoConfirmUnlink") : t("beheer.ssoConfirmLink")}
        </p>
        <Field label={t("beheer.ssoPassword")}>
          <Input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Field label={t("beheer.ssoCode")}>
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </Field>
        {error && (
          <Callout tone="err" role="alert" className="mt-3">
            {error}
          </Callout>
        )}
      </ConfirmDialog>
    </div>
  );
}

/** Systeem (R4-10): versies, database, Redis en vrije schijfruimte. Alleen voor een Admin. */
function SystemSection() {
  const { t, locale } = useI18n();
  const info = useSystemInfo();
  if (info.isError && isApiError(info.error) && info.error.status === 403) return null;
  const bytes = (value: number | null | undefined) =>
    value == null ? t("beheer.systemUnknown") : formatBytes(value, locale);
  const text = (value: string | number | null | undefined) =>
    value == null ? t("beheer.systemUnknown") : String(value);
  const data = info.data;
  return (
    <Category title={t("beheer.system")} defaultOpen={false} storageKey="cssthema.beheer.system">
      <div className="px-3.5 pb-3">
        {info.isPending ? (
          <Loading />
        ) : !data ? (
          <p className="m-0 text-err">{errorText(info.error)}</p>
        ) : (
          <dl
            className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-[13px]"
            data-testid="system-info"
          >
            <dt className="text-muted">{t("beheer.systemVersion")}</dt>
            <dd className="m-0">
              {data.version}
              {data.commit_short && (
                <>
                  {" · "}
                  <Code title={data.commit ?? undefined}>{data.commit_short}</Code>
                </>
              )}{" "}
              ({data.environment}) · Python {data.python} · {data.auth_mode}
            </dd>
            <dt className="text-muted">PostgreSQL</dt>
            <dd className="m-0">
              {text(data.postgres_version)} ·{" "}
              {t("beheer.systemDatabase", { size: bytes(data.database_bytes) })} ·{" "}
              {t("beheer.systemMigration", { rev: text(data.migration) })}
            </dd>
            <dt className="text-muted">Redis</dt>
            <dd className="m-0">
              {text(data.redis_version)} ·{" "}
              {t("beheer.systemRedisMemory", { size: bytes(data.redis_memory_bytes) })}
            </dd>
            <dt className="text-muted">{t("beheer.systemThemes")}</dt>
            <dd className="m-0">
              {t("beheer.systemThemesLine", {
                themes: text(data.themes),
                versions: text(data.versions),
              })}
            </dd>
            {data.sso_enabled && (
              <>
                <dt className="text-muted">{t("beheer.systemSso")}</dt>
                <dd
                  className={cn("m-0", data.sso_reachable ? "text-ok" : "text-err")}
                  data-testid="system-sso"
                >
                  {data.sso_reachable
                    ? t("beheer.systemSsoOk", { ms: text(data.sso_ms) })
                    : t("beheer.systemSsoDown", { error: text(data.sso_error) })}
                </dd>
              </>
            )}
            {data.backup_expected && (
              <>
                <dt className="text-muted">{t("beheer.systemBackup")}</dt>
                <dd className="m-0" data-testid="system-backup">
                  {data.backup_clusterforge && !data.backup_check_at
                    ? t("beheer.systemBackupLineCf", {
                        backup: data.backup_at ? when(data.backup_at) : t("beheer.systemNever"),
                      })
                    : t("beheer.systemBackupLine", {
                        backup: data.backup_at ? when(data.backup_at) : t("beheer.systemNever"),
                        check: data.backup_check_at
                          ? when(data.backup_check_at)
                          : t("beheer.systemNever"),
                      })}
                </dd>
              </>
            )}
            {data.disks.map((disk) => (
              <Fragment key={disk.name}>
                <dt className="text-muted">{disk.name}</dt>
                <dd className="m-0" data-disk={disk.name}>
                  <Code>{disk.path}</Code>{" "}
                  {disk.exists
                    ? t("beheer.systemDiskFree", {
                        free: bytes(disk.free_bytes),
                        total: bytes(disk.total_bytes),
                      })
                    : t("beheer.systemDiskMissing")}
                </dd>
              </Fragment>
            ))}
          </dl>
        )}
        {data && (
          <Button
            variant="mini"
            className="mt-2.5"
            data-testid="system-copy"
            onClick={() =>
              void copyText(systemInfoText(data, { userAgent: navigator.userAgent })).then((ok) =>
                ok ? toast.ok(t("beheer.systemCopied")) : toast.err(t("beheer.systemCopyFailed")),
              )
            }
          >
            ⧉ {t("beheer.systemCopy")}
          </Button>
        )}
      </div>
    </Category>
  );
}

/** De audit-log als CSV met dezelfde filters als de lijst (R3-10, R10-7). */
function AuditExport(filter: { action: string; actor: string; since: string; until: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="alt"
      size="sm"
      disabled={busy}
      aria-busy={busy || undefined}
      title={t("beheer.exportCsvHint")}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadAuditCsv(filter);
        } catch (error) {
          toast.err(errorText(error));
        } finally {
          setBusy(false);
        }
      }}
    >
      ⬇ {t("beheer.exportCsv")}
    </Button>
  );
}

/** Snelfilters boven het logboek (R15-9): een klik zet het actievoorvoegsel, nog een klik wist het. */
const AUDIT_QUICK = [
  { prefix: "account.", key: "beheer.auditQuickLogins" },
  { prefix: "theme.", key: "beheer.auditQuickThemes" },
  { prefix: "api_key.", key: "beheer.auditQuickKeys" },
] as const;

function AuditSection() {
  const { t, tc } = useI18n();
  // De filter staat in de adresbalk (R7-8): `/settings?audit=theme.` is te delen en blijft na F5.
  const [params, setParams] = useSearchParams();
  const filter = params.get("audit") ?? "";
  // R9-7: klik op een naam toont alleen wat die gebruiker of key deed (`?audit_wie=<id>`).
  const actor = params.get("audit_wie") ?? "";
  // R10-7: periode, ook in de adresbalk; geldt voor de lijst en de CSV.
  const since = params.get("audit_van") ?? "";
  const until = params.get("audit_tot") ?? "";
  const setParam = (key: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const [filterText, setFilter] = useUrlText(filter, (value) => setParam("audit", value));
  const audit = useAudit(50, filter, actor, { since, until });
  const rows = audit.data?.pages.flatMap((page) => page.items) ?? [];
  const columns: TableColumn<AuditEntry>[] = [
    { key: "at", header: t("beheer.at"), cell: (entry) => when(entry.at) },
    {
      key: "who",
      header: t("beheer.who"),
      cell: (entry) => {
        const id = entry.actor_api_key_id ?? entry.actor_user_id;
        const label = (
          <>
            {entry.actor_name ?? ""}
            {entry.actor_api_key_id && <Tag className="ml-1.5">{t("beheer.viaKey")}</Tag>}
          </>
        );
        if (!id || id === actor) return label;
        return (
          <button
            type="button"
            className="cursor-pointer border-0 bg-transparent p-0 text-left text-inherit underline decoration-dotted underline-offset-2 hover:text-heading"
            title={t("beheer.auditOnlyThis")}
            onClick={() => setParam("audit_wie", id)}
          >
            {label}
          </button>
        );
      },
    },
    { key: "action", header: t("beheer.action"), cell: (entry) => <Code>{entry.action}</Code> },
    { key: "object", header: t("beheer.object"), cell: (entry) => entry.entity_type },
    { key: "ip", header: t("beheer.ip"), cell: (entry) => entry.ip },
    {
      key: "changes",
      header: t("beheer.auditDetails"),
      // R16-7: wat er precies veranderde (rol, groepen, reden van een weigering, …).
      cell: (entry) =>
        Object.keys(entry.changes ?? {}).length ? (
          <details data-audit-changes>
            <summary className="cursor-pointer text-muted hover:text-fg">
              {tc("beheer.auditDetailsShow", Object.keys(entry.changes).length)}
            </summary>
            <pre className="m-0 mt-1 max-w-[420px] overflow-x-auto rounded bg-black/40 p-2 text-[11.5px] whitespace-pre-wrap break-all text-code">
              {JSON.stringify(entry.changes, null, 2)}
            </pre>
          </details>
        ) : null,
    },
  ];
  const forbidden = isApiError(audit.error) && audit.error.status === 403;
  return (
    <Category
      title={t("beheer.audit")}
      meta={t("beheer.auditHint")}
      defaultOpen={["audit", "audit_wie", "audit_van", "audit_tot"].some((k) => params.has(k))}
    >
      <div className="px-3.5 pb-3">
        {!forbidden && (
          <div role="search" className="mb-2.5 flex flex-wrap items-end gap-2.5">
            <Input
              type="search"
              value={filterText}
              maxLength={80}
              onChange={(event) => setFilter(event.target.value)}
              placeholder={t("beheer.auditFilterPlaceholder")}
              aria-label={t("beheer.auditFilter")}
              className="max-w-[360px]"
            />
            <span
              role="group"
              aria-label={t("beheer.auditQuick")}
              className="flex flex-wrap gap-1.5 self-center"
            >
              {AUDIT_QUICK.map(({ prefix, key }) => (
                <Button
                  key={prefix}
                  variant="mini"
                  aria-pressed={filter === prefix}
                  className={filter === prefix ? "text-heading" : undefined}
                  title={prefix}
                  onClick={() => setFilter(filter === prefix ? "" : prefix)}
                >
                  {t(key)}
                </Button>
              ))}
            </span>
            <Field label={t("beheer.exportSince")} className="m-0">
              <Input
                type="date"
                value={since}
                onChange={(event) => setParam("audit_van", event.target.value)}
              />
            </Field>
            <Field label={t("beheer.exportUntil")} className="m-0">
              <Input
                type="date"
                value={until}
                onChange={(event) => setParam("audit_tot", event.target.value)}
              />
            </Field>
            <AuditExport action={filter} actor={actor} since={since} until={until} />
            {actor && (
              <Button
                variant="mini"
                className="ml-2"
                data-audit-actor={actor}
                onClick={() => setParam("audit_wie", "")}
                aria-label={t("beheer.auditActorClear")}
              >
                {t("beheer.auditActor", {
                  name:
                    rows.find((e) => e.actor_user_id === actor || e.actor_api_key_id === actor)
                      ?.actor_name ?? t("beheer.auditActorUnknown"),
                })}{" "}
                ✕
              </Button>
            )}
          </div>
        )}
        {audit.isPending ? (
          <Loading />
        ) : forbidden ? (
          <Empty>{t("beheer.auditForbidden")}</Empty>
        ) : audit.isError ? (
          <Callout tone="err">{errorText(audit.error)}</Callout>
        ) : (
          <>
            <Table
              columns={columns}
              rows={rows}
              rowKey={(entry) => entry.id}
              empty={t("beheer.noAudit")}
              caption={t("beheer.audit")}
              scroll
            />
            {audit.hasNextPage && (
              <Button
                variant="alt"
                size="sm"
                className="mt-2"
                disabled={audit.isFetchingNextPage}
                onClick={() => void audit.fetchNextPage()}
              >
                {t("beheer.more")}
              </Button>
            )}
          </>
        )}
      </div>
    </Category>
  );
}
