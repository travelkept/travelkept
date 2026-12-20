import { readFileSync } from "node:fs";
import exifr from "exifr";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { heicExif } from "./index";

// spec/features/photo-import.md, "Reading metadata": a HEIC's "capture time, zone offset,
// coordinates and camera are read from the HEIC's own metadata, as for a JPEG". The metadata is the
// HEIC's Exif item, found through the file's boxes; heicExif gives its TIFF block, which exifr reads
// as it reads a JPEG's. A HEIC is laid out by whatever wrote it: libheif (the fixture, made by
// heif-enc) points at the item with a base offset, an iPhone with absolute offsets and the
// "Exif\0\0" header before the TIFF block. Both must give the same metadata.
//
// The fixture is tests/fixtures/photos/iphone.heic (scripts/make-photo-fixtures.mjs); the other
// layouts are made from it here by rewriting its boxes.

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/photos/${name}`, import.meta.url)));
const iphone = fixture("iphone.heic");

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const fourCC = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

interface Box {
  type: string;
  start: number;
  size: number;
}

/** The boxes between `start` and `end`, each by its type, where it starts and its size. */
function boxesIn(b: Uint8Array, start: number, end: number): Box[] {
  const found: Box[] = [];
  for (let at = start; at < end; ) {
    const size = view(b).getUint32(at);
    if (size < 8) throw new Error(`the fixture has a box of size ${String(size)}, which this test does not rewrite`);
    found.push({ type: fourCC(b, at + 4), start: at, size });
    at += size;
  }
  return found;
}

function only(boxes: Box[], type: string): Box {
  const box = boxes.find((x) => x.type === type);
  if (!box) throw new Error(`the fixture has no ${type} box`);
  return box;
}

/** The meta box's children (meta is a full box: four bytes of version and flags first). */
function metaChildren(b: Uint8Array): Box[] {
  const meta = only(boxesIn(b, 0, b.length), "meta");
  return boxesIn(b, meta.start + 12, meta.start + meta.size);
}

interface Extent {
  offsetAt: number;
  lengthAt: number;
}
interface Item {
  id: number;
  baseAt: number;
  extents: Extent[];
}

/** The fixture's iloc items, with where each field is, for the layout libheif writes: version 0, four-byte fields. */
function ilocItems(b: Uint8Array): Item[] {
  const iloc = only(metaChildren(b), "iloc");
  const d = view(b);
  const version = b[iloc.start + 8];
  let at = iloc.start + 12;
  const offsetSize = (b[at] ?? 0) >> 4;
  const lengthSize = (b[at] ?? 0) & 15;
  const baseSize = (b[at + 1] ?? 0) >> 4;
  if (version !== 0 || offsetSize !== 4 || lengthSize !== 4 || baseSize !== 4) {
    throw new Error("the fixture's iloc is not version 0 with four-byte fields; rewrite this test for its layout");
  }
  at += 2;
  const count = d.getUint16(at);
  at += 2;
  const items: Item[] = [];
  for (let i = 0; i < count; i++) {
    const id = d.getUint16(at);
    const baseAt = at + 4;
    const extentCount = d.getUint16(at + 8);
    at += 10;
    const extents: Extent[] = [];
    for (let e = 0; e < extentCount; e++) {
      extents.push({ offsetAt: at, lengthAt: at + 4 });
      at += 8;
    }
    items.push({ id, baseAt, extents });
  }
  return items;
}

/** The id of the item of type `type`, from iinf (version 0, its entries infe version 2). */
function itemOfType(b: Uint8Array, type: string): { id: number; typeAt: number } {
  const iinf = only(metaChildren(b), "iinf");
  for (const infe of boxesIn(b, iinf.start + 14, iinf.start + iinf.size)) {
    if (infe.type === "infe" && fourCC(b, infe.start + 16) === type) return { id: view(b).getUint16(infe.start + 12), typeAt: infe.start + 16 };
  }
  throw new Error(`the fixture has no ${type} item`);
}

/**
 * The fixture laid out as an iPhone writes it: every item at an absolute offset with base offset 0,
 * and the Exif item's data moved to a new mdat box at the end, with the "Exif\0\0" header before its
 * TIFF block and the item's first four bytes saying so (6).
 */
function appleLayout(source: Uint8Array): Uint8Array {
  const exifId = itemOfType(source, "Exif").id;
  const items = ilocItems(source);
  const exifItem = items.find((i) => i.id === exifId);
  const [exifExtent] = exifItem?.extents ?? [];
  if (!exifItem || exifExtent === undefined || exifItem.extents.length !== 1) throw new Error("the fixture's Exif item is not one extent");
  const d = view(source);
  const exifStart = d.getUint32(exifItem.baseAt) + d.getUint32(exifExtent.offsetAt);
  const exifData = source.subarray(exifStart, exifStart + d.getUint32(exifExtent.lengthAt));
  const tiffOffset = view(exifData).getUint32(0);
  const tiff = exifData.subarray(4 + tiffOffset);

  // [size]["mdat"][00 00 00 06]["Exif\0\0"][TIFF]
  const header = new TextEncoder().encode("Exif\0\0");
  const payload = new Uint8Array(4 + header.length + tiff.length);
  view(payload).setUint32(0, header.length);
  payload.set(header, 4);
  payload.set(tiff, 4 + header.length);
  const out = new Uint8Array(source.length + 8 + payload.length);
  out.set(source);
  view(out).setUint32(source.length, 8 + payload.length);
  out.set(new TextEncoder().encode("mdat"), source.length + 4);
  out.set(payload, source.length + 8);

  const o = view(out);
  for (const item of items) {
    const base = o.getUint32(item.baseAt);
    o.setUint32(item.baseAt, 0);
    for (const e of item.extents) o.setUint32(e.offsetAt, base + o.getUint32(e.offsetAt));
  }
  o.setUint32(exifExtent.offsetAt, source.length + 8);
  o.setUint32(exifExtent.lengthAt, payload.length);
  return out;
}

/** The fixture with its Exif item turned into an item of a type no reader knows, so it has no Exif item. */
function withoutExif(source: Uint8Array): Uint8Array {
  const out = new Uint8Array(source);
  out.set(new TextEncoder().encode("zzzz"), itemOfType(source, "Exif").typeAt);
  return out;
}

interface Read {
  Make?: string;
  Model?: string;
  DateTimeOriginal?: string;
  OffsetTimeOriginal?: string;
  Orientation?: number;
  latitude?: number;
  longitude?: number;
}

/** Checks that reading `bytes` throws, and that it is heicExif that threw, not a missing heicExif. */
function expectThrows(bytes: Uint8Array) {
  expect(heicExif).toBeTypeOf("function");
  expect(() => heicExif(bytes)).toThrow();
}

async function metadataOf(bytes: Uint8Array): Promise<Read> {
  const tiff = heicExif(bytes);
  if (tiff === undefined) throw new Error("no Exif item found");
  return ((await exifr.parse(tiff, { translateValues: false, reviveValues: false })) as Read | undefined) ?? {};
}

/** What the fixture's metadata says (the manifest's iphone.heic): an iPhone 15 at spot A, 12:00 at +08:00, turned once. */
async function expectIphoneMetadata(bytes: Uint8Array) {
  const read = await metadataOf(bytes);
  expect(read.Make).toBe("Apple");
  expect(read.Model).toBe("iPhone 15");
  expect(read.DateTimeOriginal).toBe("2026:10:01 12:00:00");
  expect(read.OffsetTimeOriginal).toBe("+08:00");
  expect(read.latitude ?? 0).toBeCloseTo(25 + 2 / 60, 6);
  expect(read.longitude ?? 0).toBeCloseTo(121.5, 6);
  expect(read.Orientation).toBe(6);
}

/** A box: its size, its type, then its content. */
function box(type: string, ...content: Uint8Array[]): Uint8Array {
  const length = content.reduce((sum, c) => sum + c.length, 8);
  const out = new Uint8Array(length);
  view(out).setUint32(0, length);
  out.set(new TextEncoder().encode(type), 4);
  let at = 8;
  for (const c of content) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
const bytesOf = (...values: [number, 1 | 2 | 4][]) => {
  const out = new Uint8Array(values.reduce((sum, [, size]) => sum + size, 0));
  let at = 0;
  for (const [value, size] of values) {
    for (let i = size - 1; i >= 0; i--) out[at + size - 1 - i] = (value >>> (8 * i)) & 255;
    at += size;
  }
  return out;
};
const text = (s: string) => new TextEncoder().encode(s);

interface Layout {
  /** iloc version: 1 and 2 add the construction method, 2 widens item ids and the count to four bytes. */
  iloc: 1 | 2;
  /** infe version: 3 widens the item id to four bytes. */
  infe: 2 | 3;
  /** Where the Exif item is: 0 in the file (mdat, at an absolute offset), 1 in the meta box's idat. */
  method: 0 | 1;
}

/**
 * A HEIC built from scratch with the fixture's metadata, laid out as other writers do (an iPhone
 * writes iloc version 1 with no base offset): one Exif item, "Exif\0\0" before its TIFF block.
 */
function heicWith({ iloc, infe, method }: Layout): Uint8Array {
  const tiff = heicExif(iphone);
  if (tiff === undefined) throw new Error("the fixture has no metadata");
  const item = new Uint8Array(10 + tiff.length);
  item.set(bytesOf([6, 4]), 0);
  item.set(text("Exif\0\0"), 4);
  item.set(tiff, 10);
  const id = 7;
  const ftyp = box("ftyp", text("heic"), bytesOf([0, 4]), text("mif1heic"));
  const iinf = box("iinf", bytesOf([0, 4], [1, 2]), box("infe", bytesOf([infe << 24, 4], [id, infe === 3 ? 4 : 2], [0, 2]), text("Exif\0")));
  const wide = iloc === 2 ? 4 : 2;
  const ilocBox = (offset: number) =>
    box("iloc", bytesOf([iloc << 24, 4], [0x44, 1], [0x00, 1], [1, wide], [id, wide], [method, 2], [0, 2], [1, 2], [offset, 4], [item.length, 4]));
  const extra = method === 1 ? [box("idat", item)] : [];
  const metaWith = (offset: number) => box("meta", bytesOf([0, 4]), iinf, ilocBox(offset), ...extra);
  if (method === 1) return Uint8Array.from([...ftyp, ...metaWith(0)]);
  const metaLength = metaWith(0).length;
  return Uint8Array.from([...ftyp, ...metaWith(ftyp.length + metaLength + 8), ...box("mdat", item)]);
}

describe("heicExif", () => {
  it("gives the metadata of a HEIC written by libheif, whose items are found from a base offset", async () => {
    await expectIphoneMetadata(iphone);
  });

  it("gives the same metadata from a HEIC laid out as an iPhone writes it, at absolute offsets with the Exif header", async () => {
    const apple = appleLayout(iphone);
    // The rewrite really changed the layout: the base offsets are gone.
    expect(ilocItems(apple).every((i) => view(apple).getUint32(i.baseAt) === 0)).toBe(true);
    await expectIphoneMetadata(apple);
  });

  it.each<Layout>([
    { iloc: 1, infe: 2, method: 0 },
    { iloc: 2, infe: 3, method: 0 },
    { iloc: 1, infe: 2, method: 1 },
  ])("gives the same metadata from a HEIC with iloc version $iloc, infe version $infe, the Exif item stored by method $method", async (layout) => {
    await expectIphoneMetadata(heicWith(layout));
  });

  // As a JPEG without EXIF: the photo has no metadata, which is not a failure.
  it("gives nothing for a HEIC with no Exif item", () => {
    expect(heicExif(withoutExif(iphone))).toBeUndefined();
  });

  // "When something fails": a HEIC that cannot be read is "could not be read", with its error.
  it("throws for a file with a HEIC's signature and nothing else, as the damaged fixture is", () => {
    expectThrows(fixture("damaged.heic"));
  });

  it("throws for a HEIC whose Exif item points past the end of the file", () => {
    const broken = new Uint8Array(iphone);
    const exifId = itemOfType(broken, "Exif").id;
    const [extent] = ilocItems(broken).find((i) => i.id === exifId)?.extents ?? [];
    if (extent === undefined) throw new Error("the fixture's Exif item has no extent");
    view(broken).setUint32(extent.lengthAt, 1 << 20);
    expectThrows(broken);
  });

  // Every part of the metadata is in the file's last bytes, so a HEIC cut short anywhere has lost
  // some of what the boxes point at: it throws, never giving a block cut short.
  it("throws for a HEIC cut short anywhere", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: iphone.length - 1 }), (length) => {
        expectThrows(iphone.slice(0, length));
      }),
      { numRuns: 200 },
    );
  });
});
