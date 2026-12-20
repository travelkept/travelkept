/**
 * HEIC (HEIF) support for the photo reader (spec/features/photo-import.md, "Reading metadata"):
 * where a HEIC keeps its metadata, and decoding its pixels where the browser cannot.
 */

/** The type, place and size of a box of the ISO base media file format, with its content's bounds. */
interface Box {
  type: string;
  /** Where the content starts and ends. */
  from: number;
  to: number;
}

const fourCC = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

/** The boxes laid end to end between `from` and `to`. Throws when one does not fit, as in a file cut short. */
function boxesIn(b: Uint8Array, from: number, to: number): Box[] {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const found: Box[] = [];
  let at = from;
  while (at < to) {
    if (at + 8 > to) throw new Error("the file ends inside a box header");
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1) {
      const big = view.getBigUint64(at + 8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("a box is too large");
      size = Number(big);
      header = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) throw new Error("a box is larger than the file holds");
    found.push({ type: fourCC(b, at + 4), from: at + header, to: at + size });
    at += size;
  }
  return found;
}

function boxOf(boxes: Box[], type: string): Box | undefined {
  return boxes.find((box) => box.type === type);
}

/** An unsigned integer of 0, 4 or 8 bytes (the sizes `iloc` declares), or of any size up to 8. */
function uint(view: DataView, at: number, size: number): number {
  let value = 0;
  for (let i = 0; i < size; i++) value = value * 256 + view.getUint8(at + i);
  return value;
}

/** The id of the first item of type "Exif" in `iinf`, whose entries are `infe` version 2 or 3. */
function exifItemId(b: Uint8Array, iinf: Box): number | undefined {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const version = view.getUint8(iinf.from);
  const entries = boxesIn(b, iinf.from + (version === 0 ? 6 : 8), iinf.to);
  for (const infe of entries) {
    if (infe.type !== "infe") continue;
    const entryVersion = view.getUint8(infe.from);
    if (entryVersion < 2) continue;
    const wide = entryVersion === 3;
    const idSize = wide ? 4 : 2;
    const type = fourCC(b, infe.from + 4 + idSize + 2);
    if (type === "Exif") return uint(view, infe.from + 4, idSize);
  }
  return undefined;
}

/**
 * The byte ranges of item `id`, from `iloc` (versions 0 to 2), with how they are stored: method 0
 * is an offset in the file, method 1 an offset in the meta box's `idat`.
 */
function itemExtents(b: Uint8Array, iloc: Box, id: number): { method: number; extents: { start: number; end: number }[] } {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const version = view.getUint8(iloc.from);
  const sizes = view.getUint8(iloc.from + 4);
  const baseAndIndex = view.getUint8(iloc.from + 5);
  const offsetSize = sizes >> 4;
  const lengthSize = sizes & 15;
  const baseSize = baseAndIndex >> 4;
  const indexSize = version === 0 ? 0 : baseAndIndex & 15;
  let at = iloc.from + 6;
  const count = version < 2 ? view.getUint16(at) : view.getUint32(at);
  at += version < 2 ? 2 : 4;
  for (let i = 0; i < count; i++) {
    const itemId = version < 2 ? view.getUint16(at) : view.getUint32(at);
    at += version < 2 ? 2 : 4;
    let method = 0;
    if (version > 0) {
      method = view.getUint16(at) & 15;
      at += 2;
    }
    at += 2; // data reference index
    // The base offset is added to each extent's: libheif writes the file's offsets that way.
    const base = uint(view, at, baseSize);
    at += baseSize;
    const extentCount = view.getUint16(at);
    at += 2;
    const extents: { start: number; end: number }[] = [];
    for (let e = 0; e < extentCount; e++) {
      at += indexSize;
      const offset = uint(view, at, offsetSize);
      const length = uint(view, at + offsetSize, lengthSize);
      at += offsetSize + lengthSize;
      extents.push({ start: base + offset, end: base + offset + length });
    }
    if (itemId === id) return { method, extents };
  }
  throw new Error("the Exif item has no place in the file");
}

/**
 * The TIFF block of a HEIC's Exif item, which exifr reads as it reads a JPEG's; undefined when the
 * HEIC has none, as for a JPEG without EXIF. Throws when the file's boxes are not a HEIC's or end
 * early. exifr's own HEIC reading ignores the base offset of `iloc`, so a HEIC written by libheif
 * is misread by it; this finds the item the way the format says.
 */
