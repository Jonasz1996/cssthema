import { type CSSProperties, type FormEvent, useState } from "react";
import { useHostOptions } from "@/api/queries/hosts";
import {
  type CtHost,
  type CtTheme,
  type Themaset,
  useCtNpmFragment,
  useDeleteCtHost,
  usePutCtHost,
  useSaveThemasetSettings,
  useThemaset,
} from "@/api/queries/themaset";
import { useShellCommand } from "@/app/shell-command";
import {
  Button,
  Callout,
  Category,
  Checkbox,
  Code,
  Dialog,
  Empty,
  Field,
  Input,
  Loading,
  PageHeader,
  Pre,
  Select,
  Tag,
  toast,
} from "@/components/ui";
import { ContrastReport } from "@/features/palettes/components/ContrastReport";
import { CT_CONTRAST_PAIRS } from "@/features/palettes/lib/contrast";
import { copyText } from "@/features/themes/lib/clipboard";
import { errorText } from "@/features/themes/lib/errors";
import { type MessageKey, useI18n } from "@/lib/i18n";
import { splitNames } from "./lib";

const FILES = [
  "ct-tokens.css",
  "ct-themas.css",
  "ct-thema.js",
  "ct-base.css",
  "themas/index.json",
] as const;

/**
 * Pagina Themaset (plugin themaset, 14/12): de gedeelde ct-themaset voor alle eigen apps. Toont
 * elk thema met zijn contrastcheck, de instellingen (cookie-domein, bronadres) en per host het
 * thema, de adapter en de extra's, met het NPM-blok om te kopiëren.
 */
export function ThemasetPage() {
  const i18n = useI18n();
  const { t } = i18n;
  const query = useThemaset();
  useShellCommand("cssthema themaset");
  return (
    <section data-themaset-page="">
      <PageHeader title={t("themaset.title")} hint={t("themaset.hint")} />
      <p className="m-0 mb-3 max-w-[90ch] text-[12.5px] leading-[1.6] text-muted">
        {t("themaset.intro")}
      </p>
      <p className="m-0 mb-4 flex flex-wrap items-center gap-2 text-[12px] text-dim">
        {t("themaset.files")}:
        {FILES.map((file) => (
          <a key={file} href={`/ct/${file}`} target="_blank" rel="noreferrer">
            <Code>/ct/{file}</Code>
          </a>
        ))}
        <a href="/ct/demo.html" target="_blank" rel="noreferrer" data-testid="themaset-demo">
          {t("themaset.demo")} ↗
        </a>
      </p>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <Callout tone="err" title={t("themaset.loadError")}>
          {errorText(query.error, i18n)}
        </Callout>
      ) : (
        <>
          <HostsSection data={query.data} />
          <SettingsSection data={query.data} />
          <ThemesSection themes={query.data.themes} />
        </>
      )}
    </section>
  );
}

/** Inline-variabelen voor het voorbeeld: de tokens van het thema op een eigen vlak. */
function previewStyle(tokens: Readonly<Record<string, string>>): CSSProperties {
  const style: Record<string, string> = {};
  for (const [name, value] of Object.entries(tokens)) style[`--p-${name}`] = value;
  return style as CSSProperties;
}

