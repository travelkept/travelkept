// Composition root: the only file that may depend on every area. It chooses implementations
// (real or fake providers, storage) and hands them to the UI.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { GroupId, LogId, NameLanguage, PlaceId, TripId } from "./domain";
import {
  appAuthorize, appSignOut, browserUpdates, canDrawMap, canWorkInBackground, deviceLanguages, deviceStorageTop, deviceZone, howToSignIn, isOnline, keepStorage, noUpdates, onOnline, photoLocations, readyUpdates, saveDownload, watchInstallOffers,
} from "./platform";
import { appSignIn, fakeCityLookup, photonCity, photonPacer, fakePlaceSearch, fakePointsOfInterest, fakePreloader, fakeRemoteTrips, fakeReverseGeocoder, fakeSignIn, firstThenFallback, googleDrive, googleSignIn, keptCity, keptPointsOfInterest, openFreeMap, overpass, overpassPreloader, photon, photonPointsOfInterest, photonReverse, photoWorkers, plainMap, rankedSearch, zoneAt, type RemoteTrips, type SignIn } from "./providers";
import { addRemoval, isUploaded, lookupStore, readSyncState, saveSyncState, TripStore, deviceFolder, readLanguageChoice, visitLanguage, endVisitLanguage } from "./storage";
import { App, chosenLanguage, errorReport, htmlLang, LanguageProvider, previewFromAddress, type MapSetup, type ShareSetup, type Start } from "./ui";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
const container = root;

// The interface's language as the app opens, marked on the page before anything is drawn
// (spec/platform.md, "The interface language"). The device's languages are not followed until every
// screen has its Chinese; until then Chinese is only chosen, or asked for in the address.
const opening = {
  device: deviceLanguages(),
  preview: visitLanguage(previewFromAddress(location.search)),
  chineseLive: false,
};
// What the address asked for is kept for the visit, so it leaves the address as soon as it is read:
// a reload keeps it from there, and going back to an earlier address cannot bring back a language
// the user has since replaced in the app.
const opened = new URL(location.href);
if (opened.searchParams.has("lang")) {
  opened.searchParams.delete("lang");
  history.replaceState(history.state, "", opened);
}
const keptLanguage = readLanguageChoice();
document.documentElement.lang = htmlLang[chosenLanguage({ ...opening, chosen: keptLanguage })];

// Before anything else, since the browser can offer install as soon as the page loads.
// In development, "/?served-at=<address>" says where the site is served, so the Android app's
// download can be tried on localhost; the build always uses the page's own address.
const servedAt = import.meta.env.DEV ? new URLSearchParams(location.search).get("served-at") ?? location.href : location.href;
watchInstallOffers(servedAt);

// The service worker keeps the app for offline use, in the build only, so nothing is served stale
// in development (spec/platform.md, "Working offline"). There, "/?update-ready" shows the update
// notice as if a new version had arrived, so it can be tried.
const updates = import.meta.env.DEV
  ? new URLSearchParams(location.search).has("update-ready") ? readyUpdates() : noUpdates()
  : browserUpdates();
// Development keeps no copy to update, so the end-to-end tests count the checks asked for.
if (import.meta.env.DEV && import.meta.env.MODE === "e2e") {
  const { checkForUpdate } = updates;
  let updateChecks = 0;
  updates.checkForUpdate = () => {
    Object.assign(window, { updateChecks: (updateChecks += 1) });
    checkForUpdate();
  };
}

// Which names the map's labels and the looked-up places are given in, chosen here for both
// (spec/open-questions.md, "Another language for place names").
const names: NameLanguage = "local";

// The map is OpenFreeMap's (spec/features/map.md, "Map provider"). The development server's e2e
// mode draws the plain one instead, so end-to-end tests reach no network; a production build is
// never in that mode. A test that answers OpenFreeMap itself asks for it on the window.
const e2e = import.meta.env.DEV && import.meta.env.MODE === "e2e";
const plainForTests = e2e && (window as { e2eBaseMap?: string }).e2eBaseMap !== "openfreemap";
const base = plainForTests ? plainMap() : openFreeMap();
const map: MapSetup = {
  base,
  plain: plainMap(),
  names,
  canDraw: canDrawMap(),
  isOnline,
};

