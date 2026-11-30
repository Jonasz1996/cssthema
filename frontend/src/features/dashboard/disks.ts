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
