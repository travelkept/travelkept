# Platform

Where the app runs, why, and how that may change.

## The app is a web app

The app is a progressive web app: a static site served over HTTPS, installed to the home screen on
a phone or used in a browser on a desktop, working offline once loaded. On Android there is also
a native app around the same site, for the two things a browser cannot do there ("The Android app").

Why:

- **One codebase, every device the user has.** Android phone and Mac today, iOS whenever someone
  tries it, with no extra work per platform.
- **No server.** Static hosting is free and needs no maintenance. The project ships code; the
  user's devices and Google Drive hold the data ([principles.md](principles.md), "Own your data").
- **No store, no installer for the web app.** A URL is the distribution. Anyone can fork the
  repository and host their own copy. The Android app is the one thing that is installed as a
  file ("The Android app").
- **The product is web-shaped.** Maps, place search, photo metadata and Drive are all things a
  browser does well. What it cannot do on Android is covered below.

The alternatives were considered and set aside:

- Separate web and native apps: the path large projects take when the phone experience depends on
  deep native integration. This app's does not, and two codebases would double the work for one
  feature.
- A native-first framework that also outputs web: inverts the priorities. The map, search and
  metadata features would be rebuilt on native components and then approximated on the web.

## The interface language

The app speaks English or Traditional Chinese (the user's request, December 2026). Which is
chosen each time the app opens, from the device's languages, as the browser lists them in order
of preference: the first of them the app speaks decides.

- English in any region is English.
- Chinese is Traditional Chinese, worded as in Taiwan, when it is written in Traditional
  characters: a tag with the Hant script, or with no script and the region TW, HK or MO, or with
  neither script nor region ("zh"), or with no script and any other region except the three below.
  The script wins over the region: "zh-Hant-CN" is Traditional, "zh-Hans-TW" is not.
- Chinese written in Simplified characters (the Hans script, or no script and the region CN, SG
  or MY) is not spoken yet and is passed over, like any other language
  ([open-questions.md](open-questions.md), "Simplified Chinese").
- When none of the device's languages is spoken, it is English, the default. So a device listing
  English before Chinese gets English; one listing Japanese, then Chinese for Taiwan, gets
  Chinese; one listing Chinese for mainland China, then for Taiwan, gets Chinese.
- The user can choose instead (the user's decision, January 2027): "Language" in Settings
  ([trips.md](features/trips.md), "Several trips", "Settings") is a radio group of three:
  "Automatic (device language)", "English" and "繁體中文". Each language is named in its own
  language and "Automatic" in the interface language; the choice in use is ticked and told as
  checked. The group is one Tab stop: the arrows move in it, and Enter or Space chooses.
  Automatic, the default, follows the device's languages as above. A choice applies at once,
  without reloading: the sheet stays open and is redrawn in the new language, with focus on the
  option chosen (an open trip's map is drawn again in the new language and goes back to showing
  the whole trip). It is kept on this device for every trip, never synced or exported, as the card
  size is ([timeline.md](features/timeline.md), "Card size"); where the device keeps nothing, it is
  Automatic each time the app opens, and a choice that could not be kept still applies until the app
  is closed, with the error "Couldn't keep the language on this device: it will follow the device's
  language next time the app opens." ("無法在這台裝置上保留語言設定，下次打開會跟隨裝置語言。"), the browser's own error only
  in its details.

What follows the interface language: every word the app itself shows (buttons, labels, headings,
empty states, the words of errors and notices, confirmations, names for assistive technology,
and the controls the map draws) and its dates, times and numbers, written as that language
writes them: "Thu 31 Dec" and "12月31日 週四", "17:00" in both (a 24-hour clock), a trip's days
on a phone's header "22 – 23 Oct" and "10月22日 – 23日", with the year in the trip list
"22 – 23 Oct 2026" and "2026年10月22日 – 23日", distances "1.4 km" and "1.4 公里". The page is
marked as written in that language ("zh-Hant-TW" for Chinese), so a screen reader reads it in a
Taiwanese voice and the device draws its characters as Taiwan writes them.

What does not: the names of places, which stay in the place's own language
([map.md](features/map.md), "Labels in the local language"); time zones, which keep their
standard names ("Asia/Taipei"); the map data's credit, as its provider writes it; the user's own words (trip and log titles, descriptions, notes);
the details of an error, copied as they came ("Errors" in
[implementation-guidelines.md](implementation-guidelines.md)); and the trip file, which holds no
words of the interface but one: as the user decided in January 2027, a copied trip's name takes
its suffix in the interface language at the time the copy is made, " (copy)" or "（副本）"
([trips.md](features/trips.md), "Keep both"), and it is written into the file like any name. Names
are compared exactly, so "Kyoto (copy)" being taken does not block "Kyoto（副本）".

The text copied to an assistant ([map.md](features/map.md), "Finding points with an assistant";
[photo-import.md](features/photo-import.md), "Naming places with an assistant") follows the
interface language too, while its data lines and the form of the answer (the JSON keys, true,
false and null) are the same in every language, so an answer is read the same way.

A shared image writes its own words and dates in the interface language
([sharing.md](features/sharing.md)). The Android app's one word shown by Android itself, the
"Saved to Downloads" notice, stays English for now; the reason Android gives when sign-in fails is
an error's details ([open-questions.md](open-questions.md), "Android's own words").

Words and dates quoted elsewhere in this spec are the English. The Chinese for each is in the
app's catalogue of words, whose glossary at its top keeps a word the same everywhere (行程 for a
trip, 紀錄 for a log, 地點 for a place), and its dates follow the examples above.

Opening the app with "?lang=zh-TW" or "?lang=en" in its address tries a language for one visit
(with "?demo" too, for the demo trip, in development): it is kept for the rest of that visit in
that tab and wins over the choice until a language is chosen in the app, which ends it.

## Device roles

Every device runs the same app with the same features. They differ only in which input paths are
available to them.

| | Android phone, browser | Android phone, app | Mac |
|---|---|---|---|
| View timeline and map | yes | yes | yes |
| Pin places, write logs | yes | yes | yes |
| Add a single photo | yes, place confirmed by hand | yes | yes |
| Bulk photo import with coordinates | **no** (see below) | yes, once all photos are allowed | yes |
| Save an export | yes, as a download | yes, to Downloads (a shared image to Pictures/TravelKept) | yes |
| Sync | yes | yes, with Google Play services ("The Android app") | yes |

The expected workflow is: on the phone, use the Android app, which logs and pins during the trip
and imports the trip's photos afterwards with their locations. Without the app, send the trip's
photos to the Mac with Quick Share and import them there. Review the result on any device.

## The Android photo-location limit

Android, since version 10, strips location data from photos before handing them to any app that
lacks a specific media-location permission. Browsers do not hold that permission and cannot be
granted it by the user. This was verified on a Galaxy S25+ (Android 16): the coordinate fields
survive but their values are zeroed, through the photo picker, through the file manager, and
through a photo uploaded by the Google Drive app.

Consequences:

- Bulk import on an Android browser can read capture time but never coordinates. Every browser
  says so plainly rather than report "no location" as if the photo had none
  ([photo-import.md](features/photo-import.md), "Platform limits").
- The Android app holds the permission, so import there keeps coordinates ("The Android app").
  The other import path is a desktop browser, from photos that reached the desktop without
  passing through an unprivileged Android app. Verified route: Quick Share from the phone's
  gallery to the Mac keeps coordinates, capture time and zone intact (Galaxy S25+, November
  2026). Other routes that hand the file over from a system app (cable transfer, a photo
  service's web download) are expected to work but are untested; a file uploaded by the Google
  Drive app does not.
- Android's photo picker gained an option in August 2026 to include location with the user's
  consent, but only for apps that adopt it. Chrome had not as of November 2026: no prompt
  appears and coordinates are still zeroed. If Chrome adopts it, phone-side import works in the
  browser and this limit goes away; re-test with `tools/exif-test.html`.
- Phone-side bulk import with coordinates requires the Android app below.

## The Android app

A native Android app around the site, for phone-side bulk import with coordinates, which a
browser on Android cannot do, and for saving files, which the app's own page cannot do. It is the way to use the app on an Android phone.

- **What it is.** One screen showing the live site full screen, with no browser bar. Pages of the
  site stay in the app. Links to other sites, such as map attribution and place links, open in
  the phone's browser, or in the app Android opens such a link with. A `geo:` link to a point ("Open in maps",
  [photo-import.md](features/photo-import.md), "Name places") is handed to Android, which offers
  the map apps on the phone; with none that opens it, the tap does nothing. For a point in
  mainland China "Open in maps" is Amap's own Android link instead (`androidamap://viewMap?…`,
  a pin at a point), handed to Android, which opens the Amap app; on a phone without
  Amap the app opens the same point as a `geo:` link, read from the Amap link's `lat` and `lon`,
  and with neither the tap does nothing. The app hands Android only web links, `geo:` links and `androidamap:` links; a
  link of any other kind does nothing. The back button goes back within the app and closes it at the trip list; an open Settings sheet
  closes first, on the list and the new-trip form too ([trips.md](features/trips.md), "Settings").
  On a trip, what is open closes first, one layer at a time, such as the photo viewer, an edit form, the
  log's sheet, then the to-do list ([timeline.md](features/timeline.md), "Layout"). The page adds a history step for
  each layer it opens, and the app's back walks the page's history, so the app itself needs
  nothing more.
