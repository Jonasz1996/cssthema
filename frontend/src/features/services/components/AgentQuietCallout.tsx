import { useServices } from "@/api/queries/services";
import { ButtonLink, Callout } from "@/components/ui";
import { formatRelativeTime } from "@/features/themes/lib/format";
import { listOf } from "@/features/themes/lib/list";
import { useI18n } from "@/lib/i18n";
import { agentQuietSince } from "../lib/services";

/**
 * Melding als ClusterForge al een dag niets meer controleerde: de koppeling staat uit, de key
 * is ingetrokken of ClusterForge bereikt cssthema niet. Zonder ClusterForge-diensten: niets.
 */
export function AgentQuietCallout({ link = false }: { link?: boolean }) {
  const { t, locale } = useI18n();
  const services = useServices();
  const since = agentQuietSince(listOf(services.data));
  if (since === null) return null;
  return (
    <Callout
      tone="mid"
      data-testid="agent-quiet"
      title={t("services.agentQuietTitle")}
      actions={
        link ? (
          <ButtonLink size="sm" to="/services?filter=clusterforge">
            {t("services.agentQuietAction")}
          </ButtonLink>
        ) : undefined
      }
    >
      {t("services.agentQuietText", { when: formatRelativeTime(since, locale) })}
    </Callout>
  );
}
