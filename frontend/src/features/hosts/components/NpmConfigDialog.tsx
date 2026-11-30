import { useId, useState } from "react";
import { type NpmVariant, useNpmConfig } from "@/api/queries/hosts";
import { Button, Callout, Dialog, Field, Loading, Pre, Select, toast } from "@/components/ui";
import { copyText } from "@/features/themes/lib/clipboard";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";
import { HOST_ERROR_KEYS } from "../lib/hosts";

export interface NpmConfigDialogProps {
  /** De host waarvoor het blok is; null = dicht. */
  hostname: string | null;
  onClose: () => void;
}

const VARIANTS: readonly NpmVariant[] = ["main", "own_domain", "own_domain_script"];

/**
 * "NPM-config kopiëren": het vaste Advanced-blok voor één proxy host, met een link per thema en
 * script van zijn koppeling (of `*`). Alternatief voor de regel met `$host`; na een wijziging
 * op Hosts opnieuw kopiëren (de hostcontrole meldt een verouderd blok).
 */
export function NpmConfigDialog({ hostname, onClose }: NpmConfigDialogProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const variantId = useId();
  const [variant, setVariant] = useState<NpmVariant>("main");
  const config = useNpmConfig(hostname, variant);
  const data = config.data;

  const copy = async () => {
    if (!data?.block) return;
    if (await copyText(data.block)) toast.ok(t("hosts.snippetCopied"));
    else toast.err(t("hosts.copyFailed"));
  };

  return (
    <Dialog
      open={hostname !== null}
      onClose={onClose}
      title={t("hosts.npmConfigTitle", { host: hostname ?? "" })}
      description={t("hosts.npmConfigDescription")}
      command={`regel.py --per-app --host ${hostname ?? ""}`}
      size="lg"
      footer={
        <>
          <Button onClick={() => void copy()} disabled={!data?.block}>
            <span aria-hidden>⧉</span>
            {t("hosts.npmConfigCopy")}
          </Button>
          <Button variant="alt" onClick={onClose}>
            {t("common.close")}
          </Button>
        </>
      }
    >
      <div data-npm-config="">
        <Field label={t("hosts.npmConfigVariant")} id={variantId}>
          <Select
            id={variantId}
            value={variant}
            onChange={(event) => setVariant(event.target.value as NpmVariant)}
            className="max-w-[420px]"
          >
            {VARIANTS.map((item) => (
              <option key={item} value={item}>
                {t(`hosts.npmVariant_${item}`)}
              </option>
            ))}
          </Select>
        </Field>
        {variant === "own_domain_script" && (
          <Callout
            tone="err"
            title={`⚠ ${t("hosts.ownDomainScriptWarningTitle")}`}
            className="mt-3"
          >
            {t("hosts.ownDomainScriptWarning")}
          </Callout>
        )}
        <div className="mt-3">
          {config.isPending ? (
            <Loading />
          ) : config.isError ? (
            <Callout tone="err" title={t("hosts.npmConfigError")}>
              {errorText(config.error, i18n, HOST_ERROR_KEYS)}
            </Callout>
          ) : !data ? null : data.block ? (
            <>
              <p className="m-0 mb-2 text-[12.5px] text-muted">
                {data.matched === "*"
                  ? t("hosts.npmConfigFromDefault")
                  : t("hosts.npmConfigFromOwn")}
              </p>
              {(data.missing ?? []).length > 0 && (
                <Callout
                  tone="mid"
                  title={t("hosts.npmConfigMissingTitle")}
                  className="mb-2"
                  data-npm-config-missing=""
                >
                  {t("hosts.npmConfigMissing", { list: (data.missing ?? []).join(", ") })}
                </Callout>
              )}
              <Pre data-npm-config-block="" className="break-normal [overflow-wrap:anywhere]">
                {data.block}
              </Pre>
              <p className="m-0 mt-2 max-w-[80ch] text-[12px] leading-[1.55] text-dim">
                {t("hosts.npmConfigWhy")}
              </p>
            </>
          ) : (
            <Callout tone="mid" title={t("hosts.npmConfigEmpty")}>
              {data.reason}
            </Callout>
          )}
        </div>
      </div>
    </Dialog>
  );
}
