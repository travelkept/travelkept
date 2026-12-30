import { readFileSync } from "node:fs";
import exifr from "exifr";
import { describe, expect, it } from "vitest";
import { approximatePoint, type LogId, type Photo, type PhotoId, type TripId } from "../domain";
import { writeCopy } from "./photo-copy";

// Rewriting a reduced copy for a shared file: spec/trip-format.md, "Where the folders live" ("A
// place shown as area only": "Its reduced copy has its location removed and the rounded point
// written in when its coordinates are present, whatever its record said before"), and
// spec/features/photo-import.md, "Keeping originals". The export uses writeCopy on the device's
// copy, which may already carry the photo's exact point; no exact position may be left in it.

const fixture = (name: string) => new Blob([readFileSync(new URL(`../../tests/fixtures/photos/${name}`, import.meta.url))], { type: "image/jpeg" });
/** The fixture's own point, as its metadata says (tests/fixtures/photos/manifest.json, spot A). */
const exact = { lat: 25.033333333333335, lng: 121.5 };

const photo = (fields: Partial<Photo>): Photo => ({
  id: "photo-1" as PhotoId,
  tripId: "trip-1" as TripId,
  logId: "log-1" as LogId,
  contentHash: "a".repeat(64),
  time: { instant: Date.UTC(2026, 9, 1, 2, 0), zone: { kind: "offset", minutes: 480 }, zoneSource: "metadata" },
  timeSource: "metadata",
  coords: { kind: "absent" },
  ...fields,
});

interface Gps {
  latitude?: number;
  longitude?: number;
  GPSLatitude?: unknown;
  GPSLongitude?: unknown;
}
const gpsOf = async (blob: Blob): Promise<Gps> => ((await exifr.parse(new Uint8Array(await blob.arrayBuffer()), { gps: true, tiff: true })) as Gps | undefined) ?? {};

describe("writeCopy over a copy that already carries the photo's point", () => {
  it("starts from a copy that does carry it", async () => {
    expect(await gpsOf(fixture("gps-and-zone.jpg"))).toMatchObject({ latitude: exact.lat, longitude: exact.lng });
  });

  it.each([
    ["with a time from the photo", photo({ coords: { kind: "absent" } })],
    ["and nothing else to write", photo({ coords: { kind: "absent" }, timeSource: "file", time: { instant: Date.UTC(2026, 9, 1, 2, 0), zone: { kind: "offset", minutes: 480 }, zoneSource: "trip" } })],
    ["whose coordinates were stripped", photo({ coords: { kind: "stripped" } })],
  ])("leaves no point in it when the record has none, %s", async (_, record) => {
    const gps = await gpsOf(await writeCopy(fixture("gps-and-zone.jpg"), record));
    expect(gps.latitude).toBeUndefined();
    expect(gps.longitude).toBeUndefined();
    expect(gps.GPSLatitude).toBeUndefined();
  });

  it("leaves only the rounded point when the record's point is approximate", async () => {
    const rounded = approximatePoint(exact);
    const gps = await gpsOf(await writeCopy(fixture("gps-and-zone.jpg"), photo({ coords: { kind: "present", ...rounded, approximate: true } })));
    // EXIF keeps degrees, minutes and seconds as fractions: close to the rounded point, to well under a metre.
    expect(gps.latitude).toBeCloseTo(rounded.lat, 5);
    expect(gps.longitude).toBeCloseTo(rounded.lng, 5);
  });

  it("keeps the photo's pixels", async () => {
    const source = fixture("gps-and-zone.jpg");
    const copy = await writeCopy(source, photo({ coords: { kind: "absent" } }));
    // A JPEG still, which a browser opens.
    const bytes = new Uint8Array(await copy.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
    expect([bytes.at(-2), bytes.at(-1)]).toEqual([0xff, 0xd9]);
  });
});

// XMP can hold a position apart from EXIF's; a hand-made archive's copy may carry it.
describe("writeCopy over a copy that carries a point in XMP", () => {
  const xmp = 'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/" exif:GPSLatitude="25,2.0N" exif:GPSLongitude="121,30.0E"/>';
  const withXmp = async () => {
    const jpeg = new Uint8Array(await fixture("gps-and-zone.jpg").arrayBuffer());
    const length = xmp.length + 2;
    const segment = [0xff, 0xe1, length >> 8, length & 0xff, ...new TextEncoder().encode(xmp)];
    return new Blob([new Uint8Array([...jpeg.subarray(0, 2), ...segment, ...jpeg.subarray(2)])], { type: "image/jpeg" });
  };
  const textOf = async (blob: Blob) => new TextDecoder("latin1").decode(await blob.arrayBuffer());

  it.each([
    ["a rounded point to write", photo({ coords: { kind: "present", ...approximatePoint(exact), approximate: true } })],
    ["nothing to write", photo({ timeSource: "file", time: { instant: 0, zone: { kind: "offset", minutes: 0 }, zoneSource: "trip" } })],
  ])("drops the XMP segment, with %s", async (_, record) => {
    const source = await withXmp();
    expect(await textOf(source)).toContain("GPSLatitude=");

    const copy = await textOf(await writeCopy(source, record));

    expect(copy).not.toContain("ns.adobe.com/xap");
    expect(copy).not.toContain("GPSLatitude=");
  });
});