export function heicExif(bytes: Uint8Array): Uint8Array | undefined {
  const meta = boxOf(boxesIn(bytes, 0, bytes.length), "meta");
  if (!meta) throw new Error("the file has no meta box");
  // The meta box is a full box: four bytes of version and flags precede its children.
  const children = boxesIn(bytes, meta.from + 4, meta.to);
  const iinf = boxOf(children, "iinf");
  if (!iinf) throw new Error("the file has no iinf box");
  const id = exifItemId(bytes, iinf);
  if (id === undefined) return undefined;
  const iloc = boxOf(children, "iloc");
  if (!iloc) throw new Error("the file has no iloc box");
  const { method, extents } = itemExtents(bytes, iloc, id);
  // Method 2, an offset into another item, is not written for Exif by any camera this knows of.
  if (method > 1) throw new Error("the Exif item is stored inside another item");
  const idat = method === 1 ? boxOf(children, "idat") : undefined;
  if (method === 1 && !idat) throw new Error("the Exif item is in an idat box the file does not have");
  const [from, to] = idat ? [idat.from, idat.to] : [0, bytes.length];
  const parts = extents.map(({ start, end }) => {
    if (from + end > to) throw new Error("the Exif item reaches past the end of where it is stored");
    return bytes.subarray(from + start, from + end);
  });
  const item = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    item.set(part, at);
    at += part.length;
  }
  if (item.length < 4) throw new Error("the Exif item is too short");
  // Its first four bytes say how far into the item the TIFF header is (after "Exif\0\0" in a phone's).
  const skip = new DataView(item.buffer).getUint32(0);
  if (4 + skip > item.length) throw new Error("the Exif item's header offset is past its end");
  return item.subarray(4 + skip);
}

/** What libheif's embind interface gives, as far as this uses it. */
interface HeifError {
  code: unknown;
  message: string;
}
interface Plane {
  width: number;
  height: number;
  stride: number;
  data: Uint8Array;
}
/** A failed decode is an error object with a code and message, and none of the rest. */
interface Decoded extends Partial<HeifError> {
  image?: unknown;
  channels?: Plane[];
}
interface Libheif {
  heif_context_alloc(): unknown;
  heif_context_free(context: unknown): void;
  heif_context_read_from_memory(context: unknown, bytes: Uint8Array): HeifError;
  heif_context_get_primary_image_handle(context: unknown): unknown;
  heif_js_decode_image2(handle: unknown, colorspace: unknown, chroma: unknown): Promise<Decoded>;
  heif_image_release(image: unknown): void;
  heif_image_handle_release(handle: unknown): void;
  heif_error_code: { heif_error_Ok: unknown };
  heif_colorspace: { heif_colorspace_RGB: unknown };
  heif_chroma: { heif_chroma_interleaved_RGBA: unknown };
}

let library: Promise<Libheif> | undefined;

/** The glue sets the decoder up before it returns, from the bytes of its WebAssembly file when given them. */
type Factory = (options: { wasmBinary: ArrayBuffer }) => Libheif;

/**
 * The decoder, loaded on first use: its code and its WebAssembly file are fetched then, from the
 * build's own files, so an import of JPEGs never loads them and a HEIC imports offline. A load
 * that failed is not kept, so the next HEIC tries again.
 */
function load(): Promise<Libheif> {
  library ??= (async () => {
    const [glue, wasm] = await Promise.all([import("libheif-js/libheif-wasm/libheif.js"), import("libheif-js/libheif-wasm/libheif.wasm?url")]);
    // The file is fetched here and handed over, as the glue reads it from a URL only in a
    // background worker, and a page could not.
    const response = await fetch(wasm.default);
    if (!response.ok) throw new Error(`the decoder's file did not load: ${String(response.status)} ${response.statusText}`);
    return (glue.default as unknown as Factory)({ wasmBinary: await response.arrayBuffer() });
  })();
  library.catch(() => {
    library = undefined;
  });
  return library;
}

/**
 * A HEIC's primary image as RGBA, upright (libheif applies the file's rotation and mirroring).
 * Throws libheif's own message when the file cannot be decoded.
 */
export async function decodeHeic(bytes: Uint8Array): Promise<ImageData> {
  const lib = await load();
  const context = lib.heif_context_alloc();
  try {
    const read = lib.heif_context_read_from_memory(context, bytes);
    if (read.code !== lib.heif_error_code.heif_error_Ok) throw new Error(read.message);
    const handle = lib.heif_context_get_primary_image_handle(context);
    try {
      const decoded = await lib.heif_js_decode_image2(handle, lib.heif_colorspace.heif_colorspace_RGB, lib.heif_chroma.heif_chroma_interleaved_RGBA);
      const plane = decoded.channels?.[0];
      if (!plane) throw new Error(decoded.message ?? "the HEIC could not be decoded");
      try {
        const { width, height, stride, data } = plane;
        const rgba = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) rgba.set(data.subarray(y * stride, y * stride + width * 4), y * width * 4);
        return new ImageData(rgba, width, height);
      } finally {
        lib.heif_image_release(decoded.image);
      }
    } finally {
      lib.heif_image_handle_release(handle);
    }
  } finally {
    lib.heif_context_free(context);
  }
}
