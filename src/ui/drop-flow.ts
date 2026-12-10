import { readDrop, type DroppedFiles, type DroppedItem } from "./dropped-files";

/**
 * What happens to a drop (spec/features/photo-import.md, "Choosing photos"): its folders are
 * walked, which takes a while and counts as work running, then the import starts if the screen can
 * still take it. `canTake` is asked again after the walk, since the screen can change meanwhile.
 * The items are handed on at once, before anything waits, as the browser empties them.
 */
export function createDropFlow({ canTake, setReading, start, read }: {
  canTake: () => boolean;
  setReading: (reading: boolean) => void;
  start: (found: DroppedFiles) => void;
  read?: (items: ArrayLike<DroppedItem>) => Promise<DroppedFiles>;
}): (items: ArrayLike<DroppedItem>) => Promise<void> {
  let reading = false;
  return async (items) => {
    if (reading || !canTake()) return;
    reading = true;
    setReading(true);
    const reader = readDrop(items, read);
    let found: DroppedFiles;
    try {
      found = await reader;
    } finally {
      reading = false;
      setReading(false);
    }
    if (canTake()) start(found);
  };
}
