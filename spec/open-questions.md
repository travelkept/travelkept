# Open questions

Assumptions still to verify and decisions still to make. Each item names the spec it affects.
When an item is settled, remove it from here and record the outcome in that spec.

## To verify

- [ ] **Searching in the other Chinese script, and near matches first, against Photon itself.**
  The Shanghai case ([map.md](features/map.md), "By name": "豫園" finding only shops in Japan)
  was reasoned from Photon's documentation, which says it indexes a place's own name and only
  the languages it offers, and from the answers the user saw; the service could not be reached
  when it was built (December 2026). Check on a phone that "豫園" and "豫园" near Shanghai both
  list Yu Garden first, and whether the wider bias Photon is asked for changes other searches.

- [ ] **Searching in English for the place's own names.** Search asks Photon for the place's own
  names ([map.md](features/map.md), "By name"); before, a device set to English asked for English
  ones. Photon could not be reached when this changed (December 2026). Check on a phone that
  "Kiyomizu" and "Kyoto Station" near Kyoto, and "Forbidden City" in Beijing, still list the place,
  shown by its own name; if not, say in "By name" which searches are lost.

- [ ] **Chrome adopting Android's photo-picker location option.** Re-test now and then with
  `tools/exif-test.html`. If a consent prompt appears and coordinates survive, phone-side import
  works in the browser and [platform.md](platform.md), "The Android photo-location limit", is
  rewritten. Last checked November 2026: no prompt, coordinates zeroed.
- [ ] **Background work in Safari and Firefox.** Whether photos are read in a background worker
  there, which keeps the page responding during a large import, or on the page as the fallback
  ([platform.md](platform.md), "Work in the background"). Import a few dozen photos on a Mac in
  each and see that the map still moves. Either way the result is the same.
- [ ] **iOS Safari photo behavior.** Whether HEIC photos arrive as HEIC or converted to JPEG, and
  whether coordinates survive either way; either way they import. Where Safari opens a HEIC
  itself, check on an iPhone that a photo taken holding it upright shows upright, turned once.
  Affects [photo-import.md](features/photo-import.md), "Reading metadata".
- [ ] **Web Share Target from Google Photos.** Whether a photo shared from the Google Photos app
  into the installed web app keeps its coordinates. If it does, it is a phone-side import path
  that needs no native app ([platform.md](platform.md), "The Android app").
- [ ] **Place search bias.** Whether biasing search to the trip's area resolves pasted names as
  well as Google Maps does ([map.md](features/map.md), "Adding a place"). Needs trying
  with real names copied during a trip.
- [ ] **Google Maps Timeline's on-device export.** The reader follows public descriptions of the
  export ([location-history.md](features/location-history.md), "Files read"). Export one on a real
  Android phone, import it into a trip, and correct the reader where the file differs. Check too
  that the phone's picker shows a GPX file.
- [ ] **"Close enough" for grouping photos.** The distance and time gap that make photos one visit,
  and the distance to an existing place, in [photo-import.md](features/photo-import.md),
  "Placing photos", are guesses. Tune them on a real trip's photos. A trip to Kibune (December
  2026) split two visits at one shrine because two photos a minute apart were 56 m and 58 m
  apart; joining visits at the same place within the gap or on the same day now covers that case. It does not
  cover a gap at the far end of a large site, more than a short walk from the point the place
  was put at. Nor does an import cut a visit of its own at a photo or a log placed by hand
  already in the trip at another place: photos at one spot a few minutes apart still chain
  across it. Placing from location history does cut its own visits there, and at a stay
  elsewhere ([location-history.md](features/location-history.md), "What the app does"). It decides
  those ends once, against the place the whole visit would go to, so on a walk long enough that a
  part ends up at another place, a stay is judged against the first place, not the part's own. And a photo at another place taken at the very instant of a visit's photo is not
  counted as between them, since which came first is unknown; this happens when two devices'
  photos are merged. Joining visits at one place on the same day (December 2026) also makes one
  log of a morning and an afternoon there when no located photo was taken in between, even if the
  user went elsewhere and only took photos without coordinates. Importing location history does
  not split that log, as it never splits or merges logs already in the trip; its stays keep apart
  only the photos it places.
