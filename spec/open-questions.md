# Open questions

Assumptions still to verify and decisions still to make. Each item names the spec it affects.
When an item is settled, remove it from here and record the outcome in that spec.

## To verify

- [ ] **Chrome adopting Android's photo-picker location option.** Re-test now and then with
  `tools/exif-test.html`. If a consent prompt appears and coordinates survive, phone-side import
  works in the browser and [platform.md](platform.md), "The Android photo-location limit", is
  rewritten. Last checked November 2026: no prompt, coordinates zeroed.
- [ ] **iOS Safari photo behavior.** Whether HEIC photos arrive as HEIC or converted to JPEG, and
  whether coordinates survive either way. Affects [photo-import.md](features/photo-import.md),
  "Reading metadata".
- [ ] **Web Share Target from Google Photos.** Whether a photo shared from the Google Photos app
  into the installed web app keeps its coordinates. If it does, it is a phone-side import path
  that needs no native shell ([platform.md](platform.md), "Upgrade path").
- [ ] **Place search bias.** Whether biasing search to the trip's area resolves pasted names as
  well as Google Maps does ([map.md](features/map.md), "Adding a place by name"). Needs trying
  with real names copied during a trip.
- [ ] **"Close enough" for grouping photos.** The distance and time gap that make photos one visit,
  and the distance to an existing place, in [photo-import.md](features/photo-import.md),
  "Placing photos", are guesses. Tune them on a real trip's photos.
- [ ] **When one nearby candidate is "clearly the likely one".** The rule for naming an inferred
  place without asking ([photo-import.md](features/photo-import.md), "Placing photos"). Tune it
  on a real trip's photos against Google's nearby search.
- [ ] **Writing files in Safari.** Device storage writes through a writable file stream on the main
  thread ([trip-format.md](trip-format.md), "Where the folders live"); end-to-end tests run in
  Chromium only. Check on the Mac which Safari versions support it, and whether a worker is
  needed there.
- [ ] **Finding a zone from coordinates offline.** A table shipped with the app answers with no
  network, as "Offline first" needs, but is coarse near borders and ages as zones change. Check
  it on the fixture photos and real trips, and how often its data must be refreshed.
