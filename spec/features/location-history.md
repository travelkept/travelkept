# Location history

Not built yet. The export format must be checked against a real file first (see "To verify").

Photos without coordinates are most often from a camera with no GPS, or ones a messaging app
stripped. The user's phone may still know where they were at that moment, in its location
history. Importing that history lets the app place those photos, without the app ever tracking
location itself ([principles.md](../principles.md), non-goals: automatic tracking).

## What the user does

1. On the phone, exports the location history: Google Maps Timeline's "Export Timeline data",
   which gives one JSON file. A track from a GPS logger or a sports app (GPX) works the same way.
2. In the app, opens the trip's "Import location history" and picks the file. This is its own
   entry on the trip page, available at any time, and also offered after a photo import that
   left photos without a place, and in the to-do list's "no place" group.

Either order works: history imported after photos places the photos still without one; photos
imported after the history are placed from it as they arrive.

## What the app does

- Reads only the part of the history within the trip's span, with a few hours' margin, and
  ignores the rest. The file is read on the device and not kept.
- For each photo without coordinates, finds where the user was at its capture time: inside a
  stay at a place, that place; while moving, a point between the recorded positions just before
  and after, in proportion to the time.
- A photo with no recorded position near its time stays on the to-do list
  ([photo-import.md](photo-import.md), "After import").
- A photo placed this way is marked as estimated, like one placed from its neighbours, joins the
  visit it falls in or starts a log of its own, and can be
  changed.
- Keeps only what it uses: the positions it gave to photos, as those photos' places. The history
  itself is not stored in the trip.

## Times

The history's times are exact instants. A camera's clock is set by hand and may be in the wrong
zone or simply wrong, which is the most common reason this kind of matching fails in other tools.
The app compares capture times as instants, using each photo's zone, and with each camera's clock
correction applied ([photo-import.md](photo-import.md), "Correcting a camera's clock"). Suggesting
a correction from the history, when a camera's photos do not line up with it, comes with the
history.

## To verify

- What Google Maps Timeline's on-device export holds today, and whether it covers the whole
  history. Export one on a real phone before building this.
