import { describe, expect, it } from "vitest";
import { makeServiceSummary, makeSnapshotSummary } from "@/api/testing/fixtures";
import {
  servicesToCsv,
  agentQuietSince,
  CAPTURE_MAX_BYTES,
  captureProblem,
  cleanupCandidates,
  filterCounts,
  filterServices,
  lastPublishByService,
  safeHttpUrl,
  screenshotsOf,
  statusHintKey,
  statusLabelKey,
  statusTone,
  parseServiceSort,
  sortServices,
  recentVersionChanges,
} from "./services";

describe("services", () => {
  it.each([
    ["ok", "ok"],
    ["inlogpagina", "default"],
    ["authentik-login", "default"],
    ["geen-html", "default"],
    ["http-502", "err"],
    ["http-500", "err"],
    ["fout", "err"],
    ["http-404", "mid"],
    ["leeg", "mid"],
    ["iets-nieuws", "default"],
    [null, "default"],
  ] as const)("statusTone(%s) = %s", (status, tone) => {
    expect(statusTone(status)).toBe(tone);
  });

  it("vertaalt bekende statussen en laat de rest zoals hij is", () => {
    expect(statusLabelKey("inlogpagina")).toBe("services.statusLogin");
    expect(statusLabelKey("leeg")).toBe("services.statusEmpty");
    expect(statusLabelKey("http-502")).toBeNull();
    expect(statusLabelKey(null)).toBe("services.statusNone");
    expect(statusHintKey("http-502")).toBe("services.statusHintHttp");
    expect(statusHintKey("iets-nieuws")).toBeNull();
  });

  it("filtert op naam, hostnaam en met of zonder snapshot", () => {
    const proxmox = makeServiceSummary({ name: "Proxmox", hostname: "pve.example" });
    const vault = makeServiceSummary({
      name: "Vaultwarden",
      hostname: "vault.example",
      snapshots: [makeSnapshotSummary({ has_document: false })],
    });
    const empty = makeServiceSummary({ name: "Leeg", hostname: "leeg.example", snapshots: [] });
    const all = [proxmox, vault, empty];
    expect(filterServices(all, " PVE ", "all")).toEqual([proxmox]);
    expect(filterServices(all, "proxmox", "all")).toEqual([proxmox]);
    expect(filterServices(all, "", "with")).toEqual([proxmox]);
    expect(filterServices(all, "", "without")).toEqual([vault, empty]);
    expect(filterServices(all, "vault", "with")).toEqual([]);
  });

  it("zoekt ook op node, cluster en app van ClusterForge", () => {
    const agent = {
      system: "clusterforge",
      app: "Jellyfin",
      app_version: "10.10",
      node: "pve2",
      cluster: "thuis",
      path: "/",
      checked_at: null,
      changed_at: null,
    };
    const media = makeServiceSummary({
      name: "Media",
      hostname: "media.example",
      snapshots: [makeSnapshotSummary({ agent })],
    });
    const other = makeServiceSummary({ name: "Ander", hostname: "ander.example" });
    expect(filterServices([media, other], "PVE2", "all")).toEqual([media]);
    expect(filterServices([media, other], "thuis", "all")).toEqual([media]);
    expect(filterServices([media, other], "jellyfin", "all")).toEqual([media]);
  });

  it("telt per filter, en 'changed' alleen met geladen thema's", () => {
    const proxmox = makeServiceSummary({ name: "Proxmox", hostname: "pve.example" });
    const empty = makeServiceSummary({ name: "Leeg", hostname: "leeg.example", snapshots: [] });
    const counts = filterCounts([proxmox, empty]);
    expect(counts).toMatchObject({ all: 2, with: 1, without: 1, clusterforge: 0 });
    expect(counts.changed).toBeNull();
    expect(filterCounts([proxmox, empty], new Map(), true).changed).toBe(0);
  });

  it("screenshots in vaste volgorde, alleen die er zijn", () => {
    const snapshot = makeSnapshotSummary({ screenshots: { mobiel: "/m", origineel: "/o" } });
    expect(screenshotsOf(snapshot)).toEqual(["origineel", "mobiel"]);
    expect(screenshotsOf(undefined)).toEqual([]);
  });

  it("controleert een bestand vóór het uploaden", () => {
    const file = (name: string, size: number) =>
      Object.defineProperty(new File(["x"], name), "size", { value: size });
    expect(captureProblem(file("deel1.ZIP", 10))).toBeNull();
    expect(captureProblem(file("deel1.tar", 10))).toBe("type");
    expect(captureProblem(file("deel1.zip", 0))).toBe("empty");
    expect(captureProblem(file("deel1.zip", CAPTURE_MAX_BYTES + 1))).toBe("tooLarge");
  });

  it("linkt alleen naar http(s)", () => {
    expect(safeHttpUrl("https://pve.example:8006/")).toBe("https://pve.example:8006/");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("geen url")).toBeNull();
  });

  it("vindt diensten met een ClusterForge-pagina die 30 dagen niet meer gezien is", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const agent = (checked: string) =>
      makeSnapshotSummary({
        agent: {
          system: "clusterforge",
          app: null,
          app_version: null,
          node: null,
          cluster: null,
          path: "/",
          checked_at: checked,
          changed_at: checked,
        },
      });
    const old = makeServiceSummary({
      hostname: "oud.example",
      snapshots: [agent("2026-10-01T00:00:00Z")],
    });
    const fresh = makeServiceSummary({
      hostname: "vers.example",
      snapshots: [agent("2026-11-25T00:00:00Z")],
    });
    const manual = makeServiceSummary({
      hostname: "hand.example",
      snapshots: [makeSnapshotSummary()],
    });
    expect(cleanupCandidates([old, fresh, manual], now).map((s) => s.hostname)).toEqual([
      "oud.example",
    ]);
  });

  it("meldt een stille ClusterForge pas na een dag zonder enige controle", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const checked = (at: string) =>
      makeServiceSummary({
        snapshots: [
          makeSnapshotSummary({
            agent: {
              system: "clusterforge",
              app: null,
              app_version: null,
              node: null,
              cluster: null,
              path: "/",
              checked_at: at,
              changed_at: at,
            },
          }),
        ],
      });
    const yesterday = checked("2026-11-30T08:00:00Z");
    const today = checked("2026-12-01T09:00:00Z");
    expect(agentQuietSince([yesterday], now)).toBe("2026-11-30T08:00:00Z");
    expect(agentQuietSince([yesterday, today], now)).toBeNull();
    expect(agentQuietSince([makeServiceSummary()], now)).toBeNull();
  });

  it("filtert op diensten waarvan de pagina veranderde na de laatste publicatie", () => {
    const agent = (changed_at: string) =>
      makeSnapshotSummary({
        agent: {
          system: "clusterforge",
          app: null,
          app_version: null,
          node: null,
          cluster: null,
          path: "/",
          checked_at: changed_at,
          changed_at,
        },
      });
    const npm = makeServiceSummary({ snapshots: [agent("2026-11-30T12:00:00Z")] });
    const pve = makeServiceSummary({ snapshots: [agent("2026-11-20T12:00:00Z")] });
    const loose = makeServiceSummary({ snapshots: [agent("2026-11-30T12:00:00Z")] });
    const at = (created_at: string) => ({ created_at });
    const published = lastPublishByService(
      [
        { slug: "a", service_id: npm.id, published_version: at("2026-11-29T08:00:00Z") },
        { slug: "b", service_id: npm.id, published_version: at("2026-11-01T08:00:00Z") },
        { slug: "c", service_id: pve.id, published_version: at("2026-11-29T08:00:00Z") },
        { slug: "d", service_id: loose.id, published_version: null },
      ],
      [npm, pve, loose],
    );
    expect(published.get(npm.id)).toBe("2026-11-29T08:00:00Z");
    expect(filterServices([npm, pve, loose], "", "changed", published)).toEqual([npm]);

    // Zonder koppeling: de dienst geraden uit de slug, zoals in de editor.
    const named = makeServiceSummary({ hostname: "kuma.example.be" });
    const guessed = lastPublishByService(
      [{ slug: "alg-kuma", published_version: at("2026-11-29T08:00:00Z") }],
      [npm, named],
    );
    expect([...guessed.keys()]).toEqual([named.id]);
  });
});

