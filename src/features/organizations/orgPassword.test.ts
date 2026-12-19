import { describe, expect, it } from "vitest";
import { generateOrgUserPassword, passwordsMatch } from "./orgPassword";

describe("orgPassword", () => {
  it("génère un mot de passe d'au moins 8 caractères", () => {
    const password = generateOrgUserPassword();
    expect(password.length).toBeGreaterThanOrEqual(8);
    expect(password).not.toMatch(/\s/);
  });

  it("exige une confirmation identique", () => {
    expect(passwordsMatch("DiagPass99", "DiagPass99")).toBe(true);
    expect(passwordsMatch("DiagPass99", "autre")).toBe(false);
    expect(passwordsMatch("", "")).toBe(false);
  });
});
