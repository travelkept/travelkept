import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { gcj02ToWgs84, readPlaceInput, type PlaceInput } from "./index";

// spec/features/map.md, "Adding a place", "What a map app shares, and coordinates": what the user
// types or pastes into the one field, read on the device with no service asked. The screens are
// tested in tests/e2e/both-add-place.spec.ts; here are the many cases of the reading itself.
//
// Signatures, exported from src/domain/index.ts:
//
//   type PlaceInput =
//     // A point read from a link or a pair of coordinates, in WGS-84 (GCJ-02 already converted).
//     | { kind: "point"; lat: number; lng: number; name?: string | undefined; address?: string | undefined; source: "link" | "coordinates" }
//     // Text to search for: plain text, or the name (else the address) shared beside a short link.
//     // `address` is what was shared beside the link, shown on the confirm step and never searched.
//     | { kind: "search"; text: string; address?: string | undefined }
//     | { kind: "short-link" }      // a bare short link: open it and paste the full link
//     | { kind: "no-position" }     // a link with no point of a place in it
//     | { kind: "not-coordinates" } // a pair that cannot be a point on Earth
//     | { kind: "unknown-link" }    // a link the app does not read, with no name beside it
//   function readPlaceInput(text: string): PlaceInput
//
//   // GCJ-02 (China's system, Amap's) to WGS-84 (GPS's); a point outside mainland China is unchanged.
//   function gcj02ToWgs84(lat: number, lng: number): { lat: number; lng: number }

/** Metres between two points, on a sphere: plenty for "within a few metres". */
function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

type Point = Extract<PlaceInput, { kind: "point" }>;
type Search = Extract<PlaceInput, { kind: "search" }>;

function point(text: string): Point {
  const read = readPlaceInput(text);
  if (read.kind !== "point") throw new Error(`expected a point, read ${JSON.stringify(read)}`);
  return read;
}

function search(text: string): Search {
  const read = readPlaceInput(text);
  if (read.kind !== "search") throw new Error(`expected a search, read ${JSON.stringify(read)}`);
  return read;
}

// The well-known published WGS-84 to GCJ-02 offset, the reference the conversion is checked
// against. Only the forward direction has a closed form; the app needs the other one.
function wgs84ToGcj02(lat: number, lng: number): { lat: number; lng: number } {
  const a = 6378245.0;
  const ee = 0.006693421622965943;
  const x = lng - 105;
  const y = lat - 35;
  const shared = (20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2 / 3;
  let dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x)) + shared;
  dLat += (20 * Math.sin(y * Math.PI) + 40 * Math.sin(y / 3 * Math.PI)) * 2 / 3;
  dLat += (160 * Math.sin(y / 12 * Math.PI) + 320 * Math.sin(y * Math.PI / 30)) * 2 / 3;
  let dLng = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x)) + shared;
  dLng += (20 * Math.sin(x * Math.PI) + 40 * Math.sin(x / 3 * Math.PI)) * 2 / 3;
  dLng += (150 * Math.sin(x / 12 * Math.PI) + 300 * Math.sin(x / 30 * Math.PI)) * 2 / 3;
  const rad = lat / 180 * Math.PI;
  const m = 1 - ee * Math.sin(rad) ** 2;
  const s = Math.sqrt(m);
  return {
    lat: lat + dLat * 180 / ((a * (1 - ee)) / (m * s) * Math.PI),
    lng: lng + dLng * 180 / (a / s * Math.cos(rad) * Math.PI),
  };
}

// A real Amap share, copied from the app in December 2026: name, kind, address, short link.
const amapShare = "北京中关村理工大学亚朵S酒店\n高档型\n紫竹园街道北三环西路甲66-1号\nhttps://surl.amap.com/cID0bto14dkD";
// Where that short link leads, opened in a browser: p=<id>,<lat>,<lng>,<name>,<address>, in GCJ-02.
const amapExpanded =
  "https://wb.amap.com/?p=B0LUX5II8T%2C39.96257160087946%2C116.31069615483283%2C%E5%8C%97%E4%BA%AC%E4%B8%AD%E5%85%B3%E6%9D%91%E7%90%86%E5%B7%A5%E5%A4%A7%E5%AD%A6%E4%BA%9A%E6%9C%B5S%E9%85%92%E5%BA%97%2C%E7%B4%AB%E7%AB%B9%E5%9B%AD%E8%A1%97%E9%81%93%E5%8C%97%E4%B8%89%E7%8E%AF%E8%A5%BF%E8%B7%AF%E7%94%B266-1%E5%8F%B7";
