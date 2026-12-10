/**
 * The files of a drop, folders walked (spec/features/photo-import.md, "Choosing photos"). Which of
 * them are photos is the photo reader's to say; this only gathers files.
 */

type Failure = (error: unknown) => void;

/** What of a browser's file or folder entry is used; the browser's own entries fit it. */
export interface DroppedEntry {
  isFile: boolean;
  isDirectory: boolean;
  file?(success: (file: File) => void, failure?: Failure): void;
  createReader?(): { readEntries(success: (entries: DroppedEntry[]) => void, failure?: Failure): void };
}

/** What of a drop's item is used; a `DataTransferItem` fits it. */
export interface DroppedItem {
  kind: string;
  webkitGetAsEntry(): DroppedEntry | null;
  getAsFile(): File | null;
}

export interface DroppedFiles {
  files: File[];
  /** Each folder or file that could not be read; what could be read is still in `files`. */
  errors: unknown[];
}

const fileOf = (entry: DroppedEntry) =>
  new Promise<File>((resolve, reject) => {
    if (!entry.file) throw new Error("the browser gave a file entry that cannot be read");
    entry.file(resolve, reject);
  });

const batchOf = (reader: { readEntries(success: (entries: DroppedEntry[]) => void, failure?: Failure): void }) =>
  new Promise<DroppedEntry[]>((resolve, reject) => { reader.readEntries(resolve, reject); });

async function walk(entry: DroppedEntry, into: DroppedFiles): Promise<void> {
  try {
    if (entry.isFile) {
      into.files.push(await fileOf(entry));
    } else if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      // A folder gives its entries in batches (Chromium at most 100) until an empty one.
      for (let batch = await batchOf(reader); batch.length > 0; batch = await batchOf(reader)) {
        for (const child of batch) await walk(child, into);
      }
    }
  } catch (error) {
    // One unreadable folder or file must not lose the rest of the drop.
    into.errors.push(error);
  }
}

/**
 * The files in a drop's items, however deep in folders. Every item is taken before the first wait,
 * because the browser empties the list once the drop event has been handled.
 */
export async function filesFromDrop(items: ArrayLike<DroppedItem>): Promise<DroppedFiles> {
  const taken: { entry: DroppedEntry | null; file: File | null }[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    // Dragged text and the like are not files.
    if (item?.kind !== "file") continue;
    const entry = item.webkitGetAsEntry();
    taken.push({ entry, file: entry ? null : item.getAsFile() });
  }
  const found: DroppedFiles = { files: [], errors: [] };
  for (const { entry, file } of taken) {
    if (entry) await walk(entry, found);
    else if (file) found.files.push(file);
  }
  return found;
}

/**
 * The files of a drop, as `filesFromDrop` gives them, except that a read that fails outright is
 * an error of the drop, to be shown, rather than a rejection nobody handles.
 */
export async function readDrop(items: ArrayLike<DroppedItem>, read: (items: ArrayLike<DroppedItem>) => Promise<DroppedFiles> = filesFromDrop): Promise<DroppedFiles> {
  try {
    return await read(items);
  } catch (error) {
    return { files: [], errors: [error] };
  }
}
