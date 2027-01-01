import { createContext } from "react";
import type { NameLanguage, ShareImageModel } from "../domain";
import type { BaseMap, CityLookup } from "../providers";
import type { SaveDownload } from "./open-trip";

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
