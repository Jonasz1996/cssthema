import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Field, PasswordInput } from "@/components/ui";

describe("PasswordInput (R8-5)", () => {
  it("toont en verbergt het wachtwoord met een knop", () => {
    render(
      <Field label="Wachtwoord">
        <PasswordInput defaultValue="geheim" />
      </Field>,
    );
    const input = screen.getByLabelText("Wachtwoord", { exact: true });
    expect(input).toHaveAttribute("type", "password");
    const toggle = screen.getByRole("button", { name: "Wachtwoord tonen" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(toggle);
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Wachtwoord verbergen" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
