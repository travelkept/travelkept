// Composition root: the only file that may depend on every area. It chooses implementations
// (real or fake providers, storage) and hands them to the UI.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { LogId } from "./domain";
import { deviceStorageTop } from "./platform";
import { TripStore, deviceFolder } from "./storage";
import { App, errorReport, type ErrorReport, type TripView } from "./ui";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
const container = root;

interface Start {
  canStore: boolean;
  trip?: TripView | undefined;
  error?: ErrorReport | undefined;
}

// TODO: shows the first stored trip; choosing between trips comes with creating them.
async function storedTrip(store: TripStore): Promise<Start> {
  const [id] = await store.tripIds();
  if (id === undefined) return { canStore: true };
  const result = await store.load(id);
  if (!result) return { canStore: true };
  if (!result.ok) {
    // A trip that cannot be read is an error to show, never "no trips" (spec/trip-format.md).
    const what =
      result.reason === "newer-version"
        ? `Trip "${id}" was saved by a newer version of the app; update the app to open it`
        : `Couldn't read trip "${id}"`;
    return { canStore: true, error: errorReport(what, result.detail) };
  }
  const { trip, places, logs, photos } = result.file.contents;
  const urls: Partial<Record<LogId, string[]>> = {};
  for (const photo of photos) {
    const blob = await store.photo(photo);
    if (blob) (urls[photo.logId] ??= []).push(URL.createObjectURL(blob));
  }
  return { canStore: true, trip: { name: trip.name, places, logs, photos: urls } };
}

async function load(): Promise<Start> {
  let top: FileSystemDirectoryHandle | undefined;
  try {
    top = await deviceStorageTop();
  } catch (e) {
    return { canStore: true, error: errorReport("Couldn't open this device's storage", e) };
  }
  // Without file storage nothing would survive a reload, so the app does not pretend to work.
  if (!top) return { canStore: false };
  const start = await storedTrip(new TripStore(deviceFolder(top)));
  if (start.trip || start.error || !import.meta.env.DEV) return start;
  // Development builds show the demo trip until a trip is stored.
  return { canStore: true, trip: (await import("../tests/demo-trip")).demoTrip };
}

function render(start: Start) {
  createRoot(container).render(
    <StrictMode>
      <App trip={start.trip} canStore={start.canStore} error={start.error} />
    </StrictMode>,
  );
}

load().then(render, (e: unknown) => {
  render({ canStore: true, error: errorReport("Couldn't open your trips", e) });
});
