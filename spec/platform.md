# Platform

Where the app runs, why, and how that may change.

## The app is a web app

The app is a progressive web app: a static site served over HTTPS, installed to the home screen on
a phone or used in a browser on a desktop, working offline once loaded.

Why:

- **One codebase, every device the user has.** Android phone and Mac today, iOS whenever someone
  tries it, with no extra work per platform.
- **No server.** Static hosting is free and needs no maintenance. The project ships code; the
  user's devices and Google Drive hold the data ([principles.md](principles.md), "Own your data").
- **No store, no signing, no installer.** A URL is the distribution. Anyone can fork the repository
  and host their own copy.
- **The product is web-shaped.** Maps, place search, photo metadata and Drive are all things a
  browser does well. The one thing it cannot do is covered below.

The alternatives were considered and set aside:

- Separate web and native apps: the path large projects take when the phone experience depends on
  deep native integration. This app's does not, and two codebases would double the work for one
  feature.
- A native-first framework that also outputs web: inverts the priorities. The map, search and
  metadata features would be rebuilt on native components and then approximated on the web.

## Device roles

Both devices run the same app with the same features. They differ only in which input paths are
available to them.

| | Android phone | Mac |
|---|---|---|
| View timeline and map | yes | yes |
| Pin places, write logs | yes | yes |
| Add a single photo | yes, place confirmed by hand | yes |
| Bulk photo import with coordinates | **no** (see below) | yes |
| Sync | yes | yes |

The expected workflow is: log and pin on the phone during the trip; afterwards send the trip's
photos to the Mac with Quick Share and import them there; review the result on either.

## The Android photo-location limit

Android, since version 10, strips location data from photos before handing them to any app that
lacks a specific media-location permission. Browsers do not hold that permission and cannot be
granted it by the user. This was verified on a Galaxy S25+ (Android 16): the coordinate fields
survive but their values are zeroed, through the photo picker, through the file manager, and
through a photo uploaded by the Google Drive app.

Consequences:

- Bulk import on an Android browser can read capture time but never coordinates. The app must say
  so plainly rather than report "no location" as if the photo had none.
- The primary import path is a desktop browser, from photos that reached the desktop without
  passing through an unprivileged Android app. Verified route: Quick Share from the phone's
  gallery to the Mac keeps coordinates, capture time and zone intact (Galaxy S25+, November
  2026). Other routes that hand the file over from a system app (cable transfer, a photo
  service's web download) are expected to work but are untested; a file uploaded by the Google
  Drive app does not.
- Android's photo picker gained an option in August 2026 to include location with the user's
  consent, but only for apps that adopt it. Chrome had not as of November 2026: no prompt
  appears and coordinates are still zeroed. If Chrome adopts it, phone-side import works in the
  browser and this limit goes away; re-test with `tools/exif-test.html`.
- Phone-side bulk import with coordinates requires the native shell below.

## Upgrade path: a native shell

When phone-side bulk import matters enough, the web app is wrapped in a native shell that holds the
media-location permission and exposes the photo library to the app through a small bridge.

Rules for the shell:

- It wraps the same built web app. No feature is implemented twice.
- It adds exactly the capabilities the browser lacks, each behind a check the web app already
  performs ("can this platform read photo coordinates?"). Everything else keeps using the web path.
- The web app stays complete without it. The shell is a better input device, not a different
  product.
- Builds happen in continuous integration, not on a maintainer's machine, so contributing to the
  web app never requires native toolchains.

## Installing

The app is installed from the browser, as "TravelKept", with a web app manifest and icons. Installing matters less for the window it opens in than for keeping the
user's trips: a browser may clear a site's storage to free space, and Safari clears a site not
used for 7 days, but keeps an installed app's storage.

- **Asking to keep data.** When the first trip is created or imported, the app asks the browser
  to keep its storage, and again on each start while a trip exists and the answer is not yet
  yes. Not at first load: Firefox shows a prompt for it, which reads as noise before there is
  anything to keep. Chrome and Safari decide without a prompt, and a browser without the request is not asked. The answer is not shown; a
  failure to ask is an error, shown without stopping the trip from opening
  ([implementation-guidelines.md](implementation-guidelines.md), "Errors").
- **Saying how to install.** Until the app is installed, the new-trip form and the trip list say
  how, above the form or the list, and the trip menu has "Install app" inside a trip. What it says
  depends on what the browser can do:
  - A browser that offers its own install prompt (Chrome, Edge): an "Install app" button that
    opens it. After the user accepts, or the browser reports the app installed, the button goes.
    After the user declines, it comes back only when the browser offers again.
  - Any browser on an iPhone or iPad: the steps to add it to the home screen (Share, then Add to
    Home Screen). An app added this way keeps its own storage, apart from the browser's, so
    trips made in the browser stay there; this is why the steps come before the first trip.
  - Safari 17 or later on a Mac: the steps to add it to the Dock (File, then Add to Dock). An
    app added to the Dock also keeps its own storage, apart from Safari's (checked on Safari 26,
    December 2026), so these steps say the same.
  - Anything else: nothing, and the menu has no "Install app".
