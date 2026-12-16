import { inAndroidApp } from "./android-app";

/** The kinds of place a trip visits, which Amap's list around a point requires: food, sights, shops, cafés, hotels, transport. */
const TRIP_KINDS = encodeURIComponent("美食|景点|购物|咖啡|酒店|交通");

/** Where a point is, as far as which map opens it. */
interface MapLinkPlace {
  /** The Android app hands geo: and androidamap: links to the phone's map apps. */
  geoLinks: boolean;
  /** Inside mainland China, where Google is out of reach and maps use GCJ-02. */
  mainlandChina: boolean;
}

/**
 * Where "Open in maps" goes for a point (spec/features/photo-import.md, "Dealing with the to-do
 * list", "Name places"; spec/platform.md, "The Android app"). The link names the point alone, to
 * six decimals, so nothing else from the trip leaves the device. In mainland China it is Amap,
 * told the point is GPS's so Amap converts it to its own system: inside the app Amap's own Android
 * link to its list of places around the point, which the app hands to the Amap app (or, without
 * it, as a geo: link to the map apps); in a
 * browser Amap's marker page, asked to open the Amap app where there is one. Elsewhere, inside the app a geo: link is handed on to Android,
 * which offers the map apps; a browser opens Google Maps in a new tab so the trip stays open.
 */
export function mapLink(point: { lat: number; lng: number }, { geoLinks, mainlandChina }: MapLinkPlace): { href: string; newTab: boolean } {
  const lat = point.lat.toFixed(6);
  const lng = point.lng.toFixed(6);
  if (mainlandChina && geoLinks) return { href: `androidamap://arroundpoi?sourceApplication=TravelKept&keywords=${TRIP_KINDS}&lat=${lat}&lon=${lng}&dev=1`, newTab: false };
  if (mainlandChina) return { href: `https://uri.amap.com/marker?position=${lng},${lat}&coordinate=wgs84&callnative=1&src=TravelKept`, newTab: true };
  if (geoLinks) return { href: `geo:${lat},${lng}?q=${lat},${lng}`, newTab: false };
  return { href: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`, newTab: true };
}

/** `mapLink` for the environment the page runs in; whether the point is in mainland China is the caller's to say. */
export function currentMapLink(point: { lat: number; lng: number }, mainlandChina: boolean): { href: string; newTab: boolean } {
  return mapLink(point, { geoLinks: inAndroidApp(), mainlandChina });
}
