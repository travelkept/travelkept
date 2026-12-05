import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { labelLanguages } from "./index";

// spec/features/map.md, "Map provider", "Labels in the device's language": place names show in
// the device's language where the map has a name in it, otherwise in the place's own name. The
// chain lists the map's name fields to try, in order, ending with the place's own name.

describe("labelLanguages", () => {
  it("tries Traditional Chinese, then any Chinese, then the local name on a phone set to zh-TW", () => {
    expect(labelLanguages("zh-TW")).toEqual(["name:zh-Hant", "name:zh", "name"]);
  });

  it("tries Japanese, then the local name, for ja", () => {
    expect(labelLanguages("ja")).toEqual(["name:ja", "name"]);
  });

  it("drops the region for a language the map names without one, as en-US", () => {
    expect(labelLanguages("en-US")).toEqual(["name:en", "name"]);
  });

  it("labels places in their own names for a locale that cannot be read", () => {
    expect(labelLanguages("not a locale!")).toEqual(["name"]);
  });

  it("starts with the device's language and always ends with the place's own name, once", () => {
    const language = fc.constantFrom("en", "fr", "de", "ko", "es", "it", "th");
    const region = fc.option(fc.constantFrom("US", "GB", "FR", "DE", "KR", "MX", "TH"), { nil: undefined });
    fc.assert(
      fc.property(language, region, (lang, reg) => {
        const chain = labelLanguages(reg ? `${lang}-${reg}` : lang);
        expect(chain[0]).toBe(`name:${lang}`);
        expect(chain.at(-1)).toBe("name");
        expect(new Set(chain).size).toBe(chain.length);
      }),
    );
  });
});