- **Installed** means the app runs in its own window (display mode standalone, or the iPhone's
  home-screen flag), whatever the browser offers.
- Chrome on Android offers to install the app with the manifest alone, with or without a service
  worker (checked December 2026), and installs it with its name and icon.
- A Chromium browser on a Mac installs it from its own prompt (checked with Brave, which is built
  on Chrome, December 2026).

## Working offline

Once the app has been opened online, it opens and works with no network, in the browser and
installed ([principles.md](principles.md), "Offline first"). Importing photos, the zone table,
export and import all run on the device. Only the map's background (streets, labels) and
searching for a place by name, or what is at a point picked on the map, come from the network;
markers and lines never do, and a place added from a map link, coordinates or a point picked on
the map needs none beyond the base map it was picked on ([map.md](features/map.md), "Adding a place").

- **What is kept.** A service worker keeps the app's own files at its own address: its page,
  code, styles, manifest and icons, every file of the build. It also keeps, up to a bounded
  amount, the map background already seen ([map.md](features/map.md), "Map provider"), so a trip
  viewed online shows its map offline. Trips and photos never go through it; they are already in
  the device's storage. None in development, so nothing is served stale while working on the
  app.
- **When a new version arrives.** The app checks for one when it starts and every hour while it
  is open. A new version downloads in the background and then waits. A notice says "A new version
  is ready" with "Reload". It starts only when the user presses Reload, or once every window of
  the app has been closed; a plain browser reload does not start it. No notice on the first
  install.
- **Never cutting off work.** Reload is disabled, saying to finish first, while photos, an export,
  an imported trip, a trip being deleted or a place being added are being processed (the saving,
  not the open "Add a place" panel). When another window starts the new version, this
  window shows the same notice and never reloads by itself.
- **"Update the app".** When a trip was saved by a newer version, the refusal also checks for a
  new version at once, so the notice and its Reload are how the user updates.
- **Without a service worker** (a browser that has none), the app works as before, online only,
  and says nothing. A service worker that fails to register is an error, shown as one
  ([implementation-guidelines.md](implementation-guidelines.md), "Errors").

## Hosting and keys

The project hosts a public copy that anyone opens from a link and installs. It is built and
published from `main` to GitHub Pages after every check passes. A fork gets its own copy the same
way, at its own address; it is a first-class way to run the app.

- **One app per origin.** Browsers keep storage per origin (the scheme and host), not per path.
  Every page served from an origin can read, change and delete what any other page there
  stored: trips, photos and keys. So a copy is served from an origin that hosts nothing else: an
  organization of its own on GitHub Pages (`<organization>.github.io`), or a domain of its own,
  never `<user>.github.io` beside the user's other sites. The project's copy is the `travelkept`
  organization's. Users of a copy trust everything served from its origin, and everyone who can
  push to its `main`.
- **The address is where the trips are.** Trips stay with the origin they were made on, so a
  copy that moves to a new address leaves them behind. Export and import move them
  ([trips.md](features/trips.md), "Exporting a trip"). The address is settled before the app is
  announced widely.
- **Any path works.** The app refers to its own files by relative paths, so it runs at an
  origin's root or in a folder of it, without knowing which.
- **No secret is built in.** The map needs no key. Optional services need one, such as Google's
  place search or a Google OAuth client for Drive. These are the user's, entered in the app's settings, kept on their device, and never in
  the source, the build or the hosted copy ([principles.md](principles.md), "Keys belong to the
  user"). The build reads no environment variable that could hold one, and is checked for keys.
- **The demo trip is not in the build.** It is for development only.
