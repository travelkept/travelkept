import { readFileSync } from "node:fs";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readPhoto } from "./index";

// spec/features/photo-import.md, "Choosing photos": "Files that are not photos (a folder's videos,
// sidecar files, notes) are skipped, and the summary says how many. A file is a photo when the
// browser calls it an image, or its signature names an image format: JPEG, PNG, WebP, GIF, AVIF or
// BMP, which the browser opens, or HEIC or TIFF, which are 'not supported yet'. This is decided from
// the file's type and first bytes, so a video is skipped without being read."
//
// The real reader runs here on the fixtures (tests/fixtures/photos, scripts/make-photo-fixtures.mjs)
// and on files made of a signature alone. A file it skips reads as { kind: "not-a-photo" }. Opening
// a photo needs a browser, which this is not, so for a photo the check is only that the reader did
// not skip it: it went on to read it, whatever came of that here.

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/photos/${name}`, import.meta.url)));
const fileOf = (bytes: Uint8Array, name: string, type: string) => new File([new Uint8Array(bytes)], name, { type });
const bytesOf = (...parts: (string | number[])[]) =>
  // Every string here is ASCII, so its UTF-8 bytes are its characters.
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? Array.from(new TextEncoder().encode(p)) : p)));

/** "not-a-photo" when the reader skipped the file, else "read on": it took the file for a photo. */
async function verdict(file: File): Promise<"not-a-photo" | "read on"> {
  try {
    const result: { kind: string } = await readPhoto(file);
    return result.kind === "not-a-photo" ? "not-a-photo" : "read on";
  } catch {
    return "read on";
  }
}

/** An ISO-BMFF ftyp box of `brand`, as a HEIC, an AVIF or an MP4 starts, then some bytes. */
const ftyp = (brand: string, compatible: string[] = []) => {
  const size = 16 + compatible.length * 4;
  return bytesOf([0, 0, 0, size], "ftyp", brand, [0, 0, 0, 0], compatible.join(""), "more bytes after the box");
};

/** The first bytes of each image format the spec names, and of each kind of file it does not. */
const imageSignatures: [string, Uint8Array][] = [
  ["JPEG", bytesOf([0xff, 0xd8, 0xff, 0xe0], "JFIF rest")],
  ["PNG", bytesOf([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a], "IHDR rest")],
  ["WebP", bytesOf("RIFF", [0x24, 0, 0, 0], "WEBPVP8 rest")],
  ["GIF 89a", bytesOf("GIF89a rest")],
  ["GIF 87a", bytesOf("GIF87a rest")],
  ["AVIF", ftyp("avif", ["mif1", "miaf"])],
  ["BMP", bytesOf("BM", [0x46, 0, 0, 0, 0, 0, 0, 0, 0x36, 0, 0, 0], "rest")],
  ["HEIC", ftyp("heic", ["mif1", "heic"])],
  ["HEIC, brand mif1", ftyp("mif1", ["heic"])],
  ["TIFF, little-endian", bytesOf("II", [0x2a, 0], "rest")],
  ["TIFF, big-endian", bytesOf("MM", [0, 0x2a], "rest")],
];

const otherSignatures: [string, Uint8Array][] = [
  ["an MP4 video", ftyp("isom", ["isom", "iso2", "avc1", "mp41"])],
  ["a QuickTime video", ftyp("qt  ", ["qt  "])],
  ["a PDF", bytesOf("%PDF-1.7 rest")],
  ["a ZIP", bytesOf("PK", [3, 4], "rest")],
  ["an XMP sidecar", bytesOf("<x:xmpmeta xmlns:x='adobe:ns:meta/'>")],
  ["a text", bytesOf("Day 1: the temple.\n")],
  ["an empty", new Uint8Array()],
];

describe("readPhoto, telling photos from other files", () => {
  it("skips the fixture video and notes as not photos, by their type", async () => {
    expect(await readPhoto(fileOf(fixture("clip.mp4"), "clip.mp4", "video/mp4"))).toEqual({ kind: "not-a-photo" });
    expect(await readPhoto(fileOf(fixture("notes.txt"), "notes.txt", "text/plain"))).toEqual({ kind: "not-a-photo" });
  });

  it("skips the fixture video and notes with no type, by their first bytes", async () => {
    expect(await readPhoto(fileOf(fixture("clip.mp4"), "clip", ""))).toEqual({ kind: "not-a-photo" });
    expect(await readPhoto(fileOf(fixture("notes.txt"), "notes", "application/octet-stream"))).toEqual({ kind: "not-a-photo" });
  });

  it("takes the fixture JPEG with no extension and no type for a photo, by its signature", async () => {
    expect(await verdict(fileOf(fixture("photo-without-extension"), "photo-without-extension", ""))).toBe("read on");
  });

  it("does not skip the fixtures the browser cannot open, HEIC and TIFF, so they are named as not supported", async () => {
    expect(await verdict(fileOf(fixture("unsupported.heic"), "unsupported.heic", ""))).toBe("read on");
    expect(await verdict(fileOf(fixture("unsupported.tiff"), "unsupported.tiff", ""))).toBe("read on");
  });

  // "... so a video is skipped without being read": only its first bytes are looked at.
  it("skips a video without reading the whole file", async () => {
    class OnlyItsStart extends File {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return Promise.reject(new Error("read the whole file"));
      }
      override text(): Promise<string> {
        return Promise.reject(new Error("read the whole file"));
      }
      override stream(): ReturnType<File["stream"]> {
        throw new Error("read the whole file");
      }
      override bytes(): ReturnType<File["bytes"]> {
        return Promise.reject(new Error("read the whole file"));
      }
    }
    const clip = new OnlyItsStart([fixture("clip.mp4"), new Uint8Array(1 << 20)], "clip.mp4", { type: "video/mp4" });
    const untyped = new OnlyItsStart([fixture("clip.mp4"), new Uint8Array(1 << 20)], "clip", { type: "" });

    expect(await readPhoto(clip)).toEqual({ kind: "not-a-photo" });
    expect(await readPhoto(untyped)).toEqual({ kind: "not-a-photo" });
  });

  for (const [format, bytes] of imageSignatures) {
    it(`takes a file whose signature names ${format} for a photo, whatever its type says`, async () => {
      for (const type of ["", "application/octet-stream", "video/mp4", "text/plain"]) {
        expect(await verdict(fileOf(bytes, "file", type)), `type "${type}"`).toBe("read on");
      }
    });
  }

  for (const [kind, bytes] of otherSignatures) {
    it(`skips ${kind} file the browser does not call an image`, async () => {
      for (const type of ["", "application/octet-stream", "video/mp4", "text/plain", "application/pdf"]) {
        expect(await readPhoto(fileOf(bytes, "file", type)), `type "${type}"`).toEqual({ kind: "not-a-photo" });
      }
    });
  }

  // "A file is a photo when the browser calls it an image": its bytes do not matter.
  it("takes any file the browser calls an image for a photo, whatever its bytes", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 64 }), fc.constantFrom("image/jpeg", "image/png", "image/heic", "image/tiff", "image/webp", "image/x-unknown"), async (bytes, type) => {
        expect(await verdict(fileOf(bytes, "file", type))).toBe("read on");
      }),
      { numRuns: 100 },
    );
  });

  it("skips any file that is neither called an image nor starts with an image signature", async () => {
    const hasImageSignature = (b: Uint8Array) => {
      const head = String.fromCharCode(...b.subarray(0, 12));
      return (
        head.startsWith("\xff\xd8\xff") || head.startsWith("\x89PNG") || head.startsWith("GIF8") || head.startsWith("BM") ||
        head.startsWith("RIFF") || head.startsWith("II") || head.startsWith("MM") || head.slice(4, 8) === "ftyp"
      );
    };
    await fc.assert(
      fc.asyncProperty(
        fc.uint8Array({ maxLength: 64 }).filter((b) => !hasImageSignature(b)),
        fc.constantFrom("", "application/octet-stream", "video/mp4", "text/plain", "application/xml"),
        async (bytes, type) => {
          expect(await readPhoto(fileOf(bytes, "file", type))).toEqual({ kind: "not-a-photo" });
        },
      ),
      { numRuns: 100 },
    );
  });
});

// spec/features/photo-import.md, "Reading metadata": "The camera that took the photo is read from
// the metadata's make and model, kept as one text". Decoding needs a browser, which this is not, so
// the browser's decoder and canvas are stood in for here; what is read from the metadata is the
// reader's own work.
describe("readPhoto, reading the camera", () => {
  beforeEach(() => {
    vi.stubGlobal("createImageBitmap", () => Promise.resolve({ width: 1, height: 1, close: () => undefined }));
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return { imageSmoothingQuality: "low", drawImage: () => undefined };
        }
        convertToBlob() {
          return Promise.resolve(new Blob([], { type: "image/jpeg" }));
        }
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const cameraOf = async (name: string) => {
    const result = await readPhoto(fileOf(fixture(name), name, "image/jpeg"));
    if (result.kind !== "read") throw new Error(`${name} was not read: ${result.kind}`);
    return result.reading.camera;
  };

  it("names the camera as its make, then its model", async () => {
    expect(await cameraOf("clock-sony-1011.jpg")).toBe("SONY ILCE-6000");
    expect(await cameraOf("clock-phone-c-0945.jpg")).toBe("Google Pixel 8");
  });

  it("names no camera for a photo whose metadata names none", async () => {
    expect(await cameraOf("gps-and-zone.jpg")).toBeUndefined();
    expect(await cameraOf("no-metadata.jpg")).toBeUndefined();
  });
});
