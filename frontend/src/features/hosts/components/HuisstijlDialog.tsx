import { type FormEvent, useEffect, useId, useMemo, useState } from "react";
import { downloadHuisstijlPackage, useHuisstijlHosts } from "@/api/queries/hosts";
import type { HuisstijlHost, HuisstijlPlan } from "@/api/types";
import {
  Button,
  Callout,
  Checkbox,
  Field,
  Loading,
  Select,
  Tag,
  type TagTone,
  toast,
} from "@/components/ui";
import { FormDialog } from "@/features/themes/components/FormDialog";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";
import { HOST_ERROR_KEYS } from "../lib/hosts";
import { EmailPreviewDialog } from "./EmailPreviewDialog";

export interface HuisstijlDialogProps {
  open: boolean;
  onClose: () => void;
  /** Extra hosts (bv. uit NPM) om in de droge run mee te nemen. */
  extraHostnames?: string[];
}

const TONES: Record<HuisstijlHost["action"], TagTone> = {
  create: "ok",
  update: "mid",
  unchanged: "default",
  skip: "default",
};

/** Licht/donker (B1): "" laat de lichte variant zoals hij is. */
const LIGHT_CHOICES = ["", "auto", "licht", "uit"] as const;
type LightChoice = (typeof LIGHT_CHOICES)[number];

const LABELS = {
  create: "hosts.huisstijlCreate",
  update: "hosts.huisstijlUpdate",
  unchanged: "hosts.huisstijlUnchanged",
  skip: "hosts.huisstijlSkip",
} as const;

/**
 * "Huisstijl op alle hosts": opent met een droge run (`POST /hosts/huisstijl` zonder `apply`),
 * toont per host wat er verandert en past pas toe na de klik, alleen op de getoonde hosts.
 */
export function HuisstijlDialog({ open, onClose, extraHostnames }: HuisstijlDialogProps) {
  if (!open) return null;
  return <HuisstijlContent onClose={onClose} extraHostnames={extraHostnames} />;
}

