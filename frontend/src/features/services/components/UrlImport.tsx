import { useState } from "react";
import { useImportUrl } from "@/api/queries/services";
import type { UrlImportResult } from "@/api/types";
import { Button, Checkbox, Code, Field, Input, toast } from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";
import { SERVICE_ERROR_KEYS } from "../lib/services";

export interface UrlImportProps {
  /** Na een geslaagde import (bv. de editor kiest dan die snapshot als preview). */
  onImported?: (result: UrlImportResult) => void;
}

/**
 * Een pagina via haar URL importeren (fase 2): de server haalt de HTML op met de CSS,
 * afbeeldingen en fonts (geen scripts) en maakt er een snapshot van, met DOM-analyse. Voor
 * apps achter Authentik: het LAN-adres van de app gebruiken en de hostnaam invullen.
 */
export function UrlImport({ onImported }: UrlImportProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [url, setUrl] = useState("");
  const [hostname, setHostname] = useState("");
  const [page, setPage] = useState("");
  const [insecure, setInsecure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UrlImportResult | null>(null);
  const run = useImportUrl();

  const submit = () => {
    if (!url.trim() || run.isPending) return;
    setError(null);
    setResult(null);
    run.mutate(
      {
        url: url.trim(),
        hostname: hostname.trim() || null,
        page: page.trim() || null,
        verify_tls: !insecure,
      },
      {
        onSuccess: (done) => {
          setResult(done);
          toast.ok(t("services.pageDone", { host: done.hostname, page: done.page }));
          onImported?.(done);
        },
        onError: (failure) => setError(errorText(failure, i18n, SERVICE_ERROR_KEYS)),
      },
    );
  };

  return (
    <form
      data-url-import=""
      className="flex flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <p className="m-0 max-w-[80ch] text-[12.5px] leading-[1.6] text-muted">
        {t("services.urlIntro")}
      </p>
      <Field label={t("services.urlLabel")} hint={t("services.urlHint")}>
        <Input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="http://192.168.114.20:8006/"
          autoComplete="off"
          spellCheck={false}
          data-testid="url-input"
        />
      </Field>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Field label={t("services.pageHost")} hint={t("services.urlHostHint")}>
          <Input
            value={hostname}
            onChange={(event) => setHostname(event.target.value)}
            placeholder="proxmox.jbogaert.be"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <Field label={t("services.pageName")} hint={t("services.urlNameHint")}>
          <Input
            value={page}
            onChange={(event) => setPage(event.target.value)}
            placeholder="start"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
      </div>
      <Checkbox
        label={t("services.urlInsecure")}
        checked={insecure}
        onChange={(event) => setInsecure(event.target.checked)}
      />
      <div>
        <Button
          type="submit"
          disabled={!url.trim() || run.isPending}
          aria-busy={run.isPending || undefined}
          data-testid="url-submit"
        >
          <span aria-hidden>🌐</span>
          {run.isPending ? t("services.urlBusy") : t("services.urlImport")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-err">
          {error}
        </p>
      )}
      {result && (
        <div data-url-result="" className="text-[12.5px] leading-[1.6] text-fg">
          <p className="m-0">
            {t("services.pageResult", {
              host: result.hostname,
              page: result.page,
              sheets: result.stylesheets,
              files: result.inlined_files,
            })}
          </p>
          {result.login_page && (
            <p className="m-0 mt-1 text-mid">{t("services.urlLogin", { url: result.final_url })}</p>
          )}
          {result.failed_stylesheets.length > 0 && (
            <p className="m-0 mt-1 text-mid">
              {t("services.urlFailed")}{" "}
              {result.failed_stylesheets.slice(0, 5).map((href, index) => (
                <span key={href} className="[overflow-wrap:anywhere]">
                  {index > 0 && ", "}
                  <Code>{href}</Code>
                </span>
              ))}
            </p>
          )}
        </div>
      )}
    </form>
  );
}
