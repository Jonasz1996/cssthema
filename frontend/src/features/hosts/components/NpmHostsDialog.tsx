import { type FormEvent, useId, useMemo, useRef, useState } from "react";
import { useNpmHosts } from "@/api/queries/hosts";
import type { NpmFetchResult, NpmProxyHost } from "@/api/types";
import { Button, Callout, Field, Input, Tag, type TagTone } from "@/components/ui";
import { FormDialog } from "@/features/themes/components/FormDialog";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";
import { readStorage, writeStorage } from "@/lib/storage";
import { HOST_ERROR_KEYS } from "../lib/hosts";

export interface NpmHostsDialogProps {
  open: boolean;
  onClose: () => void;
  /** Opent de huisstijl-droge run met deze hostnamen erbij. */
  onHuisstijl: (hostnames: string[]) => void;
}

const ADDRESS_KEY = "hosts.npmAddress";

const RULE_TONES: Record<NpmProxyHost["rule"], TagTone> = {
  active: "ok",
  old: "mid",
  none: "warn",
};

const RULE_LABELS = {
  active: "hosts.npmRuleActive",
  old: "hosts.npmRuleOld",
  none: "hosts.npmRuleNone",
} as const;

/**
 * "Uit NPM" (stappenplan D4): inloggen bij NPM (met 2FA), alle proxy hosts tonen met de staat
 * van de regel, en de huisstijl-droge run met die hosts erbij openen. Het wachtwoord en de code
 * blijven alleen in deze dialoog; alleen het adres wordt onthouden.
 */
export function NpmHostsDialog({ open, ...props }: NpmHostsDialogProps) {
  if (!open) return null;
  return <NpmHostsContent {...props} />;
}

function NpmHostsContent({ onClose, onHuisstijl }: Omit<NpmHostsDialogProps, "open">) {
  const i18n = useI18n();
  const { t } = i18n;
  const formId = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const run = useNpmHosts();
  const [address, setAddress] = useState(() => readStorage(ADDRESS_KEY) ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState<string | null>(null);
  const [result, setResult] = useState<NpmFetchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = run.isPending;

  const counts = useMemo(() => {
    const value = { total: 0, active: 0, old: 0, none: 0 };
    for (const host of result?.hosts ?? []) {
      value.total += 1;
      value[host.rule] += 1;
    }
    return value;
  }, [result]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    writeStorage(ADDRESS_KEY, address.trim() || null);
    run.mutate(
      {
        base_url: address.trim(),
        identity: email.trim(),
        secret: password,
        challenge_token: challenge,
        code: challenge ? code.replace(/\s/g, "") : null,
      },
      {
        onSuccess: (data) => {
          if (data.requires_2fa) {
            setChallenge(data.challenge_token ?? null);
            setCode("");
            return;
          }
          setChallenge(null);
          setPassword("");
          setCode("");
          setResult(data);
        },
        onError: (failure) => setError(errorText(failure, i18n, HOST_ERROR_KEYS)),
      },
    );
  };

  const hostnames = (result?.hosts ?? [])
    .filter((host) => host.enabled && !host.excluded)
    .flatMap((host) => host.hostnames);

  return (
    <FormDialog
      onClose={onClose}
      busy={busy}
      formId={formId}
      size="lg"
      initialFocus={firstRef}
      command="cssthema hosts npm"
      title={t("hosts.npmTitle")}
      description={t("hosts.npmDescription")}
      submitLabel={
        busy ? t("hosts.npmFetching") : challenge ? t("hosts.npmCodeSubmit") : t("hosts.npmFetch")
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {!challenge && (
          <>
            <Field label={t("hosts.npmAddress")}>
              <Input
                ref={firstRef}
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                placeholder="http://192.168.1.10:81"
                spellCheck={false}
                autoComplete="url"
                disabled={busy}
              />
            </Field>
            <Field label={t("hosts.npmEmail")}>
              <Input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                spellCheck={false}
                disabled={busy}
              />
            </Field>
            <Field label={t("hosts.npmPassword")}>
              <Input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                disabled={busy}
              />
            </Field>
          </>
        )}
        {challenge && (
          <Field label={t("hosts.npmCode")}>
            <Input
              ref={firstRef}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              disabled={busy}
            />
          </Field>
        )}
        {error && (
          <p role="alert" className="m-0 text-[12px] text-err">
            {error}
          </p>
        )}
        {result && (
          <>
            <p className="m-0 text-[12.5px] text-muted">{t("hosts.npmSummary", counts)}</p>
            {counts.none + counts.old > 0 && (
              <Callout tone="mid">{t("hosts.npmRegelHint")}</Callout>
            )}
            <ul className="m-0 flex max-h-[42vh] list-none flex-col gap-1 overflow-auto p-0">
              {result.hosts.map((host) => (
                <li
                  key={host.id}
                  className="flex flex-wrap items-center gap-2 rounded-[10px] border border-line px-3 py-1.5 text-[12.5px]"
                >
                  <span className="font-bold">{host.hostnames.join(", ")}</span>
                  <Tag tone={RULE_TONES[host.rule]}>{t(RULE_LABELS[host.rule])}</Tag>
                  {!host.enabled && <Tag>{t("hosts.npmDisabled")}</Tag>}
                  {host.excluded && <Tag>{t("hosts.npmExcluded")}</Tag>}
                  <span className="text-muted">{host.forward}</span>
                </li>
              ))}
            </ul>
            <div>
              <Button
                type="button"
                variant="alt"
                disabled={hostnames.length === 0}
                onClick={() => onHuisstijl(hostnames)}
              >
                {t("hosts.npmHuisstijl")}
              </Button>
            </div>
          </>
        )}
      </form>
    </FormDialog>
  );
}
