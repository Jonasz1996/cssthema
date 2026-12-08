import { type FormEvent, useState } from "react";
import { isApiError } from "@/api/client";
import {
  type NtfySettings,
  sendNtfyTest,
  useNtfySettings,
  useSaveNtfySettings,
} from "@/api/queries/ntfy";
import { useDisabledPlugins } from "@/api/queries/plugins";
import {
  Button,
  Callout,
  Category,
  Checkbox,
  Field,
  Input,
  Loading,
  PasswordInput,
  Select,
  Tag,
  toast,
} from "@/components/ui";
import { useI18n } from "@/lib/i18n";

const PRIORITIES = ["min", "low", "default", "high", "urgent"] as const;
// Vaste tabel van het centrale meldingsplan (8/12): 1 = gelukt … 5 = dienst plat.
const PRIORITY_NUMBER: Record<string, number> = { min: 1, low: 2, default: 3, high: 4, urgent: 5 };
type Priority = (typeof PRIORITIES)[number];

function errorText(error: unknown): string {
  if (isApiError(error)) return error.detail ?? error.title;
  return error instanceof Error ? error.message : String(error);
}

/**
 * Beheer > Meldingen (ntfy), plugin ntfy (alleen Admin). Het token gaat er alleen in; de api
 * bewaart het versleuteld en geeft het nooit terug. Velden uit de omgeving (ClusterForge) winnen.
 */
export function NtfySection() {
  const { t } = useI18n();
  const disabled = useDisabledPlugins();
  // Pas vragen als bekend is dat de plugin aan staat (mislukt die vraag: wel, de api zegt 404).
  const on = (disabled.isSuccess || disabled.isError) && !(disabled.data ?? []).includes("ntfy");
  const query = useNtfySettings(on);
  if (!on) return null;
  if (query.isError && isApiError(query.error) && [403, 404].includes(query.error.status))
    return null;
  return (
    <Category
      title={t("beheer.ntfy")}
      meta={
        query.data ? (
          <Tag tone={query.data.active ? "ok" : undefined} data-testid="ntfy-status">
            {query.data.active ? t("beheer.ntfyOn") : t("beheer.ntfyOff")}
          </Tag>
        ) : null
      }
      defaultOpen={false}
      storageKey="cssthema.beheer.ntfy"
    >
      <div className="px-3.5 pb-3" data-testid="ntfy-settings">
        {query.isPending ? (
          <Loading />
        ) : !query.data ? (
          <p className="m-0 text-err">{errorText(query.error)}</p>
        ) : (
          <NtfyForm data={query.data} />
        )}
      </div>
    </Category>
  );
}

function NtfyForm({ data }: { data: NtfySettings }) {
  const { t } = useI18n();
  const save = useSaveNtfySettings();
  const [url, setUrl] = useState(data.url_source === "dashboard" ? data.url : "");
  const [topic, setTopic] = useState(data.topic_source === "dashboard" ? data.topic : "");
  const [token, setToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const [minPriority, setMinPriority] = useState<Priority>(data.min_priority);
  const [clickBase, setClickBase] = useState(data.click_base);
  const [testing, setTesting] = useState(false);
  const anyEnv = [data.url_source, data.topic_source, data.token_source].includes("omgeving");
  const source = (value: string) =>
    value === "omgeving" ? ` ${t("beheer.ntfySource", { source: value })}` : "";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      {
        url: url.trim(),
        topic: topic.trim(),
        token: token.trim() || null,
        clear_token: clearToken,
        min_priority: minPriority,
        click_base: clickBase.trim(),
      },
      {
        onSuccess: () => {
          setToken("");
          setClearToken(false);
          toast.ok(t("beheer.ntfySaved"));
        },
        onError: (error) => toast.err(errorText(error)),
      },
    );
  };

  const test = async () => {
    setTesting(true);
    try {
      const result = await sendNtfyTest();
      if (result.sent) toast.ok(t("beheer.ntfyTestOk"));
      else toast.err(t("beheer.ntfyTestFail", { error: result.error ?? "?" }));
    } catch (error) {
      toast.err(errorText(error));
    } finally {
      setTesting(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-3" aria-label={t("beheer.ntfy")}>
      <p className="m-0 text-[12.5px] text-muted">{t("beheer.ntfyHint")}</p>
      {anyEnv && <Callout data-testid="ntfy-from-env">{t("beheer.ntfyFromEnv")}</Callout>}
      {data.token_source === "dashboard" && !data.token_ok && (
        <Callout tone="err">{t("beheer.ntfyTokenUnreadable")}</Callout>
      )}
      <fieldset disabled={save.isPending} className="m-0 grid gap-3 border-0 p-0">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t("beheer.ntfyUrl") + source(data.url_source)}
            hint={t("beheer.ntfyUrlHint")}
          >
            <Input
              value={data.url_source === "omgeving" ? data.url : url}
              placeholder={data.url}
              disabled={data.url_source === "omgeving"}
              onChange={(e) => setUrl(e.target.value)}
              autoComplete="off"
              data-testid="ntfy-url"
            />
          </Field>
          <Field label={t("beheer.ntfyTopic") + source(data.topic_source)}>
            <Input
              value={data.topic_source === "omgeving" ? data.topic : topic}
              placeholder={data.topic}
              disabled={data.topic_source === "omgeving"}
              onChange={(e) => setTopic(e.target.value)}
              autoComplete="off"
              data-testid="ntfy-topic"
            />
          </Field>
        </div>
        {data.token_source === "omgeving" ? (
          <p className="m-0 text-[12.5px]" data-testid="ntfy-token-env">
            {t("beheer.ntfyTokenEnv")}
          </p>
        ) : (
          <Field
            label={t("beheer.ntfyToken")}
            hint={
              data.token_source === "dashboard"
                ? t("beheer.ntfyTokenKept")
                : t("beheer.ntfyTokenHint")
            }
          >
            <PasswordInput
              value={token}
              placeholder={data.token_source === "dashboard" ? "••••••••" : ""}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="new-password"
              data-testid="ntfy-token"
            />
          </Field>
        )}
        {data.token_source === "dashboard" && (
          <Checkbox
            label={t("beheer.ntfyTokenClear")}
            checked={clearToken}
            onChange={(e) => setClearToken(e.target.checked)}
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("beheer.ntfyMin")} hint={t("beheer.ntfyMinHint")}>
            <Select
              value={minPriority}
              onChange={(e) => setMinPriority(e.target.value as Priority)}
              data-testid="ntfy-min"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_NUMBER[p]} · {t(`beheer.ntfyPrio_${p}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("beheer.ntfyClick")}>
            <Input
              value={clickBase}
              placeholder={data.click_base_default}
              onChange={(e) => setClickBase(e.target.value)}
              autoComplete="off"
              data-testid="ntfy-click"
            />
          </Field>
        </div>
        <div className="text-[12.5px]" data-testid="ntfy-open">
          {data.open_problems.length === 0 ? (
            <span className="text-muted">{t("beheer.ntfyOpenNone")}</span>
          ) : (
            <>
              <span className="text-muted">{t("beheer.ntfyOpen")}</span>
              <ul className="m-0 pl-5">
                {data.open_problems.map((p) => (
                  <li key={p.key}>{p.title}</li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending} data-testid="ntfy-save">
            {t("beheer.ntfySave")}
          </Button>
          <Button
            type="button"
            variant="alt"
            disabled={testing || !data.active}
            onClick={() => void test()}
            data-testid="ntfy-test"
          >
            {t("beheer.ntfyTest")}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
