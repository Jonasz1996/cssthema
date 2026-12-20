import type { ServiceSummary, SnapshotSummary } from "@/api/types";
import type { TagTone } from "@/components/ui";
import type { ErrorKeys } from "@/features/themes/lib/errors";
import { toCsv } from "@/lib/csv";
import type { MessageKey } from "@/lib/i18n";

/** Engelse teksten voor de foutcodes van dit scherm (in het Nederlands: de servertekst). */
export const SERVICE_ERROR_KEYS: ErrorKeys = {
  validation_error: "services.errorInvalidZip",
  not_found: "services.errorNotFound",
};

/** Zelfde grens als de backend (`capture_max_bytes`) en nginx (`client_max_body_size 25m`). */
export const CAPTURE_MAX_BYTES = 25 * 1024 * 1024;

export const CAPTURE_ACCEPT = ".zip,application/zip,application/x-zip-compressed";

/** Een opgeslagen webpagina: `.html`, of een `.zip` met de pagina en haar map `<naam>_files`. */
// `.json`: het bestand van de bladwijzer (Kloon met je browser, `<host>-<pagina>.cssthema.json`).
export const PAGE_ACCEPT =
  ".html,.htm,.xhtml,text/html,.zip,application/zip,.json,application/json";

// --- filteren -------------------------------------------------------------------------------

export const SNAPSHOT_FILTERS = [
  "all",
  "with",
  "without",
  "clusterforge",
  "changed",
  "notheme",
] as const;
export type SnapshotFilter = (typeof SNAPSHOT_FILTERS)[number];

/** De filter uit de URL; een onbekende waarde wordt "all". */
export function parseSnapshotFilter(value: string | null): SnapshotFilter {
  return (SNAPSHOT_FILTERS as readonly string[]).includes(value ?? "")
    ? (value as SnapshotFilter)
    : "all";
}

/** Of de dienst een vastgelegde pagina heeft om tegen te previewen (`snapshot.html`). */
export function hasDocument(service: ServiceSummary): boolean {
  return service.snapshots.some((snapshot) => snapshot.has_document);
}

/** Of ClusterForge de pagina van deze dienst automatisch aanlevert. */
export function fromClusterforge(service: ServiceSummary): boolean {
  return service.snapshots.some((snapshot) => snapshot.agent != null);
}

/** Wanneer ClusterForge de pagina van deze dienst het laatst zag veranderen (`null`: nooit). */
export function lastPageChange(service: ServiceSummary): string | null {
  let last: string | null = null;
  for (const snapshot of service.snapshots) {
    const at = snapshot.agent?.changed_at;
    if (at && (last === null || Date.parse(at) > Date.parse(last))) last = at;
  }
  return last;
}

/** Opruimen haalt agent-pagina's weg die ClusterForge zo lang niet meer zag (zie backend). */
export const AGENT_CLEANUP_DAYS = 30;

/** Diensten met een ClusterForge-pagina die al `AGENT_CLEANUP_DAYS` niet meer gezien is. */
export function cleanupCandidates(
  services: readonly ServiceSummary[],
  now: number = Date.now(),
): ServiceSummary[] {
  const limit = AGENT_CLEANUP_DAYS * 24 * 60 * 60 * 1000;
  return services.filter((service) =>
    service.snapshots.some((snapshot) => {
      const at = snapshot.agent?.checked_at ? Date.parse(snapshot.agent.checked_at) : NaN;
      return Number.isFinite(at) && now - at > limit;
    }),
  );
}

/** Zo lang mag ClusterForge niets controleren voor we melden dat de koppeling stilvalt. */
export const AGENT_QUIET_MS = 24 * 60 * 60 * 1000;

/**
 * Wanneer ClusterForge voor het laatst iets controleerde, als dat langer dan een dag geleden is:
 * normaal komt elke pagina binnen zes uur terug. `null` = alles goed of geen ClusterForge.
 */
export function agentQuietSince(
  services: readonly ServiceSummary[],
  now: number = Date.now(),
): string | null {
  let last: string | null = null;
  for (const service of services) {
    for (const snapshot of service.snapshots) {
      const at = snapshot.agent?.checked_at;
      if (at && (last === null || Date.parse(at) > Date.parse(last))) last = at;
    }
  }
  return last !== null && now - Date.parse(last) > AGENT_QUIET_MS ? last : null;
}

