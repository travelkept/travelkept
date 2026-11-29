// Composition root: the only file that may depend on every area. It chooses implementations
// (real or fake providers, storage) and hands them to the UI.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { TripId } from "./domain";
import { deviceStorageTop, deviceZone } from "./platform";
import { readPhoto, writeCopy } from "./providers";
import { TripStore, deviceFolder } from "./storage";
import { App, errorReport, type OpenTrip, type PhotoUrls, type Start } from "./ui";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
const container = root;

// TODO: a device holds one trip for now, so only the first stored trip is shown and no second one
// can be created (spec/features/trips.md, "Several trips");
// https://github.com/machichima/trip-recorder/issues/11.
async function storedTrip(store: TripStore): Promise<{ trip?: OpenTrip } | { error: Start }> {
  const [id] = await store.tripIds();
  if (id === undefined) return {};
  const result = await store.load(id);
  if (!result) return {};
  if (!result.ok) {
    // A trip that cannot be read is an error to show, never "no trips" (spec/trip-format.md).
    const what =
      result.reason === "newer-version"
        ? `Trip "${id}" was saved by a newer version of the app; update the app to open it`
        : `Couldn't read trip "${id}"`;
    return { error: { kind: "error", report: errorReport(what, result.detail) } };
  }
  const photos: PhotoUrls = {};
  for (const photo of result.file.contents.photos) {
    const blob = await store.photo(photo);
    if (blob) (photos[photo.logId] ??= []).push(URL.createObjectURL(blob));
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
    services: { store, readPhoto, writeCopy, deviceZone: deviceZone(), newTripId: () => crypto.randomUUID() as TripId },
    trip: stored.trip,
  };
}

function render(start: Start) {
  createRoot(container).render(
    <StrictMode>
      <App start={start} />
    </StrictMode>,
  );
}

load().then(render, (e: unknown) => {
  render({ kind: "error", report: errorReport("Couldn't open your trips", e) });
});
