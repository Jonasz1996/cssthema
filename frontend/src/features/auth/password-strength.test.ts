import { describe, expect, it } from "vitest";
import { isCommonPassword, passwordAccepted, passwordLevel } from "./password-strength";

describe("passwordLevel", () => {
  it("volgt de regels van de server", () => {
    expect(passwordLevel("")).toBe("leeg");
    expect(passwordLevel("kort")).toBe("te-kort");
    expect(passwordLevel("aaaaaaaaaaaa")).toBe("te-eenvoudig");
    expect(passwordLevel("Wachtwoord2024!")).toBe("bekend");
    expect(passwordLevel("welkomwelkom")).toBe("bekend");
    expect(passwordLevel("tafel lamp")).toBe("redelijk");
    expect(passwordLevel("Tafel-Lamp-42")).toBe("sterk");
    expect(passwordLevel("paarse tafel bij de lamp")).toBe("sterk");
  });

  it("aanvaardt alleen redelijk en sterk", () => {
    expect(passwordAccepted("redelijk")).toBe(true);
    expect(passwordAccepted("bekend")).toBe(false);
  });

  it("herkent veelgebruikte wachtwoorden met cijfers en hoofdletters rondom", () => {
    expect(isCommonPassword("Azertyuiop123")).toBe(true);
    expect(isCommonPassword("blauwe-fiets")).toBe(false);
  });
});