/** Na zoveel tijd zonder controle door ClusterForge geldt een dienst als "niet meer gezien". */
export const AGENT_STALE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * ClusterForge controleerde deze pagina al drie dagen niet meer: de app is weg uit NPM, de
 * koppeling staat uit of de agent bereikt cssthema niet.
 */
export function agentStale(
  checkedAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!checkedAt) return false;
  const at = Date.parse(checkedAt);
  return Number.isFinite(at) && now - at > AGENT_STALE_MS;
}

/**
 * Filtert op naam en hostnaam (hoofdletterongevoelig) en op "met/zonder snapshot" of "van ClusterForge". Zonder
 * snapshot = geen enkele pagina met een `snapshot.html` (alleen status en screenshots).
 */
interface LinkedTheme {
  slug: string;
  service_id?: string | null;
  published_version?: { created_at: string } | null;
}

/**
 * De dienst van een thema: de gekoppelde (`service_id`), anders zoals de editor hem raadt uit de
 * slug (`alg-npm` of `npm` → `npm.<domein>`).
 */
export function serviceOfTheme(
  theme: LinkedTheme,
  services: readonly ServiceSummary[],
): ServiceSummary | undefined {
  if (theme.service_id) return services.find((service) => service.id === theme.service_id);
  const name = theme.slug.toLowerCase().replace(/^alg-/, "");
  if (!name) return undefined;
  return (
    services.find((service) => service.hostname.toLowerCase().startsWith(`${name}.`)) ??
    services.find((service) => service.slug.toLowerCase().startsWith(name))
  );
}

/**
 * Per dienst de laatste publicatie van een thema voor die dienst, voor de filter "veranderd na
 * publicatie".
 */
export function lastPublishByService(
  themes: readonly LinkedTheme[],
  services: readonly ServiceSummary[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const theme of themes) {
    const at = theme.published_version?.created_at;
    const service = at ? serviceOfTheme(theme, services) : undefined;
    if (!service || !at) continue;
    const known = out.get(service.id);
    if (!known || Date.parse(at) > Date.parse(known)) out.set(service.id, at);
  }
  return out;
}

/** ClusterForge zag de pagina veranderen na de laatste publicatie van een gekoppeld thema. */
export function changedAfterPublish(
  service: ServiceSummary,
  published: ReadonlyMap<string, string>,
): boolean {
  const changed = lastPageChange(service);
  const at = published.get(service.id);
  return !!changed && !!at && Date.parse(changed) > Date.parse(at);
}

/** Waarop de zoekterm zoekt: naam, hostnaam en de node, cluster en app die ClusterForge meegaf. */
function searchTexts(service: ServiceSummary): string[] {
  const texts = [service.name, service.hostname];
  for (const snapshot of service.snapshots) {
    const agent = snapshot.agent;
    if (!agent) continue;
    for (const value of [agent.node, agent.cluster, agent.app]) if (value) texts.push(value);
  }
  return texts;
}

export function filterServices(
  services: readonly ServiceSummary[],
  query: string,
  filter: SnapshotFilter,
  published: ReadonlyMap<string, string> = new Map(),
): ServiceSummary[] {
  const q = query.trim().toLowerCase();
  return services.filter((service) => {
    if (filter === "changed" && !changedAfterPublish(service, published)) return false;
    if (filter === "with" && !hasDocument(service)) return false;
    if (filter === "without" && hasDocument(service)) return false;
    if (filter === "clusterforge" && !fromClusterforge(service)) return false;
    // R17-1: geen gekoppeld of aan de naam herkend thema.
    if (filter === "notheme" && service.themes.length > 0) return false;
    if (!q) return true;
    return searchTexts(service).some((text) => text.toLowerCase().includes(q));
  });
}

/**
 * Hoeveel diensten elke filter toont (zonder zoekterm), voor de aantallen in de knoppen.
 * "changed" telt alleen mee als de thema's geladen zijn (`published` niet leeg); anders `null`.
 */
