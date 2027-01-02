import { createContext } from "react";
import { englishShareWording, type NameLanguage, type ShareImageModel, type ShareWording } from "../domain";
import type { BaseMap, CityLookup } from "../providers";
import { formatShortSpan } from "./format";
import type { Language } from "./language";
import type { SaveDownload } from "./open-trip";
import { wordsFor } from "./words";

/** What sharing a trip as an image needs of the app; the composition root supplies it. */
export interface ShareSetup {
  cityLookup: CityLookup;
  names: NameLanguage;
  saveDownload: SaveDownload;
  /** The map drawn behind a trip route. */
  map: ShareMapSetup;
  /** Told the model of each preview drawn, for the end-to-end tests. */
  onPreview?: (model: ShareImageModel) => void;
}

export interface ShareMapSetup {
  base: BaseMap;
  names: NameLanguage;
  canDraw: boolean;
  isOnline: () => boolean;
  /** How long all the parts' maps have before the route is drawn without them. */
  waitMs: number;
}

export const ShareContext = createContext<ShareSetup | undefined>(undefined);

/** The words and dates written on a shared image, in the interface language. */
export function shareWording(language: Language): ShareWording {
  const dates: Pick<ShareWording, "date" | "span"> = language === "en"
    ? englishShareWording
    : { date: (day) => formatShortSpan(language, day, day), span: (first, last) => formatShortSpan(language, first, last) };
  return { date: dates.date, span: dates.span, stops: wordsFor(language).share.imageStops };
}
