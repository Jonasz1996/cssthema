import { useAuthState } from "@/features/auth/queries";
import { Callout, Code } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/**
 * Waarschuwing zolang AUTH_MODE=geen: dan kan iedereen op het LAN (in TRUSTED_PROXIES) zonder
 * login thema's en scripts wijzigen die in al je apps draaien.
 */
export function OpenDashboardBanner() {
  const { t } = useI18n();
  const { data } = useAuthState();
  if (data?.mode !== "geen") return null;
  return (
    <Callout
      tone="err"
      className="mb-4"
      title={t("common.openDashboardTitle")}
      data-testid="open-dashboard-banner"
    >
      {t("common.openDashboardText")}
      <div className="mt-2">
        <Code>AUTH_MODE=lokaal bash /opt/cssthema/deploy/debian/install.sh</Code>
      </div>
    </Callout>
  );
}
