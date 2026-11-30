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
- Lines connect places in the order of the logs that reference them, drawn dotted.
- The marker of the current log gets a halo outside its ring ([timeline.md](timeline.md),
  "Following the map").
- The user adds a place by searching for a name or by tapping the map.
- Selecting a marker shows the place and the logs at it; the timeline scrolls to match.

## Adding a place by name

The user pastes or types a name, as they would copy it from Google Maps, and picks from the
suggestions. The chosen result becomes a place with its coordinates and display name.

- Suggestions come from the map provider's place search. Results should match what the same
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

- Selecting a marker highlights that place, dims the rest, and scrolls the timeline to the first
  log at it.
- The current log (scrolled to on a phone, opened on a desktop) pans the map to its place and
  highlights the segment of line leading to it.
- Neither view ever shows a place or log the other cannot.

## Map provider

The map, place search, nearby points of interest ([photo-import.md](photo-import.md), "Placing
photos") and reverse geocoding come from a provider behind one small interface. The
default is Google Maps, because that is where users copy place names from. The interface exists so
a key-free provider can be offered without touching the rest of the app
([platform.md](../platform.md), "Keys and hosting"). A trip never depends on which provider drew it.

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
