import type { Language } from "../language";
import { en, type Words } from "./en";
import { zhHant } from "./zh-hant";

export type { Words };

const catalogues: Record<Language, Words> = { en, "zh-Hant": zhHant };

export const wordsFor = (language: Language): Words => catalogues[language];

/** Each language's name in itself, the same whatever the interface speaks. */
export const languageNames: Record<Language, string> = { en: "English", "zh-Hant": "繁體中文" };

/** File names and formats, written the same in every language, which entries take as values. */
export const formats = { zip: "zip", json: "JSON", gpx: "GPX", timeline: "Timeline", tripJson: "trip.json" };

/** Other companies' names, the same in every language, which entries take as values. */
export const brands = { android: "Android", dock: "Dock", google: "Google", claude: "Claude", chatGpt: "ChatGPT", gemini: "Gemini", anthropic: "Anthropic", openAi: "OpenAI" };
