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
are still without a place. Nothing of it is kept, so photos imported later are not placed from
it; when that import leaves photos without a place, its summary offers importing the history
again (the user's decision, December 2026).

## What the app does

- Reads only the part of the history within the trip's span, from its earliest log or photo to
  its latest, with 6 hours' margin either side, and ignores the rest. The file is read on the
  device and not kept.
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
- For photos placed this way, the history's stays also say where the user went: a stay elsewhere
  counts as going somewhere else (the user's decision, December 2026). Between two of these photos,
  a stay elsewhere ends their visit, as the gap or the step does, and keeps a visit out of a log at
  its place across it, whether that log holds photos with coordinates or photos this import just
  placed. So photos at one place before and after a stay elsewhere are two logs at that place. A
  photo or log already in the trip that vouches for another place between two of these photos
  ([photo-import.md](photo-import.md), "No coordinates") does the same, though it does not end a
  visit of photos with coordinates.
  - A stay is between two photos when it is where the user was, as placing reads it, at some
    moment strictly between their times: where stays overlap, the one that started last. So the
    gap between two visits inside a larger stay, such as a park or a mall whose point is more than
    a short walk from the shop, counts as the larger stay, and the shop visits on either side are
    two logs, though the user never left the park.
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
  summary does ([photo-import.md](photo-import.md), "Looking up names").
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
- Keeps only what it uses: the positions it gave to photos, as those photos' places. The history
  itself is not stored in the trip.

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
clock"): from their neighbours, or back to "No place". The history is not kept, so it can be
imported again (the user's decision, December 2026).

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
