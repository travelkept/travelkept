import { useLayoutEffect, useState, type ReactNode } from "react";
import { chosenLanguage, htmlLang, type Language, type LanguageChoice } from "./language";
import { LanguageContext } from "./language-context";

/**
 * Holds the choice of language while the app is open, so that a new one applies at once
 * (spec/platform.md, "The interface language"). The composition root says what the app opened with.
 */
export function LanguageProvider({ device, preview: asked, kept, chineseLive, onEndPreview, children }: {
  device: readonly string[];
  preview: Language | undefined;
  /** A choice ends the language the address asked for, so that it applies at once. */
  onEndPreview: () => void;
  /** The choice kept on this device. */
  kept: LanguageChoice;
  chineseLive: boolean;
  children: ReactNode;
}) {
  const [chosen, setChosen] = useState(kept);
  const [preview, setPreview] = useState(asked);
  const speaking = (choice: LanguageChoice) => chosenLanguage({ device, preview, chosen: choice, chineseLive });
  const language = speaking(chosen);
  useLayoutEffect(() => { document.documentElement.lang = htmlLang[language]; }, [language]);
  const choose = (next: LanguageChoice) => {
    setChosen(next);
    if (preview !== undefined) {
      setPreview(undefined);
      onEndPreview();
    }
    return chosenLanguage({ device, preview: undefined, chosen: next, chineseLive });
  };
  return <LanguageContext value={{ language, chosen, choose }}>{children}</LanguageContext>;
}
