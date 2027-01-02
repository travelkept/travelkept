import { createContext, useContext } from "react";
import type { UpdateCheck } from "../platform";

/**
 * How "Check for updates" looks for a new version now (spec/platform.md, "Working offline"), or
 * undefined where nothing can tell, so the item is not offered. The app provides it from its
 * update source.
 */
export const UpdateCheckContext = createContext<(() => Promise<UpdateCheck>) | undefined>(undefined);

export const useUpdateCheck = () => useContext(UpdateCheckContext);