// What Google's short link leads to, opened in a browser: an address and Google's own place
// identifier, and no point (spec/open-questions.md, "Short map links").
const googleExpandedNoPoint =
  "https://www.google.com/maps/place/Japan,+%E3%80%92616-8382+Kyoto,+Ukyo+Ward,+Sagatenryuji+Suminokuracho,+7-19+%E3%83%9E%E3%83%AB%E3%82%B7%E3%82%A7%E3%81%99%E3%81%BF%E3%81%AE%E3%81%8F%E3%82%89/data=!4m2!3m1!1s0x600107001b59f951:0xa701c3c7e89be00f!18m1!1e1?utm_source=mstt_1&entry=gps";
const googleShort = "https://maps.app.goo.gl/rLMtKJbBMr2RoJWR6?g_st=ac";

describe("readPlaceInput: Google Maps", () => {
  it("reads the place's own point (!3d!4d) before the view's centre (@)", () => {
    const read = point(
      "https://www.google.com/maps/place/Kiyomizu-dera/@34.9948561,135.7826289,17z/data=!3m1!4b1!4m6!3m5!1s0x600108d44d9c3f3f:0x7a0d8a6f3e9a0a7b!8m2!3d34.9948561!4d135.7850392!16zL20vMDJxMGNx",
    );
    expect(read).toMatchObject({ lat: 34.9948561, lng: 135.7850392, name: "Kiyomizu-dera", source: "link" });
  });

  it("reads the view's centre (@) when the link has no point of the place's own", () => {
    expect(point("https://www.google.com/maps/place/Kinkaku-ji/@35.0393707,135.7292431,17z")).toMatchObject({
      lat: 35.0393707,
      lng: 135.7292431,
      name: "Kinkaku-ji",
    });
  });

  it("decodes the name in the path, + as a space and %-escapes as text", () => {
    expect(point("https://www.google.com/maps/place/Fushimi+Inari+Taisha/@34.9671402,135.7726717,17z").name).toBe("Fushimi Inari Taisha");
    expect(point("https://www.google.com/maps/place/%E6%B8%85%E6%B0%B4%E5%AF%BA/@34.9948561,135.7850392,17z").name).toBe("清水寺");
  });

  // "... but not when it is only the pin's coordinates (a dropped pin's 35°00'53.0"N…)."
  it("ignores a dropped pin's name, which is only its coordinates", () => {
    const read = point(
      "https://www.google.com/maps/place/35%C2%B000'53.0%22N+135%C2%B046'42.0%22E/@35.0147222,135.7783333,17z/data=!3m1!4b1!4m4!3m3!8m2!3d35.0147222!4d135.7783333",
    );
    expect(read).toMatchObject({ lat: 35.0147222, lng: 135.7783333 });
    expect(read.name).toBeUndefined();
  });

  it("takes a negative latitude and longitude", () => {
    expect(point("https://www.google.com/maps/place/Sydney+Opera+House/@-33.8567844,151.213108,17z/data=!3d-33.8567844!4d151.2152967")).toMatchObject({
      lat: -33.8567844,
      lng: 151.2152967,
    });
  });

  // "A link to a search or to directions has no point of a place in it, whatever @ it carries."
  it.each([
    ["a search link", "https://www.google.com/maps/search/ramen/@35.0116,135.7681,15z"],
    ["a directions link", "https://www.google.com/maps/dir/Kyoto+Station/Kiyomizu-dera/@34.9915,135.7698,15z/data=!4m2!4m1!3e2"],
  ])("finds no position in %s", (_, link) => {
    expect(readPlaceInput(link)).toEqual({ kind: "no-position" });
  });

  // NOTE: what the short link above leads to. "A full link is read for its point"; this one has
  // none, and "a link with no point in it is not guessed at", so its address is not searched.
  it("finds no position in an expanded share link that carries an address but no point", () => {
    expect(readPlaceInput(googleExpandedNoPoint)).toEqual({ kind: "no-position" });
  });

  it.each([
    ["maps.app.goo.gl", googleShort],
    ["goo.gl/maps", "https://goo.gl/maps/4f8sZzQ3xYb2"],
  ])("tells a bare %s short link apart", (_, link) => {
    expect(readPlaceInput(link)).toEqual({ kind: "short-link" });
  });

  it("searches for the name shared beside a short link, never the link", () => {
    const read = search(`Kiyomizu-dera\n1-chōme-294 Kiyomizu, Higashiyama Ward, Kyoto, 605-0862, Japan\n${googleShort}`);
    expect(read.text).toBe("Kiyomizu-dera");
  });

  it("reads a full link pasted inside shared text", () => {
    expect(point("Kinkaku-ji\nhttps://www.google.com/maps/place/Kinkaku-ji/@35.0393707,135.7292431,17z")).toMatchObject({
      lat: 35.0393707,
      lng: 135.7292431,
      name: "Kinkaku-ji",
      source: "link",
    });
  });
});

