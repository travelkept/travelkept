// The words in use at this moment, for what is said as something happens rather than drawn: an
// error is often reported from a callback set up long before the user last chose a language, which
// would otherwise word it in the old one. Components that only draw words use useWords() instead.
import type { Language } from "./language";
import { wordsFor, type Words } from "./words";

let current: Language = "en";

/** Called wherever the interface's language is set: as the app opens, and when one is chosen. */
export function speak(language: Language): void {
  current = language;
}

export const currentWords = (): Words => wordsFor(current);
