import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { chosenLanguage, htmlLang, interfaceLanguage, previewFromAddress, type Language, type LanguageChoice } from "./language";

// spec/platform.md, "The interface language": the device's languages, in their order of
// preference; the first of them the app speaks decides, and English when none is spoken.
describe("interfaceLanguage", () => {
  it.each<[readonly string[], Language]>([
    // Traditional Chinese: the Hant script, or no script and TW, HK or MO, or bare "zh".
    [["zh-TW"], "zh-Hant"],
    [["zh-Hant-HK"], "zh-Hant"],
    [["zh-HK"], "zh-Hant"],
    [["zh-MO"], "zh-Hant"],
    [["zh"], "zh-Hant"],
    // No script and any region other than CN, SG and MY is Traditional too.
    [["zh-US"], "zh-Hant"],
    // The script wins over the region.
    [["zh-Hant-CN"], "zh-Hant"],
    [["zh-Hans-TW"], "en"],
    // Simplified Chinese is not spoken yet and is passed over (open-questions.md, "Simplified Chinese").
    [["zh-Hans"], "en"],
    [["zh-CN"], "en"],
    [["zh-SG"], "en"],
    [["zh-MY"], "en"],
    // "A device listing English before Chinese gets English."
    [["en-US", "zh-TW"], "en"],
    // "One listing Japanese, then Chinese for Taiwan, gets Chinese."
    [["ja", "zh-TW"], "zh-Hant"],
    // "One listing Chinese for mainland China, then for Taiwan, gets Chinese."
    [["zh-CN", "zh-TW"], "zh-Hant"],
    // "When none of the device's languages is spoken, it is English."
    [["ja"], "en"],
    [[], "en"],
  ])("gives %j the interface in %s", (device, language) => {
    expect(interfaceLanguage(device)).toBe(language);
  });

  it.each(["en", "en-GB", "en-AU", "en-IN"])("gives English in any region, %s, even with Chinese listed after it", (english) => {
    expect(interfaceLanguage([english, "zh-TW"])).toBe("en");
  });

  it("passes over a Simplified Chinese listed first and takes a Traditional one after it", () => {
    expect(interfaceLanguage(["zh-Hans-CN", "zh-Hant-TW"])).toBe("zh-Hant");
  });

  // Properties: the rule is about the first spoken language, whatever else is listed.
  const spoken = fc.constantFrom("en", "en-US", "en-GB", "zh", "zh-TW", "zh-HK", "zh-MO", "zh-Hant", "zh-Hant-TW", "zh-Hant-CN", "zh-US");
  const unspoken = fc.constantFrom("ja", "ko", "fr-FR", "de", "zh-CN", "zh-SG", "zh-MY", "zh-Hans", "zh-Hans-TW", "zh-Hans-CN");
  const anyTag = fc.oneof(spoken, unspoken);

  it("decides by the first spoken language, whatever comes after it", () => {
    fc.assert(
      fc.property(fc.array(unspoken, { maxLength: 4 }), spoken, fc.array(anyTag, { maxLength: 4 }), (before, first, after) => {
        expect(interfaceLanguage([...before, first, ...after])).toBe(interfaceLanguage([first]));
      }),
    );
  });

  it("gives English when no listed language is spoken", () => {
    fc.assert(
      fc.property(fc.array(unspoken, { maxLength: 6 }), (device) => {
        expect(interfaceLanguage(device)).toBe("en");
      }),
    );
  });

  it("always gives one of the two languages the app speaks", () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(anyTag, fc.string()), { maxLength: 6 }), (device) => {
        expect(["en", "zh-Hant"]).toContain(interfaceLanguage(device));
      }),
    );
  });
});

// platform.md: Chinese is asked for with "?lang=zh-TW" in the address (with "?demo" too), and
// "?lang=en" goes back.
describe("previewFromAddress", () => {
  it.each<[string, Language | undefined]>([
    ["?lang=zh-TW", "zh-Hant"],
    ["?lang=en", "en"],
    ["?demo&lang=zh-TW", "zh-Hant"],
    ["?lang=zh-TW&demo", "zh-Hant"],
    ["?trip=kyoto&lang=zh-TW", "zh-Hant"],
    ["?demo&lang=en", "en"],
    ["", undefined],
    ["?demo", undefined],
    ["?trip=kyoto", undefined],
    // Only the two the spec names.
    ["?lang=zh-Hant", undefined],
    ["?lang=zh-CN", undefined],
    ["?lang=fr", undefined],
    ["?lang=", undefined],
  ])("reads %j as %s", (search, language) => {
    expect(previewFromAddress(search)).toBe(language);
  });
});