describe("readPlaceInput: Amap", () => {
  // "The name is read from the text and searched for; the address is shown on the confirm step but
  // not searched, ... and the kind is dropped."
  it("searches a share's name, keeps its address to show, and drops its kind and link", () => {
    const read = search(amapShare);
    expect(read.text).toBe("北京中关村理工大学亚朵S酒店");
    expect(read.address).toBe("紫竹园街道北三环西路甲66-1号");
    expect(read.text).not.toContain("高档型");
  });

  it("tells a bare short link apart", () => {
    expect(readPlaceInput("https://surl.amap.com/cID0bto14dkD")).toEqual({ kind: "short-link" });
  });

  // wb.amap.com/?p=<id>,<lat>,<lng>,<name>,<address>, in GCJ-02, converted on the way in.
  it("reads the point, name and address of the link a short one leads to, converted from GCJ-02", () => {
    const read = point(amapExpanded);
    expect(read).toMatchObject({ name: "北京中关村理工大学亚朵S酒店", address: "紫竹园街道北三环西路甲66-1号", source: "link" });
    // A few hundred metres from the GCJ-02 point, where GPS has it.
    expect(read.lat).toBeCloseTo(39.9613, 3);
    expect(read.lng).toBeCloseTo(116.3046, 3);
    expect(metres(read, { lat: 39.96257160087946, lng: 116.31069615483283 })).toBeGreaterThan(300);
  });

  it("keeps a comma inside the name of a wb.amap.com link, taking the last field as the address", () => {
    const link = `https://wb.amap.com/?p=B0TEST0001%2C39.9087%2C116.3975%2C${encodeURIComponent("Café, Bar")}%2C${encodeURIComponent("东长安街1号")}`;
    expect(point(link)).toMatchObject({ name: "Café, Bar", address: "东长安街1号" });
  });

  // uri.amap.com/marker?position=<lng>,<lat>&name=…: longitude first.
  it("reads a marker link's position longitude first, converted from GCJ-02", () => {
    const read = point(`https://uri.amap.com/marker?position=116.31069615483283,39.96257160087946&name=${encodeURIComponent("亚朵S酒店")}`);
    expect(read.name).toBe("亚朵S酒店");
    expect(read.lat).toBeCloseTo(39.9613, 3);
    expect(read.lng).toBeCloseTo(116.3046, 3);
  });

  it("leaves a marker link's point in Hong Kong as it is", () => {
    expect(point("https://uri.amap.com/marker?position=114.1722,22.2953&name=Star%20Ferry")).toMatchObject({ lat: 22.2953, lng: 114.1722 });
  });

  // "An Amap place page that is only an identifier" has no point in it.
  it("finds no position in a place page that is only an identifier", () => {
    expect(readPlaceInput("https://www.amap.com/place/B0LUX5II8T")).toEqual({ kind: "no-position" });
  });

  it("never searches a link, whatever name is shared beside it", () => {
    const name = fc.string({ unit: fc.constantFrom("亚", "朵", "酒", "店", "清", "水", "寺", "北", "京", " ", "A", "B", "x", "y", "-", "·"), maxLength: 20 }).map((s) => `店${s}`.trim());
    fc.assert(
      fc.property(name, fc.stringMatching(/^[A-Za-z0-9]{8,14}$/), (shop, id) => {
        const read = search(`${shop}\n高档型\n紫竹园街道北三环西路甲66-1号\nhttps://surl.amap.com/${id}`);
        expect(read.text).toBe(shop);
        expect(read.text).not.toMatch(/https?:|amap/);
      }),
    );
  });
});