export function filterCounts(
  services: readonly ServiceSummary[],
  published: ReadonlyMap<string, string> = new Map(),
  withChanged = published.size > 0,
): Record<SnapshotFilter, number | null> {
  const counts = {} as Record<SnapshotFilter, number | null>;
  for (const filter of SNAPSHOT_FILTERS) {
    counts[filter] =
      filter === "changed" && !withChanged
        ? null
        : filterServices(services, "", filter, published).length;
  }
  return counts;
}

// --- sorteren ------------------------------------------------------------------------------

export const SERVICE_SORTS = ["address", "name", "changed", "stale"] as const;
export type ServiceSort = (typeof SERVICE_SORTS)[number];

/** De sortering uit de URL; een onbekende waarde wordt "address" (zoals de server). */
export function parseServiceSort(value: string | null): ServiceSort {
  return (SERVICE_SORTS as readonly string[]).includes(value ?? "")
    ? (value as ServiceSort)
    : "address";
}

/**
 * Laatste verandering van een dienst: wanneer ClusterForge de pagina zag veranderen, anders de
 * opname of import van de nieuwste snapshot. `0` zonder snapshots.
 */
export function lastChange(service: ServiceSummary): number {
  let last = 0;
  const changed = lastPageChange(service);
  if (changed) last = Date.parse(changed) || 0;
  for (const snapshot of service.snapshots) {
    const at = Date.parse(snapshotTime(snapshot).iso);
    if (Number.isFinite(at) && at > last) last = at;
  }
  return last;
}

/**
 * Op adres (zoals de server), op naam, het laatst veranderd eerst, of het langst niet bijgewerkt
 * eerst (R15-8; diensten zonder snapshot achteraan). Gelijke tijden op naam.
 */
export function sortServices(
  services: readonly ServiceSummary[],
  sort: ServiceSort,
): ServiceSummary[] {
  const byName = (a: ServiceSummary, b: ServiceSummary) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  if (sort === "address") return [...services];
  if (sort === "name") return [...services].sort(byName);
  if (sort === "stale") {
    // Zonder snapshot (0) achteraan: daar valt niets opnieuw vast te leggen.
    const key = (service: ServiceSummary) => lastChange(service) || Number.POSITIVE_INFINITY;
    return [...services].sort((a, b) => key(a) - key(b) || byName(a, b));
  }
  return [...services].sort((a, b) => lastChange(b) - lastChange(a) || byName(a, b));
}

// --- status ---------------------------------------------------------------------------------

/**
 * Kleur van de status uit `vastleggen.py`: `ok` groen; een serverfout (`http-5xx`) of `fout`
 * rood; een andere HTTP-fout oranje; een loginscherm (`inlogpagina`, `authentik-login`),
 * `geen-html` en onbekende waarden neutraal grijs.
 */
export function statusTone(status: string | null | undefined): TagTone {
  if (!status) return "default";
  if (status === "ok") return "ok";
  if (status === "fout" || /^http-5\d\d$/.test(status)) return "err";
  if (status === "leeg") return "mid";
  if (/^http-\d+$/.test(status)) return "mid";
  return "default";
}

/**
 * Label van een status: vertaald voor de bekende waarden, anders de waarde zelf (`http-502`
 * blijft `http-502`, zoals in `overzicht.html` van vastleggen.py).
 */
export function statusLabelKey(status: string | null | undefined): MessageKey | null {
  if (!status) return "services.statusNone";
  return STATUS_LABELS[status] ?? null;
}

/** Uitleg bij een status (tooltip); `null` voor onbekende waarden. */
export function statusHintKey(status: string | null | undefined): MessageKey | null {
  if (!status) return null;
  if (/^http-\d+$/.test(status)) return "services.statusHintHttp";
  return STATUS_HINTS[status] ?? null;
}

const STATUS_LABELS: Readonly<Partial<Record<string, MessageKey>>> = {
  ok: "services.statusOk",
  inlogpagina: "services.statusLogin",
  "authentik-login": "services.statusAuthentik",
  "geen-html": "services.statusNotHtml",
  fout: "services.statusError",
  leeg: "services.statusEmpty",
};

