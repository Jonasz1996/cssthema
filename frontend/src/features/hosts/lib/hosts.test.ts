import { describe, expect, it } from "vitest";
import { makeHost, makeHostCheck, makeHostHealth } from "@/api/testing/fixtures";
import {
  hostnamesText,
  filterHosts,
  hostsToCsv,
  BULK_CHOICES,
  brokenByUpdate,
  bulkRequest,
  colorVariantOf,
  healthLabelKey,
  hasProblem,
  healthSummary,
  lightModeOf,
  nextLightMode,
  withColorVariant,
  withLightMode,
} from "./hosts";

describe("healthSummary", () => {
  it("telt eigen koppelingen en diensten, niet *, uitgesloten, uitgeschakelde of alleen geladen", () => {
    const summary = healthSummary([
      makeHostHealth({ hostname: "*", level: "error" }),
      makeHostHealth({ hostname: "a.example", level: "ok" }),
      makeHostHealth({ hostname: "b.example", level: "warn" }),
      makeHostHealth({ hostname: "c.example", level: "error" }),
      makeHostHealth({
        hostname: "d.example",
        level: "unknown",
        check: makeHostCheck({ level: "unknown", code: "login" }),
      }),
      makeHostHealth({ hostname: "e.example", level: "unknown" }),
      makeHostHealth({ hostname: "off.example", enabled: false, level: "error" }),
      makeHostHealth({ hostname: "dash.example", excluded: true, level: "error" }),
      makeHostHealth({ hostname: "seen.example", bound: false, level: "error" }),
      makeHostHealth({ hostname: "svc.example", bound: false, service: true, level: "error" }),
    ]);
    expect(summary).toEqual({ ok: 1, login: 1, warn: 1, error: 2, unchecked: 1 });
  });

  it("is leeg zonder gegevens", () => {
    expect(healthSummary(undefined)).toEqual({
      ok: 0,
      login: 0,
      warn: 0,
      error: 0,
      unchecked: 0,
    });
  });
});

describe("healthLabelKey", () => {
  it("het vaste blok: actief of verouderd", () => {
    const active = makeHostCheck({ code: "per_app_rule", level: "ok" });
    const outdated = makeHostCheck({ code: "per_app_rule", level: "warn" });
    expect(healthLabelKey(makeHostHealth({ check: active }))).toBe("hosts.checkPerAppRule");
    expect(healthLabelKey(makeHostHealth({ check: outdated }))).toBe("hosts.checkPerAppOutdated");
  });

  it("een stapel met lint: nakijken, tenzij de controle zelf iets meldt (Z5)", () => {
    const lint = [{ code: "scanlijnen" as const, style: "oud", detail: "" }];
    const ok = makeHostCheck({ code: "ok", level: "ok" });
    const bad = makeHostCheck({ code: "no_rule", level: "error" });
    expect(healthLabelKey(makeHostHealth({ lint, check: ok }))).toBe("hosts.levelLint");
    expect(healthLabelKey(makeHostHealth({ lint }))).toBe("hosts.levelLint");
    expect(healthLabelKey(makeHostHealth({ lint, check: bad }))).not.toBe("hosts.levelLint");
  });

  it("een app-update die het thema breekt gaat voor de code van de controle", () => {
    const drift = {
      status: "broken" as const,
      missing: [".login-box"],
      checked_tokens: 3,
      fingerprint: "b",
      baseline_fingerprint: "a",
    };
    expect(healthLabelKey(makeHostHealth({ check: makeHostCheck({ drift }) }))).toBe(
      "hosts.driftBroken",
    );
    expect(
      healthLabelKey(
        makeHostHealth({ check: makeHostCheck({ drift: { ...drift, status: "updated" } }) }),
      ),
    ).toBe("hosts.driftUpdated");
  });

  it("uitgesloten gaat voor alles, nooit (recent) geladen voor login of geen controle", () => {
    expect(healthLabelKey(makeHostHealth({ excluded: true, check: makeHostCheck() }))).toBe(
      "hosts.statusExcluded",
    );
    expect(healthLabelKey(makeHostHealth({ stale: true }))).toBe("hosts.levelStale");
    expect(
      healthLabelKey(
        makeHostHealth({
          stale: true,
          check: makeHostCheck({ level: "unknown", code: "login" }),
        }),
      ),
    ).toBe("hosts.levelStale");
    // Een echte bevinding van de controle zegt meer dan "niet geladen".
    expect(
      healthLabelKey(
        makeHostHealth({ stale: true, check: makeHostCheck({ level: "warn", code: "no_rule" }) }),
      ),
    ).toBe("hosts.checkNoRule");
  });
});