describe("readPlaceInput: coordinates", () => {
  it.each([
    ["a comma and a space", "35.0147, 135.678"],
    ["a comma", "35.0147,135.678"],
    ["a space", "35.0147 135.678"],
    ["a semicolon", "35.0147;135.678"],
    ["a semicolon and a space", "35.0147; 135.678"],
    ["spaces around", "  35.0147, 135.678 \n"],
  ])("reads latitude then longitude separated by %s", (_, text) => {
    const read = point(text);
    expect(read).toMatchObject({ lat: 35.0147, lng: 135.678, source: "coordinates" });
    expect(read.name).toBeUndefined();
  });

  it("reads negative values", () => {
    expect(point("-33.8568, -151.2153")).toMatchObject({ lat: -33.8568, lng: -151.2153 });
  });

  it("reads any point on Earth, edges included, whatever the separator", () => {
    const separator = fc.constantFrom(", ", ",", " ", ";", "; ");
    const lat = fc.integer({ min: -90_000_000, max: 90_000_000 }).map((n) => n / 1_000_000);
    const lng = fc.integer({ min: -180_000_000, max: 180_000_000 }).map((n) => n / 1_000_000);
    fc.assert(
      fc.property(lat, lng, separator, (la, ln, sep) => {
        expect(point(`${String(la)}${sep}${String(ln)}`)).toMatchObject({ lat: la, lng: ln, source: "coordinates" });
      }),
    );
  });

  // "A pair that cannot be a point on Earth (a latitude beyond 90, or a longitude beyond 180) says so."
  it.each([
    ["a latitude beyond 90", "91, 135"],
    ["a latitude beyond -90", "-90.5, 135"],
    ["a longitude beyond 180", "35, 181"],
    ["a longitude beyond -180", "35, -180.01"],
    ["longitude first", "135.678, 35.0147"],
  ])("refuses %s", (_, text) => {
    expect(readPlaceInput(text)).toEqual({ kind: "not-coordinates" });
  });

  it("refuses every pair beyond the poles or the date line", () => {
    const beyond = fc.integer({ min: 1, max: 1_000_000 }).map((n) => n / 1000);
    const pairs = fc.oneof(
      fc.tuple(beyond.map((b) => 90 + b), fc.integer({ min: -180, max: 180 })),
      fc.tuple(fc.integer({ min: -90, max: 90 }), beyond.map((b) => -(180 + b))),
    );
    fc.assert(
      fc.property(pairs, ([la, ln]) => {
        expect(readPlaceInput(`${String(la)}, ${String(ln)}`)).toEqual({ kind: "not-coordinates" });
      }),
    );
  });
});

describe("readPlaceInput: plain text", () => {
  it.each(["清水寺", "Kiyomizu-dera", "一蘭 渋谷", "7-Eleven", "35.0147"])("searches for %s as typed", (text) => {
    expect(readPlaceInput(text)).toEqual({ kind: "search", text });
  });

  it("searches for any name as typed, trimmed", () => {
    const name = fc.string({ unit: fc.constantFrom("清", "水", "寺", "一", "蘭", "渋", "谷", "東", "京", "タ", "ワ", "ー", " ", "K", "y", "o", "a", "-", "'", "&"), minLength: 1, maxLength: 30 }).filter((s) => s.trim() !== "");
    fc.assert(
      fc.property(name, (text) => {
        expect(readPlaceInput(` ${text} `)).toEqual({ kind: "search", text: text.trim() });
      }),
    );
  });
});

