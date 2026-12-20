import { type FormEvent, useEffect, useRef, useState } from "react";
import { isApiError } from "@/api/client";
import {
  type OverInfo,
  type Release,
  type ReleaseCheck,
  useOver,
  useRefreshReleases,
  useReleases,
  useSaveOverSettings,
  useStartUpdate,
  useUpdateStatus,
  CRASHLOG_EXPORT_URL,
  useClearCrashLog,
  useCrashLog,
  useSetCrashLog,
} from "@/api/queries/over";
import { useDisabledPlugins } from "@/api/queries/plugins";
import {
  Button,
  Callout,
  Category,
  Checkbox,
  Code,
  Field,
  Input,
  Loading,
  PasswordInput,
  Pre,
  Select,
  Tag,
  toast,
} from "@/components/ui";
import { formatDate, formatDateTime } from "@/features/themes/lib/format";
import { type MessageKey, useI18n } from "@/lib/i18n";

type T = ReturnType<typeof useI18n>["t"];

const ERROR_CODES = [
  "self_update_unavailable",
  "update_busy",
  "update_dir_unwritable",
  "invalid_tag",
  "invalid_url",
  "invalid_repo",
  "crashlog_unwritable",
] as const;

/** Een fout van de api: vertaald op de code als we die kennen, anders de tekst van de server. */
function errorText(error: unknown, t: T): string {
  if (isApiError(error)) {
    const code = (ERROR_CODES as readonly string[]).includes(error.code) ? error.code : null;
    if (code) return t(`over.err_${code}` as MessageKey, { detail: error.detail ?? "" });
    return error.detail ?? error.title;
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Beheer > Over & updates (plugin `updates`, alleen Admin): versie, releases met hun notes,
 * links naar de documentatie en "Buy me a coffee", de zelfupdate zonder ClusterForge (met live
 * log) en het crashlog om een bug te melden. Onder ClusterForge geen knop, wel de exacte stappen
 * in ClusterForge.
 */
export function OverSection() {
  const { t } = useI18n();
  const disabled = useDisabledPlugins();
  const on = (disabled.isSuccess || disabled.isError) && !(disabled.data ?? []).includes("updates");
  const query = useOver(on);
  const releases = useReleases(on && query.isSuccess);
  if (!on) return null;
  if (query.isError && isApiError(query.error) && [403, 404].includes(query.error.status))
    return null;
  const latest = releases.data?.latest;
  return (
    <Category
      title={t("over.title")}
      meta={
        releases.data?.update_available && latest ? (
          <Tag tone="warn" data-testid="over-available">
            {t("over.available", { tag: latest.tag })}
          </Tag>
        ) : query.data ? (
          <span className="font-mono text-[12.5px] text-muted">v{query.data.build.version}</span>
        ) : null
      }
      defaultOpen={false}
      storageKey="cssthema.beheer.over"
    >
      <div className="grid gap-4 px-3.5 pb-3" data-testid="over">
        {query.isPending ? (
          <Loading />
        ) : !query.data ? (
          <p className="m-0 text-err">{errorText(query.error, t)}</p>
        ) : (
          <>
            <VersionBlock data={query.data} />
            <Links data={query.data} />
            <ReleasesBlock data={query.data} check={releases.data} loading={releases.isPending} />
            <UpdateBlock data={query.data} check={releases.data} />
            <CrashLogBlock data={query.data} />
            <SettingsForm data={query.data} />
          </>
        )}
      </div>
    </Category>
  );
}

function VersionBlock({ data }: { data: OverInfo }) {
  const { t, locale } = useI18n();
  const { build, install } = data;
  const built = build.built_at
    ? build.built_at_source === "commit"
      ? t("over.builtAtCommit", { date: formatDateTime(build.built_at, locale) })
      : formatDateTime(build.built_at, locale)
    : t("over.unknown");
  return (
    <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-[13px]">
      <dt className="text-muted">{t("over.version")}</dt>
      <dd className="m-0 font-mono" data-testid="over-version">
        {build.version}
      </dd>
      <dt className="text-muted">{t("over.commit")}</dt>
      <dd className="m-0 font-mono" title={build.commit ?? undefined} data-testid="over-commit">
        {build.commit_short ?? t("over.unknown")}
      </dd>
      <dt className="text-muted">{t("over.builtAt")}</dt>
      <dd className="m-0">{built}</dd>
      <dt className="text-muted">{t("over.managedBy")}</dt>
      <dd className="m-0" data-testid="over-mode">
        {t(`over.mode_${install.mode}` as MessageKey)}{" "}
        <span className="text-[12px] text-muted">
          (
          {install.source === "omgeving"
            ? t("over.modeFromEnv")
            : install.marker
              ? t("over.modeMarker", { marker: install.marker })
              : "–"}
          )
        </span>
      </dd>
    </dl>
  );
}

function Links({ data }: { data: OverInfo }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-2 text-[13px]">
      <div className="flex flex-wrap gap-4">
        <a href={data.docs_url} target="_blank" rel="noreferrer" data-testid="over-docs">
          {t("over.docs")}
        </a>
        <a
          href={`https://github.com/${data.repo}/releases`}
          target="_blank"
          rel="noreferrer"
          data-testid="over-releases-link"
        >
          {t("over.releasesOn")}
        </a>
      </div>
      {(data.sponsor_url || data.coffee_url) && (
        <div className="grid gap-1.5" data-testid="over-support">
          <div className="flex flex-wrap gap-2">
            {data.sponsor_url && (
              <a
                href={data.sponsor_url}
                target="_blank"
                rel="noreferrer"
                className="rounded-md border border-line-strong px-2.5 py-1 text-[12.5px] no-underline hover:border-accent"
                data-testid="over-sponsor"
              >
                💖 {t("over.sponsorLink")}
              </a>
            )}
            {data.coffee_url && (
              <a
                href={data.coffee_url}
                target="_blank"
                rel="noreferrer"
                className="rounded-md border border-line-strong px-2.5 py-1 text-[12.5px] no-underline hover:border-accent"
                data-testid="over-coffee-link"
              >
                ☕ {t("over.coffeeLink")}
              </a>
            )}
          </div>
          {data.coffee_url && (
            <p className="m-0 text-[12.5px] text-muted" data-testid="over-coffee">
              {t("over.coffeeText")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ReleasesBlock({
  data,
  check,
  loading,
}: {
  data: OverInfo;
  check: ReleaseCheck | undefined;
  loading: boolean;
}) {
  const { t, locale } = useI18n();
  const refresh = useRefreshReleases();
  return (
    <section className="grid gap-2" aria-label={t("over.releases")}>
      <div className="flex flex-wrap items-center gap-3">
        <b className="text-heading">{t("over.releases")}</b>
        <Button
          type="button"
          size="sm"
          variant="alt"
          disabled={refresh.isPending}
          onClick={() => refresh.mutate()}
          data-testid="over-check"
        >
          {refresh.isPending ? t("over.checking") : t("over.check")}
        </Button>
        {check?.checked_at && (
          <span className="text-[12px] text-muted">
            {t("over.checkedAt", { when: formatDateTime(check.checked_at, locale) })}
          </span>
        )}
      </div>
      {loading && !check ? (
        <Loading />
      ) : !check ? null : check.error ? (
        <Callout tone="err" data-testid="over-error">
          {t(`over.error_${check.error}` as MessageKey, { repo: data.repo })}
        </Callout>
      ) : check.releases.length === 0 ? (
        <p className="m-0 text-[12.5px] text-muted">{t("over.noReleases")}</p>
      ) : (
        <>
          <p className="m-0 text-[13px]" data-testid="over-summary">
            {check.update_available && check.latest
              ? t("over.available", { tag: check.latest.tag })
              : t("over.upToDate")}
          </p>
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {check.releases.map((release, index) => (
              <ReleaseItem
                key={release.tag}
                release={release}
                current={release.version === check.current_version}
                open={index === 0 && release.newer}
                locale={locale}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ReleaseItem({
  release,
  current,
  open,
  locale,
}: {
  release: Release;
  current: boolean;
  open: boolean;
  locale: ReturnType<typeof useI18n>["locale"];
}) {
  const { t } = useI18n();
  return (
    <li>
      <details open={open} className="rounded-lg border border-line px-3 py-2">
        <summary className="flex flex-wrap items-baseline gap-2 text-[13px]">
          <a href={release.url} target="_blank" rel="noreferrer" className="font-mono">
            {release.tag}
          </a>
          {release.name !== release.tag && <span>{release.name}</span>}
          {release.published_at && (
            <span className="text-[12px] text-muted">
              {formatDate(release.published_at, locale)}
            </span>
          )}
          {release.newer && <Tag tone="warn">{t("over.newer")}</Tag>}
          {current && <Tag tone="ok">{t("over.current")}</Tag>}
          {release.prerelease && <Tag>{t("over.prerelease")}</Tag>}
        </summary>
        {/* Als tekst, nooit als HTML: release-notes komen van buiten. */}
        <Pre className="mt-2 max-h-72 overflow-auto" aria-label={t("over.notes")}>
          {release.notes.trim() || t("over.noNotes")}
        </Pre>
      </details>
    </li>
  );
}

function UpdateBlock({ data, check }: { data: OverInfo; check: ReleaseCheck | undefined }) {
  const { t } = useI18n();
  const { install } = data;
  if (install.mode === "clusterforge") return <ClusterForgeSteps data={data} check={check} />;
  if (install.mode === "docker")
    return (
      <section className="grid gap-2 text-[13px]" data-testid="over-docker">
        <b className="text-heading">{t("over.selfUpdate")}</b>
        <p className="m-0">{t("over.dockerHint")}</p>
        <Pre>{install.update_command}</Pre>
        <p className="m-0 text-[12.5px] text-muted" data-testid="over-cf-note">
          {t("over.cfNote")}
        </p>
      </section>
    );
  if (install.mode !== "debian")
    return <p className="m-0 text-[13px] text-muted">{t("over.manualHint")}</p>;
  return (
    <>
      <SelfUpdate data={data} check={check} />
      <p className="m-0 -mt-2 text-[12.5px] text-muted" data-testid="over-cf-note">
        {t("over.cfNote")}
      </p>
    </>
  );
}

function ClusterForgeSteps({ data, check }: { data: OverInfo; check: ReleaseCheck | undefined }) {
  const { t } = useI18n();
  const latest = check?.latest;
  return (
    <Callout tone="mid" title={t("over.cfWarnTitle")} data-testid="over-clusterforge">
      <p className="m-0 mb-2">{t("over.cfWarn")}</p>
      <ol className="m-0 grid gap-1.5 pl-5">
        <li>{t("over.cfStep1")}</li>
        <li>{t("over.cfStep2")}</li>
        <li>
          {t("over.cfStep3")}
          {latest ? (
            <dl className="m-0 mt-1 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5">
              <dt className="text-muted">{t("over.cfTag")}</dt>
              <dd className="m-0 font-mono" data-testid="over-cf-tag">
                {latest.tag}
              </dd>
              <dt className="text-muted">{t("over.cfCommit")}</dt>
              <dd className="m-0">
                <Code data-testid="over-cf-commit">{check?.latest_commit ?? latest.tag}</Code>
              </dd>
              {latest.branch && (
                <>
                  <dt className="text-muted">{t("over.cfBranch")}</dt>
                  <dd className="m-0 font-mono" data-testid="over-cf-branch">
                    {latest.branch}
                  </dd>
                </>
              )}
            </dl>
          ) : (
            <p className="m-0 mt-1 text-muted">{t("over.cfNoRelease")}</p>
          )}
        </li>
        <li>{t("over.cfStep4")}</li>
        <li>{t("over.cfStep5")}</li>
      </ol>
      {data.build.commit && (
        <p className="m-0 mt-2 text-[12.5px] text-muted">
          {t("over.cfRollback", { commit: data.build.commit })}
        </p>
      )}
    </Callout>
  );
}

function SelfUpdate({ data, check }: { data: OverInfo; check: ReleaseCheck | undefined }) {
  const { t } = useI18n();
  const status = useUpdateStatus();
  const start = useStartUpdate();
  const installable = (check?.releases ?? []).filter((r) => r.installable);
  const [tag, setTag] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [dryRun, setDryRun] = useState(false);
  const chosen = tag || (check?.latest?.installable ? check.latest.tag : "");
  const running = ["aangevraagd", "bezig"].includes(status.data?.state ?? "");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    start.mutate(
      { tag: chosen, password, code: code.trim() || null, dry_run: dryRun },
      {
        onSuccess: () => {
          setPassword("");
          setCode("");
          toast.ok(t("over.started"));
        },
        onError: (error) => toast.err(errorText(error, t)),
      },
    );
  };

  return (
    <section className="grid gap-2 text-[13px]" data-testid="over-self-update">
      <b className="text-heading">{t("over.selfUpdate")}</b>
      <p className="m-0 text-[12.5px] text-muted">{t("over.selfUpdateHint")}</p>
      {!data.install.self_update ? (
        <>
          <p className="m-0">
            {t("over.selfUpdateMissing", { missing: (data.install.missing ?? []).join(", ") })}
          </p>
          <Pre>{data.install.update_command}</Pre>
        </>
      ) : (
        <form onSubmit={submit} className="grid gap-3" aria-label={t("over.selfUpdate")}>
          <fieldset disabled={start.isPending || running} className="m-0 grid gap-3 border-0 p-0">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={t("over.target")}>
                <Select
                  value={chosen}
                  onChange={(e) => setTag(e.target.value)}
                  data-testid="over-target"
                >
                  {installable.map((r) => (
                    <option key={r.tag} value={r.tag}>
                      {r.tag}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("over.password")}>
                <PasswordInput
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  data-testid="over-password"
                />
              </Field>
              <Field label={t("over.code")}>
                <Input
                  value={code}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  onChange={(e) => setCode(e.target.value)}
                  data-testid="over-code"
                />
              </Field>
            </div>
            <Checkbox
              label={t("over.dryRun")}
              checked={dryRun}
              onChange={(e) => setDryRun(e.target.checked)}
            />
            <div>
              <Button type="submit" disabled={!chosen || !password} data-testid="over-start">
                {dryRun ? t("over.startDry", { tag: chosen }) : t("over.start", { tag: chosen })}
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      {status.data && status.data.state !== "geen" && (
        <div className="grid gap-1" data-testid="over-status">
          <p className="m-0">
            <b>{t("over.status")}:</b> {status.data.tag}{" "}
            <Tag
              tone={
                status.data.state === "gelukt"
                  ? "ok"
                  : running
                    ? undefined
                    : status.data.state === "teruggedraaid"
                      ? "warn"
                      : "err"
              }
            >
              {t(`over.state_${status.data.state}` as MessageKey)}
            </Tag>
          </p>
          {status.data.step && <p className="m-0">{t("over.step", { step: status.data.step })}</p>}
          {status.data.message && <p className="m-0">{status.data.message}</p>}
          {status.data.backup && (
            <p className="m-0 text-muted">{t("over.backup", { path: status.data.backup })}</p>
          )}
          {(status.data.log ?? []).length > 0 &&
            (running ? (
              <LiveLog lines={status.data.log ?? []} />
            ) : (
              <details>
                <summary>{t("over.log")}</summary>
                <Pre className="max-h-72 overflow-auto">{(status.data.log ?? []).join("\n")}</Pre>
              </details>
            ))}
        </div>
      )}
    </section>
  );
}

function SettingsForm({ data }: { data: OverInfo }) {
  const { t } = useI18n();
  const save = useSaveOverSettings();
  const own = (value: string, source: string) => (source === "dashboard" ? value : "");
  const [repo, setRepo] = useState(own(data.repo, data.repo_source));
  const [apiUrl, setApiUrl] = useState(own(data.api_url, data.api_url_source));
  const [docsUrl, setDocsUrl] = useState(own(data.docs_url, data.docs_url_source));
  const [coffeeUrl, setCoffeeUrl] = useState(own(data.coffee_url, data.coffee_url_source));
  const [sponsorUrl, setSponsorUrl] = useState(own(data.sponsor_url, data.sponsor_url_source));
  const [prerelease, setPrerelease] = useState(data.prerelease);
  const env = (source: string) => (source === "omgeving" ? ` ${t("over.fromEnv")}` : "");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      {
        repo: repo.trim(),
        api_url: apiUrl.trim(),
        docs_url: docsUrl.trim(),
        coffee_url: coffeeUrl.trim(),
        sponsor_url: sponsorUrl.trim(),
        prerelease,
      },
      {
        onSuccess: () => toast.ok(t("over.saved")),
        onError: (error) => toast.err(errorText(error, t)),
      },
    );
  };

  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    current: string,
    source: string,
    testId: string,
    hint?: string,
  ) => (
    <Field label={label + env(source)} hint={hint}>
      <Input
        value={source === "omgeving" ? current : value}
        placeholder={current}
        disabled={source === "omgeving"}
        onChange={(e) => set(e.target.value)}
        autoComplete="off"
        data-testid={testId}
      />
    </Field>
  );

  return (
    <details>
      <summary className="text-[13px]">{t("over.settings")}</summary>
      <form onSubmit={submit} className="mt-2 grid gap-3" aria-label={t("over.settings")}>
        <p className="m-0 text-[12.5px] text-muted">{t("over.settingsHint")}</p>
        <fieldset disabled={save.isPending} className="m-0 grid gap-3 border-0 p-0">
          <div className="grid gap-3 sm:grid-cols-2">
            {field(t("over.repo"), repo, setRepo, data.repo, data.repo_source, "over-repo")}
            {field(
              t("over.apiUrl"),
              apiUrl,
              setApiUrl,
              data.api_url,
              data.api_url_source,
              "over-api-url",
            )}
            {field(
              t("over.docsUrl"),
              docsUrl,
              setDocsUrl,
              data.docs_url,
              data.docs_url_source,
              "over-docs-url",
            )}
            {field(
              t("over.coffeeUrl"),
              coffeeUrl,
              setCoffeeUrl,
              data.coffee_url,
              data.coffee_url_source,
              "over-coffee-url",
              t("over.coffeeUrlHint"),
            )}
            {field(
              t("over.sponsorUrl"),
              sponsorUrl,
              setSponsorUrl,
              data.sponsor_url,
              data.sponsor_url_source,
              "over-sponsor-url",
              t("over.coffeeUrlHint"),
            )}
          </div>
          <Checkbox
            label={t("over.showPrerelease")}
            checked={prerelease}
            onChange={(e) => setPrerelease(e.target.checked)}
          />
          <div>
            <Button type="submit" data-testid="over-save">
              {t("over.save")}
            </Button>
          </div>
        </fieldset>
      </form>
    </details>
  );
}

/** Het log van een lopende update: open, en altijd onderaan (elke 3 s nieuwe regels). */
function LiveLog({ lines }: { lines: readonly string[] }) {
  const { t } = useI18n();
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lines]);
  return (
    <div className="grid gap-1" data-testid="over-live-log">
      <b className="text-[12.5px]">
        {t("over.log")} <Tag tone="ok">{t("over.live")}</Tag>
      </b>
      <Pre ref={ref} className="max-h-72 overflow-auto" aria-live="polite">
        {lines.join("\n")}
      </Pre>
    </div>
  );
}

/** Link naar een nieuwe bugmelding op GitHub, met de versie al ingevuld. */
function bugReportUrl(repo: string, version: string): string {
  const query = new URLSearchParams({ template: "bug_report.yml", version });
  return `https://github.com/${repo}/issues/new?${query.toString()}`;
}

/**
 * Crashlog: de fouten die api en worker logden (geheimen gemaskeerd), aan/uit, exporteren als
 * bestand voor een bugmelding, en de link naar een nieuwe melding op GitHub.
 */
function CrashLogBlock({ data }: { data: OverInfo }) {
  const { t, tc, locale } = useI18n();
  const log = useCrashLog();
  const toggle = useSetCrashLog();
  const clear = useClearCrashLog();
  const fail = (error: unknown) => toast.err(errorText(error, t));
  const entries = log.data?.entries ?? [];
  return (
    <section className="grid gap-2 text-[13px]" data-testid="over-crashlog">
      <b className="text-heading">{t("over.crashTitle")}</b>
      <p className="m-0 text-muted">{t("over.crashIntro")}</p>
      {log.isPending ? (
        <Loading />
      ) : !log.data ? (
        <p className="m-0 text-err">{errorText(log.error, t)}</p>
      ) : (
        <>
          <Checkbox
            label={t("over.crashOn")}
            checked={log.data.enabled}
            disabled={toggle.isPending}
            onChange={(e) => toggle.mutate(e.target.checked, { onError: fail })}
            data-testid="over-crash-toggle"
          />
          <p className="m-0" data-testid="over-crash-count">
            {log.data.total === 0 ? t("over.crashNone") : tc("over.crashCount", log.data.total)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={CRASHLOG_EXPORT_URL}
              download
              className="rounded-md border border-line px-3 py-1.5 no-underline"
              data-testid="over-crash-export"
            >
              ⬇ {t("over.crashExport")}
            </a>
            <a
              href={bugReportUrl(data.repo, data.build.version)}
              target="_blank"
              rel="noreferrer"
              className="rounded-md border border-line px-3 py-1.5 no-underline"
              data-testid="over-crash-issue"
            >
              🐞 {t("over.crashIssue")}
            </a>
            <Button
              variant="mini"
              disabled={clear.isPending || log.data.total === 0}
              onClick={() => clear.mutate(undefined, { onError: fail })}
              data-testid="over-crash-clear"
            >
              {t("over.crashClear")}
            </Button>
            <Button variant="mini" onClick={() => void log.refetch()} disabled={log.isFetching}>
              ⟳ {t("over.crashRefresh")}
            </Button>
          </div>
          <p className="m-0 text-[12.5px] text-muted">{t("over.crashIssueHint")}</p>
          {entries.length > 0 && (
            <ul className="m-0 grid list-none gap-1.5 p-0" data-testid="over-crash-entries">
              {entries.slice(0, 20).map((entry, index) => (
                <li key={`${entry.timestamp}-${index}`}>
                  <details>
                    <summary className="cursor-pointer">
                      <span className="text-muted">
                        {entry.timestamp ? formatDateTime(entry.timestamp, locale) : "–"}
                      </span>{" "}
                      <Code>{entry.event}</Code>{" "}
                      <span className="text-[12px] text-muted">
                        {[entry.rol, entry.host, entry.logger].filter(Boolean).join(" · ")}
                      </span>
                    </summary>
                    <Pre className="mt-1 max-h-60 overflow-auto">
                      {[
                        entry.exception ?? "",
                        Object.keys(entry.extra ?? {}).length
                          ? JSON.stringify(entry.extra, null, 1)
                          : "",
                      ]
                        .filter(Boolean)
                        .join("\n\n") || entry.event}
                    </Pre>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
