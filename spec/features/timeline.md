# Timeline

The timeline is the trip as a story: every log, in order, grouped by day, with its photos and its
place. It is the primary view of a trip and the reason the other features exist
([principles.md](../principles.md), "The timeline is the product").

## Overview

- A vertical, scrollable list of the trip's logs sorted by time, oldest first.
- Logs are grouped under day headings. The day comes from the log's time and zone
  ([concepts.md](../concepts.md), "Time").
- Each log shows its time, its place name if any, its description, and its photos.
- The map follows the timeline, and the timeline follows the map ([map.md](map.md)).

## Days

- A day heading shows the day number, the date and, when the trip has places, the day's first
  place or a summary of its places.
- Logs always stay in time order. A new day starts when the local date moves forward, that is
  after a local midnight. Each log's date is read in its own zone.
- Days are numbered from Day 1, the date of the trip's first log, and the number counts calendar
  days lived since: Day 4 is the trip's fourth day. Numbers only move forward and never repeat.
- Days with no logs are not shown, but they are counted, so a gap is visible from the numbers.
- Crossing the date line eastward moves the local date back without passing midnight. The log
  stays in the current day and shows its own date marked "-1", as flight itineraries mark an
  arrival the day before departure. Crossing westward skips a date, so the day number jumps by
  two when the skipped date is where the next day would have started.
- The trip's date range, if set, is only a default for the trip's overall view. Logs outside it
  are still shown; the range is informational, not a filter.

## Logs in the timeline

- A log without a place appears in order like any other, with no place name. It is a note, not an
  error.
- A log without a description shows its photos alone.
- Consecutive logs at the same place are shown as separate logs, not merged. The user may delete
  or edit them.
- Tapping a log opens it for editing: time, place, description, photos.

## Following the map

Scrolling the timeline makes the map show where the current log happened:

- The current log is the one nearest the top of the viewport.
- When the current log has a place, the map pans to it and highlights its marker and the line
  segment leading to it. Other markers dim.
- When the current log has no place, the map keeps its previous position. The user is never left
  looking at nothing.
- Selecting a marker on the map scrolls the timeline to the first log at that place.

The two views should feel like one. Scrolling the story moves the pin; tapping the pin jumps to
that part of the story.

## Reviewing imported logs

Logs created by photo import ([photo-import.md](photo-import.md)) arrive in the timeline in time
order like any other. Logs whose place was inferred, or that have no place, are marked until the
user confirms or edits them, so a freshly imported trip can be reviewed by scrolling it once.

## Read-only view

A shared trip ([sync.md](sync.md), "Read-only sharing") opens in the same timeline and map, with
editing removed: no tapping a log to edit, no adding places, no import. Everything else, including
the map following the scroll, behaves the same.

## Not in scope

- Filtering or searching logs. Scroll, or use the map.
- Alternative groupings (by place, by category). Days only.
- Statistics (distance, countries, counts).