- [x] **Telling two places apart a short walk from each other.** Settled (the user's decision,
  January 2027): points of interest keep places apart at import, never join them, when both have
  one clear nearest point of interest and they differ, and the pair is on "Places to check"
  ([photo-import.md](features/photo-import.md), "Places a short walk apart"). Still open: whether
  30 m is the right "clear" on a busy street where photo coordinates are tens of meters off; an
  import without the network still falls back to distance, and later imports never undo it. The
  opposite case stays open: a long site such as the Bund in Shanghai (December 2026) gets several
  places, each at least the distance to an existing place apart.
- [ ] **A view by place.** The timeline shows each visit as its own log, so a restaurant visited
  on the first and the last day is two logs at one place, one marker. A view listing places,
  each with all its visits together, may help looking back. A marker showing how many visits its
  place has, with its card listing them, now exists; decide on a view by place after using that
  on a real trip.
- [ ] **When one nearby candidate is "clearly the likely one".** The rule for naming an inferred
  place without asking ([photo-import.md](features/photo-import.md), "Placing photos"). The first
  rule is exactly one candidate within 30 m, out of those within 75 m, with a point inside an
  area at 0 m. A visit inside a park and a temple within it then has two candidates at 0 m and
  is asked about. Tune it on a real trip's photos against Photon, which now answers first and
  misses large areas a point lies in ([map.md](features/map.md), "Points of interest need no
  key"). The Overpass query and the Photon request were written from their documentation; check
  both against the live services on the first real import. Until it is tuned the app names no
  place on its own (the user's decision, December 2026): on a trip to Kyoto and Nara the one
  candidate within 30 m was often the wrong thing, a hotel next to a breakfast place, a monument
  near a deer. To turn naming back on, set `NAMING_RULE` in `src/domain/place-names.ts` to
  `"name-one-close"`, and first keep a name the app gives from counting as an edit for sync
  ([sync.md](features/sync.md), "Conflicts"). Places also share one place when a visit has any photo within 100 m of it,
  at any time of the trip ("Close enough"), so one name, the app's or the user's, can show on
  logs at different spots.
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
- [ ] **Drive sign-in on the web.** The token model's renewal was studied on paper
  ([drive-spike.md](drive-spike.md), "Sign-in on the web"). Check in Chrome, Safari and an
  installed home-screen app on Android and iOS: that `prompt: ''` with the account's email renews
  the token in a popup that closes by itself, what `prompt: 'none'` does, that the popup returns
  to an installed app, and that blocking third-party cookies changes nothing. Also check the
  Drive scopes' classification and the steps to publish the consent screen
  ([drive-spike.md](drive-spike.md), "Consent screen").
- [ ] **A trip in two accounts.** "Upload" to a new account leaves the old account's copy in its
  Drive ([sync.md](features/sync.md), "Signing in"). The two then go their own ways: edits reach
  only the account the device holds the trip under, "Delete now" removes it from that one alone,
  and the old copy downloads again once the device no longer holds the trip. A trip uploaded to
  the old account, then in Recently deleted for 30 days before it ever reached the new one, is
  removed from the device alone. Whether the user should be told, or offered to remove the old
  copy.
- [ ] **Sync by hand, a phone and a computer on one account.** Tests use a fake Drive. With the
  hosted copy: sign in on both; make a trip with photos on the phone and see it on the computer
  within 5 minutes or after "Try again"; edit a different log on each while the other is offline,
  reconnect, and see both edits on both; delete the trip on one, restore it on the other; "Delete
  now" and see it gone from both.
- [ ] **A synced trip past its 30 days with no sync.** A trip an account's Drive has had is removed
  only by a sync ([sync.md](features/sync.md), "Deleting a trip"), so past its 30 days it stays
  hidden on the device until one runs, indefinitely if the user never signs in to that account
  again. Whether the device should remove its own copy after some longer time.
- [ ] **Two devices writing at once.** Drive has no write on condition, so a write can replace
  another made between the look and the upload; the device whose write was replaced merges it back
  at its next run. With the hosted copy: edit different logs on two devices and save both within a
  second, several times, then sync both again and see every edit on both.
- [ ] **Sync against real Drive.** With the hosted copy: sync a trip of several hundred photos and
  time the listing and its paging; fill the Drive quota and see "Drive is full"; revoke the app's
  access in the Google account and see "Sign in again"; change a photo's time and see its file
  renamed in Drive, not uploaded twice.
- [ ] **The app's space in Drive.** Whether files in `appDataFolder` can be trashed, how fast a
  trip of several thousand photos lists, and whether Drive's changes list covers the space so a
  sync need not list everything ([drive-spike.md](drive-spike.md), "The app's space in Drive").
- [ ] **Exact original in Safari.** The exact original mode
  ([photo-import.md](features/photo-import.md), "Keeping originals") was measured in Chrome on a
  Mac with `tools/compress-bench.html` (November 2026): 0.4 s per photo including the reduced
  copy, single-threaded in a background worker, rebuilt byte for byte, about 3 minutes for 500
  photos. Run the same page in Safari on the Mac.
- [ ] **Last-edit-wins in practice.** Whether one person with two devices ever hits the conflict
  case in [sync.md](features/sync.md). Record any lost edit here before building anything smarter.

- [ ] **Saving an export on a phone.** That the archive download is saved, and can be found and
  imported again, on a real Android phone and an iPhone, in the browser and the installed app,
  and in the Android app, which saves it to Downloads through its bridge
  ([trips.md](features/trips.md), "Exporting a trip"). End-to-end tests check the download
  only on a computer, and the app's bridge only with a stand-in.
- [ ] **Large exports.** The archive is built and read in memory. Check how large a trip a phone
  can export and import before this needs streaming, in the browser and in the Android app, whose
  bridge sends the archive in chunks.

- [ ] **Installing on real devices.** Install from an iPhone; that the iPhone shows
  "TravelKept" under the icon; that an iPhone home-screen app's storage is apart from Safari's and is not cleared after 7
  days ([platform.md](platform.md), "Installing").

- [ ] **Offline on real devices.** An installed app on Android and an iPhone home-screen app open
  and import photos in airplane mode, and so does the Android app, including its storage and
  service worker keeping trips across a restart ([platform.md](platform.md), "Working offline").

- [ ] **The real map.** End-to-end tests draw a plain stand-in or fixture tiles, never
  OpenFreeMap's own. Check by hand that the real OpenFreeMap map renders with its attribution,
  credited once, with labels in the local language (Kyoto and Beijing), at phone and desktop sizes, and that a
  trip viewed before going offline shows its streets offline ([map.md](features/map.md), "Map
  provider"). The same for a trip route shared as an image ([sharing.md](features/sharing.md),
  "Trip route"): its map, its labels readable at zoom 16 on a phone, and its credit.

## To decide

- [ ] **A map with hidden places.** A trip route shared with the place "Hidden" is drawn on the
  drawn background, with no map, as a map would show where the places are
  ([sharing.md](features/sharing.md), "Trip route"). Asked of the user, December 2026: or a map
  without labels, or the map as with names.

- [ ] **Another language for place names.** Labels and looked-up names are the place's own today
  ([map.md](features/map.md), "Labels in the local language"), as the user chose for trips in
  Beijing and Kyoto (December 2026). An option may come later: Traditional Chinese where the data
  has it, or following the device's language. It would change the one choice of language the
  app makes for labels and lookups together. Names already saved on places stay as they are. The interface language ([platform.md](platform.md), "The interface
  language") is a separate choice and does not change place names.

- [ ] **Android's own words.** The "Saved to Downloads" notice, shown by Android itself, stays
  English whatever the interface language ([platform.md](platform.md), "The interface
  language"); it could follow the interface language or Android's own.

- [ ] **Sorting trip names by language.** Trips starting on the same day are sorted by name
  ([trips.md](features/trips.md), "Order") in the device's own way of sorting, not the interface
  language's. Decide whether they should follow the interface language once Chinese is live.

- [ ] **Simplified Chinese.** A device set to Chinese in Simplified characters gets English for
  now, rather than Traditional characters worded for Taiwan. Decide whether it should get
  Traditional Chinese, or a Simplified Chinese of its own, once someone reading Simplified uses
  the app.

- [ ] **Suggesting a group.** After an import, the app could say "These 12 stops are inside
  故宫博物院. Group them?" when its stops' places lie inside one big site
  ([timeline.md](features/timeline.md), "Groups"). Not built (the user's decision, December 2026):
  the points-of-interest services often return the shops and halls inside a big site but not the
  site itself, so the suggestion would rarely come. Decide once a service is found that answers
  "what large area is this point inside".

- [ ] **Photon's answers crowded out.** Photon gives at most 20 things for a point, and the
  street furniture and small amenities left out of candidates ([map.md](features/map.md), "Points
  of interest need no key") are dropped only after it answers, so on a street dense with them a
  sight could be cut off. Photon can be asked to leave kinds out itself (`osm_tag=!amenity:telephone`
  beside the kinds asked for), which would likely fix it; how Photon combines kinds asked for with
  kinds left out was not checked, since the development sandbox could not reach it (December 2026).

- [ ] **Japanese character forms in search.** A name typed with the Chinese form of a character
  that Japan writes differently (櫻 or 樱 for 桜, 澤 for 沢) may not find a place in Japan, as
  Traditional Chinese did not find "豫园" ([map.md](features/map.md), "By name"). Whether to
  search a third form too, at the cost of another request to the search service each pause.

- [ ] **An import's progress after leaving the trip.** The progress shows on the trip screen the
  import was started from ([photo-import.md](features/photo-import.md), "Choosing photos"). Going
  back to the list and opening the trip again while it runs shows the trip with its work running
  and its add controls waiting, but not the count. Decide whether the count should follow the
  trip, as the work does.

- [ ] **A split the user can drag on a desktop.** The list takes about two fifths of the window
  ([timeline.md](features/timeline.md), "Layout"). Whether to let the user drag the split, and
  remember it.

- [ ] **Telling the user the app is ready offline.** Whether to show that the app's files are
  kept, so a user knows before a flight ([platform.md](platform.md), "Working offline").
- [ ] **Warning a user who never installs.** In Safari, trips of an app not installed can be
  cleared after 7 days unused. Whether and when to warn, beyond the install steps
  ([platform.md](platform.md), "Installing").

- [ ] **Merging two versions of a trip.** Importing a trip the device holds offers replace or keep
  both ([trip-format.md](trip-format.md), "Where the folders live"). Whether to also offer merging
  the two item by item, by sync's rules ([sync.md](features/sync.md), "Conflicts").
- [ ] **The same photos imported on two devices into one synced trip.** A merge keeps one record of
  each photo, in one import's log, so the other import's log stays with no photos and its place is
  doubled.
- [ ] **A log a merge leaves with no photos.** Two devices each move or remove one of a log's two
  photos; the merge leaves the log with none, keeping the time and to-do list the winning copy
  had ([sync.md](features/sync.md), "Conflicts"), so it can stay on the list for "time may be
  wrong" with no photo behind it. Whether a merge treats it as an edit leaving it empty does
  ([timeline.md](features/timeline.md), "Editing a log"), or removes it as an import's empty log.
- [ ] **Copies made before change times.** A trip taken to another device by export before items
  carried change times has nothing to tell the copies apart at their first sync: differences are
  picked arbitrarily, and what was deleted on one comes back.
- [ ] **Deleting originals with a trip.** Whether deleting a trip also removes its originals from
  Drive is undecided; nothing deletes originals yet, so [sync.md](features/sync.md), "Deleting a
  trip", says nothing of originals in Drive.
- [ ] **A deleted trip meeting its own copy.** How deletions and removals sync is settled
  ([sync.md](features/sync.md), "Deleting a trip"). Still open: a trip removed for good whose
  archive is imported on a device that has not synced since, which uploads it and then has it
  removed by the record it never saw (that device had synced it before, so it is not kept as a
  copy); and whether originals kept in a local folder the user chose are deleted with the trip
  ([photo-import.md](features/photo-import.md), "Keeping originals").
- [ ] **Originals in an archive.** An archive of a Drive folder can hold `originals/`, which the
  device never keeps ([trip-format.md](trip-format.md), "Where the folders live"). Whether
  importing one should say they were left out.

- [ ] **Short map links.** What the Google Maps and Amap apps share is a short link, which the
  browser does not let the app open (neither service allows another site to read where it leads;
  checked December 2026), so the app searches for the name shared beside it, or the
  user opens the link and pastes the full one ([map.md](features/map.md), "Adding a place").
  Opened, Amap's leads to a link with the point; Google's leads to one with an address and
  Google's own place identifier but no point, so even a server that opened it would not find
  the point without Google's place service. A small service run by the project could open
  Amap's (against "No server", [platform.md](platform.md); the link would pass through it).
  Whether the friction is worth that, and whether a share target (the installed app receiving
  what another app shares) helps.
- [ ] **More of merging logs.** Decided December 2026: only logs one after another, each with
  photos and at least one with a place, are merged, after a confirmation, at one place the user
  chooses when they were at more than one, at a time the user chooses among the chosen logs' times and the first photo's; a log without a place joins at that place
  ([timeline.md](features/timeline.md), "Merging logs"). What a merge or a delete on one device
  does to edits made on another is settled ([sync.md](features/sync.md), "Conflicts"). Still open:
  merging a log written by hand or one with a place to find into another, and an undo for a merge,
  beyond moving its photos back. Also open: an import after such a merge can make a new place again where the removed one was,
  as photos join a place only within 100 m of its point ([photo-import.md](features/photo-import.md),
  "Placing photos").
- [ ] **Correcting a place to find.** A place to find's name and area cannot be corrected, nor
  the place to find dropped, short of giving its log a place; a wrong one stays on the to-do list
  ([map.md](features/map.md), "Places without a point"). Whether the edit form offers both.
- [ ] **More of finding points with an assistant.** Decided December 2026: the list is copied
  and pasted, and each point checked one at a time ([map.md](features/map.md), "Finding points
  with an assistant"). Still open: sharing or downloading the list instead of copying it; checking
  all points at once for a trusted source such as Takeout; a skill for an assistant instead of
  instructions in the text; a photo log with no place also given a name to find; whether one
  row for the same name and area merges two different branches of a chain (an "Ichiran" on Day 1
  and Day 5 become one place); and reading a list from a guide. The list sends name, area and
  date, and no address: an address shared beside a link becomes the area.
- [ ] **More of naming places with an assistant.** Decided December 2026: unnamed places are
  listed with their coordinates and first visit's time, and each name checked one at a time
  ([photo-import.md](features/photo-import.md), "Naming places with an assistant"). Still open:
  sending the area or town (the user asked for it "if known"; the app keeps none, and asking the
  reverse-geocoding service, Photon, would send each place's point to one more service when the
  sheet opens); the
  times of every visit rather than the first; and showing the place's photos during the check.
- [ ] **A third points-of-interest service.** Decided December 2026: points of interest are
  asked of Photon first and of Overpass when Photon fails ([map.md](features/map.md), "Points of
  interest need no key"), after Overpass's main service was too busy on almost every lookup on
  real trips. Still open: how Photon compares with Overpass on real trips (measuring from the
  development sandbox failed, since neither service could be reached from it), at Kurama and
  Kibune (35.065,135.823; 35.067,135.808; 35.070,135.840), the Bund (31.2397,121.4908) and
  Beijing (39.990,116.331; 40.009,116.463): the names, kinds and distances each finds, and how long
  it takes; whether its missing the large
  areas a point lies in (which can name a place after a café inside a temple's grounds), and its
  "nothing found" being final where Overpass might have found something (mainland China), name
  fewer places, or wrong ones, than Overpass did; and whether another public Overpass
  service, run by Private.coffee at overpass.private.coffee, which allows modest use with no
  account and asks apps to pass its privacy policy on to their users (read December 2026), is
  worth a third operator.
- [ ] **Links from other map apps.** Only Google Maps and Amap links are read ([map.md](features/map.md),
  "Adding a place"). Apple Maps' links may carry a point (`ll=`); what its app shares today, and
  whether to read it, is to be checked on an iPhone.
- [ ] **Keeping names from OpenStreetMap.** A place picked from search keeps its name from
  OpenStreetMap's data (ODbL), and so does a place named from points of interest at import or by
  the app's looking up names on the to-do list, whose
  unchosen candidates are kept too until it is named. Whether keeping and exporting such names
  needs attribution beyond the map's own ([map.md](features/map.md), "Map provider").
- [ ] **A trip spanning more than half the globe.** Places are unwrapped to the smallest arc
  that holds them all, so on a trip around the world one segment between its far ends can run
  the long way ([map.md](features/map.md), "Map and timeline together").
- [ ] **Trips in mainland China.** Tried December 2026 on Photon: well-known places are found in
  simplified Chinese (天安门, 故宫博物院, 外滩, 宽窄巷子) but not in traditional Chinese (天安門 finds
  shops in Tokyo and Kaohsiung), and branches of a chain and full addresses are not found. A
  search now also tries the other script ([map.md](features/map.md), "By name"). An Amap link is read and its
  GCJ-02 coordinates converted ([map.md](features/map.md), "Adding a place"); whether Google Maps
  links for places in mainland China carry GCJ-02 coordinates too, as its map there is drawn in
  them, is to be checked before relying on them; and whether Amap's coordinates in Hong Kong and
  Macau are in GCJ-02 (they are read as GPS's for now). OpenStreetMap's data is in WGS-84,
  as photo coordinates are, so photos line up with it; whether some phones sold in China record
  shifted (GCJ-02) coordinates in photos is unchecked. Google is not reachable there; a Chinese
  provider (Amap, Tianditu) would need the user's key and a datum conversion. Whether the hosted
  copy is reachable from mainland China is unchecked ([map.md](features/map.md), "Map provider").
  "Open in maps" opens Amap for a point in mainland China, with the point marked as GPS's for
  Amap to convert ([photo-import.md](features/photo-import.md), "Name places"). Its pin landed
  on the place in Shanghai (December 2026). Whether any Amap Android link takes a zoom, so the
  map opens close enough to read shop names, is unknown: Amap's guide, read through search
  results, lists none for its Android links, only for its PC embedded map. Whether Google Maps
  honours `z` beside `q` in a `geo:` link is reported by users, not by Google's documentation;
  to be checked on a phone.
- [ ] **If a free service stops or limits us.** OpenFreeMap, and later Photon and Overpass, are
  free and promise nothing; Photon and Overpass count use per app, not per user. What to move to:
  a self-hosted Protomaps or OpenFreeMap, a keyed provider the project pays for, or the user's own
  key ([map.md](features/map.md), "Map provider").
- [ ] **OpenFreeMap's style naming a new host.** The content security policy allows only
  `tiles.openfreemap.org` for the map ([platform.md](platform.md), "Where data goes"). If
  OpenFreeMap's live style starts to name fonts or icons elsewhere, the map stops drawing them on
  the hosted copy, and no check sees it, since the privacy check answers the map from fixtures.
  Whether to watch the live style, and how without loading the free service on every change.
- [ ] **A policy for the workers.** The content security policy is a tag in the page, which a
  worker loaded from its own file does not inherit, and GitHub Pages cannot send the header that
  would reach it ([platform.md](platform.md), "Where data goes"). The privacy check records the
  photo worker's requests and the build's service worker is read instead. Whether to move to a host
  that sends headers, so the policy covers the workers too.
- [ ] **Moving testers' trips to a new address.** If the copy's address changes after alpha (to a
  custom domain), trips stay at the old one. Export and import move them today. Whether to
  offer a page that moves them ([platform.md](platform.md), "Hosting and keys").
- [ ] **Google Maps terms of use.** The Places policies page
  (developers.google.com/maps/documentation/places/web-service/policies, read November 2026)
  allows place identifiers indefinitely, coordinates for 30 days, and forbids saving business
  names and addresses. The Service Specific Terms' Places section (read December 2026) says
  Places content must not be used with a map that is not Google's (15.2), and that latitude and
  longitude may be cached for 30 days at most (15.3); place identifiers may be kept (section 3).
  So names from Google, shown on this app's map and kept in `trip.json`, go against both, even
  with the user's own key. Decided (December 2026): points of interest use open data only, and
  Google is deferred until a way within its terms is found ([map.md](features/map.md), "Map
  provider").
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
  original, and the reduced copy was 2048 pixels on the long edge at about 19%; at 1600 pixels and
  quality 0.8 it is about half that.
- [ ] **Scope of the original-keeping mode.** One setting for all trips, or one per trip
  ([photo-import.md](features/photo-import.md), "Keeping originals"). Either way a change
  applies to new imports only.
- [ ] **Jumping through a long trip.** Deferred. On a phone the timeline is a row of cards scrolled
  sideways ([timeline.md](features/timeline.md), "Layout"), which gets slow on a trip of weeks. A
  thin progress line above the cards, dragged to jump to a day, was tried in mockups and removed
  as unneeded for trips of a week or two. Revisit when long trips feel slow to move through.
- [ ] **Converting photos the browser cannot open.** HEIC is decoded on the device
  ([photo-import.md](features/photo-import.md), "Reading metadata"). TIFF and raw files are still
  not imported: each raw format needs its own decoder, and neither is what a phone saves. Decide
  when a camera user asks for them.
- [ ] **Memory while decoding HEIC.** The app's decoder makes the whole photo before reducing it,
  unlike the browser's own decoding ([photo-import.md](features/photo-import.md), "Choosing
  photos"): about 50 MB for a 12-megapixel iPhone photo, about 190 MB for a 48-megapixel one, in
  each of the few photos read at once. Import a few dozen 48-megapixel HEICs on a mid-range Android
  phone; if it runs out of memory, decode one HEIC at a time.
- [ ] **Grouping and naming places from photos.** Whether photos taken while walking belong to
  any point of interest, and when nearby photos merge into one place
  ([photo-import.md](features/photo-import.md), "Placing photos"); when a place is named without
  asking is "When one nearby candidate is clearly the likely one". Two places more than a short
  walk apart inside one large site, such as a temple's grounds, can each be named after it with
  the same provider identifier, while a place picked from search with that identifier would be
  taken as one place ([map.md](features/map.md), "The same place is not added twice"). Design it
  on a real trip's photos.
- [ ] **Telling a camera's clock is wrong.** A camera's photos line up with the phone's within
  5 minutes, a suggestion needs 3 such photos and a fifth of the camera's, more than twice as many
  as no shift, and at least 10 minutes; shifts are tried up to 48 hours either way
  ([photo-import.md](features/photo-import.md), "Correcting a camera's clock"). All first
  guesses: a camera used at sights and a phone used only an hour later at lunch could be
  suggested a shift that is wrong, which "Clock is right" answers. Tune on a real trip.
- [ ] **Two cameras of one model.** Cameras are told apart by make and model, so two of one model
  share one correction ([photo-import.md](features/photo-import.md), "Correcting a camera's
  clock"). A body serial number, where the metadata has one, would tell them apart. Decide if two
  travellers with the same camera ever share a trip.
- [ ] **A camera clock off by more than two days.** A correction is at most 48 hours either way,
  enough for a wrong zone and a wrong day ([photo-import.md](features/photo-import.md),
  "Correcting a camera's clock"). A camera whose clock was reset to its factory date is years off.
  Decide whether to allow it when one is met.
- [ ] **A copy's time after an interrupted correction.** A correction saves `trip.json` first,
  then renames the photos' files and rewrites the reduced copies' time
  ([photo-import.md](features/photo-import.md), "Correcting a camera's clock"). A stop in between
  leaves names the next open corrects, but a copy not yet rewritten keeps the time its camera
  recorded. Decide whether opening a trip should also rewrite a copy whose time differs from its
  record.
- [ ] **A clock correction under sync.** A merge moves photos to their camera's latest
  correction but does not place them again ([sync.md](features/sync.md), "Conflicts"), so photos
  another device placed by estimate at the old times keep those places. Decide if a merge should
  place them again, as a correction does. Also: a camera's entry corrected by an older app keeps
  its old `changedAt`, so in a conflict the other copy's correction may win. The photos follow
  whichever correction wins, so none shifts twice.
- [ ] **The camera of photos imported earlier.** Photos imported before the app read the camera
  have none, and importing them again changes nothing, as for any duplicate
  ([photo-import.md](features/photo-import.md), "Duplicates"). Filling in the camera of a
  duplicate would let their clock be corrected. Decide if a trip from before this needs it.
- [ ] **How far apart history positions may be.** A photo between two recorded positions more than
  2 hours apart, and history more than 6 hours outside the trip's span, are not used
  ([location-history.md](features/location-history.md), "What the app does"). Both are guesses;
  tune them on a real export.
- [ ] **Location history disagreeing with the photos.** A history position can be coarse or stale,
  and differ from where a photo with coordinates, taken a minute before, was. The history only
  places photos without coordinates, so it never moves a visit, but its estimate is believed
  however far it is from the photos around it. Decide after real trips whether to check one
  against the other ([location-history.md](features/location-history.md)). The two can also
  disagree on where the user went: a camera photo taken during a stay elsewhere is still placed
  first from its neighbours at the place on either side, and a stale or misdetected stay now
  ends a visit of the photos the history places.
- [ ] **A clock correction from location history.** A camera's photos placed from the history at the
  wrong time cannot show the clock is wrong, since a continuous track lines up with any shift
  for photos without coordinates. Decide how to suggest a correction from the history, perhaps
  from stays the photos fall just outside of ([location-history.md](features/location-history.md),
  "Times"). Also whether a correction should place a camera's photos again from the history kept
  for the trip at once, rather than at the next import ("Marks").
- [ ] **Estimating from one side.** A photo with a placed neighbour on one side only (the day's
  last photo, say) is not estimated today ([photo-import.md](features/photo-import.md), "Placing
  photos"). A short window, such as ten minutes after a placed photo with none following, might
  be safe. Decide after real trips show how often it happens.
- [ ] **An estimate from a time the user changes.** A log with no place placed from the time the
  user set keeps its place and its marks when the user later changes that time or goes back to
  the first photo's ([photo-import.md](features/photo-import.md), "A time the user sets on a log
  with no place"). Working the place out again, or taking it away, might suit better. Decide once
  real trips show whether users change such a time again before confirming.
- [ ] **The gap that groups unplaceable photos.** Five minutes is a guess for the default
  ([photo-import.md](features/photo-import.md), "Placing photos"); the to-do list lets the user
  choose off, five or thirty minutes per trip ("Dealing with the to-do list"). Tune the default on a
  real trip.
- [ ] **A confirmed file time.** "Time is right" on the to-do list clears the log's mark only; the
  photo's time still counts as from the file, so it never vouches, never chains and keeps an
  undated file name ([photo-import.md](features/photo-import.md), "Dealing with the to-do list").
  Decide whether a confirmed time should count as the photo's own, once file renames exist.
- [ ] **How near "near in time" is for placing by neighbours.** One hour between the two
  neighbours is a guess
  ([photo-import.md](features/photo-import.md), "Placing photos"). Tune it on a real trip.
- [ ] **First open offline.** The Android app opened for the first time with no network shows the
  system's own error page, since nothing is kept yet. Decide whether to show something better
  ([platform.md](platform.md), "The Android app").
