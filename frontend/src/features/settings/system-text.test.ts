import { describe, expect, it } from "vitest";
import type { SystemInfo } from "@/api/queries/security";
import { systemInfoText } from "./system-text";

const info: SystemInfo = {
  version: "1.0.0",
  environment: "production",
  python: "3.13.1",
  auth_mode: "lokaal",
  postgres_version: "17.2",
  database_bytes: 50 * 1024 * 1024,
  migration: "0007",
  redis_version: "7.4",
  redis_memory_bytes: 2 * 1024 * 1024,
  themes: 12,
  versions: 80,
  disks: [
    {
      name: "storage",
      path: "/var/lib/cssthema",
      exists: true,
      total_bytes: 8 * 1024 ** 3,
      free_bytes: 2 * 1024 ** 3,
    },
    { name: "css-files", path: "/srv/css", exists: false },
  ],
  backup_expected: true,
  backup_at: "2026-12-01T02:00:00Z",
  backup_check_at: null,
  backup_clusterforge: false,
  sso_enabled: true,
  sso_reachable: false,
  sso_ms: null,
  sso_error: "timeout",
};

describe("systemInfoText (R16-8)", () => {
  it("vat alles samen in platte tekst", () => {
    const text = systemInfoText(info, {
      userAgent: "Firefox/140",
      now: new Date("2026-12-01T10:00:00Z"),
    });
    expect(text).toBe(
      [
        "cssthema 1.0.0 (production), Python 3.13.1, auth lokaal",
        "PostgreSQL 17.2, database 50 MB, migratie 0007",
        "Redis 7.4, geheugen 2 MB",
        "Thema's 12, versies 80",
        "Authentik NIET bereikbaar (timeout)",
        "Back-up 2026-12-01T02:00:00Z, controle ?",
        "Schijf storage (/var/lib/cssthema): 2.0 GB vrij van 8.0 GB",
        "Schijf css-files (/srv/css): ontbreekt",
        "Browser Firefox/140",
        "Tijd 2026-12-01T10:00:00.000Z",
        "",
      ].join("\n"),
    );
  });

  it("laat Authentik en back-up weg als ze niet aan staan", () => {
    const text = systemInfoText({ ...info, sso_enabled: false, backup_expected: false, disks: [] });
    expect(text).not.toContain("Authentik");
    expect(text).not.toContain("Back-up");
  });
});
