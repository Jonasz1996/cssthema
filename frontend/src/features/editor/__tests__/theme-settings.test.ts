import { describe, expect, it } from "vitest";
import { makeTheme, testId } from "@/api/testing/fixtures";
import { addTag, suggestTags, themeSettingsForm, themeSettingsPatch } from "../lib/theme-settings";

const theme = makeTheme({
  name: "Proxmox",
  slug: "proxmox",
  description: "Donker",
  palette_id: testId(5),
});

describe("themeSettingsPatch", () => {
  it("sends nothing for an untouched form", () => {
    expect(themeSettingsPatch(theme, themeSettingsForm(theme))).toEqual({});
    const bare = makeTheme({ description: null, palette_id: null });
    expect(themeSettingsPatch(bare, themeSettingsForm(bare))).toEqual({});
  });

  it("sends only the changed fields, trimmed", () => {
    const form = { ...themeSettingsForm(theme), name: " Proxmox Nord ", slug: " proxmox-nord " };
    expect(themeSettingsPatch(theme, form)).toEqual({ name: "Proxmox Nord", slug: "proxmox-nord" });
    expect(
      themeSettingsPatch(theme, { ...themeSettingsForm(theme), paletteId: testId(6) }),
    ).toEqual({ palette_id: testId(6) });
  });

  it("empties description and palette with null; spaces alone are no change", () => {
    const form = { ...themeSettingsForm(theme), description: "   ", paletteId: "" };
    expect(themeSettingsPatch(theme, form)).toEqual({ description: null, palette_id: null });
    expect(
      themeSettingsPatch(theme, { ...themeSettingsForm(theme), description: " Donker " }),
    ).toEqual({});
  });

  it("an empty name or slug leaves the field as it is", () => {
    expect(themeSettingsPatch(theme, { ...themeSettingsForm(theme), name: " ", slug: "" })).toEqual(
      {},
    );
  });

  it("leest tags met komma's en stuurt ze alleen als ze veranderden (R8-6)", () => {
    const tagged = { ...theme, tags: ["media"] };
    expect(themeSettingsPatch(tagged, themeSettingsForm(tagged))).toEqual({});
    expect(
      themeSettingsPatch(tagged, {
        ...themeSettingsForm(tagged),
        tags: "#Media,  licht  thema , media",
      }),
    ).toEqual({ tags: ["media", "licht thema"] });
    expect(themeSettingsPatch(tagged, { ...themeSettingsForm(tagged), tags: "" })).toEqual({
      tags: [],
    });
  });
});

describe("suggestTags en addTag (R9-6)", () => {
  const themes = [{ tags: ["media", "licht"] }, { tags: ["media"] }, { tags: ["netwerk"] }];

  it("stelt de meest gebruikte tags voor die nog niet in het veld staan", () => {
    expect(suggestTags(themes, "")).toEqual(["media", "licht", "netwerk"]);
    expect(suggestTags(themes, "media, ")).toEqual(["licht", "netwerk"]);
    expect(suggestTags(themes, "media")).toEqual(["licht", "netwerk"]);
  });

  it("filtert op wat je na de laatste komma typt", () => {
    expect(suggestTags(themes, "licht, ne")).toEqual(["netwerk"]);
    expect(suggestTags(themes, "x, m")).toEqual(["media"]);
  });

  it("vervangt het begonnen woord en zet een komma klaar", () => {
    expect(addTag("licht, ne", "netwerk")).toBe("licht, netwerk, ");
    expect(addTag("", "media")).toBe("media, ");
    expect(addTag("licht", "media")).toBe("licht, media, ");
  });
});
