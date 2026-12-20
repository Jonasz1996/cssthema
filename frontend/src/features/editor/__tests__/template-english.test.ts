import { describe, expect, it } from "vitest";
import { toEnglish } from "../template/english";
import { generateTemplate } from "../template/generate";

const PAGE = `<!doctype html><html><head><style>
  body { background-color: rgb(20, 20, 20); color: rgb(229, 229, 229); }
  header { background-color: rgb(40, 40, 40); }
  .alert { background-color: rgb(120, 20, 20); }
</style></head><body><header>Kop</header><main><p>Tekst</p><div class="alert">!</div>
<div class="alert">!</div></main></body></html>`;

function render(language?: string) {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const target = frame.contentDocument!;
  target.open();
  target.write(PAGE);
  target.close();
  const view = frame.contentWindow!;
  return generateTemplate({
    document: target,
    getStyle: (element) => view.getComputedStyle(element),
    source: "test · pagina",
    date: "2026-10-20",
    language,
  });
}

describe("CSS-template in het Engels", () => {
  it("blijft Nederlands zonder taal of met nl", () => {
    expect(render()).toContain("--tpl-achtergrond:");
    expect(render("nl")).toContain("/* Basis: de elementen van de pagina */");
  });

  it("vertaalt commentaar, omschrijvingen en namen", () => {
    const css = render("en");
    expect(css).toContain("/* CSS template from test · pagina (2026-10-20)");
    expect(css).toContain("--tpl-background:");
    expect(css).toContain("/* page background */");
    expect(css).toContain("/* Base: the elements of the page */");
    expect(css).not.toMatch(/--tpl-(achtergrond|tekst|gedempt|kleur-)/);
    expect(css).not.toContain("Pas alleen de kleuren");
  });

  it("lijnt de :root-regels opnieuw uit", () => {
    const css = toEnglish(
      [
        ":root {",
        "  --tpl-achtergrond: #fff; /* achtergrond van de pagina */",
        "  --tpl-kleur-1:     #f00; /* o.a. .alert */",
        "}",
      ].join("\n"),
    );
    expect(css).toContain("  --tpl-background: #fff; /* page background */");
    expect(css).toContain("  --tpl-color-1:    #f00; /* e.g. .alert */");
  });
});
