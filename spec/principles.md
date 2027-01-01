# Principles

This doc explains why the trip app exists and the principles that guide its design. Feature
decisions, implementation decisions and code reviews should be settled against these principles.

## Motivation

Existing travel apps each cover part of what a personal travel log needs, and none covers all of
it:

- Route trackers (Polarsteps) record a trip automatically and present it as a timeline, but keep
  the data on their own servers and do not use the user's map of choice.
- Trip planners (Wanderlog) have excellent place search on Google Maps, but no photo diary and no
  bulk import from a photo library.
- Diary apps (Journi) build a trip from photos and can back up to Google Drive, but are not
  map-centric and offer little control over individual places.
- Self-hosted trackers (AdventureLog) are feature-rich, but require running a server, and treat
  the timeline as planning rather than as a story to look back on.

The gap is a log that is **map-centric**, **timeline-first**, built from **the user's own photos**,
and stored **only in places the user controls**, with no server for the project to run.

## Goals

- **A personal record of a trip.** One workspace per trip, places on a map, a day-by-day timeline
  of logs and photos, editable after the fact.
- **The user's own data, in the user's own storage.** Everything lives on the user's devices and
  in their Google Drive. The project hosts nothing but the app itself.
- **Works on an Android phone and a Mac**, with the same data on both. iOS support is welcome but
  optional.
- **Zero cost to run.** Free static hosting for the app, free-tier APIs, no server.
- **Open source and forkable.** MIT licensed. Anyone can host their own copy with their own keys.

## Non-goals

These are out of scope. Proposals that need them should be declined or reshaped.

- **Collaboration.** One user edits their own trips. No shared editing, no comments, no social
  features. Sharing is read-only: images of a trip that the user sends themselves
  ([sharing.md](features/sharing.md)), and, deferred, a link served by the user's own Drive
  ([sync.md](features/sync.md), "Read-only sharing"). That is the whole extent of sharing.
- **Trip planning.** No itineraries, bookings, checklists or budgets. The app records what
  happened, not what will.
- **Navigation.** Lines between places show the order of a journey, not a route to drive.
- **Automatic tracking.** The app never records location in the background. Places come from the
  user's actions, from photo metadata, and from location history the user chooses to import
  ([location-history.md](features/location-history.md)). The part of that history covering a
  trip's dates is kept on the device for later imports, and never leaves it: not synced, not
  shared, not exported, and forgotten with one tap.
- **Hosting user data.** The project never stores, proxies or sees a user's trips or photos. A
  shared trip is served by the user's Drive, not by the project.

## Guiding principles

### Own your data

Data exists in exactly two places: the user's device and the user's Google Drive. The project runs
no backend and never sees user data. Any feature that needs a server the project would run is out
of scope, however convenient it would be. The user can turn off the place names the app looks up
on its own after an import and in the to-do list. A file made from a trip, an export or an image, does not
leave the device until the user shares or saves it.

Example: sync conflict resolution is decided on the device with simple rules ([sync.md](features/sync.md)),
not by a coordinating service.

### Offline first

Every action completes locally, immediately. Sync is a background activity that reconciles devices
when a connection exists. The app must be fully usable on a flight or in a place with no signal,
which is where trips happen.

Example: a log written offline appears in the timeline at once and reaches Drive later. The user is
never asked to wait for the network to see their own data.

### Never trust metadata

Photo metadata may be missing, wrong, or deliberately stripped by the operating system
([photo-import.md](features/photo-import.md)). Every value the app infers from it (a place, a time,
a day) must be visible to the user and editable by hand. Automation is a head start, never a
decision.

Example: a photo with no coordinates is not dropped and not silently placed. When the photos
around it in time agree on a place, it is put there with a visible "estimated" mark the user can
change; otherwise it goes on a to-do list.

### Web first, native optional

The app is a web app, installed to the home screen. A native app exists only to reach capabilities
a browser cannot (today, reading photo location on Android), and what its own page cannot do
inside it (saving a file to the phone's Downloads). It wraps the same app and adds nothing else; a feature that works only in the native
app is a bug. See [platform.md](platform.md).

Example: bulk photo import works in any browser. On Android the browser cannot see photo
coordinates, so there the Android app is the import path that keeps them, and a desktop browser is
the other. Neither is a prerequisite for using the web app.

### Keys belong to the user

The map needs no key: it is drawn from a free, key-free service by default
([map.md](features/map.md), "Map provider"). Services that can bill, such as Google's place
search, need an API key. That key is the user's, entered in settings, never bundled with the app.
This keeps the project free of billing risk and lets anyone host a copy.

Signing in to Google Drive is the exception. A copy of the app bundles its own Google OAuth client
ID, so the user gets Google's standard sign-in and consent screens and has nothing to set up.
Why this is allowed:

- **It is not a secret.** A client ID for a web page is public by design: it is in every page that
  signs in, and Google only accepts it from the addresses its owner lists. It cannot be used to
  read anyone's data without that person signing in and agreeing.
- **It carries no billing.** Drive's API is free; its limits are per user, and a user's data
  counts against their own Drive storage.
- **It reaches only what the app needs**: the app's own hidden space in Drive, the visible files
  the app itself made (for a shared trip), and the user's email address to show which account is
  signed in. The app asks for nothing that lets it see the user's other files.
- **It needs no server.** The sign-in gives the page a token that the page uses to talk to Drive
  directly ([sync.md](features/sync.md), "Signing in"). The project still never sees user data.
- **Anyone can still host a copy.** A fork registers its own client ID for its own address and
  names it in its build ([platform.md](platform.md), "Hosting and keys").

The same holds for the Drive API key a copy may bundle so a viewer can open a shared trip with
no sign-in: it is restricted to Drive and to the copy's address, and reads only what the share
link already makes public ([sync.md](features/sync.md), "Read-only sharing").

Asking each user to create their own Google Cloud project and OAuth client, as before, would have
made sync something only developers could use. Sync is how the app keeps a trip safe from a lost
phone, so it has to be one tap away.

### The timeline is the product

Map, places and photos all exist to serve one experience: looking back over a trip day by day and
seeing where each moment happened. When two designs are otherwise equal, choose the one that makes
the timeline clearer. A feature that does not improve the timeline needs a strong reason to exist.

### Simple rules over clever ones

Prefer a rule the user can predict over a smarter one they cannot. "Last edit wins" beats merge
heuristics. "A photo belongs to the day it was taken" beats trip-aware clustering. Clever behavior
can be added later where a simple rule proves wrong in practice, with the evidence recorded in
[open-questions.md](open-questions.md).