describe("bulkRequest", () => {
  it("zet de keuze om naar action en kind, met getrimde namen", () => {
    expect(bulkRequest("add-scripts", ["a.example"], " klok ", "x")).toEqual({
      hostnames: ["a.example"],
      action: "add",
      kind: "scripts",
      name: "klok",
      replacement: null,
    });
    expect(bulkRequest("replace-styles", null, "nord", " dracula ")).toEqual({
      hostnames: null,
      action: "replace",
      kind: "styles",
      name: "nord",
      replacement: "dracula",
    });
  });

  it("aan/uit zonder namen", () => {
    expect(bulkRequest("enable", ["*"], "nord", "x")).toEqual({
      hostnames: ["*"],
      action: "enable",
      kind: "styles",
    });
  });

  it("biedt elke actie aan, voor thema's en scripts", () => {
    expect(BULK_CHOICES.map((choice) => choice.value)).toEqual([
      "add-styles",
      "remove-styles",
      "replace-styles",
      "add-scripts",
      "remove-scripts",
      "replace-scripts",
      "enable",
      "disable",
    ]);
  });
});

describe("brokenByUpdate", () => {
  it("geeft alleen hosts met een gebroken thema", () => {
    const drift = {
      status: "broken" as const,
      missing: [".a"],
      checked_tokens: 1,
      fingerprint: "b",
      baseline_fingerprint: "a",
    };
    expect(
      brokenByUpdate([
        makeHostHealth({ hostname: "a.example", check: makeHostCheck({ drift }) }),
        makeHostHealth({
          hostname: "b.example",
          check: makeHostCheck({ drift: { ...drift, status: "updated" } }),
        }),
        makeHostHealth({ hostname: "c.example" }),
      ]),
    ).toEqual(["a.example"]);
  });
});

describe("licht/donker per host (R2-9)", () => {
  it("leest de stand en wisselt donker → toestel → licht → donker", () => {
    expect(lightModeOf(["algemeen-kern", "huisstijl"])).toBe("uit");
    expect(lightModeOf(["huisstijl", "alg-var-auto"])).toBe("auto");
    expect(lightModeOf(["alg-var-licht"])).toBe("licht");
    expect(nextLightMode("uit")).toBe("auto");
    expect(nextLightMode("auto")).toBe("licht");
    expect(nextLightMode("licht")).toBe("uit");
  });

  it("zet de variant als laatste en haalt hem weer weg", () => {
    expect(withLightMode(["alg-var-auto", "huisstijl", "hs-npm"], "licht")).toEqual([
      "huisstijl",
      "hs-npm",
      "alg-var-licht",
    ]);
    expect(withLightMode(["huisstijl", "alg-var-licht"], "uit")).toEqual(["huisstijl"]);
  });
});

describe("hasProblem (R3-3)", () => {
  it("telt waarschuwingen, fouten en een gebroken thema; niet wat uit staat", () => {
    expect(hasProblem(makeHostHealth({ level: "error" }))).toBe(true);
    expect(hasProblem(makeHostHealth({ level: "warn" }))).toBe(true);
    expect(hasProblem(makeHostHealth({ level: "ok" }))).toBe(false);
    expect(hasProblem(makeHostHealth({ level: "error", enabled: false }))).toBe(false);
    expect(hasProblem(makeHostHealth({ level: "error", excluded: true }))).toBe(false);
    expect(hasProblem(undefined)).toBe(false);
    const broken = makeHostHealth({
      level: "ok",
      check: makeHostCheck({
        drift: {
          status: "broken",
          missing: [".login-box"],
          checked_tokens: 3,
          fingerprint: "b",
          baseline_fingerprint: "a",
        },
      }),
    });
    expect(hasProblem(broken)).toBe(true);
  });
});

