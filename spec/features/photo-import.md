# Photo import

Importing photos is how most of a trip's logs get created. The user selects many photos at once;
the app reads each photo's capture time and coordinates, groups them into one log per visit, places each visit on the
map when it can, and puts everything it could not decide in front of the user.

## Overview

1. The user selects photos from their device, or drags them in on a desktop (see "Choosing
   photos").
2. For each photo the app reads capture time, time zone offset if present, and coordinates if
   present. Nothing is uploaded anywhere during this step; reading happens on the device.
3. Photos taken close together in time and place form a visit, and each visit goes into one log
   with all its photos: a log of its own, at the time of its first photo, or the log of an
   earlier visit to the same place that day with nothing elsewhere in between ("One log per
   visit"). A visit gets a place: an existing
   place of the trip if one is close enough, otherwise a new place matched against nearby points
   of interest, marked as inferred; the app does not ask while "Look up names automatically" is
   Off ([timeline.md](timeline.md), "Looking up names automatically").
4. A photo without coordinates joins the visit the photos around it in time agree on, marked as
   estimated; otherwise it goes into a log without a place, on the to-do list.
5. The app says what happened (see "After import").

Photos added to a log by hand go through the same reading, with the user choosing the place
directly: each goes into the log the user added it to, keeping its own time and coordinates,
and none of the placing below applies to it ([timeline.md](timeline.md), "Editing a log",
"Adding photos"). Once added, one with coordinates and a time from the photo counts below as
placed from its own coordinates at its log's place, since the user said it was there: it vouches
for that place, and later visits there can join its log.

## Choosing photos

Import starts from the trip's add menu, or the empty trip's "Import photos" ([timeline.md](timeline.md),
"Adding to a trip").

- **"Import photos"** opens the device's picker for photos, several at once. A browser's picker
  chooses files or a folder, never both, so it chooses photos; a folder's photos are chosen by
  selecting all of them inside it. There is no separate way to choose a folder.
- **Photos and folders can be dragged** onto the trip screen, anywhere on it, and together.
  Dragging files in is a desktop's way, so it works whichever arrangement the window shows. While they are over it the whole screen shows "Drop photos to import"; dropping starts
  the import as "Import photos" would. A folder brings its photos and those of every folder inside
  it, however deep.
- **Files that are not photos** (a folder's videos, sidecar files, notes) are skipped, and the
  summary says how many. A file is a photo when the browser calls it an image, or its signature
  names an image format: JPEG, PNG, WebP, GIF, AVIF or BMP, which the browser opens, HEIC (HEIF),
  which the app opens itself where the browser cannot ("Reading metadata"), or TIFF, which is "not
  supported yet" ("When something fails"). This is decided from the file's
  type and first bytes, so a video is skipped without being read. A folder that cannot be read
  shows its error, and what was read from the rest still imports.
- A drop does nothing, and the screen shows no "Drop photos to import", while the trip has work
  running, while "Add a place" or a dialog (an import's summary, a confirm, the photo viewer) is
  open, and where nothing can be saved (the read-only view and the demo). A drop it ignores never
  reaches the browser, which would otherwise open the file in place of the app.
- A drop with no photos in it, such as an empty folder, still ends with the summary, saying that
  nothing was imported and how many files were skipped.
- While the import runs, the trip screen it was started from shows its progress where the
  timeline would be ([timeline.md](timeline.md), "Adding to a trip"): "Importing photos", how many
  files are done ("3 of 12") and a bar, then "Placing photos…" while the photos are placed and
  saved, then "Naming places…" while names are looked up for the new places ("Placing photos"; not
  said while "Look up names automatically" is Off). The count counts every file chosen or dropped, skipped ones too. A few photos are read at
  once, each reduced as it is decoded, so large photos import quickly without holding many in
  memory. Reading them and writing their stored copies happens in the background, away from the
  screen, so the map, the panel and the progress keep responding during a large import
  ([platform.md](../platform.md), "Work in the background").

## Reading metadata

Metadata is a head start, never a decision ([principles.md](../principles.md), "Never trust
metadata"). The app reads what it can and shows the user what it found.

- The camera that took the photo is read from the metadata's make and model, kept as one text:
  the make, then the model ("SONY ILCE-6000"), or the model alone when it already begins with the
  make, ignoring case ("Canon EOS R5"), with spaces trimmed and runs of spaces made one. A photo
  whose metadata names neither, such as a screenshot or a photo sent through a chat app, has no
  camera. A clock is corrected per camera ("Correcting a camera's clock").
- Capture time is taken from the photo's metadata. If absent, the file's modification time is used
  and the log goes on the to-do list, since that time is often the download or copy time.
- Coordinates are taken from the photo's metadata. Coordinates that are present but zeroed or
  invalid count as absent, and the app says they were stripped rather than missing (see "Platform
  limits").
- Time zone comes from the metadata's offset when present, else from the coordinates, else from
  the trip's home zone ([concepts.md](../concepts.md), "Time").
- Whether a photo can be opened is found by trying, never by checking the browser.
- **HEIC (HEIF)**, the format iPhones save photos in, is imported like any other photo. Where the
  browser opens it, as Safari does, the browser's own decoder is used. Elsewhere the app decodes
  it on the device with a decoder that is part of the app, loaded only when an import (or adding
  a photo to a log) meets a HEIC the browser could not open, so an import of JPEGs never loads
  it. It is one of the app's own files, kept for offline use like the rest ([platform.md](../platform.md),
  "Working offline"), and never fetched from anywhere else; the photo never leaves the device.
  - Its capture time, zone offset, coordinates and camera are read from the HEIC's own metadata,
    as for a JPEG, so placing, visits and the to-do list treat it the same.
  - It is turned upright by the rotation the HEIC itself records, once: an iPhone also writes the
    same turn as an orientation in its metadata, which is not applied a second time.
  - Its stored copy is a JPEG, as for every photo, and its hash is that of the HEIC file the user
    imported, so importing the same HEIC again is a duplicate ([trip-format.md](../trip-format.md),
    "Layout").
- TIFF is not imported yet and is named in the import's summary, never dropped silently
  ([open-questions.md](../open-questions.md), "Converting photos the browser cannot open"). A
  camera's raw file built on TIFF (such as NEF, CR2, ARW or DNG) starts as a TIFF does, so it is
  named as TIFF; another raw file is skipped and counted as not a photo, unless the browser
  calls it an image ("Choosing photos"), when it "could not be read" ("When something fails").
- The stored copy is at most 1600 pixels on its long edge, turned upright, as JPEG
  ([trip-format.md](../trip-format.md), "Layout").

## Placing photos

A place is meant to be what the user would call it: a temple, a restaurant, a station. A bare
point with an address is the fallback, not the goal.

- **Visits.** Photos are taken in time order. Consecutive photos close in both place and time
  belong to one visit, so walking around one temple for an hour gives one visit, and coming back
  to the hotel in the evening gives another. Grouping chains from photo to photo, among photos
  placed from their own coordinates with a time from the photo, so a visit can cover a large
  site and a photo without coordinates taken in between does not split it. Photos placed from
  location history form visits the same way, and their visit also ends where the history or the
  trip says the user went somewhere else ([location-history.md](location-history.md), "What the
  app does"). All photos of a visit share one place, and the to-do list asks about the
  visit once, not about each photo.
- **Near an existing place:** if any photo of a visit is within a short walking distance of a
  place already in the trip, the visit's log points at that place. Two visits to the same hotel
  share its place.
- **Places a short walk apart** (the user's decision, January 2027, after a café and the station
  at Arashiyama, 67 m apart, became one place visited twice, while two bursts 56 m apart at the
  Kibune shrine were rightly one place). Points of interest only ever keep places apart, never
  join them. A visit that the rule above puts at an existing place, one already in the trip or one
  this import made for an earlier visit, gets a place of its own when both that place and the
  visit have one clear nearest point of interest and the two differ. A point has one clear nearest
  point of interest when exactly one is within 30 m of it, among those found within 75 m (the rule
  kept for naming, below); two differ when their provider identifiers differ. So at Kibune, where
  the lookup finds the shrine's grounds at 0 m from both bursts, they stay one place; at Arashiyama
  the café is the one
  point of interest within 30 m of the café's photos, and the station the one within 30 m of the
  station's, so the station visit gets a place of its own; on a busy street, where two or more are
  within 30 m of either, the distance rule holds.
  - Where the import's preload answers (the user's decision, January 2027: preload runs of stops;
    [map.md](map.md), "Lookups kept on the device"), grounds count at 0 m when their box holds the
    stop, and are found only when their outline is within 100 m of the line along the run of stops.
    Grounds whose edge is farther are missed: two bursts deep inside them, such as at the Kibune
    shrine were its edge that far, each with a café of its own within 30 m, are then kept apart,
    the later burst getting a place of its own and the first offering its own café
    ([open-questions.md](../open-questions.md), "Grounds the preload misses").
  - The answers come with the import's naming of its new places, in the same asks ("Asking for many
    places at once", [map.md](map.md)), with no other service: the point of each visit the rule
    above put at an existing place (its first photo placed from its own coordinates, the point a
    new place would have taken), and the existing place's point when its nearest point of interest
    is not already known. It is known from the place's provider identifier, when it has one (the
    place was named after a point of interest or a search result, whose identifiers name the same
    map data, `osm:` and the object), or from the candidates an unnamed place keeps. An unnamed place
    with no candidates that owes no lookup (it was looked up and found none, was saved while "Look
    up names automatically" was Off, or was said to need no name) has no clear one, and is not asked
    about; nor are the visits put at a place known to have no clear one, since they could not be
    kept apart. A place this import
    made is asked about anyway, for its name. An existing place asked about only for this check
    takes nothing from the answer: it is not named, gets no candidates and keeps what it owed, so
    "Only places the import made are named" holds.
  - The split is applied with the names, in the import's second change: the visit's photos leave
    the existing place, and the log they joined there ("One log per visit"), for a log at the new
    place, whose time is its earliest photo's. They were added by this same import, so this takes
    back only what it added, even from a log the user dealt with ("Later imports fill in, never
    undo"). The visit's own log moves with them when it holds nothing else. Photos that went from
    one log go to one log; two visits whose clear point of interest is the same one share one new
    place. Only the visit's photos move: a photo placed by estimate between them and another visit
    stays where it was, with its mark.
  - The new place is inferred, at the visit's point, and named after its point of interest, with
    its provider identifier: the one place the app names on its own ("The app names no place on
    its own", below). It keeps no candidates and is not on "Name places". It is on "Places to
    check" with the place it was kept apart from ("Dealing with the to-do list").
  - Offline, while "Look up names automatically" is Off, or when an ask fails, is busy or does not
    answer, the distance rule holds for the visits not yet decided. The summary says this as it
    does for naming ("After import"), except that an import that made no new place and asked only
    points to check says nothing of being offline, Off, busy or not answered, since nothing is
    owed; a failure is still shown as the error it is. Only the import that put a visit
    at an existing place can keep it apart: looking up names later, on the to-do list, never does,
    and a later import never undoes a join ("Later imports fill in, never undo").
- **Otherwise a new place**, marked as inferred so the user can tell it from a place they chose.
  Once the import is saved, the points-of-interest service is asked, for each new place, for
  named points of interest near the place's point, such as sights, restaurants, shops and
  stations, never street furniture or the small amenities on any street, such as a public
  telephone, toilets or a vending machine ([map.md](map.md), "Map provider", "Points of interest
  need no key"). A candidate's distance is from the place's point to
  the nearest edge of the point of interest, and zero when the point lies inside its area, such as
  a temple's grounds, as nearly as the service can tell ([map.md](map.md), "Points of interest
  need no key"). Candidates are looked for within 75 m, and a place the device already keeps an
  answer for is not asked about again ([map.md](map.md), "Lookups kept on the device"). Naming
  first tries one preload, asking Overpass about the runs of stops among those points, consecutive
  ones under 150 m apart, and looks up as before every lone stop and whatever the preload does not
  answer within about 8 seconds, with no error (the user's decision, January 2027: preload runs of
  stops; [map.md](map.md), "Lookups kept on the device"). A thing with a shape that the preload
  found, or that is kept from an earlier lookup, is measured to its box, so a point inside an
  area's box but outside its outline gets the area at 0 m, which only adds a candidate. What the
  app learns is saved as a
  second change, so an import cut short while names are looked up is kept, its places unnamed.
  - **Turned off by the user** (the user's decision, January 2027). While the trip menu's "Look up
    names automatically" is Off ([timeline.md](timeline.md), "Looking up names automatically"), an import asks nothing
    about its new places and says no "Naming places…": they are saved unnamed, with no candidates
    and owed no lookup, and are on "Name places". Off is checked before the network, so an import
    offline with it Off says Off, not offline. It is read before each ask, so turning it Off while
    an import names places stops before the next one: the answers already received are kept, and
    the places not yet asked about stay owed a lookup and are not asked about while it is Off. While
    it is Off nothing is preloaded either, and turning it Off during a preload stops before its
    next query (the user's decision, January 2027: preload at import). The
    same holds for the places a location history import makes, and those placed from kept history.
  - **The app names no place on its own** until the rule for "clearly the likely one" is tuned (the
    user's decision, December 2026, after names landed on the wrong places of a trip to Kyoto and
    Nara: a breakfast photo named after the hotel next door, a deer photo after a monument). Every
    name looked up, by an import or later ("Looking up names", "Look up again"), is only a
    candidate on "Name places", for the user to choose. Places the app named before keep their
    names. The one exception is a place kept apart from a place a short walk away ("Places a short
    walk apart", above), named after the point of interest that told them apart; the summary counts
    it as a place to check, not among the places named.
    - The rule kept for once the app names places on its own again: when exactly one candidate is within 30 m,
      it is clearly the likely one and the place takes its name (a first rule,
      [open-questions.md](../open-questions.md), "When one nearby candidate is clearly the likely
      one"), and keeps its provider identifier. Its source stays inferred: its point still came
      from the photos, and naming, by the app or the user, keeps a place's source as a rename
      does ([map.md](map.md), "Editing a place").
  - When there are candidates, the place stays unnamed and keeps the nearest five,
    nearest first (a tie by name), each with its kind and distance, and it is on the to-do list to
    be named ("Dealing with the to-do list"). Photo coordinates are often tens of meters off, and a
    busy street has many candidates within that, so the app does not guess between them.
  - With no candidates, the place stays unnamed and shows its coordinates, and it is on the to-do
    list to be named, looked up again by the app, named by typing or asked about with an assistant ("Dealing with
    the to-do list"). Points of interest are thin in some regions, mainland China among them, so
    this is common there.
  - Names are the place's own, as on the signs there, whatever the device's language
    ([map.md](map.md), "By name", "Points of interest need no key"). A name already on a place is
    never changed by this, and candidates kept on an unnamed place by a lookup made before names
    were the place's own (in English, say) stay as they are until the place is named, since "Look
    up again" does not ask about a place with candidates.
  - Each ask is given up on after about 8 seconds, as any ask of a service is, since the summary
    waits for it; the places left are owed a lookup, which the to-do list makes with a longer
    wait ([map.md](map.md), "A service that does not answer").
  - Offline, nothing is asked and the new places stay unnamed; the summary says so. A network
    lost while an ask is out counts as offline too, not as a busy or failed service. The new places
    are asked about together, in as few asks as can carry them ([map.md](map.md), "Asking for
    many places at once"), in time order. An ask that fails, is busy or does not answer leaves
    its places, and the new places after them, unnamed, and the summary says so beside what was
    named before it; nothing more is asked in that import. Places left unnamed this way are on
    the to-do list too, where the app looks them up again ("Dealing with the to-do list",
    "Looking up names"). An import never asks again for places
    an earlier import made: what it asks about is only its own new places, and the points it checks
    for "Places a short walk apart", above.
  - Only places the import made are named. A place the import reuses is never renamed, so a name
    the user gave is never overwritten.
  - The place keeps the visit's own coordinates, not the candidate's. They came from the user's
    photos, so they are the user's data.
- **One log per visit.** A visit is one moment of the trip ([concepts.md](../concepts.md), "Log"):
  its photos share one log, whose time is its first photo's, and the timeline shows it as one card
  with all its photos ([timeline.md](timeline.md), "Logs in the timeline"). A visit's photos go
  into a log already at its place rather than starting another, whether that log came from an
  earlier import or from an earlier visit of the same import, when the user went nowhere else in
  between: nothing between the two vouches for another place (as "No coordinates" below
  defines it), and either the visit starts on the log's day, or it is within its gap of a photo
  in the log. Only photos placed from their own coordinates and whose time came from the photo
  count for this, so a log whose time is in doubt never takes others in (the user's
  decision, December 2026: on a trip to Shanghai, visits to one bar half an hour apart, and
  several to the Bund, with nothing elsewhere in between, had been separate logs). For photos
  placed from location history, a stay of the history elsewhere also counts as going somewhere
  else, though it vouches for nothing ([location-history.md](location-history.md), "What the app
  does").
  - A visit's day is the local date of its first photo, and a log's day here is the local date of
    its earliest photo that counts, each read in its own zone ([timeline.md](timeline.md),
    "Days"). A log with no such photo, such as one whose only photo has a time from the file,
    takes no visits. A visit to a bar from 21:30 to 01:00 is one visit and one log on the day it
    started. A visit after midnight joins it only within its gap of a photo in the log; otherwise
    the next day at the same place is a new log, as the next morning at the hotel is.
  - So a morning and an afternoon at one shrine, with nothing elsewhere photographed in between,
    are one log, and importing the afternoon later gives the same log as importing both together.
    Coming back after going somewhere else is a new log, however soon: from the hotel to the shop
    next door and back gives three logs, and the timeline and the map's line show the return. The
    hotel is still one place and one marker.
  - When two logs qualify, the one nearest in time takes the visit, the earlier on a tie. Logs
    already in the trip are never merged with each other, so a photo that would have bridged two
    of them joins one, and logs kept apart before this rule existed stay apart; the user can move
    photos between them ([timeline.md](timeline.md), "Editing a log").
  - So importing in parts gives the same logs as importing together, with two exceptions. Across
    midnight, a photo can bridge two logs at one place on different days. And a later import that
    adds a photo at another place between two photos already in one log does not split it, since
    later imports never undo ("Later imports fill in, never undo").
  - A log the user wrote (with a place and no photos), or whose time the user set, never takes a
    visit this way. Any other log can, including one the user placed, confirmed, wrote a
    description or a title on, chose a cover for, or moved photos into or out of: the visit's photos join it and change nothing
    the user wrote.
  - Adding photos never changes what the user wrote on a log or the place it is at. A log's time
    follows its earliest photo; a time the user set is kept instead ([timeline.md](timeline.md),
    "Editing a log").
- **No coordinates:** the app looks at the nearest photo before it and the nearest photo after it
  in time that can vouch for a place, skipping the others, so a burst of camera photos with no
  coordinates is judged as a whole. A photo vouches when it was placed from its own coordinates
  and its time came from the photo rather than the file; a log the user placed by hand, or whose
  place the user set or confirmed, vouches at its own time. When both exist, share a place, and are at
  most an hour apart from each other, the photo is placed there and marked as estimated. It joins
  the log of the earlier neighbour, or of the later one when the earlier is a log the user wrote
  (one with a place and no photos);
  when both are, it gets a log of its own at that place. An import never puts photos into a log
  the user wrote, so such a log keeps its own time and keeps vouching; the hour is what tells a stay at one place (photos 40 minutes apart) from leaving and
  coming back (the hotel in the morning and again at night) when estimating a photo between them. With a neighbour on one side only, or
  neighbours at different places, the user may have moved, however quickly, and nothing is
  guessed ([open-questions.md](../open-questions.md), "Estimating from one side"). An estimated
  photo keeps its zone; it is not re-read from the place.
- **A time the user sets on a log with no place** (the user's decision, December 2026: a
  screenshot or a shared image has no time and no coordinates, so it was a "Note" with no place,
  and setting its time left the user placing it by hand). When the user saves a log's edit form
  with a time they set ([timeline.md](timeline.md), "Editing a log"), whether opened from the log
  or from the to-do list's "Edit time", and the log as saved has no place and no place to find,
  held photos before the save, and none of the photos it holds as saved has coordinates of its
  own (missing, zeroed or invalid, "Reading metadata"), the log is placed by the rule
  of "No coordinates" above, at the time the user set, which counts as a time that can be
  trusted: the nearest voucher before that time and the nearest after it, the log's own photos
  aside (one at exactly that time, as a photo taken at 10:00:00 is for a time set to 10:00, counts
  as before it), when both share a place and are at most an hour apart. The photos' own times do not
  count, only the time the user set. The log is then at that place and its photos are marked
  estimated from the time the user set (kept as `set-time`, [trip-format.md](../trip-format.md),
  "trip.json"), so it leaves "No place" and is on "Estimated place" until confirmed ("Dealing with
  the to-do list"). The "Estimated" tag on such a photo says: "This photo had no location. You set
  this log's time, and the photos just before and just after that time were both here, so it was
  placed here too."; its row on "Estimated place" says "1 of 2 photos placed at <place> by
  estimate, from the time you set and the photos around it.". It stays its own log, at its own time,
  rather than its photos joining the neighbour's log: a log whose time the user set is one the
  user dealt with, and no import takes photos from it ("Later imports fill in, never undo"). So
  its title, its description and the time the user set are kept. Its place is an estimate, not
  the user's: it does not vouch, and its "no place" reason clears as giving it a place would.
  Otherwise nothing is guessed and the log stays on "No place". A log the user placed, wrote by
  hand (one that held no photos before the save, even if the save adds some) or gave a place to
  find is never placed this way, nor is a log whose place the same save
  chose; and only a time set in that save counts, so saving a form whose time the user did not
  change places nothing. "Time is right" on the to-do list confirms the file's time, which is not
  a time the user set, so it places nothing either. Once placed, the log has a place, so a later
  change of its time, set again or back to the first photo's, does not place it again or take its
  place away: the place and the marks stay until the user confirms or changes the place
  ([open-questions.md](../open-questions.md), "An estimate from a time the user changes").
- **Photos that cannot be placed** go into a log without a place, on the to-do list. They chain
  in time, each within the trip's gap of the one before (five minutes unless the user chose
  otherwise, "Dealing with the to-do list"), and a chain shares one log, so a burst of
  screenshots is one item to deal with, not many. The gap is shorter than a visit's because these
  photos have no coordinates to keep apart photos taken while moving, on a train for instance.
  With the gap off, each such photo is its own log. A chain breaks at anything that can
  vouch for a place in between: a photo placed from its own coordinates whose time came from the
  photo, or a log the user placed by hand or whose place the user set or confirmed.
- **A photo whose time came from the file** is never estimated from its own time and never vouches
  for others, since its time is what an estimate would rest on; once the user sets its log's time,
  that time can place the log ("A time the user sets on a log with no place"). It is its own log, on the to-do list, placed from
  its own coordinates if it has them (an existing place nearby, or a new one), and it takes no
  part in chaining visits or unplaceable photos.
- **Later imports fill in, never undo.** Each import also looks again at photos an earlier import
  left unplaced, so a camera's photos imported first are placed once the phone's photos arrive. A
  photo it places moves into its visit's log. The photos still unplaced in logs an earlier import
  made, and the new unplaceable photos, are chained again by the rule above: a new photo can join
  an earlier to-do row, merge two rows into the earlier one's log, or be split from one by a newly
  placed photo. A log the import made that is left with no photos is removed. An import never
  undoes an earlier decision: what an earlier import placed, estimated or kept apart stays as it
  was, even where importing everything at once would have decided differently. Logs the user has
  dealt with (placed, confirmed, edited, split or moved photos in or out of), or written a
  description or a title on, or chosen a cover for (the user's decision, December 2026;
  [timeline.md](timeline.md), "A log's own cover"), are never taken photos from. Correcting a camera's clock is the one thing that
  places again photos an import estimated, since their estimate rested on a wrong time
  ("Correcting a camera's clock")
  ([concepts.md](../concepts.md), "Invariants").
- Location history the user imports can place such photos too
  ([location-history.md](location-history.md)), and so can its part kept on the device for the
  trip, which every later import uses after the photos' neighbours (location-history.md, "What is
  kept").

The user can change any of this afterwards ([timeline.md](timeline.md), "Editing a log"): move a
log to a different place, rename or move an inferred place, or split a visit the app grouped into
two by moving its later photos to a new log.

## After import

Import ends by saying what happened, not with a silent result.

- **A summary** that opens by itself: photos placed from their own coordinates, placed by
  estimate, left for the user to place, already in the trip, not imported (with why), and
  files skipped as not photos (how many). When
  the import also placed photos left on the to-do list by an earlier import, it says how many. It
  says how many new places it named from points of interest (none while the app names no place on
  its own, "Placing photos") and how many it left to name, with
  how many photos those hold, in the unit of the to-do count ("1 place to name · 2 photos"), and
  how many places it kept apart from a place a short walk away, on "Places to check" ("1 place to
  check"; "Placing photos", "Places a short walk apart"): every
  new place left without a name counts, whether it had candidates, none, or was not asked about,
  or its name was found but could not be saved; a place the import reused that still has no name
  is not counted here, since the import did not make it, though its new photos in logs without a
  title of their own count on the list; while location history is kept for the trip, new photos
  placed from it ("N placed from location history", "Placed where your history says you were"),
  not counted among those left to place, and earlier photos placed from it ("N earlier photos
  placed from location history"), its places counted and named as a location history import's
  ([location-history.md](location-history.md), "What is kept"), or that the kept part cannot be
  read, with the full error a click away;
  offline, also that new places were left unnamed; when the service was busy or did not answer,
  a line, not an error: "The place-lookup service is busy, so the app will look again for the places
  left to name" ("didn't answer" in place of "is busy"), and the app looks again as on the to-do
  list ("Looking up names"); when looking names up automatically is Off, or was turned off before
  every new place was asked about, the line "Place names weren't looked up: turned off in the trip
  menu.", in place of the offline or busy line (the user's decision, January 2027); when the lookup failed for another reason, the error in plain words,
  "Couldn't look up place names: something went wrong with the map service. These places are on
  the to-do list under Name places." (the second part only when some are left to name;
  [map.md](map.md), "A busy service"), with what went wrong a click away. When
  the background photo reader did not start, it says so ("When something fails"). When
  coordinates were stripped by the device, it says so, in words that depend on where the import
  runs ("Platform limits"): in a browser on Android, with the suggestion to import from a
  desktop; in the Android app with access to all photos, that the location was removed before the
  photos reached the phone; in the app without that access, to allow it in Android's settings
  and import again. When photos are left to place, it offers importing location
  history ([location-history.md](location-history.md)). It closes, or, when this import left photos on the to-do list with no place or a time from
  the file, or places to name, or places to check, or a camera whose clock may be wrong that was
  not on the list before it, opens it; what earlier imports left is reached from the trip page.
- **The map shows the import.** When the summary opens, the map behind it frames the places this
  import placed photos at: the places of the logs holding its new photos, whether placed from
  their own coordinates, by estimate or from kept location history, and of the logs that gained
  photos an earlier import had left to place. It fits them clear of what overlaps the map, as opening a trip does (on a phone,
  above the cards), whether or not the user had moved the map. When those places are more than
  100 km apart, measured corner to corner across the box around them, the import spans more than
  one area, such as several cities, and the map frames only the places of the import's first day
  (the first day of the timeline, [timeline.md](timeline.md), "Days", holding one of those logs),
  however far apart those are. The first log in the frame becomes current
  ([timeline.md](timeline.md), "Following the map"). An import that placed nothing (every photo
  left to place, only duplicates, or nothing read) leaves the map and the current log as they
  were. The plain drawing shown without WebGL always shows every place, so it has nothing to
  frame.
- **A to-do list**, reachable at any time from the trip page except while photos import
  ([timeline.md](timeline.md), "Adding to a trip"), of what the user should look at:
  - photos with no place, where the app could not estimate one;
  - photos whose time came from the file rather than the photo;
  - photos whose place was estimated, until the user confirms it;
  - places with no name, shown by their coordinates, until the place has a name or the user says
    it needs none ("No name needed");
  - cameras whose clock may be wrong, until the user corrects the clock or says it is right
    ("Correcting a camera's clock");
  - places with a name but no point, written by hand, until they get one ([map.md](map.md),
    "Places without a point").

  The list is grouped by reason, so photos that need the same kind of fix are dealt with
  together. Each row is a log, except in "Name places", where each row is a place, asked about
  once however many visits it has, with the photos of all its logs and its first visit's day and
  time (its naming also shows on each of its logs' "Estimated place" rows, "Naming from the row"), in "Camera clock may be wrong", where each row is a camera, and in "Places to find", where each
  row is a place to find, its logs together. A row shows its photos large enough to recognise (up to four tiles in one square, the
  fourth saying "+N" when there are more, so every row is the same height), its day and time, and why it is
  there in words, never only as a badge, with its buttons on a line of their own under the photos
  and words, the full width of the row. A button's words stay on one line, moving the button to
  the next line when there is no room beside the one before (the user's decision, December 2026,
  after "Open in maps" and "Type a name" each broke onto two lines beside the photos on a 390 px
  phone), except a candidate's, which is the place's name and may be long. Tapping a row's photos
  opens the photo viewer on them, the ones its tiles stand for, in time order, from the first
  ([timeline.md](timeline.md), "Layout"); a row of "Name places" covering several logs at its
  place shows the photos of all of them as one run (the user's decision, December 2026, from a
  prototype). A row without photos has nothing to open. Tapping a row's words (its day, time,
  reason and place, not its photos or its buttons) shows its log in the trip (the user's decision,
  December 2026, after a row's photos and buttons were the only things a row led to): the list
  closes, the log becomes current, the map moves to it as when a card is chosen from the timeline,
  or stays where it is when the log has no point ([timeline.md](timeline.md), "Following the
  map"), and its card is in view, on a phone in the middle of the row, with focus on it; no sheet
  opens. A row of a log shows that log; a "Name places" row its first visit and a "Places to find"
  row its first log, the ones whose day and time it shows; a "Camera clock may be wrong" row the
  log of the camera's first photo, the one its tiles start with. The words carry a small chevron
  and a pointer, and their target is named "Show <title> on the map", or "Show <title> in the
  trip" for a log with no point, where <title> is what the photo viewer is titled for the row,
  except a camera's, "Show <camera>'s first log on the map" (or "in the trip"). The words stay readable as words.
  Showing a log changes nothing in the trip, so it is offered in the read-only view and the demo
  too and never waits for work running; it waits only while a point is picked for the list.
  Back returns to the list as it was ([timeline.md](timeline.md), "Layout"). Its reason is in the words of the group it is in (a log on the list for two reasons shows in both groups, each with its own reason): photos whose
  coordinates the device stripped say so in the "no place" group, in the words of the summary's
  note: "Location removed by the phone", or, in the Android app with access to all photos,
  "Location removed before it reached this phone". Counts of things to do, on the
  trip page and in the summary, count photos, whether or not their copies have loaded, and a log on
  the list with no photos (one a newer app wrote, or a place to find written by hand) counts as one. The list's own heading counts the same, photos and such logs apart, so it never calls a log a photo: "20 photos left · <trip>", "2 places left · <trip>", or both, "18 photos · 2 places left · <trip>" ("1 photo", "1 place" for one); the trip page's "To do · 20" keeps one number, their sum. A reason this version of the app does not know, written by a newer one,
  shows in a plain "to do" group. Within a group, rows run in time order. The "no place" group
  offers importing location history ([location-history.md](location-history.md)). On a
  desktop the list sits beside the map. What the list offers is in "Dealing with the to-do list".
  Back closes the list, and back from what it opens in its place, such as an edit form or an
  assistant's sheet, or from a log it showed, returns to it ([timeline.md](timeline.md), "Layout").
  Showing on the map where the photos around a selected one were is for later.
- A photo placed from its own coordinates is not on the list: the map shows it, and it can be
  changed there. A new place with no name shows its coordinates until named.
- **Marks in the timeline.** A log holding estimated photos shows how many on its card ("1 of 4
  estimated"); opened, its estimated photos are marked on their thumbnails, and the one shown
  carries a small "Estimated" tag that explains, when tapped, why it was placed there. The card's
  cover, which is also what the place's map pin shows, is the photo the user chose as the log's
  cover while it is in the log (the user's decision, December 2026; [timeline.md](timeline.md),
  "A log's own cover"), otherwise the log's earliest photo placed from its own coordinates, or its
  earliest photo when it has none. Only photos whose copy loaded count
  while any did, since a cover is there to be seen, and a photo still loading counts as loaded, so
  the cover does not change while a trip's photos fill in ([timeline.md](timeline.md), "Photos at
  both sizes"); a cover whose copy then fails to load gives way to the next. A chosen cover
  still loading keeps its place too. One whose copy fails to load gives way to the earliest photo
  as above and stays chosen: showing that photo writes nothing to the trip. The marks of a log's estimated photos
  clear when the user confirms or changes its place, or moves the photo to another log
  ("Dealing with the to-do list"; [timeline.md](timeline.md), "Editing a log"). Map pins carry no estimate mark: a pin is a
  place, and a log's mark is on its card (a log placed from location history too,
  [location-history.md](location-history.md), "Marks"). A log on the to-do list shows a "to do"
  mark ([timeline.md](timeline.md), "Reviewing imported logs"), except one with a place to find,
  whose card says "No point on the map" instead ([map.md](map.md), "Places without a point"). Marks are recorded at import,
  or when a time the user set places a log ("A time the user sets on a log with no place")
  ([trip-format.md](../trip-format.md), "trip.json"), so a log written by hand is never marked,
  and a mark clears when the user deals with it. The two exceptions are a log holding photos at a
  place to name and no title of its own, whose mark is worked out from the place ("Name places"),
  however the log and the place came about, and a log holding photos at a place on "Places to
  check", whose mark is worked out from that place.

## Dealing with the to-do list

Each group of the list offers the fix its rows need, one tap per row where one tap is enough
(the user's decision on the prototype). None of it is offered in the read-only view or the demo,
where the list is for reading, and all of it waits while the trip has work running, except "Open
in maps" ("Name places", "Estimated place"), which only opens a link and changes nothing in the trip. Opening a
row's photos and showing its log ("After import") are not fixes: they change nothing and are
offered everywhere.

- **No place.** The group starts with "Group photos taken within": Off, 5 min or 30 min, the trip's
  gap for chaining photos that cannot be placed ("Placing photos"). Five minutes until the user
  chooses; the choice is the trip's, kept in it, and used by later imports too. A gap a newer app
  wrote that is none of the three shows as one more option, chosen, until the user picks another.
  Changing it regroups the rows at once, the same way an import chains them again, but only rows
  nobody has dealt with: a row the user placed, edited, split or chose a cover for stays as it is, since a later
  choice never undoes an earlier decision ([concepts.md](../concepts.md), "Invariants").
  Regrouping only chains again; it estimates nothing. Each row has "Give it a place", which opens
  "Choose a place": the search field of the edit form's Move at its top (the user's decision,
  January 2027; [timeline.md](timeline.md), "Editing a log", "Searching for the place to move
  to"), then the trip's places that have a log, nearest in time first, and "Pick a point on the map", picked as
  in "Add a place" ([map.md](map.md), "Adding a place on the map"), the pin showing the tapped point
  until "Use this point" ([map.md](map.md), "Picking a point"); on a phone the list hides while
  the point is picked. Choosing a place offered, or "Use this point" or "Use this place" after a tap, saves at once: the log is at that place, its "no place" reason
  clears, and it vouches for the place at its own time in later imports. A picked point within a few
  meters of one of the trip's places that has a log is that place, as in the edit form's Move
  ([timeline.md](timeline.md), "Editing a log"); a suggestion from the search field is a place of
  the trip or a new one by the rules of that Move, and saves at once like the rest, a new place
  taking the result's or the link's name. The search is biased around the row's first log's day,
  and sends nothing until the user types. Any other picked point, or a suggestion with no name, is a new
  place with no name, so its row moves to "Name places" ("No suggested names"), and the to-do
  count stays the same until it is named; a log with its own title leaves the list instead, as it
  needs no place named ("Name places").
- **Time may be wrong.** The reason also clears when a photo added by hand gives the log a time
  of its own ([timeline.md](timeline.md), "Editing a log"). Each row has "Time is right", which clears the row's reason, and "Edit
  time", which opens the log's edit form in the list's place ([timeline.md](timeline.md), "Editing a
  log"). Confirming changes only the log's mark: the photo's time still came from the file, so it
  still never vouches or chains, and its file name stays undated
  ([open-questions.md](../open-questions.md), "A confirmed file time").
- **Estimated place.** One row per log holding photos still marked estimated, its tiles showing
  those photos, saying how many of its photos were placed by estimate and where, and how: from
  the photos before and after, from location history, or from the time the user set ("A time the
  user sets on a log with no place"), a line for each way
  ([location-history.md](location-history.md), "Marks"), with
  "Confirm <place>": "Confirm Temple" once the place has a name, "Confirm 39.915, 116.393" while it
  has none. Confirming clears the marks of that log's estimated photos, and the log vouches
  for its place at its own time in later imports. Such a log carries no "to do" mark in the
  timeline for its estimate; it keeps "1 of 4 estimated" until confirmed (one at a place to name
  carries that place's mark, "Marks in the timeline"). Its photos count in the to-do count, on
  the trip page and in the summary alike, so the two agree; but an import that only estimated does
  not open the list by itself ("After import").
  - **Naming from the row** (the user's decision, December 2026, after a trip to Beijing where the
    Forbidden City's rows said only "Confirm 39.915, 116.393", with no name to confirm and no way to
    see what was there). When the log's place is on "Name places" (it has no name and the user has
    not said it needs none) and the log counts for it (it holds photos and has no title of its
    own), the row also says what its "Name places" row says about the name ("Several places
    nearby", "No suggested names", and while a lookup is owed "Looking up", "Waiting" or
    "Waiting for network", "One status line"; the status line itself stays at the top of "Name
    places"), with the same candidate buttons, nearest
    first, and "Open in maps" by the same rules, before "Confirm <place>". "Type a name" and "No
    name needed" stay on the place's "Name places" row, which the place keeps: naming is offered on
    both rows, and several estimated logs at one place each offer it. A log with a title of its
    own, or at a place that has a name or needs none, shows "Confirm <place>" alone.
  - Naming and confirming are separate. Choosing a candidate names the place, for every log at it,
    as on "Name places": its "Name places" row goes, and the estimated row stays, now saying the
    name ("placed at Temple") and offering "Confirm Temple" alone; the photos are still estimated.
    Confirming clears only the estimate: the row goes, and an unnamed place stays on "Name places"
    to be named there.
- **Name places.** The group's heading counts its rows, which are places ("Name places · 2"),
  while their photos count in the to-do count like any other. A row whose place has more than one
  visit (logs counting for it, below) says what it covers, so its tiles' count does not read as
  the first visit's (the user's decision, December 2026, after a row showing "+9" beside one
  visit's time looked wrong): a line "3 visits · 13 photos", and the visits' start times in time
  order, "16:43, 18:10 · Mon 09:02", the times on the first visit's day alone and each later day's
  led by its short weekday; past five times the rest are "and 2 more" ("…, 15:10 and 2 more"). A row with one visit
  shows neither line. One row per place that has no name,
  however it came to have none: an import that found several candidates, one too far to be sure,
  or none, or that asked nothing because it was offline, looking up names was turned off or the lookup
  failed; a point dropped on
  the map and never named; a name cleared by a rename (the user's decision, December 2026, after a
  trip to Shanghai where a place found nothing nearby and had no way onto the list). The row's
  words say which:
  - With candidates it says "Several places nearby", or, with a single candidate, "A place nearby"
    when it is within 30 m and "A place nearby, not close enough to be sure" when it is farther,
    with the candidates as buttons, nearest
    first, each with its kind and distance ("Arashiyama Station · Station · 18 m"), and "Type a
    name". Choosing a candidate saves at once: the place takes its name and provider identifier,
    keeping its source, and the row goes, for every log at the place.
  - Without candidates it says "No suggested names" and offers "Type a name", or, while a
    lookup is owed, what looking up says about it ("Looking up names"). The words are the same
    whether or not the place was ever asked about, so they claim no search (the user's decision,
    January 2027: a place made while looking up is turned off was never asked about). The user
    can have such rows looked up again ("Look up again").
  - **Looking up names** (the user's decision, December 2026, after the points-of-interest
    service kept answering "at capacity" on a real trip). The places to look up are the unnamed
    places owed a lookup: those an import or a location history import made and could not ask
    about, offline or because the ask was busy, did not answer or failed, or whose names could not
    be saved; a point picked on the map and saved without a name; and an unnamed place the user moved, whose candidates were
    dropped. While "Look up names automatically" is Off, the app marks none of these on its own: the
    places an import makes, a point picked on the map and an unnamed place moved are saved owed no
    lookup (the user's decision, January 2027). The mark is saved with the place ([trip-format.md](../trip-format.md), "trip.json")
    and clears once a lookup answers for it, whatever it found, the place gets a name, or the user
    says it needs none ("No name needed"). A name
    the user cleared is not owed one, so the app never asks about what the user chose to leave
    unnamed; those rows are for "Type a name" or the assistant (the user's decision, December
    2026), unless the user asks with "Look up again". A new place a location history import made,
    from a stay or a point while moving, is owed one as an import's is
    ([location-history.md](location-history.md), "What the app does").
    Places saved before the mark existed carry none and are not looked up by the app on its own:
    the app cannot tell one never asked about from a name the user cleared. Nor are places made
    from a point while moving before such points were looked up, which were saved without the mark;
    they are asked about with "Look up again". Only places on the list are looked up and counted: an owed place with no photos at it
    keeps its mark until photos are at it. The app looks them up all at once, never one row at a time, in as few
    asks of the service as it can ([map.md](map.md), "Asking for many places at once"), and
    applies each answer by the import's rule ("Placing photos"): the candidates found become the
    row's, nearest five first, and it offers them, and the app names no place on its own; with
    none the row stays, "No suggested names". Once the app names places on its own again, one candidate within
    30 m names the place and gives it the candidate's provider identifier, keeping its source (a
    point picked by hand included), and the row goes.
    What each ask learns is saved at once, so an ask that answers is kept even when a later one
    fails. Only one lookup runs at a time, and it is applied to the trip as it is when the answer
    comes, so the user's edits meanwhile stand; while it saves, the trip's other actions wait as
    for any save. A place that comes to be owed a lookup while one runs, as the note's Undo can
    make one, is asked about once that lookup's asks end, in the same lookup.
  - **When it looks.** When the trip opens and when the device comes back online, once each,
    while the trip has places to look up, and when the note's Undo puts back a place that was
    owed one ("No name needed"); and, while the trip is open and places to look up are
    left after a lookup that was busy, did not answer or failed, again after 1 minute, then 3,
    then 10, then every 10 minutes, until none is left or the trip closes. A place answered with
    nothing found is no longer owed a lookup, so it is not asked about again unless the user asks
    with "Look up again". It waits while the trip has an import or other
    work running, and starts when it ends.
    - **While "Look up names automatically" is Off** (the user's decision, January 2027) none of
      this happens: nothing is asked when the trip opens, when the device comes back online or for
      the note's Undo, and a wait to look again is given up. A lookup running when it is turned Off
      applies the answer of the ask already sent and asks nothing more. The places keep the mark
      they have. Turning it On asks nothing by itself: places still owed a lookup are asked about
      when a trip next opens or the device next comes back online, and until then "Look up again"
      is offered. A place made while it was Off and never asked about was never owed a lookup, so
      the app never looks it up on its own, even once it is On again; only "Look up again" asks
      about it. One the user did ask about that way and got no answer for stays owed, so the app
      looks it up on its own once it is On. The user's own lookups are unchanged: "Look up again",
      "Nearby places" and searches.
  - **One status line** at the top of the group says where looking up stands, in place of any
    button on the rows:
    - looking: a grey bar with a spinner, "Looking up names for 3 places…", counting the places
      owed a lookup now; those rows say "Looking up";
    - busy, before anything was found: an orange bar, the to-do button's orange, "The
      place-lookup service is busy, looking again in 0:59", counting down each second, with "Look
      again now"; the rows say "Waiting";
    - not answering, before anything was found: the same bar, "The place-lookup service didn't
      answer, looking again in 0:59";
    - failed for another reason, before anything was found: the same bar, "Couldn't look up
      names, looking again in 0:59", and the error once, in plain words ([map.md](map.md), "A
      busy service");
    - after some places were named and others are left (only while the app names places on its
      own, "Placing photos"; for now no lookup names a place), whatever stopped the rest: "Found 2
      names, 3 left · looking again in 2:59", with "Look again now"; the named rows have left the
      list. "Found" counts the places named since the schedule began (when the trip opened, the
      device came back online, "Look again now" or "Look up again" was pressed, or the note's Undo
      put back a place owed a lookup while no lookup was running), "left" the places still to look
      up; a place that was given candidates is neither, as its row now offers them;
    - offline, before or during an ask: "No network, will look again when connected"; the rows
      say "Waiting for network". A network lost during an ask is not an error.
    While "Look up names automatically" is Off (the user's decision, January 2027) the line shows
    only for the user's own "Look up again": the grey bar while it runs, counting the places it
    asks about, and, when it gets no answer, what happened, with no countdown and no "Look again
    now": "The place-lookup service is busy", "The place-lookup service didn't answer" or
    "Couldn't look up names" in the orange bar, or "No network" offline, which goes when the device
    is back online. "Look up again" is offered again, the rows say "No suggested names", and
    nothing is tried again by itself.
    A busy service, or one that does not answer, is never shown as an error.
    When a lookup ends with nothing left to look up, the bar goes; when the schedule named
    places (again only while the app names places on its own), a short note on the trip page, whether or not the list is open, says so for a few
    seconds, "Found names for 2 places" ("1 place"), and the group goes when no rows are left.
    "Look again now" looks up every place to look up, straight away, and starts the schedule
    again from 1 minute. The read-only view and the demo look nothing up
    and show no bar.
  - **Look up again** (the user's decision, December 2026, after a trip to Japan imported before
    the mark existed listed 28 places as "No nearby place found", most never asked about, with no
    way to ask again). When the group has rows without candidates and no lookup is running or due
    to run by itself (looking, waiting to look again, or waiting for the network), a "Look up
    again" button sits at the top of the group, where the status line would be. That includes
    places still owed a lookup that nothing is about to ask about, as after "Look up names
    automatically" is turned On, and any time it is Off (the user's decision, January 2027). While
    it is Off the button is one attempt, with no retries, and a place it got no answer for stays
    owed a lookup. It asks about every unnamed place on the list that has no candidates, however it
    came to have none: never asked, answered with nothing found, a name the user cleared, or a
    point from location history. It marks them as owed a lookup, saved with each place, and
    looks them up as "Look again now" does: the same asks and status line and, while it is On, the
    same waits while busy and looks again on the same schedule, the rows saying what looking up says about them. Because the
    user asked, each answer is applied by the usual rule: the candidates become the row's choices,
    and with none the row stays, "No suggested names", no longer owed, so the button shows
    again. A place with candidates is not asked about
    again: its row already offers them. "Look up again", here or in a log's edit form, asks
    afresh: what the device keeps for the places it asks about is forgotten first, so the service
    answers, not what it said before ([map.md](map.md), "Lookups kept on the device").
    - A place from location history made from a point while moving is asked about too. At first
      such places were left out of every lookup but this one, since a point on a railway would take
      the name of whatever is beside it, and the user accepted that risk here, since they asked
      (the user's decision, December 2026); now that lookups only offer candidates, they are
      looked up like any new place ([location-history.md](location-history.md), "What the app
      does").
    - The read-only view and the demo show no button. While the trip has other work running it
      waits, as every action does. When the marks cannot be saved, the error says so, nothing is
      asked and the button stays.
  - **No name needed** (the user's decision, December 2026, from a prototype, after photos taken
    in passing, from a train window or of the sky, became unnamed places that sat on the list
    forever as "No suggested names"). Every row, with candidates or without, offers a third,
    quiet text-style button, "No name needed", after "Open in maps" and "Type a name", on a line of
    its own when it does not fit beside them. Tapping it saves at once: the row leaves the list,
    for every log at the place, its photos leave the to-do counts (the list's heading and the trip
    page's "To do"), and a short note on the trip page says "Removed from to do", with "Undo", for
    a few seconds; Undo puts the place back as it was, its row, its candidates, its counts and any
    lookup it was owed, which the app then makes ("When it looks"). A later "No name needed"
    replaces the note, and only the latest can be undone from it. Undo waits while the trip has
    work running, as every action does, and the note stays meanwhile: its few seconds count from
    when the work ends.
    - The place stays unnamed: its logs' cards and its pin card show its coordinates as before,
      with no title of their own and no "to do" mark.
    - The choice is saved with the place ([trip-format.md](../trip-format.md), "trip.json"), so it
      survives a reload, an export and an import of the archive. It drops any lookup the place was
      owed, and the app never looks it up again, on its own or with "Look up again", since it is
      no longer on the list.
    - The choice is about the place, not its photos: photos that come to it later, from an
      import, a merge of logs or a log moved there, stay off the list with it, and an import does
      not ask about it again.
    - Naming the place, however it is named, ends the choice: Rename or "Type a name" in a log's edit form,
      Rename on the pin card, or, once put back, a candidate or "Type a name". A name cleared later puts
      the place back on the list, as any cleared name does, since naming dropped the choice. The edit form's "To do" box also offers "No name needed" for
      its place, and, for a place marked so, a way back ("In the edit form").
    - The read-only view and the demo do not offer it, and it waits while the trip has work
      running, as the row's other buttons do.
  - **Stops of a group** (the user's decision, December 2026, from a prototype, after the
    Forbidden City left nine rows of unnamed points that were all parts of one site). Rows whose
    place's logs counting for it are all stops of one group ([timeline.md](timeline.md),
    "Groups"), when there are two or more such rows, show as one row in their place, where the
    first of them would be: "故宫博物院: 9 unnamed stops", counting those logs, its tiles holding
    the photos of all of them in time order, its photo viewer titled with the group's name, and its
    words showing the first of them in the trip. It offers "Fine as is" and "Name them". "Fine as
    is" says "No name needed" for every place of the row at once, with one note "Removed from to
    do" whose "Undo" puts them all back, as for one place. "Name them" shows the usual rows in its
    place, each with its own state and buttons, lookups included; they stay shown while the list is
    open. A place with a counting log outside the group keeps its own row. The heading of "Name
    places" still counts places, and the to-do counts are unchanged. Ungrouping, or removing
    stops, brings the rows back, since the row is worked out from the groups each time. The list's
    other reasons ("Estimated place", "No place" and the rest) are not collapsed. The read-only
    view and the demo show the usual rows.
  - "Type a name" opens, in the list's place, the edit form of the row's first visit, where the "To do" box's own "Type a
    name", or the place's Rename when the log has a title of its own, names it ([timeline.md](timeline.md), "Editing a log").
  - **In the edit form** (the user's decision, December 2026, from a prototype). The edit form of
    a log that counts for a row of this group shows the row's state in a "To do" box in the
    place field's place, so a place can be named from the log as well as from the list, or marked "No name
    needed"; for a place marked "No name needed" the box says so, with "Undo"
    ([timeline.md](timeline.md), "Editing a log").
  - "Open in maps", beside "Type a name" on every row, with candidates or without, opens the
    place's point in a map app, where the user reads what is there and comes back to "Type a
    name" (the user's decision, December 2026, after a trip to Shanghai where lookups and the
    assistant often could not name a place). Where it opens depends on the point:
    - In mainland China (not Hong Kong, Macau or Taiwan, by the same outline that decides where
      Amap's coordinates are converted, [map.md](map.md), "What a map app shares, and
      coordinates"), it opens Amap, which draws its map in China's GCJ-02 system, told that the
      point is in GPS coordinates so it converts it and the pin lands on the place, where a
      `geo:` link's GPS point would land a few hundred metres off. Google is not reachable there
      without a VPN (the user's decision, December 2026).
      - In the Android app it opens the Amap app itself with a pin at the point, with Amap's own
        Android link:
        `androidamap://viewMap?sourceApplication=TravelKept&poiname=<lat>,<lng>&lat=<lat>&lon=<lng>&dev=1`,
        where `dev=1` says the point is in GPS coordinates, for Amap to convert, and `poiname`,
        which Amap requires, is the point itself, since the place has no name. The user wanted the
        map to open at street level, but no Amap Android link found in its guide takes a zoom (the
        pin's, the list around a point's, or another), so how close the map opens is Amap's and
        the user zooms in to read the shop names around the pin. On a phone without Amap it falls back to the `geo:` link
        below, so Android offers the map apps there are ([platform.md](../platform.md), "The
        Android app"). (The user's decision, December 2026, after trying each on a real trip in
        Shanghai: Amap's marker page, handed to the browser (Brave), stopped at a blank page
        with a spinner; the pin landed on the place, next to the restaurant the photos were
        taken in; Amap's list of places around the point, `androidamap://arroundpoi` with the
        keywords `美食|景点|购物|咖啡|酒店|交通`, took them as one keyword and listed only hotel
        offers 600 m and more away, so it was tested and rejected.)
      - In a browser it opens Amap's marker page in a new tab:
        `https://uri.amap.com/marker?position=<lng>,<lat>&coordinate=wgs84&callnative=1&src=TravelKept`,
        where `coordinate=wgs84` says the point is in GPS coordinates and `callnative=1` asks the
        page to open the Amap app on a phone that has it. In Brave on Android this page was seen
        to hang on a blank page; a desktop browser shows Amap's web map.
    - Elsewhere, in the Android app it is a `geo:` link to the point, asking for street level
      (`geo:<lat>,<lng>?z=18&q=<lat>,<lng>`), so Android offers the phone's map apps (Google Maps,
      …) ([platform.md](../platform.md), "The Android app"); `q` puts a marker at the point, and
      `z=18` asks a map app that reads it to open close enough to read shop names, which one that
      does not ignores. In a browser it opens Google Maps at the point in a new tab
      (`https://www.google.com/maps/search/?api=1&query=<lat>,<lng>`), with a marker; Google's
      documented search link takes no zoom, so how close it opens is Google's.

    Either way the point is the place's own, in GPS coordinates (WGS-84) to six decimals, and the
    list stays as it was. It is a link the user follows: the app sends nothing by itself,
    and the map app or site learns the point and nothing else from the trip. It changes nothing
    in the trip, so it does not wait for work running on the trip.
  - The group offers "Name places with an assistant" for all its rows, with candidates or without
    ("Naming places with an assistant").

  Whether a place is on the list is worked out from the place and its logs, never recorded on
  them, apart from the user's "No name needed", which keeps an unnamed place off it. Once it has a name, however it got one, its candidates no longer count, and are dropped
  the next time the app names or renames it; moving logs to or from it changes only which photos
  the row shows. Only logs holding photos and without a title of their own count
  ([timeline.md](timeline.md), "Logs in the timeline"): a log the user titled already says what
  it was, so it does not need its place named (the user's decision, December 2026). These logs
  carry the "to do" mark, give the row its photos and first visit, and each of their photos counts
  once in the to-do count, on the trip page and in the summary alike, whatever other reasons the
  log is on the list for. A log without photos or with its own title at such a place is not
  marked for it ("Marks in the timeline"), and a place with no name and no such log at it is not
  on the list: when every log at it has its own title, it leaves "Name places" and the count. A
  place with some of its logs untitled stays, for those logs.
- **Places to check** (the user's decision, January 2027). One row per place an import kept apart
  from a place a short walk away ("Placing photos", "Places a short walk apart"), while both places
  are in the trip and the place kept apart has a log with photos. The heading counts its rows
  ("Places to check · 1"). A row's words lead nowhere, unlike other rows' ("After import"); each
  place's photos open in the photo viewer. A row names the two places and how far apart their points are, the
  earlier place first, the one whose first log is earlier ("% Arabica Kyoto Arashiyama and 嵐山駅 ·
  67 m apart"), then, side by side in that order, each place's photos (its first three), the time of
  its first log and its name (or its coordinates, for an unnamed one). Rows run in the order of the
  place kept apart's first log. The photos of the logs at the place kept apart count in
  the to-do count, and those logs' cards carry the "to do" mark, as any log on the list does; the
  map and the pin card show nothing else for it ([map.md](map.md), "Overview").
  - **Keep apart**, the primary button, filled, takes the row off the list, saved at once: the two
    places stay apart. There is no way back from it but editing, moving a log to another place
    ([timeline.md](timeline.md), "Editing a log").
  - **Same place** opens a dialog, "Same place?", asking "Keep which name?" with a choice for each
    place's name (or its coordinates, for an unnamed one), the earlier place chosen, as merging logs
    asks "Keep which place?" ([timeline.md](timeline.md), "Merging logs"), with Cancel and "Same
    place". Cancel, Escape and back close it with nothing changed. Confirming saves at once: every
    log at the other place moves to the place whose name was kept, which keeps its point, as moving
    a log to another place does ([timeline.md](timeline.md), "Editing a log"), and the other place
    is removed. Then each moved log, in time order, joins a log at the kept place as a visit would ("One log per
    visit"): the nearest in time on the same day, or within its gap across midnight, with nothing
    elsewhere between, neither written by hand nor with a time the user set. The user chose this, so
    it is a merge the user confirmed ([concepts.md](../concepts.md), "Invariants"): the joined log
    is as "The merged log" describes ([timeline.md](timeline.md), "Merging logs"), the earlier log
    kept with its title, the descriptions joined, the time its earliest photo's. So the café and the
    station become one log again, "10:20 – 16:57". Logs that were at the kept place before are not
    joined with each other.
  - Leaving a row alone changes nothing: the places stay apart, and the row stays. Whether a row was
    dealt with is part of the trip, so it syncs ([sync.md](sync.md), "Conflicts"): Keep apart is an
    edit of the place kept apart, as a rename is; Same place edits the logs it moves and joins,
    removes the other place, and edits the kept place when it is the one kept apart, which then no
    longer is. When one device keeps apart and another says same place, the place they disagree on
    may come back with no logs: like any place left with no logs it has no marker and is not offered
    when choosing a place for a log ([map.md](map.md), "Editing a place"), and a row whose place has
    no log with photos is not shown.
- **Places to find.** The group's heading counts its rows ("Places to find · 6"); its logs count in
  the to-do count like any other. It offers "Find points with an assistant" ([map.md](map.md),
  "Finding points with an assistant"); each row offers "Give it a place" for all its logs, and a
  log also leaves the group when it is given a place in its edit form. An import never takes
  photos from, or removes, a log with a place to find: its photos are the user's.
- A log on the list for two reasons still shows in both groups, and dealing with one leaves the
  other.

## Naming places with an assistant

"Finding points with an assistant" ([map.md](map.md)) the other way round: there the app knows a
name and asks for a point; here it knows a point and a time, and asks for a name. It shares that
sheet's steps and rules except where this says otherwise (the user's decision, December 2026).

- **The sheet** "Name places with an assistant" says that an assistant with web and map search,
  such as Claude, ChatGPT or Gemini, can suggest what each place is from where and when its photos
  were taken, and that every name it gives is checked before it is used, since an assistant can
  make up a plausible one. It lists the places, each by its coordinates and its first visit's
  date and time, and shows the full text that is copied, in a box titled "Everything that leaves
  the app", with the line: "Whoever runs the assistant you paste this into (Anthropic, OpenAI or
  Google) sees exactly this: where each place is, to about 10 metres, and when you were there.
  Nothing else from the trip: no photos, no names you wrote, not the trip's name." Unlike the list
  for finding points, this one sends coordinates, and the line says so first. It offers "Copy
  list and instructions", "I already have an answer or a file", and Close.
- **The text** is instructions and one line per row, `id | lat, lng | date time`: the id is the
  place's identifier; the coordinates are rounded to four decimal places, about 10 m, finer than
  which photo coordinates are rarely right; the date and time are the first visit's, local, as
  `2026-12-03 14:20`. No area or town is sent: the app keeps none, and finding one would send each
  place's point to the reverse-geocoding service ([map.md](map.md), "Map provider") before the
  user has chosen to share anything ([open-questions.md](../open-questions.md), "More of naming
  places with an assistant"). The instructions ask the assistant to search the web and maps for the named place at
  each point (a shop, restaurant, sight or station that would be there at that time), and to
  answer with a JSON array, one object per line: `{"id", "name", "kind", "found", "source",
  "sure"}`, with `name` the place's name, `kind` what kind of place it is in a few words, `found`
  false and `name` null when it finds nothing, `source` the page or map it came from, and `sure`
  false when it is not sure it is the right place; it is to answer "not found" rather than guess,
  and to make nothing up.
- **Copying** is as for finding points.
- **Adding the answer** is as for finding points, with "Choose a file…" for the assistant's JSON
  (`.json`); Google Takeout's saved places name points the app already has, so they are not read
  here. What was read is said: how many names were found, how many places the answer says were not
  found, and how many answers matched no place still to name. "Check N names" starts the check.
  Text with no array, or an array of nothing the app reads, says "No list of names found in this
  answer."
- **Reading an answer** is tolerant as for finding points. An answer matches a row by its id only,
  since the rows have no names. Of two answers for one row, the first counts. `found` false, or a
  name missing or empty, is not found. `sure` missing counts as sure, a missing `source` shows as
  "none given", and a missing `kind` shows nothing. The app's own list pasted back holds no names.
- **The check** goes through the names one at a time, "1 of 3". The map shows the place's point as
  the red preview pin, which does not move: the point is the user's own, from their photos. The
  sheet shows the place's coordinates and its first visit's day and time ("Day 2 · 14:20"),
  "Name:" the name the answer gives, the kind when given, "Source:" its source, and "Assistant sure"
  or "Assistant unsure". It shows no nearest-place line, since the nearest place is the place
  itself. The place's own marker stays where it is, under the preview pin. **Accept** keeps the name and **Skip** leaves the place unnamed; each
  moves on to the next.
- **Nothing is applied until the end.** After the last name the accepted ones are saved at once,
  in one write: each place takes its name as a name the user gave, as a rename does
  ([map.md](map.md), "Editing a place"): its source and point are kept, its candidates dropped, and
  it has no provider identifier. Since only unnamed places are ever named by the app, no import or
  lookup renames it later. The sheet then says how many places were named and how many
  are still to name, with Close. Not found and skipped places stay on the list, to try again.
- Closing during the check, saving, waiting, where the sheet sits on a phone and a desktop, and
  not being offered in the read-only view or the demo, are as for finding points.

## Correcting a camera's clock

A camera's clock is set by hand and is often in the wrong zone or simply wrong, unlike a phone's,
and most cameras record no coordinates. A camera an hour off puts its photos in the wrong order
among the phone's, and makes placing by neighbours pick the wrong place. The app corrects all of
one camera's photos at once, by a fixed amount, and suggests the amount from the phone's photos
(the user's decision on the prototype, December 2026).

- **Cameras.** A camera is the make and model its photos name ("Reading metadata"), so two
  cameras of one model are one camera ([open-questions.md](../open-questions.md), "Two cameras of
  one model"). Photos with no camera, and photos whose time came from the file, are never
  corrected, since their time is not the camera's clock.
- **The reference clock.** The camera with the most photos placed from their own coordinates
  with a time from the photo is the clock the others are compared to: nearly always the phone,
  which sets its own clock and records where it was, so the app calls it "the phone" in words.
  A tie goes to the name first in alphabetical order. A trip with no such photo has no
  reference clock, and nothing is suggested.
  The reference is offered no suggestion, but its clock can still be corrected from "Camera
  clocks…", and a later import can make a corrected camera the reference.
- **Which photos count.** Lining up, the counts on a row and in the dialog, and a camera's first
  photo use only its photos with a time from the photo; "Camera clocks…" counts all the photos
  naming the camera. A camera all of whose photos have a time from the file is still
  listed, but has no first photo and nothing to move. Times are compared and corrected to the minute.
- **When a clock looks wrong.** The app compares a camera's photos, at the times they show now,
  with the reference's photos placed from their own coordinates. A camera photo lines up when a
  reference photo was taken within 5 minutes of it, and, when the camera photo has coordinates
  too, within 100 m of it. The app tries shifting all of the camera's photos by every whole
  number of minutes up to 48 hours either way and finds the shift that lines up the most photos;
  when several shifts tie, and they all lie within 30 minutes of one another, it takes the one in
  the middle (the earlier of the two middle ones, for an even number). The suggested correction
  is the camera's correction (none counts as 0) plus that shift. It is suggested when all of
  these hold
  ([open-questions.md](../open-questions.md), "Telling a camera's clock is wrong"):
  - it lines up at least 3 photos, and at least a fifth of the camera's photos that have a time
    from the photo;
  - it lines up more than twice as many as the times the camera recorded do (no shift, for a
    camera never corrected);
  - it is 10 minutes or more;
  - shifts that tie with it all lie within 30 minutes of one another; otherwise the photos could
    line up in more than one way, and nothing is suggested.
- **The to-do list's "Camera clock may be wrong" group.** Its heading counts its rows, which
  are cameras ("Camera clock may be wrong · 1"). One row per camera with a suggestion
  whose clock the user has not dealt with (no correction is recorded for it), in the order of
  the cameras' first photos. A row shows the camera's name, its photos as other rows do, how
  many photos it has ("120 photos") and why in words: "Its photos sit about 1 hour before the
  phone's photos at the same places, so 12 of them are in Nara Park instead of Kasuga-taisha."
  "Before" is a camera whose clock is behind, so the correction moves its photos later; "after"
  is one ahead. Logs holding the camera's photos get no "to do" mark in the timeline for it. The
  amount is in hours and minutes ("about 1 hour 25 minutes", "about
  25 minutes"). What follows "so" says what the suggestion would change: when it moves photos to
  other places and all of them from one place to one other, "so 12 of them are in <place now>
  instead of <place then>", with "have no place" for photos that have none now ("so 12 of them
  have no place instead of Kasuga-taisha") and "instead of having no place" for photos that would
  have none ("so 12 of them are in Nara Park instead of having no place"); otherwise, when it
  moves photos, "so 12 of them are at the wrong place"; when it moves none, "so they are out of order with the phone's
  photos". A place with no name is named by its coordinates, as elsewhere. Each of the camera's
  photos counts once in the to-do count, whatever else is on the list. The row offers "Correct
  clock…", which opens the correction with the suggestion, and "Clock is right", which records a
  correction of none: the row goes and the clock counts as dealt with.
- **"Camera clocks…"** in the trip menu lists every camera that took photos in the trip, the
  reference first, then the others in the order of their first photos, each with its name and
  how many photos it took. The reference says "the clock the others are compared to"; another
  camera says "clock not corrected", "clock is right" (a correction of none), or its correction
  ("+1 h 00 min", "−0 h 30 min"); the reference shows its correction too, when it has one.
  Choosing a camera opens its correction, so a correction
  can be changed later. Photos with no camera are not listed; a trip with none of its photos
  naming a camera says "No photo in this trip says which camera took it."
- **The correction**, "Correct a camera's clock", names the camera and offers:
  - when there is a suggested correction that differs from the camera's correction by 10 minutes
    or more,
    a box saying "Phone photos taken at the same places suggest this camera is 1 h 00 min
    behind" (or "ahead"), with "Use +1 h 00 min", which sets the amount below to it;
  - the amount: "Behind" or "Ahead" (behind adds time to the photos, ahead takes it away), and
    hours and minutes, each with − and +. Minutes step by 5, from the amount shown to the next
    multiple of 5 that way, and carry into the hours. The amount is at most 48 hours either way;
    a + that would pass it is disabled, and so is a − that would go below 0 h 00 min. Behind or Ahead does not
    matter at 0. It opens at the suggestion when there is one and the
    camera has no correction yet, otherwise at the camera's correction (none for a camera never
    corrected);
  - when there is no suggestion, "Type the real time of one of its photos": the camera's first
    photo, its time as shown to the minute, and a date and a time to type, prefilled with it.
    The amount becomes the difference, in whole minutes, added to the camera's correction, read on the clock of the photo's
    zone. A time more than 48 hours from what the camera recorded says "A clock can be corrected
    by 48 hours at most" and leaves the amount as it was;
  - what the amount moves, as it changes: the camera's first photo, its day and time now and
    after ("Tue 20 Oct 09:40 → 10:40", with the day again when it changes), and, when photos would
    change place, the same words as the to-do row's after "so", as what happens: "12 photos move
    from Nara Park to Kasuga-taisha", "12 photos have no place now and move to Kasuga-taisha",
    "12 photos leave Nara Park and have no place", "12 photos change place";
  - a warning when there is a suggested correction and the amount is 10 minutes or more from it: "At
    this amount its photos still don't line up with the phone's photos at the same places.";
  - "Cancel", and "Move N photos", N being the camera's photos with a time from the photo;
    disabled while the amount is the camera's correction (none counts as 0).

  None of it is offered in the read-only view or the demo, where the list and the to-do group are
  for reading, and all of it waits while the trip has work running.
- **What a correction does.** It is saved at once, in one write. Every photo of the camera with a
  time from the photo moves by the difference between the new correction and the old; its zone
  stays. A log's time follows its earliest photo, unless the user set it
  ([timeline.md](timeline.md), "Editing a log"). Then the camera's photos without coordinates of
  their own that are placed by estimate or have no place, in logs nobody has dealt with (as
  "Later imports fill in, never undo" defines it), are placed again at their new times, as an
  import places photos it left on the to-do list: from their neighbours, or chained into rows
  with no place. A log an import made that is left with no photos is removed. Photos placed from
  their own coordinates stay in their logs, and logs the user has dealt with keep their photos,
  whose times still move. The correction is remembered for the trip, and later imports shift the
  camera's new photos by it before placing them, so they line up with those already corrected.
  Photos corrected or imported on another device take the latest correction at sync
  ([sync.md](sync.md), "Conflicts").
- **The photos' files.** A correction changes the photos' times, so their files' names and the
  reduced copies' metadata follow ([trip-format.md](../trip-format.md), "Names follow edits").
  The correction is saved first; the files are renamed and the copies rewritten after it, so a
  correction cut short leaves names the app corrects the next time it opens the trip.

## When something fails

- **A photo that cannot be read** does not stop the import. If the browser cannot open it and its
  file signature names TIFF, it is "not supported yet"; anything else, such as a damaged JPEG, or
  a HEIC that neither the browser nor the app's decoder can read, or whose decoder did not load
  (such as in a browser that cannot run it), is "could not be read", with the error a click away
  ([implementation-guidelines.md](../implementation-guidelines.md), "Errors"). Either way the
  summary names it and the rest import.
- **Saving that fails** stops the import and shows the error. Reduced copies are written before
  `trip.json`, so the trip as saved is unchanged; copies already written stay in `photos/`
  unused, and importing the same photos again reuses them, since their names come from their
  content.
- **Saving the names that fails** ("Placing photos") leaves the import as first saved, its new
  places unnamed, and the summary shows that error as a failed save, not a failed lookup.
- **The background photo reader that does not start** ([platform.md](../platform.md), "Work in
  the background") does not stop the import: the page reads the photos instead, with the same
  result, and the summary says "Couldn't start the background photo reader, so this import ran
  more slowly", with the error a click away. An import that read no files says nothing of it.

## Duplicates

Importing the same photo twice keeps one copy of it, not two. A photo is the same if its content
matches a photo already in the trip, so re-running an import after adding a few photos is safe.
Adding such a photo to a log by hand moves it there instead ([timeline.md](timeline.md), "Editing
a log"). A photo the user deleted is not in the trip any more, so importing it again adds it as a
new photo ([timeline.md](timeline.md), "Deleting logs").

## Keeping originals

Every imported photo is kept as a reduced copy sized for viewing on a screen. Whether the original
is kept as well is the user's choice, from two modes:

| Mode | What is kept | Guarantee | Space per photo, typical |
|---|---|---|---|
| **Reduced copy only** (default) | The reduced copy | None for the original; it stays wherever the user keeps it | about a tenth of the original |
| **Exact original** | The reduced copy, and the original compressed without loss | The original file can be recovered byte for byte | about four fifths of the original, on top of the copy |

- **Order of work.** Reduced copy only comes first and is the default. Exact original follows.
  A third mode that trades a small loss for much less space is deferred
  ([open-questions.md](../open-questions.md), "A smaller lossy original mode").
- **Where originals live.** In remote storage only (Drive, or a local folder the user chose), never
  in the browser's own storage, which is too small and too easily cleared. With no remote storage
  set up, the exact original mode is unavailable and the app says why.
- **Changing the mode affects new imports only.** Photos already imported keep exactly what was
  stored for them; nothing is converted, deleted or uploaded again. Each photo records which
  mode it was kept in, so a trip can hold photos kept different ways. Importing a photo again
  does not add an original to it; the duplicate rule still applies.
- **Compressed once.** An original is compressed a single time, from the file the user imported.
  It is never recompressed from an already compressed copy, since every lossy pass loses more.
- **Formats the exact mode cannot shrink.** When the original is not in a format that can be
  recompressed without loss, such as HEIC, the exact mode keeps the file unchanged.
- **The space cost is shown before it is spent.** Choosing a mode shows an estimate for the trip's
  photos against the space left in the user's storage.
- **Getting the original back.** A photo kept in the exact mode can be downloaded as the
  recovered original, in the format it was imported in.

## Platform limits

- **Android browsers never receive photo coordinates.** The operating system zeroes them for any
  app without a media-location permission that browsers cannot hold. The app detects the zeroed
  pattern and tells the user that location was stripped by the device. Capture time is
  unaffected. Details in [platform.md](../platform.md). The note has three wordings, by what the
  device lets the import know:
  - **In a browser:** "Location was removed from 2 photos by the phone. Android hides photo
    locations from browsers. Import them from a computer to keep theirs."
  - **In the Android app with access to all photos:** "Location was removed from 2 photos before
    they reached this phone." The app can read locations, so these photos lost theirs earlier,
    such as in a chat app. The to-do list says "Location removed before it reached this phone".
    The app is asked at each import, and again when the to-do list opens, so a change made in
    Android's settings applies at once.
  - **In the Android app with access refused or limited to chosen photos:** "Location was
    removed from 2 photos. Allow TravelKept to access all photos in Android settings, then
    import again."
- **Photos that passed through messaging apps or screenshots** usually have no metadata at all.
  They import as time-only logs at best.
- **Desktop import keeps everything** the photo originally had, provided the photo reached the
  desktop by a route that preserves it. The verified route is in [platform.md](../platform.md),
  "The Android photo-location limit".

## Not in scope

- Reading the device's photo library automatically. The user selects what to import.
- Editing photos beyond rotation to match their orientation metadata.
