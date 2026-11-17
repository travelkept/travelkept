// Composition root: the only file that may depend on every area. It chooses implementations
// (real or fake providers, storage) and hands them to the UI.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, type TripView } from "./ui";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
const container = root;

// ponytail: there is no storage yet, so development builds show the demo trip and production shows
// the empty state. Replaced by trips from storage when importing lands.
async function load(): Promise<TripView | undefined> {
  if (!import.meta.env.DEV) return undefined;
  return (await import("../tests/demo-trip")).demoTrip;
}

void load().then((trip) => {
  createRoot(container).render(
    <StrictMode>
      <App trip={trip} />
    </StrictMode>,
  );
});
