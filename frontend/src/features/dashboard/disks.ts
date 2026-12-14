import type { SystemInfo } from "@/api/queries/security";

/** Onder deze fractie vrije ruimte waarschuwt het dashboard (R5-5). */
export const DISK_WARN_FRACTION = 0.1;

/** De mappen met minder dan 10 % vrij (alleen die bestaan en een grootte hebben). */
export function lowDisks(info: SystemInfo | undefined): SystemInfo["disks"] {
  return (info?.disks ?? []).filter(
    (disk) =>
      disk.exists &&
      disk.total_bytes != null &&
      disk.total_bytes > 0 &&
      disk.free_bytes != null &&
      disk.free_bytes / disk.total_bytes < DISK_WARN_FRACTION,
  );
}

/** Na zoveel uur zonder geslaagde back-up waarschuwt het dashboard (R6-6), zoals Zabbix. */
export const BACKUP_WARN_HOURS = 36;

/**
 * Is de back-up te oud? Alleen als cssthema-backup hoort te draaien (installatie zonder Docker):
 * de laatste is ouder dan `BACKUP_WARN_HOURS`, of er was nog nooit een back-up terwijl de
 * installatie al langer dan `BACKUP_WARN_HOURS` bestaat (een vers cluster heeft de eerste
 * nachtelijke back-up nog niet gehad: dan geen melding).
 */
export function backupTooOld(info: SystemInfo | undefined, now: Date = new Date()): boolean {
  if (!info?.backup_expected) return false;
  const limit = BACKUP_WARN_HOURS * 3600_000;
  if (info.backup_at) return now.getTime() - new Date(info.backup_at).getTime() > limit;
  if (!info.installed_at) return true;
  return now.getTime() - new Date(info.installed_at).getTime() > limit;
}