describe("sortServices", () => {
  const snap = (iso: string, changed?: string) =>
    makeSnapshotSummary({
      captured_at: iso,
      agent: changed ? { system: "clusterforge", changed_at: changed } : null,
    });
  const a = makeServiceSummary({
    id: "a",
    name: "Beta",
    snapshots: [snap("2026-11-01T00:00:00Z")],
  });
  const b = makeServiceSummary({
    id: "b",
    name: "alpha",
    snapshots: [snap("2026-10-01T00:00:00Z", "2026-11-20T00:00:00Z")],
  });
  const c = makeServiceSummary({ id: "c", name: "Gamma", snapshots: [] });

  it("laat de volgorde van de server staan op adres", () => {
    expect(sortServices([a, c, b], "address").map((s) => s.id)).toEqual(["a", "c", "b"]);
  });

  it("sorteert op naam zonder op hoofdletters te letten", () => {
    expect(sortServices([a, c, b], "name").map((s) => s.id)).toEqual(["b", "a", "c"]);
  });

  it("zet het laatst veranderd eerst; een ClusterForge-verandering telt mee", () => {
    expect(sortServices([a, c, b], "changed").map((s) => s.id)).toEqual(["b", "a", "c"]);
  });

  it("zet het langst niet bijgewerkt eerst, zonder snapshot achteraan (R15-8)", () => {
    expect(sortServices([c, b, a], "stale").map((s) => s.id)).toEqual(["a", "b", "c"]);
    expect(parseServiceSort("stale")).toBe("stale");
  });

  it("filtert op diensten zonder thema (R17-1)", () => {
    const themed = { ...a, themes: [{ id: "t", slug: "beta", name: "Beta", by_name: true }] };
    expect(filterServices([themed, c], "", "notheme").map((s) => s.id)).toEqual(["c"]);
  });

  it("leest de sortering uit de URL", () => {
    expect(parseServiceSort("changed")).toBe("changed");
    expect(parseServiceSort("x")).toBe("address");
    expect(parseServiceSort(null)).toBe("address");
  });
});

