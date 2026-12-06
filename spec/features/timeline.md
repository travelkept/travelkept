# Timeline

The timeline is the trip as a story: every log, in order, grouped by day, with its photos and its
place. It is the primary view of a trip and the reason the other features exist
([principles.md](../principles.md), "The timeline is the product").

## Overview

- The trip's logs sorted by time, oldest first, arranged for the screen it is on (see "Layout").
- Logs are grouped by day. The day comes from the log's time and zone
  ([concepts.md](../concepts.md), "Time").
- Each log shows its time, its place name if any, its description, and its photos.
- The map follows the timeline, and the timeline follows the map ([map.md](map.md)).

## Layout

The same timeline is arranged for the screen it is on. In both arrangements the map and the
timeline are on screen together, including while a log is open.

On a phone:

- The map fills the upper part of the screen. The timeline is a row of cards along the bottom,
  scrolled sideways, oldest on the left.
- Each log is a card: its cover photo fills the card, with the title, time (from the first photo to
  the last when a log has several; an end on the next date is marked "+1", and the log stays in
  its first photo's day), date shift and photo count over it. A log without photos is a plain card with the same text.
- Each day starts with a divider in the row: a thin line and a heading with the day number, date
  and place. The divider does the job a day heading does in a list.
- Opening a log raises a sheet from the bottom. A strip of map stays above it, showing the log's
  place. The sheet holds the cover photo large, every photo of the log (the one shown large has its
  own time beside its position, "12:15 · 2 / 4"), the time with its date
  shift, the place, the description, and the control to edit. Dragging the sheet up gives more
  room to read; dragging it down returns to the cards.

On a desktop:

- The timeline is a list on the left, scrolled up and down, under day headings that stay in view
  while their day is scrolled. The map fills the rest of the window.
- Opening a log narrows the list and shows the log right beside it, still on the left, so the eye
  does not jump across the screen. The map moves over and keeps the log's place in view. Closing
  the log restores the list to its full width.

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
- Tapping a log opens it (see "Layout"), and from there the user can edit its time, place,
  description and photos.

## Following the map

The map shows where the current log happened:

- On a phone the timeline is a row under the map with one card in full view, so scrolling
  chooses: the current log is the card nearest the middle of the row.
- On a desktop the list sits beside the map with many entries in view, so scrolling the list does
  not change the current log. Opening an entry makes it current. The first log is current when
  the trip opens.
- When the current log has a place, the map moves to it and highlights its marker and the line
  segment leading to it, as [map.md](map.md), "Map and timeline together", says. Other markers stay as
  they are.
- When the current log has no place, the map keeps its previous position. The user is never left
  looking at nothing.
- Selecting a marker on the map scrolls the first log at that place to the middle of the timeline,
  as far as the timeline can scroll, and makes it current. It stays current while the timeline
  scrolls there, even when it cannot reach the middle. The map does not move or zoom for it
  ([map.md](map.md), "Map and timeline together").
- The timeline has no separate control for jumping across a long trip; the open question is in
  [open-questions.md](../open-questions.md), "Jumping through a long trip".

The two views should feel like one. On a phone, scrolling the story moves the pin. At any size,
tapping the pin jumps to that part of the story.

## Reviewing imported logs

Logs created by photo import ([photo-import.md](photo-import.md)) arrive in the timeline in time
order like any other. A log holding photos whose place was estimated says how many ("1 of 4
estimated"), and one on the import's to-do list (no place, or a time from the file) carries a
"to do" mark, until the user confirms or
edits it, so a freshly imported trip can be reviewed by scrolling it once. Marks come from the
import; a log written by hand without a place is a note and is never marked.

## Read-only view

A shared trip ([sync.md](sync.md), "Read-only sharing") opens in the same timeline and map, with
editing removed: no editing a log, no adding places, no import. A log still opens to be read.
Everything else, including the map following the current log, behaves the same.

## Not in scope

- Filtering or searching logs. Scroll, or use the map.
- Alternative groupings (by place, by category). Days only.
- Statistics (distance, countries, counts).
