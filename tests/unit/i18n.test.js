import { describe, expect, it } from "vitest";
import { DICTIONARIES, getTranslator, localeFromAcceptLanguage } from "@/i18n";

// Flattens { a: { b: "x" } } into ["a.b"].
const keysOf = (node, prefix = "") =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string" ? [`${prefix}${key}`] : keysOf(value, `${prefix}${key}.`),
  );
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const lookup = (dict, key) => key.split(".").reduce((node, part) => node[part], dict);

describe("dictionaries", () => {
  const en = keysOf(DICTIONARIES.en).sort();
  const fr = keysOf(DICTIONARIES.fr).sort();

  it("FR and EN have exactly the same keys", () => {
    expect(fr).toEqual(en);
  });

  it("no translation is empty and placeholders match", () => {
    for (const key of en) {
      expect(lookup(DICTIONARIES.en, key).trim(), key).not.toBe("");
      expect(lookup(DICTIONARIES.fr, key).trim(), key).not.toBe("");
      expect(placeholders(lookup(DICTIONARIES.fr, key)), key).toEqual(placeholders(lookup(DICTIONARIES.en, key)));
    }
  });
});

describe("translator", () => {
  it("fills placeholders", () => {
    expect(getTranslator("fr")("login.demoPassword", { password: "x" })).toBe("Mot de passe de démo : x");
  });

  it("throws on a missing key instead of showing raw text", () => {
    expect(() => getTranslator("en")("login.nope")).toThrow("Missing translation: login.nope");
  });

  it("reads the browser language, falling back to English", () => {
    expect(localeFromAcceptLanguage("fr-MA,fr;q=0.9,en;q=0.8")).toBe("fr");
    expect(localeFromAcceptLanguage("ar-MA,en;q=0.5")).toBe("en");
    expect(localeFromAcceptLanguage("de-DE")).toBe("en");
    expect(localeFromAcceptLanguage(null)).toBe("en");
  });
});
