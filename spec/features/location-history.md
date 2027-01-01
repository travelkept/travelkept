# Location history

Photos without coordinates are most often from a camera with no GPS, or ones a messaging app
stripped. The user's phone may still know where they were at that moment, in its location
history. Importing that history lets the app place those photos, without the app ever tracking
location itself ([principles.md](../principles.md), non-goals: automatic tracking).

## What the user does

1. On the phone, exports the location history: Google Maps Timeline's "Export Timeline data",
   which gives one JSON file. A track from a GPS logger or a sports app (GPX) works the same way.
2. In the app, opens the trip's "Import location history" and picks the file. This is its own
   entry in the trip menu, available at any time, and also offered in the summary of a photo
   import that left photos without a place, and in the to-do list's "No place" group. None of
   them is offered in the read-only view or the demo, and all wait while the trip has work
   running. The picker shows every file, since a phone's picker hides GPX files when asked for
   them by type.

History is imported after the photos it places: it places the photos already in the trip that
are still without a place. The part covering the trip's dates is then kept on this device, and
photos imported into the trip later are placed from it too ("What is kept"; the user's decision,
December 2026, replacing an earlier one that kept nothing). When an import still leaves photos
without a place, its summary offers importing the history again.

## What the app does

- Places photos from only the part of the history within the trip's span, from its earliest log
  or photo to its latest, with 6 hours' margin either side, and ignores the rest. The file is read
  on the device; only the part described in "What is kept" stays, and only on the device.
- While it reads and places, the trip shows "Reading location history…" where an import shows its
  progress, and the trip's other work waits, as for a photo import.
- First it places what the photos around them now agree on, as an import does
  ([photo-import.md](photo-import.md), "No coordinates"), since the user may have placed rows
  since. Then, for each photo still without a place, finds where the user was at its capture time:
  inside a stay at a place, that place's point (a stay's start and end count as inside it, and a
  stay wins over a recorded position at the same moment); while moving, a point between the
  recorded positions just before and after, in proportion to the time; a stay's start and end
  count as recorded positions at its point. Where stays overlap, as a visit inside a larger one
  does, the one that started last is where the user was. Between two positions either side of
  the 180th meridian, the point is on the shorter way round.
