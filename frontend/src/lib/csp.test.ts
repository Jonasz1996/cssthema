import { afterEach, describe, expect, it } from "vitest";
import { buildSnapshotDocument } from "@/features/editor/preview/snapshot-document";
import { buildPreviewDocument } from "@/features/editor/preview/srcdoc";
import {
  addStyleNonces,
  cspNonce,
  installStyleNonce,
  nonceAttribute,
  prepareSrcdocHtml,
  resetCspNonce,
} from "./csp";

const NONCE = "0123456789abcdef0123456789abcdef";

afterEach(() => {
  resetCspNonce();
  document.head.querySelector('meta[property="csp-nonce"]')?.remove();
});

describe("csp nonce", () => {
  it("leest de nonce uit de meta van Vite, niet de plaatshouder", () => {
    const meta = document.createElement("meta");
    meta.setAttribute("property", "csp-nonce");
    meta.setAttribute("nonce", "__CSP_NONCE__");
    document.head.append(meta);
    expect(cspNonce()).toBe("");
    resetCspNonce();
    meta.setAttribute("nonce", NONCE);
    expect(cspNonce()).toBe(NONCE);
    expect(nonceAttribute()).toBe(` nonce="${NONCE}"`);
  });

  it("zonder nonce verandert er niets", () => {
    resetCspNonce("");
    const html = "<html><head><style>a{}</style></head><body></body></html>";
    expect(prepareSrcdocHtml(html)).toBe(html);
    expect(nonceAttribute()).toBe("");
  });

  it("geeft stijlblokken (ook in templates) de nonce", () => {
    resetCspNonce(NONCE);
    const doc = new DOMParser().parseFromString(
      '<div style="color:red"><style>b{}</style><template><style>c{}</style></template></div>',
      "text/html",
    );
    addStyleNonces(doc);
    expect(doc.querySelector("style")?.getAttribute("nonce")).toBe(NONCE);
    const template = doc.querySelector("template")!;
    expect(template.content.querySelector("style")?.getAttribute("nonce")).toBe(NONCE);
    // style-attributen mogen blijven (style-src-attr).
    expect(doc.querySelector("div")?.getAttribute("style")).toBe("color:red");
    expect(prepareSrcdocHtml("<style>a{}</style>")).toContain(`<style nonce="${NONCE}">`);
  });

  it("preview en snapshot: elk stijl- en scriptblok draagt de nonce", () => {
    resetCspNonce(NONCE);
    const demo = buildPreviewDocument({
      bridgeSource: "/* cssthema preview bridge */",
      bridgeHash: "x",
      lang: "nl",
      title: "t",
      bodyHtml: "<p>hoi</p>",
    });
    const snapshot = buildSnapshotDocument({
      bridgeSource: "/* cssthema preview bridge */",
      bridgeHash: "x",
      title: "t",
      html: "<html><head><style>h{}</style></head><body><style>i{}</style></body></html>",
      stylesheets: ["a{}"],
      stack: { before: [{ name: "alg-kern", css: "b{}" }], after: [] },
    });
    for (const doc of [demo, snapshot]) {
      const blocks = doc.match(/<(style|script)\b[^>]*>/g) ?? [];
      expect(blocks.length).toBeGreaterThan(2);
      for (const tag of blocks) expect(tag).toContain(`nonce="${NONCE}"`);
    }
  });

  it("installStyleNonce zet de nonce op nieuwe stijlblokken", () => {
    resetCspNonce(NONCE);
    installStyleNonce();
    const style = document.createElement("style");
    document.head.appendChild(style);
    expect(style.nonce).toBe(NONCE);
    style.remove();
  });
});
