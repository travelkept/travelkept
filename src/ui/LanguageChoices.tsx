import { useContext, useId, type KeyboardEvent } from "react";
import { saveLanguageChoice } from "../storage";
import { errorReport, type ErrorReport } from "./ErrorNotice";
import { htmlLang, type LanguageChoice } from "./language";
import { LanguageContext, useWords } from "./language-context";
import { languageNames, wordsFor } from "./words";

/** "Language" in Settings, a radio group (spec/platform.md, "The interface language"). */
export function LanguageChoices({ onError }: { onError: (report: ErrorReport) => void }) {
  const { chosen, choose } = useContext(LanguageContext);
  const words = useWords();
  const labelId = useId();

  const pick = (next: LanguageChoice) => {
    // Applied even when it cannot be kept, until the app is closed.
    const language = choose(next);
    try {
      saveLanguageChoice(next);
    } catch (e) {
      // In the language just chosen, which the screen's own words are still catching up with. The
      // browser's own error is kept for its details, not said in the message.
      const said = wordsFor(language).language.keepFailed;
      onError(errorReport(said, e, said));
    }
  };
  // The arrows only move the focus, and Enter or Space chooses: checking as the focus moves, as
  // other radio groups do, would draw the map again in each language passed over.
  const moveFocus = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const radios = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
    const from = radios.findIndex((radio) => radio === document.activeElement);
    radios[(from + step + radios.length) % radios.length]?.focus();
  };
  // Each language is named in its own, so it can be found by someone who cannot read the one in use.
  const choices: readonly [LanguageChoice, string][] = [["auto", words.language.automatic], ["en", languageNames.en], ["zh-Hant", languageNames["zh-Hant"]]];

  return (
    <div className="setting-language">
      <span id={labelId} className="setting-label">{words.language.label}</span>
      <div className="language-choices" role="radiogroup" aria-labelledby={labelId} onKeyDown={moveFocus}>
        {choices.map(([value, name]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={value === chosen}
            // One stop for Tab, as a radio group is; the arrows move within it.
            tabIndex={value === chosen ? 0 : -1}
            lang={value === "auto" ? undefined : htmlLang[value]}
            autoFocus={value === chosen}
            onClick={(e) => {
              // Not every browser focuses a clicked button, and the chosen one keeps the focus.
              e.currentTarget.focus();
              pick(value);
            }}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
