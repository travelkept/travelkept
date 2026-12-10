import { useEffect, useRef, useState } from "react";
import type { DroppedItem } from "./dropped-files";

/** Whether the drag carries files, not text or a link, which the page leaves to the browser. */
const carriesFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;

/**
 * Files dragged onto the trip screen (spec/features/photo-import.md, "Choosing photos"). Listened
 * for on the window, so a drop counts anywhere, a dialog's scrim included.
 *
 * Returns whether files are being dragged over a screen that can take them, for the overlay.
 * While `onDrop` is undefined a drop is ignored, yet still cancelled, since a browser would open
 * a file that the page did not cancel in place of the app.
 */
export function useFileDrop(onDrop: ((items: ArrayLike<DroppedItem>) => void) | undefined): boolean {
  const [dragging, setDragging] = useState(false);
  const handler = useRef(onDrop);
  handler.current = onDrop;
  const canTake = onDrop !== undefined;

  useEffect(() => {
    // Enter and leave come for every element crossed, so the drag is over while they balance.
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth += 1;
      if (handler.current) setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = handler.current ? "copy" : "none";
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
      // The items go on at once: the list is empty once this handler has returned.
      if (take && e.dataTransfer) take(e.dataTransfer.items);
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

/**
 * Cancels every drag of files on the page, so a file dropped where the app takes none is not
 * opened by the browser in place of the app.
 */
export function useCancelFileDrops(): void {
  useEffect(() => {
    const cancel = (e: DragEvent) => {
      if (carriesFiles(e)) e.preventDefault();
    };
    window.addEventListener("dragover", cancel);
    window.addEventListener("drop", cancel);
    return () => {
      window.removeEventListener("dragover", cancel);
      window.removeEventListener("drop", cancel);
    };
  }, []);
}
