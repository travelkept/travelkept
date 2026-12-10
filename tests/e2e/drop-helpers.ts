// Shared steps for dragging files onto the trip screen (spec/features/photo-import.md, "Choosing
// photos"). Playwright cannot drag files from the desktop, so the drag is sent as the browser would
// send it: dragenter, dragover and drop events carrying a DataTransfer that holds the files. A
// DataTransfer built in a page holds plain files, never folder entries, so the app reads them as it
// does any file the browser gives without an entry (`getAsFile()`); walking folders is unit-tested
// in src/ui/dropped-files.test.ts.
import { type JSHandle, type Locator, type Page } from "@playwright/test";
import { fixture, fixtureBytes } from "./import-helpers";

/** The text over the whole screen while files are dragged over a trip that can take them. */
export const dropOverlay = (page: Page) => page.getByText("Drop photos to import", { exact: true });

/**
 * The type a browser gives a dropped file, from its name; none without an extension, and none for a
 * HEIC, which many systems do not name, so only its signature says it is one.
 */
function typeOf(file: string): string {
  const ext = /\.([^.]+)$/.exec(file)?.[1]?.toLowerCase();
  const types: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", tiff: "image/tiff", mp4: "video/mp4", txt: "text/plain" };
  return ext === undefined ? "" : (types[ext] ?? "");
}

/**
 * A DataTransfer in the page holding the named fixtures as files, each with the type a browser
 * would give it and, for a fixture whose time comes from the file, its modification time.
 */
export async function filesToDrop(page: Page, files: string[]): Promise<JSHandle<DataTransfer>> {
  const payload = files.map((file) => {
    const modifiedAt = fixture(file).modifiedAt;
    return { name: file, type: typeOf(file), base64: fixtureBytes(file).toString("base64"), lastModified: modifiedAt === undefined ? Date.now() : Date.parse(modifiedAt) };
  });
  return page.evaluateHandle((all) => {
    const transfer = new DataTransfer();
    for (const f of all) {
      const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
      transfer.items.add(new File([bytes], f.name, { type: f.type, lastModified: f.lastModified }));
    }
    return transfer;
  }, payload);
}

export type DragStep = "dragenter" | "dragover" | "dragleave" | "drop";

/**
 * Sends one drag event at `target`, as the browser does while files are dragged over it, and
 * returns whether the page cancelled it. A dragover or drop the page does not cancel is what makes
 * a browser open the dropped file in place of the app.
 */
export function dragEvent(target: Locator, step: DragStep, transfer: JSHandle<DataTransfer>): Promise<boolean> {
  return target.evaluate(
    (el, { step, transfer }) => {
      const box = el.getBoundingClientRect();
      const event = new DragEvent(step, {
        bubbles: true,
        cancelable: true,
        composed: true,
        dataTransfer: transfer,
        clientX: box.x + box.width / 2,
        clientY: box.y + box.height / 2,
      });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    },
    { step, transfer },
  );
}

/** Drags files over `target`: they enter it and move over it, still held. Returns whether each step was cancelled. */
export async function dragOver(target: Locator, transfer: JSHandle<DataTransfer>): Promise<{ enter: boolean; over: boolean }> {
  const enter = await dragEvent(target, "dragenter", transfer);
  const over = await dragEvent(target, "dragover", transfer);
  return { enter, over };
}

/**
 * Drags the named fixtures onto `target` and drops them there. Returns whether the page cancelled
 * the dragover and the drop, which keeps the browser from opening the files itself.
 */
export async function dropFiles(page: Page, target: Locator, files: string[]): Promise<{ over: boolean; drop: boolean }> {
  const transfer = await filesToDrop(page, files);
  const { over } = await dragOver(target, transfer);
  const drop = await dragEvent(target, "drop", transfer);
  return { over, drop };
}
