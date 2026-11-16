# Open questions

Assumptions still to verify and decisions still to make. Each item names the spec it affects.
When an item is settled, remove it from here and record the outcome in that spec.

## To verify

- [ ] **Which phone-to-desktop routes keep photo coordinates.** The desktop import path
  ([photo-import.md](features/photo-import.md)) assumes at least one route from an Android phone
  preserves location. Verified so far: the Android photo picker, the file manager, and the Google
  Drive app all strip it. Still to test, in order of convenience: download from Google Photos on
  the web, cable transfer, Samsung Quick Share with "remove location data" off. The first that
  works becomes the documented workflow in [platform.md](platform.md).
- [ ] **iOS Safari photo behavior.** Whether HEIC photos arrive as HEIC or converted to JPEG, and
  whether coordinates survive either way. Affects [photo-import.md](features/photo-import.md),
  "Reading metadata".
- [ ] **Web Share Target from Google Photos.** Whether a photo shared from the Google Photos app
  into the installed web app keeps its coordinates. If it does, it is a phone-side import path
  that needs no native shell ([platform.md](platform.md), "Upgrade path").
- [ ] **Place search bias.** Whether biasing search to the trip's area resolves pasted names as
  well as Google Maps does ([map.md](features/map.md), "Adding a place by name"). Needs trying
  with real names copied during a trip.
- [ ] **"Close enough" for grouping photos at an existing place.** The walking-distance threshold
  in [photo-import.md](features/photo-import.md) is a guess. Tune it on a real trip's photos.
- [ ] **Public Drive reads from the browser.** That a publicly shared folder's record and photos
  can be read from the app with a Drive API key alone, with no sign-in, and that Drive's
  download limits are not hit by a handful of viewers ([sync.md](features/sync.md), "Read-only
  sharing"). Verify before the share feature is built.
- [ ] **Last-edit-wins in practice.** Whether one person with two devices ever hits the conflict
  case in [sync.md](features/sync.md). Record any lost edit here before building anything smarter.

## To decide

- [ ] **License.** MIT or Apache 2.0. Apache adds an explicit patent grant; MIT is shorter. Either
  fits the goals in [principles.md](principles.md).
- [ ] **Default map provider for a fresh install.** Google Maps needs the user's key before the
  map works at all; a key-free provider would let the app work on first open and offer Google as
  an upgrade. Affects onboarding and [map.md](features/map.md), "Map provider". Depends on
  whether a key-free provider's search is good enough for pasted Google Maps names.
- [ ] **Hosted copy.** Whether the project hosts a public copy at all, or only documents how to
  fork and host one ([platform.md](platform.md), "Keys and hosting"). A hosted copy with
  user-supplied keys has no billing risk, so this is about maintenance, not cost.
- [ ] **Google Maps terms of use.** Confirm against the current terms that storing a place's
  coordinates and name, and nothing else, is permitted indefinitely
  ([map.md](features/map.md), "Adding a place by name"). Do this before a public release.
- [ ] **A backend run by the project.** Deferred. Keeping data in the user's own storage comes
  first ([principles.md](principles.md), "Own your data"). A hosted backend would fix three
  known costs of Drive: sign-in that expires about hourly in a browser-only app, share links
  with no per-trip preview, and public reads that are rate-limited
  ([sync.md](features/sync.md), "Read-only sharing"). Revisit only if those prove painful in
  use, and as an additional storage implementation, not a replacement.
- [ ] **Native shell trigger.** What has to be true before building the shell in
  [platform.md](platform.md): a verified desktop route being too inconvenient, or user demand for
  phone-side import. Decide so the shell is not built out of habit.
