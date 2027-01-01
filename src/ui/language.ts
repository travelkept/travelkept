// Which language the interface speaks (spec/platform.md, "The interface language"). Pure: the
// composition root reads the device's languages and the address, and storage keeps the preview.

export type Language = "en" | "zh-Hant";

/** What the user chose in "Language": a language, or Automatic, which follows the device's. */
export type LanguageChoice = "auto" | Language;

/** What <html lang> says, so a screen reader and the device's fonts treat the text as it is. */
export const htmlLang: Record<Language, string> = { en: "en", "zh-Hant": "zh-Hant-TW" };

/** The app's language for one BCP 47 tag, undefined for one it does not speak. */
function spoken(tag: string): Language | undefined {
  const [primary, ...rest] = tag.split("-");
  if (primary === "en") return "en";
  if (primary !== "zh") return undefined;
  // The script wins over the region.
  const script = rest.find((part) => part.length === 4);
  if (script !== undefined) return script === "Hant" ? "zh-Hant" : undefined;
  // These regions write Simplified, which the app does not speak yet.
  const region = rest.find((part) => part.length === 2);
  return region !== undefined && ["CN", "SG", "MY"].includes(region) ? undefined : "zh-Hant";
}

/** The first of the device's languages, in its order of preference, that the app speaks, else English. */
export function interfaceLanguage(device: readonly string[]): Language {
  return device.map(spoken).find((language) => language !== undefined) ?? "en";
}

/** The language "?lang=zh-TW" or "?lang=en" in the address asks for. */
export function previewFromAddress(search: string): Language | undefined {
  const asked = new URLSearchParams(search).get("lang");
  return asked === "zh-TW" ? "zh-Hant" : asked === "en" ? "en" : undefined;
}

/**
 * The language asked for in the address, else the one the user chose; Automatic follows the device's
 * once every screen has its Chinese (`chineseLive`), and is English until then.
 */
export function chosenLanguage({ device, preview, chosen, chineseLive }: { device: readonly string[]; preview: Language | undefined; chosen: LanguageChoice; chineseLive: boolean }): Language {
  if (preview !== undefined) return preview;
  if (chosen !== "auto") return chosen;
  return chineseLive ? interfaceLanguage(device) : "en";
}
