import type { Language } from "../language";
import { en, type Words } from "./en";
import { zhHant } from "./zh-hant";

export type { Words };

const catalogues: Record<Language, Words> = { en, "zh-Hant": zhHant };

export const wordsFor = (language: Language): Words => catalogues[language];

/** Other companies' names, the same in every language, which entries take as values. */
export const brands = { android: "Android", dock: "Dock", google: "Google" };
