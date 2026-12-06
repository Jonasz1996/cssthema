import { DEFAULT_HOST, useAcceptDrift, useStartHostCheck } from "@/api/queries/hosts";
import type { HostHealth } from "@/api/types";
import { Button, Details, toast } from "@/components/ui";
import { formatRelativeTime } from "@/features/themes/lib/format";
import { useI18n } from "@/lib/i18n";
import { healthLabelKey, LEVEL_DOT, missingParts } from "../lib/hosts";

/** Z5: tekst per soort bevinding in de bundel. */
const LINT_KEYS = {
  scanlijnen: "hosts.lintScanlines",
  overlay: "hosts.lintOverlay",
  dubbele_basis: "hosts.lintDoubleBase",
} as const;

export interface HostStatusProps {
  /** `undefined` zolang de gezondheid laadt (of niet te laden was). */
  health: HostHealth | undefined;
  /** Uit de koppeling zelf (die is na een wissel eerder bij dan de gezondheid). */
  enabled: boolean;
  /** Naam voor de tooltip (`Standaard (*)` voor `*`). */
  name: string;
}

/**
 * Statuscel: gekleurd bolletje met een korte tekst (code van de controle of het niveau). Open
 * geklapt: de uitleg van de server, wat ontbreekt en wanneer een browser de regel laatst laadde.
 */
export function HostStatus({ health, enabled, name }: HostStatusProps) {
  const { t, locale } = useI18n();
  const accept = useAcceptDrift();
  const recheck = useStartHostCheck();
  if (!health) return <span className="text-[12px] text-dim">–</span>;

  const lines: string[] = [];
  if (health.excluded) lines.push(t("hosts.excludedLine"));
  if (health.check) {
    lines.push(health.check.detail);
    const drift = health.check.drift;
    if (drift?.status === "broken") {
      lines.push(t("hosts.driftBrokenLine", { names: (drift.missing ?? []).join(", ") }));
    } else if (drift?.status === "updated") {
      lines.push(t("hosts.driftUpdatedLine"));
    }
    if (drift?.version && drift.baseline_version && drift.version !== drift.baseline_version) {
      lines.push(t("hosts.driftVersionLine", { from: drift.baseline_version, to: drift.version }));
    } else if (drift && drift.generator !== drift.baseline_generator && drift.generator) {
      lines.push(
        t("hosts.driftVersionLine", { from: drift.baseline_generator ?? "?", to: drift.generator }),
      );
    } else if (drift?.version) {
      lines.push(t("hosts.driftVersionNow", { version: drift.version }));
    }
    if (drift) lines.push(t("hosts.driftChecked", { count: drift.checked_tokens }));
    if (health.check.content_encoding) {
      lines.push(t("hosts.encodingLine", { encoding: health.check.content_encoding }));
    }
    lines.push(
      t("hosts.checkedAgo", { time: formatRelativeTime(health.check.checked_at, locale) }),
    );
  }
  const missing = missingParts(health);
  if (missing.length) lines.push(t("hosts.missing", { names: missing.join(", ") }));
  if (health.stale) lines.push(t("hosts.staleLine"));
  for (const finding of health.lint ?? []) {
    lines.push(t(LINT_KEYS[finding.code], { name: finding.style }));
  }
  lines.push(
    health.last_seen
      ? t("hosts.lastSeen", { time: formatRelativeTime(health.last_seen, locale) })
      : t("hosts.neverSeen"),
  );

  const off = !enabled && !health.excluded;
  const label = off ? t("hosts.statusOff") : t(healthLabelKey(health));
  const dot = off || health.excluded ? "text-dim" : LEVEL_DOT[health.level];

  return (
    <Details
      className="min-w-[13ch]"
      summary={
        <span
          data-level={health.excluded ? "excluded" : enabled ? health.level : "off"}
          title={`${t("hosts.statusTitle", { host: name })}\n${lines.join("\n")}`}
          className="inline-flex items-center gap-1.5 whitespace-nowrap text-fg"
        >
          <span aria-hidden className={dot}>
            ●
          </span>
          {label}
        </span>
      }
    >
      <ul className="m-0 max-w-[40ch] list-none p-0 pl-1 text-[11.5px] leading-[1.5] text-muted">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {health.check?.drift?.status === "broken" && (
        <Button
          variant="mini"
          className="mt-1.5"
          disabled={accept.isPending}
          onClick={() =>
            accept.mutate([health.hostname], {
              onSuccess: () => toast.ok(t("hosts.driftAccepted")),
            })
          }
        >
          {t("hosts.driftAccept")}
        </Button>
      )}
      {health.check && health.hostname !== DEFAULT_HOST && (
        <Button
          variant="mini"
          className="mt-1.5 ml-1"
          disabled={recheck.isPending}
          aria-label={t("hosts.recheckNamed", { host: name })}
          onClick={() =>
            recheck.mutate([health.hostname], {
              onSuccess: (result) =>
                result.started
                  ? toast.ok(t("hosts.recheckStarted", { host: name }))
                  : toast.err(t("hosts.recheckBusy")),
            })
          }
        >
          ↻ {t("hosts.recheck")}
        </Button>
      )}
    </Details>
  );
}
