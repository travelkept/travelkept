import { useLayoutEffect, useState, type ReactNode } from "react";
import { speak } from "./current-words";
import { chosenLanguage, htmlLang, type Language, type LanguageChoice } from "./language";
import { LanguageContext } from "./language-context";

/**
 * Holds the choice of language while the app is open, so that a new one applies at once
 * (spec/platform.md, "The interface language"). The composition root says what the app opened with.
 */
export function LanguageProvider({ device, preview: asked, kept, onEndPreview, children }: {
  device: readonly string[];
  preview: Language | undefined;
  /** A choice ends the language the address asked for, so that it applies at once. */
  onEndPreview: () => void;
  /** The choice kept on this device. */
  kept: LanguageChoice;
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState(kept);
  const [preview, setPreview] = useState(asked);
  const language = chosenLanguage({ device, preview, chosen });
  useLayoutEffect(() => { document.documentElement.lang = htmlLang[language]; }, [language]);
  const choose = (next: LanguageChoice) => {
    setChosen(next);
    if (preview !== undefined) {
      setPreview(undefined);
      onEndPreview();
    }
    const spoken = chosenLanguage({ device, preview: undefined, chosen: next });
    // Before anything else is said, so an error in what follows is worded in the new language.
    speak(spoken);
    return spoken;
  };
  return <LanguageContext value={{ language, chosen, choose }}>{children}</LanguageContext>;
}
