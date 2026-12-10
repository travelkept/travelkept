import { useEffect, useRef, useState } from "react";
import { filesFromDrop } from "./dropped-files";

/** Whether the drag carries files, not text or a link, which the page leaves to the browser. */
const carriesFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;

/**
 * Files dragged onto the trip screen (spec/features/photo-import.md, "Choosing photos"). Listened
 * for on the window, so a drop counts anywhere, a dialog's scrim included.
 *
 * Returns whether files are being dragged over a screen that can take them, for the overlay.
 * While `onFiles` is undefined a drop is ignored, yet still cancelled, since a browser would open
 * a file that the page did not cancel in place of the app.
 */
export function useFileDrop(onFiles: ((files: File[], errors: unknown[]) => void) | undefined): boolean {
  const [dragging, setDragging] = useState(false);
  const handler = useRef(onFiles);
  handler.current = onFiles;
  // Walking folders takes a while, and a second drop meanwhile would start a second import.
  const reading = useRef(false);
  const canTake = onFiles !== undefined;

  useEffect(() => {
    // Enter and leave come for every element crossed, so the drag is over while they balance.
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth += 1;
      if (handler.current && !reading.current) setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = handler.current && !reading.current ? "copy" : "none";
    };
    const leave = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const take = handler.current;
      if (!take || reading.current || !e.dataTransfer) return;
      reading.current = true;
      // Taken now: the list is empty once this handler has returned.
      void filesFromDrop(e.dataTransfer.items).then(({ files, errors }) => {
        reading.current = false;
        take(files, errors);
      });
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  // A dialog opening or work starting during a drag takes the overlay away.
  useEffect(() => {
    if (!canTake) setDragging(false);
  }, [canTake]);

  return dragging && canTake;
}
