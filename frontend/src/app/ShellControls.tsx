import { useQueryClient } from "@tanstack/react-query";
import { useHealth } from "@/api/queries/health";
import { logout, useAuthState } from "@/features/auth/queries";
import { Button } from "@/components/ui";
import { LOCALES, translateIn, useI18n } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useSetOwnLanguage } from "./language";
import { useUiStore } from "./ui-store";

type HealthView = "checking" | "ok" | "error";

const dotClass: Record<HealthView, string> = {
  checking: "text-dim",
  ok: "text-ok",
  error: "text-err",
};

/** Kleine systeemstatus uit `/readyz`: ● ok / ● fout. */
export function SystemStatus() {
  const { t } = useI18n();
  const { isPending, isError } = useHealth("/readyz");
  const state: HealthView = isPending ? "checking" : isError ? "error" : "ok";
  const label =
    state === "ok"
      ? t("common.statusOk")
      : state === "error"
        ? t("common.statusError")
        : t("common.statusChecking");
  return (
    <span
      data-state={state}
      title={t("common.statusTitle", { state: label })}
      className="inline-flex items-center gap-1.5 px-1 text-[12px] whitespace-nowrap text-muted"
    >
      <span aria-hidden className={dotClass[state]}>
        ●
      </span>
      <span className="sr-only">{t("common.statusLabel")}: </span>
      {label}
    </span>
  );
}

/** Schakelaar voor de bewegende achtergrond; uit (en vergrendeld) bij reduced motion. */
export function BackgroundToggle() {
  const { t } = useI18n();
  const enabled = useUiStore((state) => state.backgroundEnabled);
  const setEnabled = useUiStore((state) => state.setBackgroundEnabled);
  const reduced = useReducedMotion();
  return (
    <Button
      variant="mini"
      aria-pressed={enabled && !reduced}
      disabled={reduced}
      title={reduced ? t("common.backgroundReduced") : t("common.backgroundToggle")}
      onClick={() => setEnabled(!enabled)}
    >
      <span aria-hidden className={cn(enabled && !reduced ? "text-white" : "text-dim")}>
        ✦
      </span>
      {t("common.backgroundLabel")}
    </Button>
  );
}

/**
 * Naar de volgende taal (Engels, Nederlands, … : de mappen in `src/locales/`). Aangemeld: ook
 * als keuze van je account bewaard, anders alleen in deze browser.
 */
export function LanguageToggle() {
  const { locale } = useI18n();
  const setLocale = useUiStore((state) => state.setLocale);
  const { data } = useAuthState();
  const saveOwn = useSetOwnLanguage();
  const next = LOCALES[(LOCALES.indexOf(locale) + 1) % LOCALES.length] ?? "en";
  if (LOCALES.length < 2) return null;
  const label = translateIn(next, "common.switchToThis");
  return (
    <Button
      variant="mini"
      lang={next}
      aria-label={label}
      title={label}
      onClick={() => {
        setLocale(next);
        if (data?.user && data.mode !== "geen") saveOwn.mutate(next);
      }}
    >
      {next.toUpperCase()}
    </Button>
  );
}

/** Afmelden, alleen als er aangemeld wordt (AUTH_MODE lokaal of oidc). */
export function LogoutButton() {
  const { t } = useI18n();
  const client = useQueryClient();
  const { data } = useAuthState();
  if (!data || data.mode === "geen" || !data.user) return null;
  const mode = data.mode;
  return (
    <Button
      variant="mini"
      title={t("auth.loggedInAs", { name: data.user.email ?? data.user.display_name })}
      onClick={() => void logout(client, mode)}
    >
      {t("auth.logout")}
    </Button>
  );
}