describe("kleurvariant per host (R3-4)", () => {
  it("leest en zet de variant vóór een lichte variant", () => {
    expect(colorVariantOf(["huisstijl", "alg-var-nord"])).toBe("nord");
    expect(colorVariantOf(["alg-var-auto"])).toBeNull();
    expect(withColorVariant(["huisstijl", "alg-var-nord", "alg-var-auto"], "dracula")).toEqual([
      "huisstijl",
      "alg-var-dracula",
      "alg-var-auto",
    ]);
    expect(withColorVariant(["huisstijl"], "gruvbox")).toEqual(["huisstijl", "alg-var-gruvbox"]);
    expect(withColorVariant(["alg-var-oceaan", "x"], null)).toEqual(["x"]);
  });

  it("geeft een eigen thema de eigen-var-variant", () => {
    expect(colorVariantOf(["eigen-vaultx", "eigen-var-tokyonight"])).toBe("tokyonight");
    expect(withColorVariant(["eigen-vaultx"], "matrix")).toEqual([
      "eigen-vaultx",
      "eigen-var-matrix",
    ]);
    expect(withColorVariant(["eigen-media", "eigen-var-nord"], "sakura")).toEqual([
      "eigen-media",
      "eigen-var-sakura",
    ]);
    expect(withColorVariant(["eigen-media", "eigen-var-nord"], null)).toEqual(["eigen-media"]);
  });
});

describe("hostsToCsv", () => {
  it("geeft een kop en één regel per host, met ; en status", () => {
    const csv = hostsToCsv(
      [
        makeHost({
          hostname: "jellyfin.example",
          styles: ["algemeen", "alg-jellyfin"],
          note: "media",
        }),
        makeHost({ hostname: "uit.example", enabled: false, styles: [], scripts: [] }),
      ],
      (name) =>
        name === "jellyfin.example"
          ? makeHostHealth({ hostname: name, level: "ok", last_seen: "2026-11-30T20:00:00Z" })
          : undefined,
    );
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe("host;aan;status;themas;scripts;notitie;laatst_gezien");
    expect(lines[1]).toMatch(
      /^jellyfin\.example;ja;ok;algemeen alg-jellyfin;.*;media;2026-11-30T20:00:00Z$/,
    );
    expect(lines[2]).toBe("uit.example;nee;unknown;;;;");
  });

  it("zet velden met ; of aanhalingstekens tussen quotes en neutraliseert formules", () => {
    const csv = hostsToCsv(
      [makeHost({ hostname: "a.example", note: '=1+1; "x"' })],
      () => undefined,
    );
    expect(csv).toContain(`"'=1+1; ""x"""`);
  });
});

describe("filterHosts op thema en script (R8-7)", () => {
  it("vindt hosts op de naam van een thema of script", () => {
    const hosts = [
      makeHost({ hostname: "jellyfin.example", styles: ["algemeen", "alg-jellyfin"], scripts: [] }),
      makeHost({ hostname: "proxmox.example", styles: ["algemeen"], scripts: ["netwerk"] }),
    ];
    expect(filterHosts(hosts, "alg-jelly", "Standaard").map((h) => h.hostname)).toEqual([
      "jellyfin.example",
    ]);
    expect(filterHosts(hosts, "NETWERK", "Standaard").map((h) => h.hostname)).toEqual([
      "proxmox.example",
    ]);
  });
});

describe("hostnamesText (R14-6)", () => {
  it("één hostnaam per regel, zonder de standaardhost", () => {
    expect(
      hostnamesText([
        { hostname: "grafana.example" },
        { hostname: "*" },
        { hostname: "pve.example" },
      ]),
    ).toBe("grafana.example\npve.example");
    expect(hostnamesText([])).toBe("");
  });
});
