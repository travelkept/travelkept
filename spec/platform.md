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

## Keys and hosting

The app needs a Google Maps API key and a Google OAuth client for Drive. Both are the user's,
entered in the app's settings, and never shipped in the source or the hosted copy
([principles.md](principles.md), "Keys belong to the user"). The hosted copy is a convenience; a
fork with its own keys is a first-class way to run the app.
