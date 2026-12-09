# Map

The map shows a trip's places and the order they were visited in. It is where the user pins new
places and the spatial half of the timeline ([timeline.md](timeline.md)).

## Overview

- One map per trip, showing that trip's places as markers.
- A marker is a round pin showing the cover photo of the first log at that place, so the map reads as the trip's
  pictures laid out where they were taken. A place whose logs have no photos gets the same round
  pin, blank inside, so every place reads as the same kind of marker and can still be selected.
- Every marker is ringed in the color of its first log's day, so the days of a trip can be told
  apart on the map at a glance.
- A place visited more than once (more than one log at it) shows on its marker how many visits
  it has, so a restaurant visited on the first and the last day reads as one place with two
  visits. The count is part of the marker's name for a screen reader.
- Lines connect places in the order of the logs that reference them, drawn dotted.
- The marker of the current log gets a halo outside its ring ([timeline.md](timeline.md),
  "Following the map").
- The user adds a place by searching for a name or by tapping the map.
- Selecting a marker shows the place and the logs at it; the timeline scrolls to match.

## Adding a place by name

The user pastes or types a name, as they would copy it from Google Maps, and picks from the
suggestions. The chosen result becomes a place with its coordinates and display name.

- Suggestions come from the place search service ("Map provider"). Results should match what the same
  text finds on Google Maps itself, since that is where the user copied it from.
- Searching is biased toward the trip's area (the bounds of its existing places, or the map's
  current view) so a common name resolves to the right branch.
- The place is created only when the user confirms a suggestion. A search with no result creates
  nothing.
- The app keeps only what it needs to show the place: coordinates, name and the provider's
  identifier for it. What the provider's terms allow to be kept is in "Map provider".

## Adding a place by tapping

A long press (phone) or click (desktop) on an empty spot creates a place at that point.

- The app offers a name from reverse geocoding when available. The user may accept, edit, or leave
  it unnamed; an unnamed place shows its coordinates.
- A place created this way is marked as hand-placed, distinct from a searched one, so a later look
  can tell which were exact.

## Editing a place

- Name and coordinates are editable. Dragging a marker moves the place.
- Moving or renaming a place affects every log that references it ([concepts.md](../concepts.md)).
- Deleting a place does not delete its logs. They become logs without a place and stay in the
  timeline.

## Lines between places

Places are joined by straight lines in log order: for each consecutive pair of logs that have
places, a line from the first place to the second.

- Straight lines, not routed paths. The line says "then we went here", not "we drove this way"
  ([principles.md](../principles.md), non-goals: navigation). Routed paths are an optional later
  addition, off by default.
- Each day's lines share a color so a multi-day trip reads as segments.
- A log without a place does not break the line; the line skips to the next log that has one.
- Direction is shown along the line so the order is readable without the timeline.

## Map and timeline together

The map and the timeline are two views of the same ordered logs:

- Selecting a marker highlights that place, scrolls the timeline to the first log at it (or to
  the current log, when that is one of its visits), and shows a small card above the marker:
  the day and date of that log and the place's name. The
  card closes when the marker is selected again, another is selected, or the map is tapped. The
  map itself stays where it is: the marker was already in view where the user tapped it.
- For a place visited more than once, the card shows the place's name and, in place of one
  day and date, lists every visit in time order: its day, its date (shifted and marked as the
  timeline shows it) and its time as its timeline card shows it, the current one marked.
  Choosing a visit makes that log current and scrolls the timeline to it, as selecting the
  marker does, also when a log is open in the phone's sheet; the card stays open so the user
  can move between visits. A long list scrolls inside the card. Selecting the marker while one
  of its visits is already current keeps that visit current rather than going back to the first.
  The count and the list are not statistics ([timeline.md](timeline.md), "Not in scope"): they
  help find a visit.
- The current log, when the user makes it current from the timeline (scrolled to on a phone,
  clicked on a desktop), pans the map to its place at the zoom the map already has, as a travel
  app's map does: the trip stays in view around it and nothing zooms in by itself. A place far
  off screen is reached with a flight that eases out and back in to the same zoom. A place
  already well in view is left where it is.