describe("servicesToCsv (R10-4)", () => {
  it("geeft een kop en één regel per dienst", () => {
    const csv = servicesToCsv([
      makeServiceSummary({
        name: "Proxmox; cluster",
        slug: "pve",
        hostname: "pve.example",
        snapshots: [],
      }),
    ]);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe("naam;slug;hostnaam;adres;paginas;van_clusterforge;app;pagina_veranderd");
    expect(lines[1]).toMatch(/^"Proxmox; cluster";pve;pve\.example;[^;]*;0;nee;;$/);
  });
});

describe("recentVersionChanges (V5)", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  const change = (to: string, at: string) => ({
    from_version: "7.4.2",
    to_version: to,
    changed_at: at,
  });

  it("geeft per dienst de jongste wissel van de laatste 14 dagen, nieuwste eerst", () => {
    const zabbix = makeServiceSummary({
      name: "Zabbix",
      snapshots: [
        makeSnapshotSummary({ version_change: change("8.0.0", "2026-12-05T10:00:00Z") }),
        makeSnapshotSummary({ version_change: change("7.9.0", "2026-12-01T10:00:00Z") }),
      ],
    });
    const proxmox = makeServiceSummary({
      name: "Proxmox",
      snapshots: [makeSnapshotSummary({ version_change: change("9.1", "2026-12-06T08:00:00Z") })],
    });
    const old = makeServiceSummary({
      snapshots: [makeSnapshotSummary({ version_change: change("1.0", "2026-11-01T08:00:00Z") })],
    });
    const none = makeServiceSummary({ snapshots: [makeSnapshotSummary()] });
    const found = recentVersionChanges([zabbix, proxmox, old, none], now);
    expect(found.map((c) => [c.service.name, c.to])).toEqual([
      ["Proxmox", "9.1"],
      ["Zabbix", "8.0.0"],
    ]);
  });
});
