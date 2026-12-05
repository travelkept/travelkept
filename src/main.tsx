// Composition root: the only file that may depend on every area. It chooses implementations
// (real or fake providers, storage) and hands them to the UI.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { TripId } from "./domain";
import { browserUpdates, deviceStorageTop, deviceZone, keepStorage, noUpdates, readyUpdates, watchInstallOffers } from "./platform";
import { readPhoto, writeCopy } from "./providers";
import { TripStore, deviceFolder } from "./storage";
import { App, errorReport, refusal, type ErrorReport, type OpenTrip, type PhotoUrls, type Start } from "./ui";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
const container = root;

// Before anything else, since the browser can offer install as soon as the page loads.
watchInstallOffers();

// The service worker keeps the app for offline use, in the build only, so nothing is served stale
// in development (spec/platform.md, "Working offline"). There, "/?update-ready" shows the update
// notice as if a new version had arrived, so it can be tried.
const updates = import.meta.env.DEV
  ? new URLSearchParams(location.search).has("update-ready") ? readyUpdates() : noUpdates()
  : browserUpdates();

// TODO: a device holds one trip for now, so only the first stored trip is shown and no second one
// can be created (spec/features/trips.md, "Several trips");
// https://github.com/travelkept/travelkept/issues/11.
async function storedTrip(store: TripStore): Promise<{ trip?: OpenTrip } | { error: Start }> {
  for (const id of await store.tripIds()) {
    const opened = await openTrip(store, id);
    // A folder that is not a trip (no trip.json, or an empty one) is left by an import or save
    // that stopped partway, so it is passed over (spec/trip-format.md, "Where the folders live").
    if (!opened) continue;
    if ("error" in opened) return { error: { kind: "error", report: opened.error } };
    return opened;
  }
  return {};
}

/** A stored trip with its photos, undefined when there is no such trip. */
async function openTrip(store: TripStore, id: TripId): Promise<{ trip: OpenTrip } | { error: ErrorReport } | undefined> {
  const result = await store.load(id);
  if (!result) return undefined;
  // A trip that cannot be read is an error to show, never "no trips" (spec/trip-format.md).
  if (!result.ok) return { error: refusal(`Trip "${id}"`, `Couldn't read trip "${id}"`, result, updates.checkForUpdate) };
  const photos: PhotoUrls = {};
  for (const photo of result.file.contents.photos) {
    const blob = await store.photo(photo);
    if (blob) photos[photo.id] = URL.createObjectURL(blob);
  }
  return { trip: { file: result.file, photos } };
}

async function load(): Promise<Start> {
  // Development builds show the demo trip at "/?demo", leaving "/" to the device's own trips so
  // creating and importing can be tried there too.
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("demo")) {
    return { kind: "demo", trip: (await import("../tests/demo-trip")).demoTrip };
  }
  let top: FileSystemDirectoryHandle | undefined;
  try {
    top = await deviceStorageTop();
  } catch (e) {
    return { kind: "error", report: errorReport("Couldn't open this device's storage", e) };
  }
  // Without file storage nothing would survive a reload, so the app does not pretend to work.
  if (!top) return { kind: "no-storage" };
  const store = new TripStore(deviceFolder(top));
  const stored = await storedTrip(store);
  if ("error" in stored) return stored.error;
  return {
    kind: "device",
    services: {
      store,
      readPhoto,
      writeCopy,
      deviceZone: deviceZone(),
      newTripId: () => crypto.randomUUID() as TripId,
      keepData: keepStorage,
      async importTrip(zip) {
        const result = await store.importArchive(zip);
        if (!result.ok) return { error: refusal("The exported trip", "Couldn't import the trip", result, updates.checkForUpdate) };
        return (await openTrip(store, result.id)) ?? { error: errorReport("Couldn't import the trip", "its trip was not found after importing") };
      },
    },
    trip: stored.trip,
  };
}

function render(start: Start) {
  createRoot(container).render(
    <StrictMode>
      <App start={start} updates={updates} />
    </StrictMode>,
  );
}

load().then(render, (e: unknown) => {
  render({ kind: "error", report: errorReport("Couldn't open your trips", e) });
});