// spec/features/map.md: "Amap's coordinates inside mainland China (not Hong Kong, Macau or Taiwan)
// are in China's GCJ-02 system ... and are converted on the way in."
describe("gcj02ToWgs84", () => {
  it.each([
    ["Tiananmen", { lat: 39.9087, lng: 116.3975 }, { lat: 39.907299, lng: 116.391259 }],
    ["the hotel in the Amap link", { lat: 39.96257160087946, lng: 116.31069615483283 }, { lat: 39.961301, lng: 116.304607 }],
  ])("moves a point in Beijing (%s) to where GPS has it", (_, gcj, wgs) => {
    expect(metres(gcj02ToWgs84(gcj.lat, gcj.lng), wgs)).toBeLessThan(5);
  });

  it.each([
    ["Kyoto", 34.9949, 135.785],
    ["Seoul", 37.5665, 126.978],
    ["Taipei", 25.033, 121.5654],
    ["Hong Kong, Tsim Sha Tsui", 22.2953, 114.1722],
    ["Hong Kong, Yuen Long", 22.4445, 114.0222],
    ["Macau, Senado Square", 22.1935, 113.5397],
    ["Macau, Taipa", 22.157, 113.556],
    ["Paris", 48.8566, 2.3522],
  ])("leaves a point in %s as it is", (_, lat, lng) => {
    expect(gcj02ToWgs84(lat, lng)).toEqual({ lat, lng });
  });

  // Mainland China's outline, not a rectangle: these sit a few kilometres from Hong Kong and Macau.
  it.each([
    ["Shenzhen, Futian", 22.541, 114.058],
    ["Zhuhai", 22.25, 113.58],
  ])("converts a point in %s, across the border", (_, lat, lng) => {
    expect(metres(gcj02ToWgs84(lat, lng), { lat, lng })).toBeGreaterThan(200);
  });

  it("gives back, offset again, the GCJ-02 point it was given, anywhere in mainland China", () => {
    const inland = fc.record({
      lat: fc.integer({ min: 25_000, max: 40_000 }).map((n) => n / 1000),
      lng: fc.integer({ min: 100_000, max: 118_000 }).map((n) => n / 1000),
    });
    fc.assert(
      fc.property(inland, (gcj) => {
        const wgs = gcj02ToWgs84(gcj.lat, gcj.lng);
        // The inverse steps back until it no longer moves, so offsetting it again lands within
        // centimetres of where it started.
        expect(metres(wgs84ToGcj02(wgs.lat, wgs.lng), gcj)).toBeLessThan(0.05);
      }),
    );
  });

  it("leaves every point of the southern hemisphere as it is", () => {
    const south = fc.record({
      lat: fc.integer({ min: -89_000, max: -1_000 }).map((n) => n / 1000),
      lng: fc.integer({ min: -180_000, max: 180_000 }).map((n) => n / 1000),
    });
    fc.assert(
      fc.property(south, ({ lat, lng }) => {
        expect(gcj02ToWgs84(lat, lng)).toEqual({ lat, lng });
      }),
    );
  });
});

// "A link the app does not read (from another map app, or any other site) is not guessed at.
// Pasted beside a name, the name is searched for; alone, the field says the app reads links from
// Google Maps and Amap, and coordinates."
describe("readPlaceInput: links the app does not read", () => {
  it.each([
    ["OpenStreetMap", "https://www.openstreetmap.org/#map=17/35.01470/135.67800"],
    ["Apple Maps", "https://maps.apple.com/?ll=35.0147,135.678&q=Kinkaku-ji"],
    ["any other site", "https://example.com/kyoto/kinkaku-ji"],
  ])("tells a bare link from %s apart", (_, link) => {
    expect(readPlaceInput(link)).toEqual({ kind: "unknown-link" });
  });

  it("searches for the name shared beside one, never the link", () => {
    const read = search("Kinkaku-ji\nhttps://www.openstreetmap.org/#map=17/35.03937/135.72924");
    expect(read.text).toBe("Kinkaku-ji");
  });
});

describe("readPlaceInput: Google's maps?q= links", () => {
  it.each([
    ["www.google.com/maps?q=", "https://www.google.com/maps?q=35.0393707,135.7292431"],
    ["maps.google.com/?q=", "https://maps.google.com/?q=35.0393707,135.7292431"],
  ])("reads the point of %s", (_, link) => {
    expect(point(link)).toMatchObject({ lat: 35.0393707, lng: 135.7292431, source: "link" });
  });

  it("takes the name from the text when the link has none", () => {
    expect(point("Kinkaku-ji\nhttps://www.google.com/maps?q=35.0393707,135.7292431")).toMatchObject({ name: "Kinkaku-ji", lat: 35.0393707 });
  });
});

// "The place's name is read from the link ... or the text, but not when it is only the pin's
// coordinates (a dropped pin's 35°00'53.0"N…)."
describe("readPlaceInput: a dropped pin's coordinates in the text", () => {
  const dropped = `35°00'53.0"N 135°46'42.0"E`;

  it("is not taken as the name of a full link's point", () => {
    const read = point(`${dropped}\nhttps://www.google.com/maps?q=35.0147222,135.7783333`);
    expect(read).toMatchObject({ lat: 35.0147222, lng: 135.7783333 });
    expect(read.name).toBeUndefined();
  });

  it("leaves the address beside a short link to be searched for", () => {
    expect(readPlaceInput(`${dropped}\nSagatenryuji, Kyoto\nhttps://maps.app.goo.gl/rLMtKJbBMr2RoJWR6`)).toEqual({ kind: "search", text: "Sagatenryuji, Kyoto" });
  });

  it("is not searched for beside a short link", () => {
    expect(readPlaceInput(`${dropped}\nhttps://maps.app.goo.gl/rLMtKJbBMr2RoJWR6`)).toEqual({ kind: "short-link" });
  });
});
