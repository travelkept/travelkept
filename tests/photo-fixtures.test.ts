import { readFileSync } from "node:fs";
import exifr from "exifr";
import { describe, expect, it } from "vitest";
import { classifyCoords } from "../src/domain";
import manifest from "./fixtures/photos/manifest.json";

// Stands in for the photo-reading provider until it exists: metadata comes from the file, the
// decision about what it means comes from the domain.
describe("photo fixtures", () => {
  it.each(manifest)("$file is classified as $coords", async ({ file, coords }) => {
    const bytes = readFileSync(new URL(`./fixtures/photos/${file}`, import.meta.url));
    const read = (await exifr.parse(bytes)) as { latitude?: number; longitude?: number } | undefined;

    expect(classifyCoords(read?.latitude, read?.longitude).kind).toBe(coords);
  });

  it("holds a duplicate that is byte-identical to its original", () => {
    const duplicate = manifest.find((photo) => photo.duplicateOf !== undefined);
    if (duplicate?.duplicateOf === undefined) throw new Error("fixture set has no duplicate");
    const read = (name: string) => readFileSync(new URL(`./fixtures/photos/${name}`, import.meta.url));

    expect(read(duplicate.file).equals(read(duplicate.duplicateOf))).toBe(true);
  });
});
