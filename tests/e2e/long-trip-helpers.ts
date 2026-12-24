// A long trip for the phone's row of cards: 40 logs over five days, each at its own place along a
// route from Beijing south, each with two photos, as a two-week trip has. Written straight into the
// browser's file storage (card-helpers.ts), with a copy of a fixture photo for every photo.
import type { Page } from "@playwright/test";
import { storeTrip, type StoredPhoto, type StoredTripJson } from "./card-helpers";

const LONG_TRIP_LOGS = 40;

function longTrip(): StoredTripJson {
  const places: unknown[] = [];
  const logs: unknown[] = [];
  const photos: StoredPhoto[] = [];
  let n = 0;
  for (let i = 0; i < LONG_TRIP_LOGS; i++) {
    const date = `2026-12-${String(1 + Math.floor(i / 8)).padStart(2, "0")}`;
    const instant = new Date(Date.parse(`${date}T08:00:00+08:00`) + (i % 8) * 90 * 60_000).toISOString().replace(".000Z", "Z");
    const time = { instant, zone: "+08:00", zoneSource: "metadata" };
    const lat = 39.9 - i * 0.2;
    const lng = 116.4 + i * 0.05;
    places.push({ id: `p${String(i)}`, lat, lng, name: `Stop ${String(i)}`, source: "search" });
    logs.push({ id: `l${String(i)}`, time, createdAt: instant, placeId: `p${String(i)}` });
    for (let k = 0; k < 2; k++) {
      n += 1;
      const shot = new Date(Date.parse(instant) + k * 600_000).toISOString().replace(".000Z", "Z");
      photos.push({ id: `ph${String(n)}`, logId: `l${String(i)}`, contentHash: String(n).padStart(12, "0").padEnd(64, "d"), time: { instant: shot, zone: "+08:00", zoneSource: "metadata" }, timeSource: "metadata", coords: { kind: "present", lat, lng } });
    }
  }
  return { schemaVersion: 1, trip: { id: "long-trip", name: "Long trip", homeZone: "Asia/Shanghai" }, places, logs, photos };
}

/** Writes the long trip and opens it. */
export async function openLongTrip(page: Page): Promise<void> {
  const trip = longTrip();
  await storeTrip(page, trip, Object.fromEntries(trip.photos.map((p) => [p.id, "gps-and-zone.jpg"])));
}
