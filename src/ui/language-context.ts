import { createContext, useContext } from "react";
import type { Language } from "./language";
import { wordsFor, type Words } from "./words";

/** The interface language, chosen once as the app opens; the composition root provides it. */
export const LanguageContext = createContext<Language>("en");

/** For what writes dates, times and distances. */
export const useLanguage = (): Language => useContext(LanguageContext);

export const useWords = (): Words => wordsFor(useLanguage());
