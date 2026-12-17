import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mapLink } from "./map-link";

// "Open in maps": spec/features/photo-import.md, "Dealing with the to-do list", "Name places"; the
// pin card's, spec/features/map.md, "Editing a place"; the Android app's geo: links,
// spec/platform.md, "The Android app". Outside mainland China: a geo: link in the app, Google Maps
// in a browser; inside: Amap's own Android link to the places around the point in the app, Amap's
// marker page in a browser. The point is the
// place's own, in GPS coordinates, to six decimals; nothing else from the trip is in the link.
describe("mapLink", () => {
  const shanghai = { lat: 31.20803, lng: 121.46417 };

  it("in a browser is Google Maps searching the point, opened in a new tab", () => {
    expect(mapLink(shanghai, { geoLinks: false, mainlandChina: false })).toEqual({
      href: "https://www.google.com/maps/search/?api=1&query=31.208030,121.464170",
      newTab: true,
    });
  });

  it("in the Android app is a geo: link to the point, opened in place for Android to hand on", () => {
    expect(mapLink(shanghai, { geoLinks: true, mainlandChina: false })).toEqual({ href: "geo:31.208030,121.464170?q=31.208030,121.464170", newTab: false });
  });

  it("gives the coordinates to six decimals, rounding what is finer", () => {
    expect(mapLink({ lat: 25.0339687, lng: 121.5644722 }, { geoLinks: false, mainlandChina: false }).href).toBe("https://www.google.com/maps/search/?api=1&query=25.033969,121.564472");
    expect(mapLink({ lat: 25.0339687, lng: 121.5644722 }, { geoLinks: true, mainlandChina: false }).href).toBe("geo:25.033969,121.564472?q=25.033969,121.564472");
  });

  it("pads whole and short coordinates to six decimals", () => {
    expect(mapLink({ lat: 35, lng: 139.7 }, { geoLinks: false, mainlandChina: false }).href).toBe("https://www.google.com/maps/search/?api=1&query=35.000000,139.700000");
    expect(mapLink({ lat: 0, lng: 0 }, { geoLinks: true, mainlandChina: false }).href).toBe("geo:0.000000,0.000000?q=0.000000,0.000000");
  });

  it("keeps the sign of southern latitudes and western longitudes", () => {
    const honolulu = { lat: 21.2766, lng: -157.8277 };
    const sydney = { lat: -33.8568, lng: 151.2153 };
    const santiago = { lat: -33.4489, lng: -70.6693 };
    expect(mapLink(honolulu, { geoLinks: false, mainlandChina: false }).href).toBe("https://www.google.com/maps/search/?api=1&query=21.276600,-157.827700");
    expect(mapLink(sydney, { geoLinks: false, mainlandChina: false }).href).toBe("https://www.google.com/maps/search/?api=1&query=-33.856800,151.215300");
    expect(mapLink(santiago, { geoLinks: true, mainlandChina: false }).href).toBe("geo:-33.448900,-70.669300?q=-33.448900,-70.669300");
  });

  // Every point: the link names that point to six decimals and nothing more, as a web page in a
  // new tab in a browser and as a geo: link opened in place in the app.
  it("holds the point to six decimals and nothing else, for every point", () => {
    const point = fc.record({
      lat: fc.double({ min: -90, max: 90, noNaN: true, noDefaultInfinity: true }),
      lng: fc.double({ min: -180, max: 180, noNaN: true, noDefaultInfinity: true }),
    });
    fc.assert(
      fc.property(point, ({ lat, lng }) => {
        const pair = `${lat.toFixed(6)},${lng.toFixed(6)}`;
        expect(mapLink({ lat, lng }, { geoLinks: false, mainlandChina: false })).toEqual({ href: `https://www.google.com/maps/search/?api=1&query=${pair}`, newTab: true });
        expect(mapLink({ lat, lng }, { geoLinks: true, mainlandChina: false })).toEqual({ href: `geo:${pair}?q=${pair}`, newTab: false });
      }),
    );
  });

  const amap = (lng: string, lat: string) => `https://uri.amap.com/marker?position=${lng},${lat}&coordinate=wgs84&callnative=1&src=TravelKept`;

  it("in mainland China is Amap's marker page, longitude first, the point marked as GPS's, in a new tab", () => {
    expect(mapLink(shanghai, { geoLinks: false, mainlandChina: true })).toEqual({ href: amap("121.464170", "31.208030"), newTab: true });
  });

  // 美食|景点|购物|咖啡|酒店|交通, encoded: the kinds of place a trip visits, for Amap's list around the point.
  const keywords = "%E7%BE%8E%E9%A3%9F%7C%E6%99%AF%E7%82%B9%7C%E8%B4%AD%E7%89%A9%7C%E5%92%96%E5%95%A1%7C%E9%85%92%E5%BA%97%7C%E4%BA%A4%E9%80%9A";
  const amapApp = (lat: string, lng: string) => `androidamap://arroundpoi?sourceApplication=TravelKept&keywords=${keywords}&lat=${lat}&lon=${lng}&dev=1`;

  it("keeps the kinds of place a trip visits as Amap's keywords", () => {
    expect(decodeURIComponent(keywords)).toBe("美食|景点|购物|咖啡|酒店|交通");
  });

  it("in mainland China in the Android app is Amap's list of places around the point, marked as GPS's, opened in place", () => {
    expect(mapLink(shanghai, { geoLinks: true, mainlandChina: true })).toEqual({ href: amapApp("31.208030", "121.464170"), newTab: false });
  });

  it("gives Amap the point to six decimals, rounding what is finer", () => {
    expect(mapLink({ lat: 39.9087243, lng: 116.3974978 }, { geoLinks: false, mainlandChina: true }).href).toBe(amap("116.397498", "39.908724"));
  });

  it("holds the point to six decimals and nothing else in Amap's links, for every point", () => {
    const point = fc.record({
      lat: fc.double({ min: -90, max: 90, noNaN: true, noDefaultInfinity: true }),
      lng: fc.double({ min: -180, max: 180, noNaN: true, noDefaultInfinity: true }),
    });
    fc.assert(
      fc.property(point, ({ lat, lng }) => {
        expect(mapLink({ lat, lng }, { geoLinks: false, mainlandChina: true })).toEqual({ href: amap(lng.toFixed(6), lat.toFixed(6)), newTab: true });
        expect(mapLink({ lat, lng }, { geoLinks: true, mainlandChina: true })).toEqual({ href: amapApp(lat.toFixed(6), lng.toFixed(6)), newTab: false });
      }),
    );
  });
});
