import type { Theme } from "@/api/types";
import { toCsv } from "@/lib/csv";

/**
 * De themalijst als CSV (R9-3), één regel per thema in de volgorde van `themes`. Tags staan met
 * spaties gescheiden in één kolom; `hosts` is het aantal hosts dat het thema krijgt.
 */
export function themesToCsv(
  themes: readonly Theme[],
  hostCountOf: (slug: string) => number,
): string {
  const header = [
    "naam",
    "slug",
    "status",
    "tags",
    "grootte_bytes",
    "live_versie",
    "draft_gewijzigd",
    "hosts",
    "bijgewerkt",
    "url",
  ];
  const rows = themes.map((theme) => [
    theme.name,
    theme.slug,
    theme.status,
    theme.tags.join(" "),
    String(theme.draft_size_bytes),
    theme.published_version ? String(theme.published_version.version_number) : "",
    theme.draft_dirty ? "ja" : "nee",
    String(hostCountOf(theme.slug)),
    theme.updated_at,
    theme.public_url,
  ]);
  return toCsv(header, rows);
}