- The move is an animation the eye can follow, longer for a longer way, up to a couple of
  seconds, and it stays even when the device asks to reduce motion, since it only pans. On
  arriving, the place's marker pulses once, except when the device asks to reduce motion.
- The current log's marker stands out: a thicker ring and a stronger halo in its day's color.
  Other markers stay as they are. The segment leading to the current log is highlighted (for a
  place visited twice, the segment to this visit). A log without a place leaves the map where it
  is.
- Panning or zooming by hand is kept until the current log changes.
- Opening a trip fits every place in view, clear of what overlaps the map. When the map's space
  changes (the window is resized, the phone sheet opens), the current log's place stays in
  view. While the map still shows every place (nothing flown to, nothing moved by hand), it
  refits every place; otherwise it stays where it is.
- A trip that crosses the date line, or the 0° meridian, fits as one piece and its lines take the
  short way round.
- Neither view ever shows a place or log the other cannot.

## Map provider

Four roles, each behind a small interface of its own and replaceable on its own
([implementation-guidelines.md](../implementation-guidelines.md), "Structure"): the **base map**
(the streets and labels under the markers), **place search**, **points of interest near a
point** ([photo-import.md](photo-import.md), "Placing photos") and **reverse geocoding**. A trip
never depends on which service drew it.

- **The base map needs no key.** By default it is OpenFreeMap's map, drawn in the browser with
  MapLibre GL JS. OpenFreeMap's public service has no usage limits, needs no registration, keys
  or cookies, and promises nothing about staying (checked December 2026). The attribution it
  asks for is shown on the map at every size; on a narrow map it folds behind the map's
  attribution button, as MapLibre does, one tap away.
- **Labels in the device's language.** Place names show in the device's language where the map
  has a name in it, otherwise in the place's own name.
- **Markers and lines never need the network.** They come from the trip. When the base map
  cannot load (offline with nothing kept, or the service failing), the map shows a plain
  background with every marker and line. A failure while online, of the style or of the map's
  data, is an error, shown as one. A browser that cannot draw the map at all (no WebGL) shows the
  plain drawing and says so; that drawing marks every place and joins them in log order with one
  line, without day colors, direction, the highlighted segment or a marker's card.
- **Kept for offline.** The base map already seen is kept up to a bounded amount, which
  OpenFreeMap's terms allow (checked December 2026) ([platform.md](../platform.md), "Working
  offline"). A service with a stricter policy is not cached this way.
- **What is sent.** Drawing the map asks the base-map service for the area in view: opening a
  trip shows its region, so the service learns that region, the device's IP address and the
  app's address. Nothing else about the trip is sent. Search and points of interest, when built,
  send the text searched or the point asked about, and say so here.
- **Search and points of interest** are not settled ([open-questions.md](../open-questions.md),
  "Default place search and points of interest"). Google's, with the user's own key, is an option
  once its terms are read ([open-questions.md](../open-questions.md), "Google Maps terms of
  use").

What a place keeps from a provider is limited by the provider's terms. Google's Places policies
(checked November 2026) allow its place identifiers to be kept indefinitely, allow its
coordinates to be cached for 30 days only, and forbid saving business names and addresses. So:

- A place's coordinates are always the user's own: from their photos, their tap, or the point
  they confirmed. Coordinates read from a search result are kept only as the place's position
  the user chose, which is still to be verified ([open-questions.md](../open-questions.md),
  "Google Maps terms of use").
- A place may keep the provider's identifier, to look its details up again when online.
- Whether a name taken from a provider's result may be kept once the user confirms it is not
  settled ([open-questions.md](../open-questions.md), "Google Maps terms of use"). A name the
  user typed is theirs.

## Not in scope

- Routing, directions, travel time.
- Custom map styles or overlays beyond markers and lines.
- Places shared across trips. Pin it again.