// Place search and reverse geocoding are Photon's (spec/features/map.md, "Map provider"). In e2e
// mode they are the fakes, put on the window so the end-to-end tests can say what they find and
// read what they were asked.
// The fakes are given up on after 3 seconds rather than Photon's 8, so the end-to-end tests of a
// service that does not answer need not wait as long; longer than any answer they delay on purpose.
const E2E_TIMEOUT_MS = 3000;
const searchService = e2e ? fakePlaceSearch([], E2E_TIMEOUT_MS) : photon();
// What the user is shown: the other Chinese script searched too, and results near the bias first.
const placeSearch = rankedSearch(searchService);
const reverseGeocoder = e2e ? fakeReverseGeocoder(undefined, E2E_TIMEOUT_MS) : photonReverse();
// Photon's one-point requests, for points of interest and for cities, keep one pace between them.
const photonPace = photonPacer();
// Points of interest, which name the places an import makes, come from Photon first and from
// Overpass only when Photon fails or is busy, and in e2e mode from a fake.
const pointsOfInterest = e2e ? fakePointsOfInterest(E2E_TIMEOUT_MS, E2E_TIMEOUT_MS) : firstThenFallback(photonPointsOfInterest(undefined, undefined, photonPace), overpass());
// Before an import names its places, Overpass is asked about them together, and in e2e mode a fake
// of its own, 2 to a query, so a few photos show the queries.
const preload = e2e ? { preloader: fakePreloader(), preloadChunk: 2 } : { preloader: overpassPreloader() };
// The city of each place, for the image a trip is shared as (spec/features/sharing.md).
const cityLookup = e2e ? fakeCityLookup(undefined, E2E_TIMEOUT_MS) : photonCity(undefined, undefined, photonPace);
if (e2e) Object.assign(window, { placeSearch: searchService, reverseGeocoder, pointsOfInterest, cityLookup, poiPreload: preload.preloader });
const share: ShareSetup = {
  cityLookup,
  names,
  saveDownload,
  // The end-to-end tests of a map that never answers need not wait the full 10 seconds, though
  // longer than a map delayed on purpose takes, over one round trip after another.
  map: { base, names, canDraw: canDrawMap(), isOnline, waitMs: e2e ? 7000 : 10_000 },
  // The end-to-end tests read what the preview shows.
  ...(e2e && { onPreview: (model) => { Object.assign(window, { shareModel: model }); } }),
};

// Google sign-in (spec/features/sync.md, "Signing in"), where the platform and this copy's client
// allow it. The Android app signs in through its bridge, with a client of its own, in development
// too, where the end-to-end tests stand in for the bridge (spec/platform.md, "The Android app").
// In a browser the development server is always the fake, whatever the client, since Google accepts
// the project's client only from the hosted copy's address (spec/platform.md, "Hosting and keys").
// The fake is on the window, where the end-to-end tests, or a developer in the console
// (signIn.next({ kind: "granted", email: "you@example.com" })), say what Google answers.
// In development, "/?no-sign-in" behaves as a copy that names no client.
const clientId = __SIGN_IN_CLIENT_ID__;
async function chooseSignIn(): Promise<SignIn | "update-app" | undefined> {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("no-sign-in")) return undefined;
  // A copy that names no client has no Google project, so its app has no Android client either.
  if (!import.meta.env.DEV && !clientId) return undefined;
  const how = await howToSignIn();
  if (how === "app") return appSignIn({ authorize: appAuthorize, signOut: appSignOut });
  if (how === "update-app") return how;
  if (how === "none") return undefined;
  if (import.meta.env.DEV) {
    const fake = fakeSignIn();
    Object.assign(window, { signIn: fake });
    return fake;
  }
  return googleSignIn(clientId);
}
// Sync is with the user's own Drive (spec/features/sync.md). The development server, whose sign-in is
// fake, syncs with a fake too: the one the end-to-end tests put on `window.drive`, so that two
// browsers can share it as two devices, or else one of its own, gone on reload.
const devDrive = import.meta.env.DEV ? (window as { drive?: RemoteTrips }).drive ?? fakeRemoteTrips() : undefined;
const remoteTrips = (getToken: () => string) => devDrive ?? googleDrive(getToken);

// Photos are read and their copies written in background workers, so a large import keeps the
// screen responding (spec/platform.md, "Work in the background"). A browser without them has the
// page do it, saying nothing.
const photos = photoWorkers(canWorkInBackground() ? {} : { makeWorker: null });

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
  const folder = deviceFolder(top);
  // The place lookups kept on the device, which only the device's own trips read and add to.
  const env = { now: () => Date.now() };
  const lookups = lookupStore(folder, env);
  const store = new TripStore(folder, {
    now: Date.now,
    lookups,
    inDrive: (id) => isUploaded(readSyncState(), id),
    recordRemoval: (id, at) => { saveSyncState(addRemoval(readSyncState(), id, at)); },
  });
  const signIn = await chooseSignIn();
  return {
    kind: "device",
    services: {
      store,
      readPhoto: photos.readPhoto,
      writeCopy: photos.writeCopy,
      photoStartError: photos.startError,
      saveDownload,
      photoLocations,
      deviceZone: deviceZone(),
      newTripId: () => crypto.randomUUID() as TripId,
      newIds: () => ({ place: crypto.randomUUID() as PlaceId, log: crypto.randomUUID() as LogId, group: crypto.randomUUID() as GroupId }),
      placeSearch,
      reverseGeocoder,
      lookups: (trip) => ({
        pointsOfInterest: keptPointsOfInterest(pointsOfInterest, lookups, trip, { ...env, ...preload }),
        cityLookup: keptCity(cityLookup, lookups, trip, env),
      }),
      names,
      isOnline,
      onOnline,
      zoneAt,
      keepData: keepStorage,
      signIn,
      remoteTrips,
    },
    // A trip that cannot be read is listed as such, so one broken file never stops the others.
    trips: await store.list(),
    recentlyDeleted: await store.recentlyDeleted(),
  };
}

function render(start: Start) {
  createRoot(container).render(
    <StrictMode>
      <LanguageProvider {...opening} kept={keptLanguage} onEndPreview={endVisitLanguage}>
        <App start={start} updates={updates} map={map} share={share} />
      </LanguageProvider>
    </StrictMode>,
  );
}

load().then(render, (e: unknown) => {
  render({ kind: "error", report: errorReport("Couldn't open your trips", e) });
});
