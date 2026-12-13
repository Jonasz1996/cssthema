import type { SystemInfo } from "@/api/queries/security";

const MB = 1024 * 1024;

function size(bytes: number | null | undefined): string {
  if (bytes == null) return "?";
  return bytes >= 1024 * MB
    ? `${(bytes / (1024 * MB)).toFixed(1)} GB`
    : `${Math.round(bytes / MB)} MB`;
}

function value(text: string | number | boolean | null | undefined): string {
  return text == null ? "?" : String(text);
}

/**
 * Systeeminfo als platte tekst voor een bugmelding (R16-8): vaste labels, los van de taal,
 * geen geheimen (alleen wat Beheer › Systeem al toont), plus browser en tijdstip.
 */
export function systemInfoText(
  info: SystemInfo,
  extra: { userAgent?: string; now?: Date } = {},
): string {
  const lines = [
    `cssthema ${info.version}${info.commit ? ` (commit ${info.commit})` : ""} (${info.environment}), Python ${info.python}, auth ${info.auth_mode}`,
    `PostgreSQL ${value(info.postgres_version)}, database ${size(info.database_bytes)}, migratie ${value(info.migration)}`,
    `Redis ${value(info.redis_version)}, geheugen ${size(info.redis_memory_bytes)}`,
    `Thema's ${value(info.themes)}, versies ${value(info.versions)}`,
  ];
  if (info.sso_enabled)
    lines.push(
      info.sso_reachable
        ? `Authentik bereikbaar (${value(info.sso_ms)} ms)`
        : `Authentik NIET bereikbaar (${value(info.sso_error)})`,
    );
  if (info.backup_expected)
    lines.push(`Back-up ${value(info.backup_at)}, controle ${value(info.backup_check_at)}`);
  for (const disk of info.disks)
    lines.push(
      disk.exists
        ? `Schijf ${disk.name} (${disk.path}): ${size(disk.free_bytes)} vrij van ${size(disk.total_bytes)}`
        : `Schijf ${disk.name} (${disk.path}): ontbreekt`,
    );
  if (extra.userAgent) lines.push(`Browser ${extra.userAgent}`);
  lines.push(`Tijd ${(extra.now ?? new Date()).toISOString()}`);
  return lines.join("\n") + "\n";
}