function ThemePreview({ tokens }: { tokens: Readonly<Record<string, string>> }) {
  const { t } = useI18n();
  return (
    <div
      style={previewStyle(tokens)}
      className="rounded-md border border-line p-2.5 [background:var(--p-bg-image,none),var(--p-bg)]"
      data-ct-preview=""
    >
      <div className="rounded-md border border-[color-mix(in_oklab,var(--p-fg)_14%,transparent)] bg-[var(--p-surface)] p-2 text-[12px] text-[var(--p-fg)]">
        <div>{t("themaset.previewText")}</div>
        <div className="text-[var(--p-muted)]">{t("themaset.previewMuted")}</div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="rounded px-2 py-0.5 font-bold [background:var(--p-accent)] [color:var(--p-accent-fg)]">
            {t("themaset.previewButton")}
          </span>
          {(["success", "warning", "danger", "info"] as const).map((name) => (
            <span
              key={name}
              aria-hidden
              className="inline-block size-2.5 rounded-full"
              style={{ background: `var(--p-${name}, var(--p-accent))` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

const BUILTIN_TEXT: Record<string, [MessageKey, MessageKey]> = {
  auto: ["themaset.theme_auto", "themaset.themeDesc_auto"],
  donker: ["themaset.theme_donker", "themaset.themeDesc_donker"],
  licht: ["themaset.theme_licht", "themaset.themeDesc_licht"],
  "hoog-contrast": ["themaset.theme_hoogContrast", "themaset.themeDesc_hoogContrast"],
  wolk: ["themaset.theme_wolk", "themaset.themeDesc_wolk"],
  terminal: ["themaset.theme_terminal", "themaset.themeDesc_terminal"],
};

/** Naam en uitleg in de taal van de gebruiker (paletten houden hun eigen naam). */
function useThemeText() {
  const { t } = useI18n();
  return (theme: CtTheme): [string, string] => {
    const keys = theme.source === "ingebouwd" ? BUILTIN_TEXT[theme.slug] : undefined;
    if (keys) return [t(keys[0]), t(keys[1])];
    return [theme.label, t("themaset.paletteDesc")];
  };
}

function ThemesSection({ themes }: { themes: CtTheme[] }) {
  const { t } = useI18n();
  const text = useThemeText();
  return (
    <Category
      title={t("themaset.themes")}
      count={themes.length}
      storageKey="cssthema.themaset.themes"
      className="mb-4"
    >
      <p className="m-0 mb-3 px-1 text-[12.5px] text-muted">{t("themaset.themesHint")}</p>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3 p-0">
        {themes.map((theme) => (
          <li
            key={theme.slug}
            data-ct-theme={theme.slug}
            className="flex flex-col gap-2 rounded-[10px] border border-line p-3"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <strong className="text-heading">{text(theme)[0]}</strong>
              <Code>{theme.slug}</Code>
              <Tag>{theme.source === "palet" ? t("themaset.palette") : t("themaset.builtin")}</Tag>
              <Tag>{theme.scheme === "light" ? t("themaset.light") : t("themaset.dark")}</Tag>
            </div>
            <p className="m-0 text-[12px] text-dim">{text(theme)[1]}</p>
            <ThemePreview tokens={theme.tokens} />
            <ContrastReport tokens={theme.tokens} pairs={CT_CONTRAST_PAIRS} />
            {theme.tokens_light && (
              <>
                <ThemePreview tokens={theme.tokens_light} />
                <ContrastReport
                  tokens={theme.tokens_light}
                  pairs={CT_CONTRAST_PAIRS}
                  title={t("themaset.contrastLight")}
                />
              </>
            )}
          </li>
        ))}
      </ul>
    </Category>
  );
}

function SettingsSection({ data }: { data: Themaset }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [domein, setDomein] = useState(data.domein);
  const [bron, setBron] = useState(data.bron);
  const save = useSaveThemasetSettings();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      { domein: domein.trim(), bron: bron.trim() },
      { onSuccess: () => toast.ok(t("themaset.saved")) },
    );
  };
  return (
    <Category
      title={t("themaset.settings")}
      storageKey="cssthema.themaset.settings"
      defaultOpen={false}
      className="mb-4"
    >
      <form onSubmit={submit} className="flex max-w-[640px] flex-col gap-3 px-1">
        <p className="m-0 text-[12px] text-dim">{t("themaset.settingsHint")}</p>
        <Field label={t("themaset.domain")} hint={t("themaset.domainHint")}>
          <Input
            value={domein}
            maxLength={253}
            placeholder=".example.org"
            onChange={(event) => setDomein(event.target.value)}
          />
        </Field>
        <Field
          label={t("themaset.source")}
          hint={t("themaset.sourceHint", { url: data.bron_standaard })}
        >
          <Input
            value={bron}
            maxLength={300}
            placeholder={data.bron_standaard}
            onChange={(event) => setBron(event.target.value)}
          />
        </Field>
        {save.isError && <Callout tone="err">{errorText(save.error, i18n)}</Callout>}
        <div>
          <Button type="submit" disabled={save.isPending} aria-busy={save.isPending || undefined}>
            {t("themaset.save")}
          </Button>
        </div>
      </form>
    </Category>
  );
}

function HostsSection({ data }: { data: Themaset }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [editing, setEditing] = useState<CtHost | "new" | null>(null);
  const [npmHost, setNpmHost] = useState<string | null>(null);
  const remove = useDeleteCtHost();
  const text = useThemeText();
  const labels = Object.fromEntries(data.themes.map((theme) => [theme.slug, text(theme)[0]]));
  return (
    <Category
      title={t("themaset.hosts")}
      count={data.hosts.length}
      storageKey="cssthema.themaset.hosts"
      className="mb-4"
      meta={
        <Button size="sm" variant="alt" onClick={() => setEditing("new")}>
          + {t("themaset.addHost")}
        </Button>
      }
    >
      <p className="m-0 mb-3 px-1 text-[12.5px] text-muted">{t("themaset.hostsHint")}</p>
      {data.hosts.length === 0 ? (
        <Empty>{t("themaset.hostsEmpty")}</Empty>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {data.hosts.map((host) => (
            <li
              key={host.hostname}
              data-ct-host={host.hostname}
              className="flex flex-wrap items-center gap-2 rounded-[10px] border border-line px-3 py-2"
            >
              <strong className="text-heading">{host.hostname}</strong>
              <Tag>
                {host.standaard
                  ? (labels[host.standaard] ?? host.standaard)
                  : t("themaset.standaardApp")}
              </Tag>
              {host.vast && <Tag tone="mid">{t("themaset.fixed")}</Tag>}
              {host.adapter && <Code>adapters/{host.adapter}.css</Code>}
              {[
                ...(host.extra_css ?? []).map((n) => `${n}.css`),
                ...(host.extra_js ?? []).map((n) => `${n}.js`),
              ].map((name) => (
                <Code key={name}>{name}</Code>
              ))}
              {host.alg && <Tag>alg-*</Tag>}
              <span className="ml-auto flex flex-wrap gap-1.5">
                <Button size="sm" variant="alt" onClick={() => setNpmHost(host.hostname)}>
                  {t("themaset.npm")}
                </Button>
                <Button size="sm" variant="alt" onClick={() => setEditing(host)}>
                  ✎<span className="sr-only">{t("themaset.editHost")}</span>
                </Button>
                <Button
                  size="sm"
                  variant="alt"
                  disabled={remove.isPending}
                  onClick={() =>
                    remove.mutate(host.hostname, {
                      onSuccess: () => toast.ok(t("themaset.deleted", { host: host.hostname })),
                      onError: (error) => toast.err(errorText(error, i18n)),
                    })
                  }
                >
                  ✕<span className="sr-only">{t("themaset.delete")}</span>
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <HostDialog
          data={data}
          host={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(hostname) => {
            setEditing(null);
            setNpmHost(hostname);
          }}
        />
      )}
      <NpmDialog hostname={npmHost} onClose={() => setNpmHost(null)} />
    </Category>
  );
}

function HostDialog({
  data,
  host,
  onClose,
  onSaved,
}: {
  data: Themaset;
  host: CtHost | null;
  onClose: () => void;
  onSaved: (hostname: string) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const options = useHostOptions();
  const [hostname, setHostname] = useState(host?.hostname ?? "");
  const [standaard, setStandaard] = useState(host?.standaard ?? "");
  const [vast, setVast] = useState(host?.vast ?? false);
  const [adapter, setAdapter] = useState(host?.adapter ?? "");
  const [css, setCss] = useState((host?.extra_css ?? []).join(", "));
  const [js, setJs] = useState((host?.extra_js ?? []).join(", "));
  const [alg, setAlg] = useState(host?.alg ?? false);
  const put = usePutCtHost();
  const text = useThemeText();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = hostname.trim().toLowerCase();
    if (!name) return;
    put.mutate(
      {
        hostname: name,
        body: {
          standaard,
          vast: vast && Boolean(standaard),
          adapter,
          extra_css: splitNames(css),
          extra_js: splitNames(js),
          alg,
        },
      },
      {
        onSuccess: () => {
          toast.ok(t("themaset.hostSaved", { host: name }));
          onSaved(name);
        },
      },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={host ? host.hostname : t("themaset.addHost")}
      command="cssthema themaset host"
      size="md"
    >
      <form onSubmit={submit} className="flex flex-col gap-3" data-ct-host-form="">
        <Field label={t("themaset.hostname")} hint={t("themaset.hostnameHint")}>
          <Input
            value={hostname}
            disabled={Boolean(host)}
            required
            maxLength={253}
            placeholder="media.example.org"
            onChange={(event) => setHostname(event.target.value)}
          />
        </Field>
        <Field label={t("themaset.standaard")}>
          <Select value={standaard} onChange={(event) => setStandaard(event.target.value)}>
            <option value="">{t("themaset.standaardApp")}</option>
            {data.themes.map((theme) => (
              <option key={theme.slug} value={theme.slug}>
                {text(theme)[0]} ({theme.slug})
              </option>
            ))}
          </Select>
        </Field>
        <Checkbox
          label={t("themaset.vast")}
          checked={vast}
          disabled={!standaard}
          title={t("themaset.vastHint")}
          onChange={(event) => setVast(event.target.checked)}
        />
        <Field label={t("themaset.adapter")} hint={t("themaset.adapterHint")}>
          <Select value={adapter} onChange={(event) => setAdapter(event.target.value)}>
            <option value="">{t("themaset.adapterNone")}</option>
            {data.adapters.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("themaset.extraCss")} hint={t("themaset.extraHint")}>
          <Input value={css} list="ct-extra-css" onChange={(event) => setCss(event.target.value)} />
        </Field>
        <datalist id="ct-extra-css">
          {(options.data?.styles ?? []).map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Field label={t("themaset.extraJs")} hint={t("themaset.extraHint")}>
          <Input value={js} list="ct-extra-js" onChange={(event) => setJs(event.target.value)} />
        </Field>
        <datalist id="ct-extra-js">
          {(options.data?.scripts ?? []).map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <Checkbox
          label={t("themaset.alg")}
          checked={alg}
          title={t("themaset.algHint")}
          onChange={(event) => setAlg(event.target.checked)}
        />
        {put.isError && <Callout tone="err">{errorText(put.error, i18n)}</Callout>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={put.isPending || !hostname.trim()}>
            {t("themaset.save")}
          </Button>
          <Button variant="alt" onClick={onClose}>
            {t("themaset.cancel")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function NpmDialog({ hostname, onClose }: { hostname: string | null; onClose: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const query = useCtNpmFragment(hostname);
  const fragment = query.data?.fragment ?? "";
  return (
    <Dialog
      open={hostname !== null}
      onClose={onClose}
      title={t("themaset.npmTitle", { host: hostname ?? "" })}
      command="cssthema themaset npm"
      size="lg"
      description={t("themaset.npmHint")}
    >
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <Callout tone="err">{errorText(query.error, i18n)}</Callout>
      ) : (
        <>
          <Pre data-ct-npm="" className="break-normal [overflow-wrap:anywhere]">
            {fragment}
          </Pre>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button
              onClick={() =>
                void copyText(fragment).then((ok) =>
                  ok ? toast.ok(t("themaset.copied")) : toast.err(t("themaset.copyFailed")),
                )
              }
            >
              ⧉ {t("themaset.copy")}
            </Button>
            <Button variant="alt" onClick={onClose}>
              {t("themaset.close")}
            </Button>
          </div>
        </>
      )}
    </Dialog>
  );
}