- **How it is installed and updated.** It is a file downloaded from the repository's Releases
  page, at one link that always gives the latest
  (`https://github.com/travelkept/travelkept/releases/latest/download/TravelKept.apk`), with no
  sign-in and no store. Because it shows the live site, a merged change reaches it the way it
  reaches a browser, through the update notice ("Working offline"), and only a change to the app
  itself needs a new file. Every release is signed with the same key, which must never change:
  with another key an update can only be installed after uninstalling, which deletes the app's
  trips.
- **Permissions.** On first open the app asks for access to photos and their locations, once.
  Afterwards the user changes it in Android's settings. "Allow all" is what gives locations;
  choosing only some photos, or refusing, does not.
- **Its capabilities.** The page reaches the app through one bridge, and only the site's own
  pages may. The bridge has three capabilities: one a browser lacks, and two the app's page
  lacks:
  - **Reporting photo-location access**: whether the app may read photo locations, may not, or
    may only for some photos, read at each import so a change made in Android's settings shows at
    the next one. A browser has no such permission and cannot be granted one ("The Android
    photo-location limit"), so every browser answers that locations are lost on this device. The
    import summary and the to-do list word their notes by the answer
    ([photo-import.md](features/photo-import.md), "Platform limits").
  - **Saving a file to Downloads or Pictures**: the app saves an export to the phone's Downloads under its
    name and Android says "Saved to Downloads". An image a trip is shared as
    ([sharing.md](features/sharing.md), "Output") is saved with the phone's pictures instead, in
    Pictures/TravelKept, so the gallery and Google Photos show it in a TravelKept album, and
    Android says "Saved to Pictures/TravelKept". Neither needs a permission: the app runs on
    Android 10 and later, where an app may add its own files there. The file keeps exactly the
    name it was given, with a type that matches it: a JPEG or PNG is saved as an image and an
    export as a zip, so it opens and Android adds no extension of its own. The page says the
    type, and the app reads it from the name's extension when a page older than the app does
    not; anything but a JPEG, PNG or zip is saved to Downloads as plain data. An app older than
    this saves every file to Downloads as a zip, whatever the page says. In the app this replaces
    the browser's download, which does nothing inside an app's embedded page. The page sends the file in pieces, so a large export neither
    freezes the page nor must fit in one message, and learns whether the save succeeded, so a
    failure is shown. A save the page abandons part-way leaves no partial file
    ([trips.md](features/trips.md), "Exporting a trip").
  - **Google sign-in for Drive**: Google refuses sign-in inside an embedded page, so the app
    signs in with Android's own Google authorization and hands the page a token for the same
    Drive scopes as the web ([sync.md](features/sync.md), "Signing in"). The page asks for a
    token when it needs one, that is when sync is about to run and the token has run out or Drive
    refused it, and the app renews it with no tap once the user has agreed. A token only just
    granted that Drive refuses twice, after one retry, is a failure instead ([sync.md](features/sync.md), "Signing in"). A renewal Google
    refuses makes the status "Sign-in expired"; one that fails otherwise says "Couldn't sync:
    Google didn't renew the sign-in", with "Try again", in the status only, never as a notice.
    "Sign out" forgets the account, revoking the app's access, so the next sign-in offers Google's
    account chooser and consent again. Sign-out happens on the device even when Google cannot be
    reached; the app then says it couldn't reach Google, and the next sign-in may skip the chooser.
    Backing out of Google's sheet, or declining in it, is the same as closing the web's window:
    nothing is said, since Android does not tell the app which it was. The token stays in memory. The capability needs Google Play
    services: on a phone without them the app offers no sign-in, and the user syncs by using
    the site in the phone's browser ([drive-spike.md](drive-spike.md), "Sign-in in the Android
    app").
- **Its own storage.** The app keeps its trips apart from Chrome's, so trips move over once, by
  export in the browser and import in the app. No trip is moved automatically.
- **Sync.** As on the web, through the sign-in capability above. The app needs its own Android
  OAuth client in the copy's Google Cloud project, registered with the app's package name and the
  SHA-1 of its signing key; since the key never changes, neither does the client. Google matches
  the app to that client by package and key, so no client ID is in the app. A copy built with no
  client ID has no Google project, so its app offers no sign-in either. Only the release key is registered: a debug build, signed with another
  key, offers sign-in but Google refuses it, so real sign-in is tried on the signed release
  (decided December 2026). A fork's app needs a client of its own.
- **An app older than its site.** The site updates by itself; the app only when the user installs
  a new file. An app installed before the sign-in capability existed shows the account button, and
  its panel says "To sign in, install the latest app", with the download link where the copy's
  address gives one, as the install hint does ("How it is installed and updated"), instead of "Sign in with Google": a missing capability is said plainly
  ([implementation-guidelines.md](implementation-guidelines.md), "Errors"). A phone without Google
  Play services shows no account button, as above.
- **Offline.** It opens offline once it has been opened online, as the site does. Opened for the
  first time offline, it shows the system's own error page.

Rules for the app:

- It shows the same web app. No feature is implemented twice, and the photo import is the web
  app's own.
- It adds exactly the three capabilities above, each behind a check the web app already performs
  ("what can this platform do with photo locations?", "how does this platform sign in?").
  Everything else keeps using the web path.
- The web app stays complete without it. The app is a better input device, not a different
  product.
- Builds happen in continuous integration, not on a maintainer's machine, so contributing to the
  web app never requires native toolchains. What it cannot test, such as permissions and saving to
  Downloads and Pictures, is on a hand checklist ([implementation-guidelines.md](implementation-guidelines.md),
  "Verification by running").

## Installing

On Android the app is downloaded from the Releases link in "The Android app". Elsewhere it is
installed from the browser, as "TravelKept", with a web app manifest and icons. Installing matters less for the window it opens in than for keeping the
user's trips: a browser may clear a site's storage to free space, and Safari clears a site not
used for 7 days, but keeps an installed app's storage.

- **Asking to keep data.** When the first trip is created or imported, the app asks the browser
  to keep its storage, and again on each start while a trip exists and the answer is not yet
  yes. Not at first load: Firefox shows a prompt for it, which reads as noise before there is
  anything to keep. Chrome and Safari decide without a prompt, and a browser without the request is not asked. The answer is not shown; a
  failure to ask is an error, shown without stopping the trip from opening
  ([implementation-guidelines.md](implementation-guidelines.md), "Errors").
- **Saying how to install.** Until the app is installed, the new-trip form and the trip list say
  how, above the form or the list, and the ⋯ menu of each, beside "Settings…", has "Install app"
  (the user's decision, January 2027: it left the trip menu). The item opens the browser's prompt
  or the steps, whichever the button or the words above offer. What it says
  depends on what the browser can do:
  - A browser on Android, outside the Android app, on a site whose address says where the app is
    downloaded: a "Get the Android app" link to the download and one line, "Photo locations are
    kept only in the app. Trips made here stay in this browser." The phone uses the app only, so
    this replaces Chrome's own "Install app", even when Chrome offers its prompt. In the ⋯ menu
    the item is "Get the Android app" and opens the link and line. The download address is derived
    from where the site is served: on `<owner>.github.io/<repo>/` it is
    `https://github.com/<owner>/<repo>/releases/latest/download/TravelKept.apk`, and a root site
    `<owner>.github.io` is the repository of that name. On any other address (a custom domain,
    localhost) there is none, so Android browsers fall through to the cases below; this keeps a
    fork right without configuration.
  - A browser that offers its own install prompt (Chrome, Edge): an "Install app" button that
    opens it. After the user accepts, or the browser reports the app installed, the button goes.
    After the user declines, it comes back only when the browser offers again.
  - Any browser on an iPhone or iPad: the steps to add it to the home screen (Share, then Add to
    Home Screen). An app added this way keeps its own storage, apart from the browser's, so
    trips made in the browser stay there; this is why the steps come before the first trip.
  - Safari 17 or later on a Mac: the steps to add it to the Dock (File, then Add to Dock). An
    app added to the Dock also keeps its own storage, apart from Safari's (checked on Safari 26,
    December 2026), so these steps say the same.
  - Anything else: nothing, and neither menu has "Install app".
- **In the Android app** there is nothing to install: no "Install app" button, steps or menu
  item show.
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
  code, styles, manifest and icons, every file of the build, the HEIC decoder among them, which
  the app loads only when it meets a HEIC the browser could not open ([photo-import.md](features/photo-import.md), "Reading
  metadata"). It also keeps, up to a bounded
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
  an imported trip, a trip being renamed or deleted, or a place being added are being processed (the saving,
  not the open "Add a place" panel). When another window starts the new version, this
  window shows the same notice and never reloads by itself.
- **"Check for updates".** The Settings sheet offers "Check for updates" at its foot, just above
  the version, and only there ([trips.md](features/trips.md), "Settings"; the user's decisions,
  January 2027). It runs the same check at once. A new version brings the notice above, with its
  rules unchanged. Otherwise a line in the sheet says "You're on the latest version (0.1.0 ·
  a1b2c3d)". A
  check that fails, as offline, says "Couldn't check for updates. Check your connection.", with
  the error one tap away ([implementation-guidelines.md](implementation-guidelines.md),
  "Errors"). While it checks, the button says so and cannot be pressed again. Where there is no
  service worker, as in development or a browser without one, nothing can tell whether a newer
  version exists, so the button is not offered. The Android app runs the same check on its page;
  looking for a new app from the store or a download is not part of it.
- **"Update the app".** When a trip was saved by a newer version, the refusal also checks for a
  new version at once, so the notice and its Reload are how the user updates.
- **Without a service worker** (a browser that has none), the app works as before, online only,
  and says nothing. A service worker that fails to register is an error, shown as one
  ([implementation-guidelines.md](implementation-guidelines.md), "Errors").

## Work in the background

Reading photos and writing their stored copies is the heaviest work the app does, so it runs in
background workers, away from the screen, a few photos at once. The map, the panel and an
import's progress keep responding while a large import runs, and the result is the same as if
the page had done the work itself: the same files, names and trip.

- **Where it is checked.** Chrome on a desktop can decode and draw photos in a background worker
  (checked December 2026). The Android app's embedded page runs the same engine and is on its hand
  checklist ([implementation-guidelines.md](implementation-guidelines.md), "Verification by
  running"). Safari and Firefox are not yet checked on a device ([open-questions.md](open-questions.md), "Background work in
  Safari and Firefox").
- **Without background workers** (a browser that has none), the page does the work as before,
  slower to respond but with the same result, and says nothing: that is a limit, not a failure.
- **A background worker that does not start**, such as one whose file did not load, is an
  error, shown as one ([implementation-guidelines.md](implementation-guidelines.md), "Errors"):
  the photos are still read on the page, with the same result, and the import's summary says
  "Couldn't start the background photo reader, so this import ran more slowly", with the error
  a click away. It is said on each import that reads files until the app is opened again. Adding
  a photo to a log or rewriting stored copies, which use the same reader, fall back the same way
  without a notice of their own: the next import's summary says it.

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
  copy that moves to a new address leaves them behind, and the Android app keeps its own storage
  too. Export and import move trips between them ([trips.md](features/trips.md), "Exporting a trip").
  The app opens the address its build names. A build in a fork's continuous integration names
  that fork's own copy, which is `https://<owner>.github.io/<repository>/` unless the fork sets
  its own address, and never the main project's. Only a build on the developer's own machine
  defaults to the main project's. The address is settled before the app is
  announced widely.
- **Any path works.** The app refers to its own files by relative paths, so it runs at an
  origin's root or in a folder of it, without knowing which.
- **No secret is built in.** The map needs no key. Services that can bill, such as Google's
  place search, need one. Those keys are the user's, entered in the app's settings, kept on their
  device, and never in the source, the build or the hosted copy ([principles.md](principles.md),
  "Keys belong to the user"). The build reads no environment variable that could hold one, and is
  checked for keys.
- **The Google sign-in client is built in.** Each copy bundles one Google OAuth client ID, which
  is public, not a secret, and which Google accepts only from the addresses registered with it
  ([principles.md](principles.md), "Keys belong to the user"). The project's copy names its own.
  A fork registers a client for its own address and names it the way it names its address; a
  copy that names none has no sign-in, and works fully on each device without sync.
  - **Where it is named.** The project's own client ID is one line in
    [`scripts/sign-in-client.ts`](../scripts/sign-in-client.ts), used by a build on a developer's
    machine and by the project's continuous integration. A fork names its own in the repository
    variable `GOOGLE_CLIENT_ID` (a variable, not a secret), as it names its address in
    `ANDROID_SITE_URL`; a fork's build without it has no sign-in, never the project's client.
    The build refuses a value that is not shaped like a client ID
    (`<digits>-<letters and digits>.apps.googleusercontent.com`), so the variable cannot carry a
    secret, and the built files are checked for a client secret as for keys. A changed variable
    reaches the hosted copy with the next change to `main`: a push of code a pull request already
    verified refuses to deploy a build that differs from the tested one in anything but the
    commit it names ("Versions": the pull request's run builds GitHub's test merge, main the
    squashed commit of the same code).
  - **The project's client** is a web application client in the project's Google Cloud project,
    whose one authorized JavaScript origin is the hosted copy's, `https://travelkept.github.io`.
    No redirect address, since the token comes back in a popup. Google refuses the client from
    any other address, so real sign-in works only on the hosted copy: the development server,
    `npm run dev`, and the end-to-end tests use a stand-in for Google instead, whatever the client.
    A fork's client lists the fork's own origin. Its consent screen asks for `drive.appdata`,
    `drive.file` and `userinfo.email`, and until it is published only the test users added in the
    Cloud console can sign in ([drive-spike.md](drive-spike.md), "Consent screen").
  The Drive key for opening shared trips, when it is built, is bundled the same way
  ([sync.md](features/sync.md), "Read-only sharing").
- **The demo trip is not in the build.** It is for development only.

## Where data goes

The app says, and proves on every change, which services it talks to and what it sends them (the
user's decision, January 2027).

- **The allowed hosts.** The app's own address, and only these, each for what it is used for:
  - `tiles.openfreemap.org`: the map's style, tiles, fonts and icons ([map.md](features/map.md),
    "Map provider");
  - `photon.komoot.io`: search by name, what is at a point picked, names of places, cities for a
    shared image;
  - `overpass-api.de`: names of places when Photon fails or is busy;
  - `accounts.google.com`, `www.googleapis.com` and `oauth2.googleapis.com`: sign-in and Drive,
    only for someone who signs in to sync ([sync.md](features/sync.md)).

  What each request may carry is in map.md, "What is sent", and in sync.md, "What is stored in
  Drive". Lookups send points taken from the photos and the location history, as map.md says.
  Beyond that, no service but the user's own Drive receives trip names, notes, photos, their
  metadata or the location history. Links the user opens, such as "Open in maps" or the Android download, are the user's
  own visits, not requests of the app. The list is one file, `scripts/allowed-hosts.ts`.
- **A content security policy.** The build carries a policy, in a tag of its page since GitHub
  Pages cannot send headers, that lets the page connect only to the allowed hosts. It also allows
  the HEIC decoder's WebAssembly, the map's workers and photos shown from the device. A tag cannot
  reach a worker loaded from its own file, so the photo worker and the service worker are not
  under it. The privacy check below records the photo worker's requests. The service worker's
  requests are checked by reading the built service worker, which keeps the app's own files and
  forwards only the map's addresses.
- **A check that fails on anything else.** A test fails when the source names a host that is not
  on the list and is not only a link. A privacy check runs on every pull request and every push to
  `main` (`.github/workflows/privacy-check.yml`). It walks the built app through:
  - a trip: photos with a HEIC among them, the map, names looked up, a search, a point picked, a
    note;
  - a location history, a shared image and an export;
  - sign-in and sync.

  Every service is faked, so nothing reaches them. It records every request the page and its
  workers try to make, and fails on a host off the list, on a request that carries what the rules
  above forbid, or on anything the policy refuses. Its summary lists each host contacted, how many
  requests and what kind of data went there. The walk leaves out:
  - the demo, which is not in the build;
  - the Android app's sign-in check, which needs the Android app;
  - "Nearby places", a group's name and "Look up again", which send the same kind of request as
    the names it does look up.

  Google's own sign-in window is replaced by a stand-in, so the check proves the app's own calls,
  not Google's.

## Versions

The app carries one version number, which testers quote when they report a problem (the user's
decision, January 2027).

- **The numbers.** 0.1.0 is alpha 1, and 0.1.1, 0.1.2 and so on are its fixes; 0.2.0 is alpha 2.
  Versions stay at 0.x through beta, and 1.0.0 is the launch.
- **One source.** The version is the `version` field of `package.json`. The web app is built
  with it, and the Android app's version name is read from the same file. The Android app's
  version code stays the build's run number, so each release installs over the last.
- **The build's commit.** Beside the version is the short commit (its first 7 characters) the
  build was made from, since the public copy is deployed on every merge while the version changes
  only when it is raised by hand (the user's decision, January 2027). Continuous integration names
  the commit, a build on a developer's machine asks git, and a build that can tell neither, such as
  one from a downloaded zip, shows the version alone. The Android app's version name stays the
  plain version.
- **Where it shows.** At the foot of the Settings sheet, below "Check for updates", as
  "TravelKept 0.1.0 · a1b2c3d", the same in every interface language, and in no menu
  ([trips.md](features/trips.md), "Settings"; the user's decision, January 2027). It is also in
  the details an error gives ("View details", "Copy error"), so a pasted error says which build it
  came from.
- **Releases.** A version that goes to testers is tagged `vX.Y.Z` on GitHub, with release notes
  saying what changed. The tag is made at release, not by the change that sets the number.