- [ ] **Public Drive reads from the browser.** That a publicly shared folder's record and photos
  can be read from the app with a Drive API key alone, with no sign-in, and that Drive's
  download limits are not hit by a handful of viewers ([sync.md](features/sync.md), "Read-only
  sharing"). Verify before the share feature is built.
- [ ] **Exact original in Safari.** The exact original mode
  ([photo-import.md](features/photo-import.md), "Keeping originals") was measured in Chrome on a
  Mac with `tools/compress-bench.html` (November 2026): 0.4 s per photo including the reduced
  copy, single-threaded in a background worker, rebuilt byte for byte, about 3 minutes for 500
  photos. Run the same page in Safari on the Mac.
- [ ] **Last-edit-wins in practice.** Whether one person with two devices ever hits the conflict
  case in [sync.md](features/sync.md). Record any lost edit here before building anything smarter.

- [ ] **Saving an export on a phone.** That the archive download is saved, and can be found and
  imported again, on a real Android phone and an iPhone, in the browser and the installed app
  ([trips.md](features/trips.md), "Exporting a trip"). End-to-end tests check the download
  only on a computer.
- [ ] **Large exports.** The archive is built and read in memory. Check how large a trip a phone
  can export and import before this needs streaming.

- [ ] **Installing on real devices.** Install from an iPhone; that the iPhone shows
  "TravelKept" under the icon; that an iPhone home-screen app's storage is apart from Safari's and is not cleared after 7
  days ([platform.md](platform.md), "Installing").

- [ ] **Offline on real devices.** An installed app on Android and an iPhone home-screen app open
  and import photos in airplane mode ([platform.md](platform.md), "Working offline").

## To decide

- [ ] **Telling the user the app is ready offline.** Whether to show that the app's files are
  kept, so a user knows before a flight ([platform.md](platform.md), "Working offline").
- [ ] **Warning a user who never installs.** In Safari, trips of an app not installed can be
  cleared after 7 days unused. Whether and when to warn, beyond the install steps
  ([platform.md](platform.md), "Installing").

- [ ] **Merging two versions of a trip.** Importing a trip the device holds offers replace or keep
  both. Merging the two item by item belongs with sync's rules ([sync.md](features/sync.md)).
- [ ] **Deleting a trip under sync.** A deleted trip would come back from Drive. Sync needs a
  deletion record for a whole trip, not only for its items ([trips.md](features/trips.md),
  "Deleting a trip").
- [ ] **Originals in an archive.** An archive of a Drive folder can hold `originals/`, which the
  device never keeps ([trip-format.md](trip-format.md), "Where the folders live"). Whether
  importing one should say they were left out.

- [ ] **Default map provider for a fresh install.** Google Maps needs the user's key before the
  map works at all; a key-free provider would let the app work on first open and offer Google as
  an upgrade. Affects onboarding and [map.md](features/map.md), "Map provider". Depends on
  whether a key-free provider's search is good enough for pasted Google Maps names.
- [ ] **Moving testers' trips to a new address.** If the copy's address changes after alpha (to a
  custom domain), trips stay at the old one. Export and import move them today. Whether to
  offer a page that moves them ([platform.md](platform.md), "Hosting and keys").
- [ ] **Google Maps terms of use.** The Places policies page
  (developers.google.com/maps/documentation/places/web-service/policies, read November 2026)
  allows place identifiers indefinitely, coordinates for 30 days, and forbids saving business
  names and addresses. Still to read: the Service Specific Terms' Places section, on whether a
  name or point the user picked from a result and confirmed may be kept, and on showing results
  on a map that is not Google's ([map.md](features/map.md), "Map provider"). Settle before the
  Google map provider is built.
- [ ] **A backend run by the project.** Deferred. Keeping data in the user's own storage comes
  first ([principles.md](principles.md), "Own your data"). A hosted backend would fix three
  known costs of Drive: sign-in that expires about hourly in a browser-only app, share links
  with no per-trip preview, and public reads that are rate-limited
  ([sync.md](features/sync.md), "Read-only sharing"). Revisit only if those prove painful in
  use, and as an additional storage implementation, not a replacement.
- [ ] **A smaller lossy original mode.** Deferred. A mode that keeps the original at full
  resolution with a small loss, for users who want originals but not their size. Evidence so far,
  from three 12-megapixel Galaxy S25+ photos (November 2026), scored with SSIMULACRA2:
  - Best candidate: AVIF at quality 75, 45% of the original, score 85, no visible difference at
    normal viewing. Ruled out: WebP was larger than a good JPEG encoder at the same score; mozjpeg
    and jpegli tied; plain archives (zip, xz, zstd) save under 1%.
  - Cost: about 8 s per photo in a browser, single-threaded, six times slower than native. 500
    photos take about an hour in one worker, 23 minutes in four. It would need a resumable
    background queue, and multi-threaded encoding needs hosting that can send cross-origin
    isolation headers.

  For comparison, the exact original mode is lossless JPEG XL recompression at 83% of the
  original, and the reduced copy is 2048 pixels on the long edge at about 19%.
- [ ] **Scope of the original-keeping mode.** One setting for all trips, or one per trip
  ([photo-import.md](features/photo-import.md), "Keeping originals"). Either way a change
  applies to new imports only.
- [ ] **Jumping through a long trip.** Deferred. On a phone the timeline is a row of cards scrolled
  sideways ([timeline.md](features/timeline.md), "Layout"), which gets slow on a trip of weeks. A
  thin progress line above the cards, dragged to jump to a day, was tried in mockups and removed
  as unneeded for trips of a week or two. Revisit when long trips feel slow to move through.
- [ ] **Converting photos the browser cannot open.** HEIC from iPhones, and raw files, are not
  imported yet ([photo-import.md](features/photo-import.md), "Reading metadata"). Converting HEIC
  needs a decoder of about 1 to 1.5 MB loaded on demand. Decide when iPhone users ask for it.
- [ ] **Grouping and naming places from photos.** Whether photos taken while walking belong to
  any point of interest, when nearby photos merge into one place, and when a place should stay
  unnamed ([photo-import.md](features/photo-import.md), "Placing photos"). Design it with the map
  provider, on a real trip's photos.
- [ ] **Camera photos with a wrong clock.** A camera's clock is set by hand and is often in the
  wrong zone or simply wrong, unlike a phone's; most cameras also record no coordinates. Mixed with
  phone photos, a camera an hour off puts logs in the wrong order, and makes placing by
  neighbours ([photo-import.md](features/photo-import.md), "Placing photos") or by location
  history pick the wrong place. Likely answer: shifting all of one camera's photos by a fixed
  amount, estimated from phone photos taken at the same moments. Decide when camera photos are
  first imported.
- [ ] **A log placed by location history.** A photo placed from location history may start a log
  of its own, whose place then comes from the history, not from photo coordinates
  ([location-history.md](features/location-history.md)). Decide how such a log and its map pin
  are marked when location history is built.
- [ ] **Estimating from one side.** A photo with a placed neighbour on one side only (the day's
  last photo, say) is not estimated today ([photo-import.md](features/photo-import.md), "Placing
  photos"). A short window, such as ten minutes after a placed photo with none following, might
  be safe. Decide after real trips show how often it happens.
- [ ] **The gap that groups unplaceable photos.** Five minutes is a guess
  ([photo-import.md](features/photo-import.md), "Placing photos"). The to-do list is to offer a
  choice (off, five minutes, thirty minutes) per trip once editing exists.
- [ ] **How near "near in time" is for placing by neighbours.** One hour between the two
  neighbours is a guess
  ([photo-import.md](features/photo-import.md), "Placing photos"). Tune it on a real trip.
- [ ] **Native shell trigger.** What has to be true before building the shell in
  [platform.md](platform.md): a verified desktop route being too inconvenient, or user demand for
  phone-side import. Decide so the shell is not built out of habit.