// platform.md: "Until every screen has its Chinese, Chinese is shown only to someone who asks
// for it ... A device set to Chinese still gets English meanwhile ... Once every screen has it,
// the device's language decides as above."
describe("chosenLanguage", () => {
  it("shows the asked-for Chinese on a device in English", () => {
    expect(chosenLanguage({ device: ["en-US"], preview: "zh-Hant", chosen: "auto", chineseLive: false })).toBe("zh-Hant");
  });

  it("shows the asked-for English on a device in Chinese, once Chinese is live", () => {
    expect(chosenLanguage({ device: ["zh-TW"], preview: "en", chosen: "auto", chineseLive: true })).toBe("en");
  });

  it("gives a device set to Chinese English while Chinese is not live", () => {
    expect(chosenLanguage({ device: ["zh-TW"], preview: undefined, chosen: "auto", chineseLive: false })).toBe("en");
  });

  it("follows the device's languages once Chinese is live", () => {
    expect(chosenLanguage({ device: ["zh-TW"], preview: undefined, chosen: "auto", chineseLive: true })).toBe("zh-Hant");
    expect(chosenLanguage({ device: ["zh-CN"], preview: undefined, chosen: "auto", chineseLive: true })).toBe("en");
    expect(chosenLanguage({ device: ["en-US", "zh-TW"], preview: undefined, chosen: "auto", chineseLive: true })).toBe("en");
  });

  it("lets the preview win over the device's languages, live or not", () => {
    const device = fc.array(fc.constantFrom("en", "en-US", "zh", "zh-TW", "zh-CN", "ja"), { maxLength: 4 });
    const language = fc.constantFrom<Language>("en", "zh-Hant");
    fc.assert(
      fc.property(device, language, fc.boolean(), (d, preview, chineseLive) => {
        expect(chosenLanguage({ device: d, preview, chosen: "auto", chineseLive })).toBe(preview);
      }),
    );
  });

  it("gives English to every device while Chinese is not live and none is asked for", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("en", "zh", "zh-TW", "zh-Hant-HK", "zh-CN", "ja"), { maxLength: 4 }), (device) => {
        expect(chosenLanguage({ device, preview: undefined, chosen: "auto", chineseLive: false })).toBe("en");
      }),
    );
  });

  it("agrees with the device rule once live and none is asked for", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom("en", "zh", "zh-TW", "zh-Hant-HK", "zh-CN", "zh-Hans-TW", "ja"), { maxLength: 4 }), (device) => {
        expect(chosenLanguage({ device, preview: undefined, chosen: "auto", chineseLive: true })).toBe(interfaceLanguage(device));
      }),
    );
  });
});

// platform.md, "The interface language": "The user can choose instead ... Automatic, the default,
// follows the device's languages as above"; "Until every screen has its Chinese, Automatic gives
// English even on a device set to Chinese, and Chinese is shown only to someone who chooses
// '繁體中文', or opens the app with '?lang=zh-TW' ... which ... wins over the choice".
describe("chosenLanguage with the user's choice", () => {
  const device = fc.array(fc.constantFrom("en", "en-US", "zh", "zh-TW", "zh-Hant-HK", "zh-CN", "zh-Hans-TW", "ja"), { maxLength: 4 });
  const language = fc.constantFrom<Language>("en", "zh-Hant");
  const choice = fc.constantFrom<LanguageChoice>("auto", "en", "zh-Hant");

  it("shows Chinese to someone who chose 繁體中文 on a device in English, while Chinese is not live", () => {
    expect(chosenLanguage({ device: ["en-US"], preview: undefined, chosen: "zh-Hant", chineseLive: false })).toBe("zh-Hant");
  });

  it("shows English to someone who chose English on a device in Chinese, once Chinese is live", () => {
    expect(chosenLanguage({ device: ["zh-TW"], preview: undefined, chosen: "en", chineseLive: true })).toBe("en");
  });

  it("gives Automatic on a device set to Chinese English while Chinese is not live", () => {
    expect(chosenLanguage({ device: ["zh-TW"], preview: undefined, chosen: "auto", chineseLive: false })).toBe("en");
  });

  it("gives Automatic on a device set to Chinese Chinese once Chinese is live", () => {
    expect(chosenLanguage({ device: ["zh-TW"], preview: undefined, chosen: "auto", chineseLive: true })).toBe("zh-Hant");
  });

  it("lets ?lang=en in the address win over a chosen 繁體中文, and ?lang=zh-TW over a chosen English", () => {
    expect(chosenLanguage({ device: ["en-US"], preview: "en", chosen: "zh-Hant", chineseLive: false })).toBe("en");
    expect(chosenLanguage({ device: ["zh-TW"], preview: "zh-Hant", chosen: "en", chineseLive: true })).toBe("zh-Hant");
  });

  it("lets the address win over every choice and device, live or not", () => {
    fc.assert(
      fc.property(device, language, choice, fc.boolean(), (d, preview, chosen, chineseLive) => {
        expect(chosenLanguage({ device: d, preview, chosen, chineseLive })).toBe(preview);
      }),
    );
  });

  it("gives a chosen language whatever the device lists, live or not, when the address asks for none", () => {
    fc.assert(
      fc.property(device, language, fc.boolean(), (d, chosen, chineseLive) => {
        expect(chosenLanguage({ device: d, preview: undefined, chosen, chineseLive })).toBe(chosen);
      }),
    );
  });

  it("gives Automatic the device rule once live, and English before, when the address asks for none", () => {
    fc.assert(
      fc.property(device, fc.boolean(), (d, chineseLive) => {
        expect(chosenLanguage({ device: d, preview: undefined, chosen: "auto", chineseLive })).toBe(chineseLive ? interfaceLanguage(d) : "en");
      }),
    );
  });
});

// platform.md: "The page is marked as written in that language ('zh-Hant-TW' for Chinese)."
describe("htmlLang", () => {
  it("marks Chinese pages zh-Hant-TW and English ones en", () => {
    expect(htmlLang["zh-Hant"]).toBe("zh-Hant-TW");
    expect(htmlLang.en).toBe("en");
  });
});