- Only photos an import may place again are placed: photos with a time from the photo, without
  coordinates of their own (absent or removed by the device), in logs on the to-do list with no
  place that nobody has dealt with ([photo-import.md](photo-import.md), "Later imports fill in,
  never undo"). A photo placed from its own coordinates, one already estimated, one whose time
  came from the file, and the photos of a log the user dealt with or of a log with a place to find
  are never moved.
- A photo with no recorded position on both sides of its time, or whose positions before and after
  are more than 2 hours apart, stays on the to-do list ([photo-import.md](photo-import.md), "After
  import").
- A photo placed this way is marked as estimated, like one placed from its neighbours, and can be
  changed. It goes to a place of the trip within a short walk of its point, as a visit does
  ([photo-import.md](photo-import.md), "Near an existing place"), otherwise to a new place, marked
  as inferred. Photos placed close together in place and time form a visit, as photos with
  coordinates do. A visit joins the log already at its place when the user went nowhere else in
  between, by the same rule as an import's visits, and never a log the user wrote; otherwise it
  starts a log of its own.
- A photo placed from a point while moving (between recorded positions, not inside a stay) keeps
  its own point: it never goes to an existing place within a short walk, so a walk shows as a line
  of points along the way instead of jumping between places (the user's decision, December 2026,
  after a walk through Jingshan park whose photos zigzagged between the places around it).
  - Such photos close together in place and time still form one visit, by the visit rules above,
    and one log, at a new place at the visit's first point, marked as inferred and named only by
    offer, as any new place is.
  - A visit is placed this way only when every one of its photos was placed from a point while
    moving; the parts of an ended visit are judged each on its own. A visit holding a photo placed
    from a stay is placed as a stay's.
  - A place made from a point while moving is never one another visit placed while moving goes
    to. A visit placed from a stay still goes to a place within a short walk, among the trip's
    places and all the ones this import made, that one included, so a stay right where a walk
    stopped shares its place rather than making a second one at the same point.
  - Stays are unchanged: photos inside one stay share its point and its log, as on an afternoon in
    Beihai park placed from one stay. Photos with their own coordinates and photos placed from
    their neighbours are unchanged too.
  - It applies to history imports from this change on, and to photo imports that place from the
    history kept for the trip ("What is kept"); photos and logs already in a trip are never moved
    by it.
- For photos placed this way, the history's stays also say where the user went: a stay elsewhere
  counts as going somewhere else (the user's decision, December 2026). Between two of these photos,
  a stay elsewhere ends their visit, as the gap or the step does, and keeps a visit out of a log at
  its place across it, whether that log holds photos with coordinates or photos this import just
  placed. So photos at one place before and after a stay elsewhere are two logs at that place. A
  photo or log already in the trip that vouches for another place between two of these photos
  ([photo-import.md](photo-import.md), "No coordinates") does the same, though it does not end a
  visit of photos with coordinates.
  - A stay is between two photos when it is where the user was, as placing reads it, at some
    moment strictly between their times: where stays overlap, the one that started last.
  - A stay that encloses both photos, lasting from at or before the earlier one's time to at or
    after the later one's, is never elsewhere between them: the user was inside it all along. So
    visits inside a larger stay, such as a park, a mall or the Forbidden City whose point is more
    than a short walk from the visits, stay one log at their place when nothing else came between
    them, and "a stay elsewhere starts a new log" still holds for real trips away (the user's
    decision, December 2026, replacing an earlier one that counted the larger stay: Android's
    Timeline export nests short visits inside a large site's visit, and the gaps between them had
    left three logs of one photo each at one place in the Forbidden City). A photo placed from a
    point while moving is never inside a stay, so no stay encloses it.
  - A stay is elsewhere when a photo at its point would go to another place or to a new one, by
    "Near an existing place" and among the places the trip has and this import made, and it is
    more than a visit's step from both photos. So a stay along a large site the photos walk
    through, or a stay that placed one of them, never ends their visit, and nothing new decides
    what is close.
  - Only stays count, never recorded positions: a GPX track, or older Takeout `locations`, has no
    stays and ends no visit. Photos the history places at another place count, as any visit does.
  - The parts of an ended visit are visits like any other: each goes to a place within a short
    walk of its photos, otherwise to a new one, and joins a log by the same rule. Where a visit
    ends is decided once, against the place the whole visit would go to; a part is not ended again
    against its own place (open-questions.md, "Close enough").
  - A stay vouches for nothing: it places no photo, ends no row of photos with no place, and is not
    shown or kept. Photos with their own coordinates, photos placed from their neighbours and logs
    already in the trip are never split or joined by it.
- New places, made from a stay or from a point while moving, are named from points of interest as
  an import names its new places ([photo-import.md](photo-import.md), "Otherwise a new place"):
  for now only with candidates to choose from, as the app names no place on its own; offline or
  when the lookup fails, the place is owed a lookup and the result says so, as an import's
  summary does ([photo-import.md](photo-import.md), "Looking up names"). While "Look up names
  automatically" is Off ([timeline.md](timeline.md), "Looking up names automatically") they are not asked about or owed a lookup, and the result says so in the
  same words as an import's summary (the user's decision, January 2027;
  [photo-import.md](photo-import.md), "Turned off by the user").
  - A place made from a point while moving was at first not looked up (the user's decision,
    December 2026): while the app named a place after one close candidate on its own, a point on a
    railway would have taken the name of whatever was beside it. Since the app only offers
    candidates and the user chooses ([photo-import.md](photo-import.md), "Placing photos"), that
    risk is gone, and such a place left without a name showed only its coordinates, on a row
    with nothing to choose from (the user's decision, December 2026, after a trip to Beijing whose
    photos in the Forbidden City were placed from points while moving and listed only as "Confirm
    39.915, 116.393"). So it is looked up like any new place. One made before this change carries
    no lookup mark and is asked about only with "Look up again"
    ([photo-import.md](photo-import.md), "Name places").
- Rows of photos with no place that the history emptied go; a row it placed only some photos of
  keeps the rest, its time following its earliest remaining photo, and they are chained again by
  the trip's gap ([photo-import.md](photo-import.md), "Photos that cannot be placed"). A photo
  placed from the history does not vouch for its place, as no estimated photo does.
- In the trip itself it keeps only what it uses: the positions it gave to photos, as those
  photos' places. The history is never written to `trip.json` ("What is kept").

## What is kept

The part of the history covering the trip's dates is kept on this device, for the trip, so that
photos imported later can be placed from it (the user's decision, December 2026).

- **Which part.** The trip's days are its first and last days as its timeline shows them, the span
  on its row of the trip list ([trips.md](trips.md), "Several trips"). The part kept runs from
  00:00 of the first day, in the zone of the trip's first log, less one day, to the end of the
  last day, in the zone of its last log, plus one day. The day either side covers a camera clock
  set to another zone, which moves a photo by up to about a day, overnight travel before the first
  photo or after the last, such as a night train, and photos imported later that make the trip a
  day longer. A trip with no logs has no days and keeps nothing.
- **When.** Each history import that reads a file keeps the file's part within those days, after
  the trip and the names of its new places are saved. Nothing new is kept when the file holds no
  position within the trip's span (when the result says "Your location history has nothing
  between …"), so the result never says that and "kept" of the same file. What was kept before
  stays as it was.
- **A later history import adds to it** rather than replacing it: the positions and stays are those
  of both, with exact repeats dropped, so importing the same file again changes nothing. A user may
  import two files that each cover part of the trip, such as the phone's Timeline and a GPX
  logger's track, or a later export for days the first missed; replacing would silently drop what
  the first covered. For a clean slate the user forgets it and imports again. The days it covers
  are kept as a list of ranges, joined where they overlap or touch, so that days never kept are
  never claimed.
- **Where.** In the app's private file storage on this device, beside the trips' folders and
  never inside one ([trip-format.md](../trip-format.md), "Where the folders live"). It is never in
  `trip.json`, never synced to Drive, never in a shared folder and never in an exported archive:
  it is where the user was, more than the trip shows, and it stays where it was imported
  ([principles.md](../principles.md), "Automatic tracking").
- **Later photo imports** place from it: after an import has placed what it can from coordinates
  and from neighbours ([photo-import.md](photo-import.md), "Placing photos"), the photos an import
  may place again that are still without a place, earlier imports' included, are placed from the
  kept part by the rules of "What the app does", with the same marks ("Marks"), places and naming
  (every new place looked up, from a stay or a point while moving, unless looking up names
  automatically is Off). Photos outside the kept days, as when
  the trip's dates have moved since, are simply not placed from it.
- **A kept part that cannot be read** is an error, never taken as nothing kept
  ([implementation-guidelines.md](../implementation-guidelines.md), "Errors"): "Couldn't read the
  location history kept on this device", with the full error a click away, wherever the kept part
  is shown or used. A history import then places from its file but leaves the kept part as it is,
  and a photo import places nothing from it; "Forget it" still removes it.
- **Shown** in the trip menu, after "Import location history…", as "Location history: 12–19 Dec…"
  ("Location history: can't be read…" when it cannot be read). It opens a dialog titled "Location
  history" saying "Location history kept on this device for 12–19 Dec. Photos you import into
  this trip later are placed from it. It stays on this device: it is not in the trip's file, not
  synced to Drive and not shared.", with "Forget it" and "Keep it". The days read "12–19 Dec",
  "28 Nov – 3 Dec", "28 Dec 2026 – 2 Jan 2027" across years, "12 Dec" for one day, and several
  ranges are listed "1–3 Dec, 9–12 Dec". Neither the item nor the result's line is offered in the
  read-only view or the demo, where nothing is kept.
- **Forget it** removes the kept part from this device at once; the trip is unchanged, and photos
  already placed from it stay where they are. It waits while the trip has work running. A forget
  that fails says so, with the full error a click away, and the part stays kept.
- **Deleting the trip** removes its kept part first, then the trip ([trips.md](trips.md),
  "Deleting a trip"). With Recently deleted, the kept part goes when the trip is removed for good,
  by "Delete now" or after 30 days, so a restored trip still has it
  ([trip-format.md](../trip-format.md), "Deleting"). Replacing a trip from an archive keeps the device's kept part, as it is the
  same trip; "Keep both" gives the copy none.

## The result

When the import ends, a sheet like a photo import's summary opens:

- titled "Location history", with "N placed from location history" ("Placed where your history
  says you were"), "N estimated" ("Placed where the adjacent photos were", as in an import's
  summary) when the first step placed any, and "N still without a place" ("Please check the to-do
  list for more details"), each shown only when not zero, and the naming of new places in the same
  words as an import's summary, counting every new place it made, from a stay or a point while
  moving;
- "No photo in this trip is waiting for a place." when there was nothing to place, whatever the
  file holds;
- "Your location history has nothing between 20 Oct and 24 Oct." when the file holds no position
  within the trip's span (the span's dates without the margin; "on 1 Oct" for a span of one day);
- "Location history kept on this device for 12–19 Dec" with "Forget it", when a part is kept for
  the trip, by this import or an earlier one, whatever else the sheet says; after "Forget it",
  "Location history forgotten."; when the kept part cannot be read, its error with "Forget it";
  when keeping failed, "Couldn't keep the location history on this device" with the full error a
  click away, beside the line of what was kept before, if anything, which stays as it was ("What
  is kept");
- "Open to-do list (N)" when the to-do list has anything on it, and "Close".

A file that cannot be read, or that is not a location history in a shape the app reads, shows its
error, with the full error a click away ([implementation-guidelines.md](../implementation-guidelines.md),
"Errors"); the trip is unchanged. As after a photo import, the map frames the places this import
placed photos at, from the history or from their neighbours, and one that placed nothing leaves
the map as it was ([photo-import.md](photo-import.md), "The map shows the import").

## Marks

A photo placed from the history is estimated, as one placed from its neighbours (the user's
decision, December 2026):

- its log's card counts it in "1 of 4 estimated";
- the "Estimated" tag on it explains: "This photo had no location. It was placed from your
  location history, which says you were here when it was taken.";
- it is on the to-do list's "Estimated place" group until the user confirms or changes the place;
  the row says "2 of 4 photos placed at <place> from your location history.", one line per way a
  log's photos were estimated when they were estimated more than one way;
- the map pin carries no mark, as for any estimate.

A camera clock correction places such photos again like any estimated photo of that camera, since
their position was for the old time ([photo-import.md](photo-import.md), "Correcting a camera's
clock"): from their neighbours, or back to "No place". Importing the history again places them
from it at their corrected time, and so does the next photo import while a part is kept ("What is
kept"), which is where they belong, since the history's times are instants. The correction itself
placing them from the kept part is for later ([open-questions.md](../open-questions.md), "A clock
correction from location history").

## Times

The history's times are exact instants. A camera's clock is set by hand and may be in the wrong
zone or simply wrong, which is the most common reason this kind of matching fails in other tools.
The app compares capture times as instants, using each photo's zone, and with each camera's clock
correction applied ([photo-import.md](photo-import.md), "Correcting a camera's clock"). A GPX time
written without a zone is read as UTC, as the GPX format defines it. Suggesting a correction from
the history, when a camera's photos do not line up with it, is for later
([open-questions.md](../open-questions.md), "A clock correction from location history").

## Files read

What each kind of file gives; anything else in the file is ignored, and so is an entry whose time
or position cannot be read. A file that is none of these is refused.

- **GPX** (1.0 and 1.1): every track point, route point and waypoint with a time, as a recorded
  position.
- **Google Maps Timeline's on-device export** (Android, "Export Timeline data"): an object holding
  `semanticSegments`, each with `startTime` and `endTime`. A segment's `visit` is a stay at
  `topCandidate.placeLocation.latLng` ("35.0116°, 135.7681°") for the segment's time; its
  `timelinePath` points (`point`, `time`) are recorded positions; its `activity` gives positions
  at `start.latLng` at the start time and `end.latLng` at the end time. `rawSignals` entries with
  a `position` (`LatLng`, `timestamp`) are recorded positions.
- **The same export from an iPhone**: a list of segments with `startTime` and `endTime`, positions
  written "geo:35.0116,135.7681": `visit.topCandidate.placeLocation` is a stay, `activity.start`
  and `activity.end` are positions at the segment's start and end, and `timelinePath` points are
  positions at `durationMinutesOffsetFromStartTime` minutes after its start.
- **Google Takeout's older Location History**: `locations` (`latitudeE7`, `longitudeE7`, and
  `timestamp` or `timestampMs`) as recorded positions, and `timelineObjects`, where a
  `placeVisit`'s `location` and `duration` are a stay and an `activitySegment`'s start and end
  locations are positions at its start and end.

## To verify

- What Google Maps Timeline's on-device export holds today, and whether it covers the whole
  history. The shapes above follow its public descriptions; a real export may differ, and the
  reader is kept on its own so a real file can correct it. The hand checklist has the steps.
- That a phone's file picker shows GPX files.
