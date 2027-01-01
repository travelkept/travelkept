import { createContext, useContext } from "react";
import type { Language, LanguageChoice } from "./language";
import { wordsFor, type Words } from "./words";

export interface LanguageSetting {
  /** The interface language in use. */
  language: Language;
  /** What the user chose, which the address's "?lang" may be speaking over. */
  chosen: LanguageChoice;
  /** Applies a choice at once, without keeping it, and gives the language then in use. */
  choose: (choice: LanguageChoice) => Language;
}

export const LanguageContext = createContext<LanguageSetting>({ language: "en", chosen: "auto", choose: () => "en" });

/** For what writes dates, times and distances. */
export const useLanguage = (): Language => useContext(LanguageContext).language;

export const useWords = (): Words => wordsFor(useLanguage());