const STATUS_HINTS: Readonly<Partial<Record<string, MessageKey>>> = {
  ok: "services.statusHintOk",
  inlogpagina: "services.statusHintLogin",
  "authentik-login": "services.statusHintAuthentik",
  "geen-html": "services.statusHintNotHtml",
  fout: "services.statusHintError",
  leeg: "services.statusHintEmpty",
};

// --- screenshots ----------------------------------------------------------------------------

export const SCREENSHOT_KINDS = ["origineel", "met_thema", "mobiel"] as const;
export type ScreenshotKind = (typeof SCREENSHOT_KINDS)[number];

export const SCREENSHOT_LABELS: Record<ScreenshotKind, MessageKey> = {
  origineel: "services.shotOriginal",
  met_thema: "services.shotThemed",
  mobiel: "services.shotMobile",
};

/** De screenshots die er zijn, in vaste volgorde (origineel, met thema, mobiel). */
export function screenshotsOf(snapshot: SnapshotSummary | undefined): ScreenshotKind[] {
  if (!snapshot) return [];
  return SCREENSHOT_KINDS.filter((kind) => Boolean(snapshot.screenshots[kind]));
}

/** Tijd van de opname, of anders van de import (oude zips hebben geen `vastgelegd`). */
export function snapshotTime(snapshot: SnapshotSummary): { iso: string; captured: boolean } {
  return snapshot.captured_at
    ? { iso: snapshot.captured_at, captured: true }
    : { iso: snapshot.imported_at, captured: false };
}

/** Alleen `http(s)`-URL's als link (de URL komt uit een zip, niet van de gebruiker zelf). */
export function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

// --- uploaden -------------------------------------------------------------------------------

export type CaptureProblem = "type" | "empty" | "tooLarge";

/** Wat er vóór het uploaden al mis is met een bestand (dat dan niet verstuurd wordt). */
export function captureProblem(file: File): CaptureProblem | null {
  if (!file.name.toLowerCase().endsWith(".zip")) return "type";
  if (file.size === 0) return "empty";
  if (file.size > CAPTURE_MAX_BYTES) return "tooLarge";
  return null;
}

/** Sleutel om hetzelfde bestand niet twee keer in de lijst te zetten. */
export function captureFileKey(file: File): string {
  return `${file.name}\u0000${file.size}\u0000${file.lastModified}`;
}

/** De (gefilterde) dienstenlijst als CSV (R10-4), in de volgorde van `services`. */
export function servicesToCsv(services: readonly ServiceSummary[]): string {
  const header = [
    "naam",
    "slug",
    "hostnaam",
    "adres",
    "paginas",
    "van_clusterforge",
    "app",
    "pagina_veranderd",
  ];
  const rows = services.map((service) => [
    service.name,
    service.slug,
    service.hostname,
    service.base_url,
    String(service.snapshots.length),
    fromClusterforge(service) ? "ja" : "nee",
    [...new Set(service.snapshots.map((snapshot) => snapshot.app).filter(Boolean))].join(" "),
    lastPageChange(service) ?? "",
  ]);
  return toCsv(header, rows);
}

// --- versiewissels (V5) ---------------------------------------------------------------------

/** Hoe lang een versiewissel als melding op Dashboard en Services blijft staan. */
export const VERSION_CHANGE_DAYS = 14;

export interface RecentVersionChange {
  service: ServiceSummary;
  from: string;
  to: string;
  at: string;
}

/**
 * Diensten waarvan de app de laatste {@link VERSION_CHANGE_DAYS} dagen een nieuwe versie kreeg
 * (V1), nieuwste eerst. Per dienst één regel: de jongste wissel over al haar pagina's.
 */
export function recentVersionChanges(
  services: ServiceSummary[],
  now: number = Date.now(),
  days: number = VERSION_CHANGE_DAYS,
): RecentVersionChange[] {
  const since = now - days * 24 * 3600 * 1000;
  const out: RecentVersionChange[] = [];
  for (const service of services) {
    let best: RecentVersionChange | null = null;
    for (const snapshot of service.snapshots) {
      const change = snapshot.version_change;
      const at = change?.changed_at;
      if (!change || !at || Date.parse(at) < since) continue;
      if (best === null || Date.parse(at) > Date.parse(best.at)) {
        best = { service, from: change.from_version, to: change.to_version, at };
      }
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