function HuisstijlContent({
  onClose,
  extraHostnames,
}: {
  onClose: () => void;
  extraHostnames?: string[];
}) {
  const i18n = useI18n();
  const { t, tc } = i18n;
  const formId = useId();
  const dryRun = useHuisstijlHosts();
  const apply = useHuisstijlHosts();
  const [plan, setPlan] = useState<HuisstijlPlan | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remove, setRemove] = useState(false);
  const [light, setLight] = useState<LightChoice>("");
  const [emailsOpen, setEmailsOpen] = useState(false);
  const lightValue = remove || light === "" ? null : light;
  const busy = dryRun.isPending || apply.isPending;

  const { mutate: runDry } = dryRun;
  useEffect(() => {
    runDry(
      {
        apply: false,
        remove,
        light: lightValue,
        extra_hostnames: remove ? null : (extraHostnames ?? null),
      },
      {
        onSuccess: setPlan,
        onError: (failure) => setError(errorText(failure, i18n, HOST_ERROR_KEYS)),
      },
    );
    // bij openen en bij wisselen tussen zetten en weghalen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remove, light]);

  const changing = useMemo(
    () => (plan?.hosts ?? []).filter((h) => h.action === "create" || h.action === "update"),
    [plan],
  );
  const counts = useMemo(() => {
    const result = { create: 0, update: 0, unchanged: 0, skip: 0 };
    for (const host of plan?.hosts ?? []) result[host.action] += 1;
    return result;
  }, [plan]);
  const shown = showAll ? (plan?.hosts ?? []) : changing;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || !plan || changing.length === 0) return;
    setError(null);
    apply.mutate(
      {
        apply: true,
        remove,
        light: lightValue,
        hostnames: changing.map((h) => h.hostname),
        extra_hostnames: remove ? null : (extraHostnames ?? null),
      },
      {
        onSuccess: (result) => {
          const done = result.hosts.filter(
            (h) => h.action === "create" || h.action === "update",
          ).length;
          toast.ok(tc(remove ? "hosts.huisstijlRemoved" : "hosts.huisstijlDone", done));
          onClose();
        },
        onError: (failure) => setError(errorText(failure, i18n, HOST_ERROR_KEYS)),
      },
    );
  };

  return (
    <FormDialog
      onClose={onClose}
      busy={busy}
      formId={formId}
      size="lg"
      command="cssthema hosts huisstijl"
      title={t(remove ? "hosts.huisstijlRemoveTitle" : "hosts.huisstijlTitle")}
      description={t(remove ? "hosts.huisstijlRemoveDescription" : "hosts.huisstijlDescription")}
      submitLabel={
        apply.isPending ? t("hosts.huisstijlApplying") : tc("hosts.huisstijlApply", changing.length)
      }
    >
      <EmailPreviewDialog open={emailsOpen} onClose={() => setEmailsOpen(false)} />
      <form id={formId} onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        <div>
          <Button
            type="button"
            variant="mini"
            disabled={busy}
            onClick={() => {
              setPlan(null);
              setError(null);
              setRemove((value) => !value);
            }}
          >
            {t(remove ? "hosts.huisstijlSwitchApply" : "hosts.huisstijlSwitchRemove")}
          </Button>{" "}
          {!remove && (
            <Button
              type="button"
              variant="mini"
              title={t("hosts.huisstijlPackageHint")}
              onClick={() => {
                downloadHuisstijlPackage().catch((failure: unknown) =>
                  toast.err(errorText(failure, i18n, HOST_ERROR_KEYS)),
                );
              }}
            >
              {t("hosts.huisstijlPackage")}
            </Button>
          )}{" "}
          {!remove && (
            <Button type="button" variant="mini" onClick={() => setEmailsOpen(true)}>
              {t("hosts.emailsOpen")}
            </Button>
          )}
        </div>
        {!remove && (
          <Field label={t("hosts.huisstijlLight")} hint={t("hosts.huisstijlLightHint")}>
            <Select
              value={light}
              disabled={busy}
              data-testid="huisstijl-light"
              onChange={(event) => {
                setPlan(null);
                setLight(event.target.value as LightChoice);
              }}
            >
              {LIGHT_CHOICES.map((key) => (
                <option key={key || "keep"} value={key}>
                  {t(`hosts.huisstijlLight_${key || "keep"}`)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {dryRun.isPending && <Loading label={t("hosts.huisstijlLoading")} />}
        {error && (
          <p role="alert" className="m-0 text-[12px] text-err">
            {error}
          </p>
        )}
        {plan && (
          <>
            <p className="m-0 text-[12.5px] text-muted">{t("hosts.huisstijlSummary", counts)}</p>
            {plan.publish.length > 0 && (
              <Callout tone="default">
                {t("hosts.huisstijlPublish", { list: plan.publish.join(", ") })}
              </Callout>
            )}
            {plan.missing.length > 0 && (
              <Callout tone="err">
                {t("hosts.huisstijlMissing", { list: plan.missing.join(", ") })}
              </Callout>
            )}
            {changing.length === 0 && <Callout tone="ok">{t("hosts.huisstijlNothing")}</Callout>}
            <Checkbox
              checked={showAll}
              onChange={(event) => setShowAll(event.target.checked)}
              label={t("hosts.huisstijlShowSkipped")}
            />
            <ul className="m-0 flex max-h-[52vh] list-none flex-col gap-1.5 overflow-auto p-0">
              {shown.map((host) => (
                <PlanRow key={host.hostname} host={host} />
              ))}
            </ul>
          </>
        )}
      </form>
    </FormDialog>
  );
}

function PlanRow({ host }: { host: HuisstijlHost }) {
  const { t } = useI18n();
  const before = new Set(host.before?.styles ?? []);
  const after = new Set(host.after?.styles ?? []);
  const removed = [...before].filter((name) => !after.has(name));
  const scriptsBefore = host.before?.scripts ?? [];
  const scriptsAfter = host.after?.scripts ?? null;
  const scriptsChanged =
    scriptsAfter !== null && scriptsAfter.join(",") !== scriptsBefore.join(",");
  return (
    <li className="rounded-[10px] border border-line px-3 py-2 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold">{host.hostname}</span>
        <Tag tone={TONES[host.action]}>{t(LABELS[host.action])}</Tag>
        {host.app && <span className="text-muted">{host.app}</span>}
      </div>
      {host.reason && <p className="m-0 mt-1 text-muted">{host.reason}</p>}
      {host.after && (
        <p className="m-0 mt-1 break-words">
          <span className="text-muted">{t("hosts.huisstijlStyles")}: </span>
          {host.after.styles.map((name, index) => (
            <span key={name}>
              {index > 0 && ", "}
              <span className={before.has(name) ? undefined : "text-ok"}>
                {before.has(name) ? name : `+${name}`}
              </span>
            </span>
          ))}
          {removed.map((name) => (
            <span key={`-${name}`} className="text-err">
              {", "}−{name}
            </span>
          ))}
        </p>
      )}
      {scriptsChanged && (
        <p className="m-0 mt-1">
          <span className="text-muted">{t("hosts.huisstijlScripts")}: </span>
          {scriptsAfter.length ? scriptsAfter.join(", ") : t("hosts.huisstijlNoScripts")}
        </p>
      )}
    </li>
  );
}
