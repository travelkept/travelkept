import { createContext } from "react";
import type { NameLanguage, ShareImageModel } from "../domain";
import type { CityLookup } from "../providers";
import type { SaveDownload } from "./open-trip";

/** What sharing a trip as an image needs of the app; the composition root supplies it. */
export interface ShareSetup {
  cityLookup: CityLookup;
  names: NameLanguage;
  saveDownload: SaveDownload;
  /** Told the model of each preview drawn, for the end-to-end tests. */
  onPreview?: (model: ShareImageModel) => void;
}

export const ShareContext = createContext<ShareSetup | undefined>(undefined);
