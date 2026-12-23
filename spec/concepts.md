# Concepts

The domain model: the four things the app is about and how they relate. This doc defines meaning
and invariants, not storage format.

## Overview

```
Trip
 ├── Place *        a named point on the map
 └── Log *          a moment in time, in order
      ├── place?    where it happened (optional), or a place to find
      └── Photo *   what it looked like
```

A **Trip** is a workspace. It contains **Places** (where) and **Logs** (when). A Log may point at a
Place. A **Photo** belongs to a Log. The **timeline** is the Trip's Logs sorted by time; the
**map** is the Trip's Places, with lines through them in Log order.

## Trip

A trip is one journey and the workspace that holds it.

- Has a name, an optional date range, and a home time zone.
- Owns its places, logs and photos. Nothing is shared between trips.
- Is the unit of sync: each trip travels between devices as a whole
  ([sync.md](features/sync.md)). The location history kept for a trip is the one exception: it
  stays on the device it was imported on and never travels
  ([location-history.md](features/location-history.md), "What is kept").
- Deleting a trip deletes everything in it, and the location history kept for it.

The time zone is the default for interpreting times that carry none (see "Time" below).

## Place

A place is a point on the map with a name.

- Has coordinates and a display name.
- Comes from a name search ([map.md](features/map.md)), a map link or coordinates pasted or a
  point picked on the map or a found point the user accepted (all hand-placed), or a photo's coordinates ([photo-import.md](features/photo-import.md)), or a position in
  location history the user imported ([location-history.md](features/location-history.md)). The source is remembered so
  the user can tell a confirmed place from a guessed one.
- Has no time of its own. A place is "where", not "when".
- May be referenced by many logs (a hotel visited every evening) or by none (a landmark pinned but
  never written about).
- Editing a place's coordinates or name updates every log that points at it.

## Log

A log is one moment of the trip: what happened, when, and optionally where. A visit to a place,
with all the photos taken there, is one log, and so are several visits to one place on one day
with nothing elsewhere in between ([photo-import.md](features/photo-import.md), "One log per
visit").

- Always has a time. This is the invariant the timeline depends on.
- Optionally points at one place. A log without a place still appears in the timeline; it just
  does not appear on the map. A log without a place may instead have a place to find: a name, and
  an area, of a place whose point is not known yet ([map.md](features/map.md), "Places without a
  point").
- Has an optional title of its own, shown instead of its place's name
  ([timeline.md](features/timeline.md), "Logs in the timeline"), an optional description, and
  zero or more photos.
- Its day in the timeline is derived from its time read in its own zone, never stored
  separately. The trip's home zone only fills in a zone the log's time does not carry (see
  "Time").

Logs are the thing the user writes and reads. Everything else supports them.

## Photo

A photo is an image attached to a log.

- Belongs to exactly one log.
- Has a capture time and optional coordinates, both read from metadata at import and both
  editable afterwards ([principles.md](principles.md), "Never trust metadata").
- Records the camera that took it, when its metadata names one. A camera's clock can be corrected
  for all its photos at once ([photo-import.md](features/photo-import.md), "Correcting a camera's
  clock").
- Imported photos join the log of the visit they belong to; the log's time is its earliest
  photo's (a time the user set is kept instead, [timeline.md](features/timeline.md), "Editing a log"), and its place comes from its photos' coordinates ([photo-import.md](features/photo-import.md),
  "Placing photos"), or from location history the user imported
  ([location-history.md](features/location-history.md)).
- Always stored as a reduced-size copy suitable for the timeline. The original is kept too only
  if the user chooses to ([photo-import.md](features/photo-import.md), "Keeping originals");
  by default it stays wherever the user keeps it, since the app is a log first.

## Time

Times are the backbone of the timeline, and the messiest input the app receives.

- A log's time is an instant plus the zone it was experienced in, so "9 am in Tokyo" stays 9 am
  when viewed from home.
- Photo metadata usually carries local wall-clock time without a zone. When the zone is missing,
  the app uses, in order: a zone offset in the metadata, the zone implied by the photo's
  coordinates, the trip's home zone. The user can override the result.
- Two logs at the same instant are ordered by creation, so the timeline is stable.
- A wall-clock time the clock showed twice, as clocks go back, is the earlier of the two; one it
  skipped, as clocks go forward, is read as the same time an hour later in practice (within the
  hour the clock jumped).

## Invariants

- Every log has a time. Every place has coordinates.
- A log points at zero or one place; a photo belongs to exactly one log. A log has a place or a
  place to find, never both: giving it a place drops its place to find.
- A place or log belongs to exactly one trip.
- Any value the app inferred (place from coordinates, time zone, day) can be changed by the user
  and, once changed, is never re-inferred. A log records that the user set its time, set or
  confirmed its place, or moved its photos, so no later import or regrouping undoes it; a log the
  user gave a description or a title is theirs too, and no import takes its photos.
- Logs already in a trip are never merged on their own; the user merges logs one after another
  by hand, choosing which place the merged log keeps when they were at more than one, and the merged log counts as one whose photos the user moved
  ([timeline.md](features/timeline.md), "Merging logs").
- Logs and photos leave a trip only when the user merges or deletes logs, after a confirmation, or
  removes photos in a log's edit form and saves ([timeline.md](features/timeline.md), "Deleting
  logs", "Editing a log"), or when an import or a clock correction leaves a log an import made
  with no photos ([photo-import.md](features/photo-import.md), "Later imports fill in, never undo").
  A deleted photo is not remembered by imports: importing it again adds it as new. Deletion
  records for sync are open ([open-questions.md](open-questions.md), "More of merging logs").
