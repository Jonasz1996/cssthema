import { useCallback, useEffect, useState } from "react";
import { Button, Callout, toast } from "@/components/ui";
import { copyText } from "@/features/themes/lib/clipboard";
import { useI18n } from "@/lib/i18n";
import {
  bookmarkletHref,
  captureKey,
  captureSnippet,
  loadCaptureScripts,
  MAX_BOOKMARKLET_LENGTH,
} from "../lib/bookmarklet";

type CloneState =
  { status: "loading" } | { status: "ready"; href: string; snippet: string } | { status: "error" };

/**
 * Kloon met je browser: een bladwijzer die de pagina van een app vastlegt zoals jij ze ziet
 * (aangemeld, na JavaScript) en ze als snapshot naar dit dashboard stuurt. De bladwijzer wordt
 * hier gemaakt uit `public/kloon/pagina.js` en `public/kloon/bladwijzer.js`, met het adres van
 * dit dashboard en de sleutel van deze browser (`../lib/bookmarklet`). Hetzelfde script kan in
 * de console geplakt worden.
 */
export function BrowserClone() {
  const { t, locale } = useI18n();
  const [state, setState] = useState<CloneState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadCaptureScripts().then(
      (scripts) => {
        if (cancelled) return;
        const snippet = captureSnippet({
          ...scripts,
          origin: window.location.origin,
          key: captureKey(),
          locale,
        });
        setState({ status: "ready", href: bookmarkletHref(snippet), snippet });
      },
      () => {
        if (!cancelled) setState({ status: "error" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt, locale]);

  const href = state.status === "ready" ? state.href : null;
  // React weigert een `javascript:`-adres in JSX; een bladwijzer moet er net een zijn. Het
  // adres komt daarom rechtstreeks op het element, bij elke keer dat het er (opnieuw) staat.
  const setLink = useCallback(
    (link: HTMLAnchorElement | null) => {
      if (link && href !== null) link.setAttribute("href", href);
    },
    [href],
  );

  if (state.status === "loading") {
    return <p className="m-0 text-[12.5px] text-muted">{t("services.cloneLoading")}</p>;
  }
  if (state.status === "error") {
    return (
      <Callout
        tone="err"
        title={t("services.cloneErrorTitle")}
        actions={
          <Button
            variant="alt"
            size="sm"
            onClick={() => {
              setState({ status: "loading" });
              setAttempt((value) => value + 1);
            }}
          >
            ⟳ {t("services.cloneRetry")}
          </Button>
        }
      >
        {t("services.cloneError")}
      </Callout>
    );
  }

  const copy = () => {
    void copyText(state.snippet).then((ok) =>
      ok ? toast.ok(t("services.cloneCopied")) : toast.err(t("services.copyFailed")),
    );
  };

  return (
    <div data-browser-clone="" className="flex flex-col gap-2.5">
      <p className="m-0 max-w-[80ch] text-[12.5px] leading-[1.6] text-muted">
        {t("services.cloneIntro")}
      </p>
      <ol className="m-0 flex max-w-[80ch] list-decimal flex-col gap-2 pl-5 text-[12.5px] leading-[1.6] text-fg">
        <li>
          {t("services.cloneStep1")}{" "}
          <a
            ref={setLink}
            href="#"
            draggable
            data-testid="clone-bookmarklet"
            title={t("services.cloneDragHint")}
            className="ml-1 inline-block cursor-grab rounded-md border border-line bg-white/5 px-2.5 py-1 font-bold text-heading no-underline"
            onClick={(event) => {
              // Een klik zou het dashboard zelf vastleggen.
              event.preventDefault();
              toast.mid(t("services.cloneDragHint"));
            }}
          >
            📸 {t("services.cloneButton")}
          </a>
        </li>
        <li>{t("services.cloneStep2")}</li>
        <li>{t("services.cloneStep3")}</li>
      </ol>
      {state.href.length > MAX_BOOKMARKLET_LENGTH && (
        <p className="m-0 text-[12px] text-mid">{t("services.cloneLong")}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="alt" size="sm" onClick={copy} data-testid="clone-copy">
          ⧉ {t("services.cloneCopy")}
        </Button>
        <span className="max-w-[70ch] text-[12px] leading-[1.6] text-muted">
          {t("services.cloneConsole")}
        </span>
      </div>
      <p className="m-0 max-w-[80ch] text-[12px] leading-[1.6] text-dim">
        {t("services.cloneNote")}
      </p>
    </div>
  );
}
