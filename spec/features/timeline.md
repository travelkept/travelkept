# Timeline

The timeline is the trip as a story: every log, in order, grouped by day, with its photos and its
place. It is the primary view of a trip and the reason the other features exist
([principles.md](../principles.md), "The timeline is the product").

## Overview

- The trip's logs sorted by time, oldest first, arranged for the screen it is on (see "Layout").
- Logs are grouped by day. The day comes from the log's time and zone
  ([concepts.md](../concepts.md), "Time").
- Each log shows its time, its title, its description, and its photos.
- The map follows the timeline, and the timeline follows the map ([map.md](map.md)).

## Layout

The same timeline is arranged for the screen it is on. In both arrangements the map and the
timeline are on screen together, including while a log is open on a phone. The one exception is
the photo viewer, which covers both while it is open. While photos import, the import's
progress takes the timeline's place, as the to-do list does ("Adding to a trip"). Which arrangement is shown is
decided by the window's width, in one place; when the width crosses it, an open phone sheet
closes and its log stays current, and the photo viewer stays open. An open edit form is the
exception: it moves with its log, into the desktop's card or into a phone sheet opened on that log
("Editing a log").

On a phone:

- The map fills the upper part of the screen. The timeline is a row of cards along the bottom,
  scrolled sideways, oldest on the left.
- Over the top of the map, the trip's name floats between a round back button on the left and a
  round trip menu button on the right, with a round Share button beside it
  ([sharing.md](sharing.md)), with no bar behind it; the to-do count sits under the menu
  button, except while photos import ("Adding to a trip"). The name and its dates sit on a light
  frosted backing the size of the text, as does each day's heading in the row of cards, so they
  stay readable over the map's own labels while the map still fills the screen. On a phone the
  dates are given without weekdays ("22 – 23 Oct · 6 logs"); the name, and then the line under it,
  end in "…" where they do not fit, so both stay inside the backing and clear of the buttons.
  The map's attribution, folded to a faint button from the start, sits at the map's bottom left,
  just above the cards ([map.md](map.md), "Map provider").
- Each log is a card: its cover photo fills the card, with the title, time (from the log's time to
  its last photo, or a time the user set alone, as "Logs in the timeline" says; an end on a later date is marked
  "+1", "+2", and the log stays in the day of its own time), date shift and photo count over it. A log without photos is a plain card with the same text.
- **Card size** (the user's decision, December 2026: the cards covered too much of the map). It is
  chosen in Settings ([trips.md](trips.md), "Several trips", "Settings"; the user's decision,
  January 2027), in the row "Card size  S · M · L": a segmented control of three buttons, named
  Small, Medium and Large for assistive technology, the size in use shown selected and told as
  pressed. A tap changes the cards at once; the sheet stays open, so another size can be tried.
  Large is the size cards had before, 220 × 210 px; Medium, the default, is a third smaller, about
  147 × 140 px; Small is half, about 110 × 105 px. The size applies at once to every card in the
  row: a log's card, a group's card and an expanded group's stops. A card keeps all it shows at
  every size: its title (on one line at Small, up to two at Medium), time, date shift, photo count,
  marks and, while logs are chosen, its checkbox; a group's card keeps its chevron and its "⋯", each
  with a 44 px touch target, its name on its own line above them at Small. The row becomes lower and
  the map gets the space the cards give up: what floats just above the cards (the "+", the map's
  attribution, the bar while choosing, notes) follows them, and the map's space changes as when the
  window is resized ([map.md](map.md), "Map and timeline together"). The current log stays current
  and its card stays in the middle of the row; at Small and Medium the row leaves blank space before
  its first card and after its last, so either end card can reach the middle and become current by
  scrolling. The choice is kept on this device, for every trip, and is never synced or exported
  ([sync.md](sync.md), "What is stored in Drive": settings are per device); where the device keeps
  nothing it is Medium each time the app opens, and a choice that could not be kept still applies
  until the app is closed (the user's decision, January 2027), with the error "Couldn't keep the
  card size on this device" and its details. It changes nothing in the trip, so it never waits: not
  while logs are chosen, a form is open or work runs. It is offered only at phone size, where the
  timeline is a row, from a trip, the list or the new-trip form (the user's decision, January 2027),
  in the demo and the read-only view too; a desktop's list of cards has no size to choose. The row
  comes and goes as the window crosses widths with the sheet open, and a size chosen from the list
  is the one the next trip opened has.
- **Looking up names automatically** (the user's decision, January 2027). It is chosen in Settings
  ([trips.md](trips.md), "Several trips", "Settings"), in the row "Look up names automatically  On ·
  Off", a segmented control like "Card size", with one line that also describes it to assistive
  technology: "When off, the app doesn't look up place names by itself, but it still does when you
  ask." ("關閉後，應用程式不再自行查詢地名，但你要求查詢時仍會查。"). In Chinese its buttons show 開啟 and 關閉 and are named 開啟自動查詢
  and 關閉自動查詢 for assistive technology, so that Off is not heard like the sheet's Close (關閉). It is
  On until the user turns it Off. Off stops every lookup of place names the app makes on its own,
  after an import and for the to-do list; what the user asks for still looks up
  ([photo-import.md](photo-import.md), "Name places", "When it looks"). It takes effect at once,
  before the next ask. It is kept on this device, for every trip, and never synced or exported;
  where the device cannot be read it is On. A choice that could not be kept still holds until the
  app is closed, on purpose, so that nothing the user turned off is sent meanwhile, with the error
  "Couldn't keep this setting on this device: names will be looked up automatically again next time
  the app opens." and its details ("Couldn't keep this setting on this device" when it was On that
  could not be kept). It changes nothing in the trip, so it never waits. It is offered from a trip,
  the list or the new-trip form (the user's decision, January 2027), not in the demo or the
  read-only view, which look nothing up.
- **The current card is lifted** (the user's decision, December 2026, from a prototype: while
  swiping, which card the map would show was not clear). In the row, the current log's card (its
  group's card while the group is collapsed; an expanded group's card stays marked current, as
  "Groups" says, but only its current stop is lifted) is lifted: about 2.5% larger than the others, with a
  soft shadow under it and a thin ring in its day's color. The other cards are unchanged: not
  dimmed, not resized, and marked by no arrow, dot or bar. The lift follows the current log, so
  while the row is swiped it moves from card to card as they pass the middle, always on the
  card the map would show if the row stopped there; where the current log is not the card at the
  middle (a marker's log that cannot reach it, a to-do row's log, the first log a drawn loop ticks), the lift stays on the current
  log's card ("Following the map"). It reads at every card
  size, and the row leaves room above and below the cards so that neither the lifted card, its
  ring nor its shadow is cut off. Where the device reduces motion the card is neither enlarged
  nor shadowed: the ring alone marks it. While a group's "⋯" menu is open over the row (at Small
  and Medium, where it floats just above the cards), its card is not lifted, so the menu is not cut
  off; it is lifted again once the menu closes. A desktop's list has no lift: its current card is
  outlined ("On a desktop").
- Each day starts with a divider in the row: a thin line and a heading with the day number and
  date ("Days"). The divider does the job a day heading does in a list. The heading stays at the
  row's left edge while its day's cards scroll by, and the next day's heading takes its place when
  that day starts, as a desktop's headings stay in view (the user's decision, December 2026: the
  day in view is always shown, and the heading does not jump when a group is expanded). While an
  expanded group's stops are in the middle of the row, the heading carries the group's name ("A
  group in the timeline", "The expanded group's name").
- Opening a log raises a sheet from the bottom. A strip of map stays above it, showing the log's
  place. The sheet holds the cover photo large, with the "Change cover" button over its top right
  ("A log's own cover", below), every photo of the log (the one shown large has its
  own time beside its position, "12:15 · 2 / 4"), the time with its date
  shift, the description, and the control to edit, under the log's title ("Logs in the timeline"). Dragging the sheet down returns to
  the cards: from the handle at its top at any time, and from its content when the content is
  scrolled to the top and the drag starts downward (otherwise the content scrolls). Let go past a
  quarter of the sheet's height, or flicked down, it closes; otherwise it springs back. (Dragging
  it up for more room to read is for later.)
- Tapping the sheet's large photo opens the photo viewer on that photo, full screen on black. Its
  head shows only the photo's time and position ("16:19 · 1 / 3") and Close; the log's title names it for assistive
  technology. There are no previous and next buttons: swiping left or right
  moves through the photos and does nothing past the first or the last. Pinching zooms the photo
  in, up to four times, and double-tapping zooms in where it was tapped, or back out; while zoomed
  in, a finger moves the photo, kept within its edges, and a swipe does not change the photo.
  Moving to another photo shows it whole. Swiping down closes the viewer, as Close does. The
  arrow keys, Escape, a tap on the dark area around the photo, notices staying above it and focus
  work as on a desktop. The sheet's photo follows the viewer, so closing it returns to the sheet on
  the last photo shown, with focus on that photo.
- The to-do list opens the same viewer on a row's photos, which may come from several logs: its
  head shows the photo's time and position as here, and its gestures are
  as here, except that closing it returns to the list, with focus on the row's photos. When the row leaves the list
  while the viewer is open (a lookup named its place), the viewer keeps its photos, and closing
  it returns focus to the list's heading.

On a desktop:

- The timeline is a list on the left, about two fifths of the window and kept within a readable
  width, scrolled up and down, under day headings that stay in view while their day is scrolled.
  The map fills the rest. (A split the user can drag is for later.)
- Each log is a card shown in full; there is nothing to open. A card holds the title, the time
  (as on a phone), the date shift, the photo count, the log's marks, the description and, when it
  has photos, a main photo with its own time beside its position ("12:15 · 2 / 4") and a row of
  thumbnails under it, the shown one marked. The card starts on its cover photo, and its main photo
  carries the "Change cover" button over its top right ("A log's own cover", below). Previous and next
  move through the photos and are hidden at the first and the last. Clicking a thumbnail shows
  that photo. A row longer than the card scrolls sideways. A log with one photo shows it with no
  thumbnails or arrows; a log without photos has no photo area. A photo whose copy did not load
  shows a plain tile saying so and still counts ("Photos at both sizes").
- The card's title is a button that makes the log current, and a click anywhere on the card
  outside its photo controls does too. The current card is outlined in its day's color and is
  marked as current for assistive technology.
- Clicking the main photo opens the photo viewer over the whole window: the log's title, its day
  number and date (with its date shift), the photo's time and position, previous and next (the
  arrow keys too) and Close (Escape, or a click on the dark area around the photo, too). It opens on the photo the card shows, moves the card's
  photo with it, keeps focus inside while open, and returns focus to the card's title. Notices
  stay above it. Touch gestures are the phone's: a desktop's viewer moves with its buttons, the
  arrow keys and its thumbnails' card. If the window narrows to a phone's width with the viewer
  open, closing it returns focus to the log's card, since no sheet is open.
- Opened from the to-do list's row of photos, the viewer is titled as the row is: its place's name
  or coordinates for a place to name, the log's title for a log, the place to find's name for a
  place to find, the camera for a camera; under
  it the row's day and date, where the row has one. The previous and next buttons move through
  the row's photos, and closing it returns focus to the row's photos.
- Editing lives in the card on a desktop and in the sheet on a phone (see "Editing a log").

A log's own cover (the user's decision, December 2026):

- A log's cover is the photo its card starts on and its place's map pin shows. The app picks it
  by a rule ([photo-import.md](photo-import.md), "Marks in the timeline"), and the user can choose
  another photo of the log instead. A chosen cover wins over the rule wherever the log's cover
  shows: its card, its place's pin, its tile in its group's card when it is a stop, its group's
  cover when it is the first stop and the group has no cover of its own ("A group's own cover")
  and sharing as an image ([sharing.md](sharing.md), "Step 2").
- **Change cover** (the user's decision, January 2027, from a prototype; it replaces the control
  in the photo viewer of December 2026). A labelled "Change cover" button sits over the top right
  of the log's large photo: the cover photo in a phone's sheet and the main photo of a desktop's
  card, on a trip that can be edited. Tapping it opens the cover picker; it does not open the photo
  viewer or make the card current. It is not shown while that log's edit form is open (the form
  hides the photo), while logs are being chosen ("Choosing logs"), on a read-only trip or the demo
  ("Read-only view"), or for a log without photos. It waits while the trip has work running or any
  log is being edited, as Rename and Ungroup do ("A group in the timeline"). The to-do list offers
  no cover control; a log it leads to shows its button in its sheet or card as usual. A stop of a
  group carries only its log's button; the group's cover is changed from the group ("A group's own
  cover").
- **The cover picker** is titled "Change cover", with the log's title as its card shows it under
  it, a Close button and a grid of tiles: first "Automatic", showing the photo the rule picks and
  labelled "Automatic", then every photo of the log in its order. The current choice is ticked, and
  told as pressed to assistive technology: Automatic while no cover is chosen. The tiles are named
  "Automatic" and "Photo 2 of 3, 11:50". On a phone it rises from the bottom over the screen; on a
  desktop it is a dialog over the page. Close, Escape, a tap outside it and back close it without a
  change, with focus back on the button. Its photos load first while it is open ("Photos at both
  sizes").
- **One tap chooses.** A tile tapped is saved at once as an edit of the log ([sync.md](sync.md),
  "Conflicts") and closes the picker, with focus back on the button. The open sheet or card then
  shows the new cover, the rule's photo for Automatic, and the pin and the group's marker and card
  follow. Tapping the tile of the photo the rule picks records a choice: that tile is ticked, not
  Automatic, and as any chosen cover it makes the log the user's ([concepts.md](../concepts.md),
  "Invariants"). With one photo its tile and Automatic look alike and differ only this way.
- A chosen cover whose copy did not load has its tile ticked and shown as a photo not loaded
  ("Photos at both sizes"), while Automatic, the card and the pin show the rule's photo.
- While work starts with the picker open, its tiles wait. It closes, changing nothing, when the
  width crosses between the arrangements, when an import's progress takes the timeline's place, or
  when its log goes.
- A chosen cover stays chosen only while its photo is in the log. When the photo leaves (removed
  in the edit form, moved to another log, moved into a new log by "Move to…",
  or taken into another log by "Add photo"), the log goes back to the rule ("Editing a log"). A
  merge keeps only the kept log's chosen cover ("Merging logs", "The merged log").

Photos at both sizes:

- **Photos fill in after the trip shows.** The trip, its map, cards and pins show as soon as its
  `trip.json` is read, without waiting for its photos ([trips.md](trips.md), "Several trips").
  Photos load afterwards, a few at a time, those in view first: the current log and its
  neighbours on a phone, the cards scrolled near the view on a desktop, the photo the viewer shows,
  the to-do list's or the cover picker's photos while it is open, then the covers of the other
  logs, then the rest.
- **A photo still loading holds its place.** Its card, thumbnail, tile or pin shows its plain
  background, with no words, and keeps its size, so nothing moves when the photo arrives; a phone
  card's words keep their look over a photo. The viewer shows its dark stage, and takes the
  photo's own size when it arrives, since a trip records no photo's size.
- **A photo whose copy did not load** shows a plain tile saying "Photo not loaded" and still
  counts, at both sizes. A copy that could not be read, rather than one the device lacks, is also
  an error: the first in an opening of the trip shows "Couldn't load some of this trip's photos",
  with its details, and the trip's other photos still load.

What is open over the trip page closes one layer at a time with the back button, the phone's and
the browser's alike ([platform.md](../platform.md), "The Android app"): Settings first, whatever
is under it ([trips.md](trips.md), "Settings"), then a pin's card on the map ([map.md](map.md), "Map and timeline together"), then a point being picked (as Escape stops it), then drawing around places ("Drawing around places"), then an assistant's sheet ([map.md](map.md), "Finding points with an
assistant"; [photo-import.md](photo-import.md), "Naming places with an assistant") or a camera
clock's dialog ([photo-import.md](photo-import.md), "Correcting a camera's clock") or sharing as
an image ([sharing.md](sharing.md), where step 2 goes back to step 1 before the dialog closes),
then the photo
viewer, then the cover picker ("A log's own cover"), then a delete's confirmation, then an open edit form (asking first when it has changes, "Editing a log"), a merge's
confirmation or a group's dialog or its Rename ("Groups"), then a phone's sheet
or choosing logs ("Choosing logs"; starting it closes the sheet), then the to-do list (or its step
kept while it shows a log, below), and only then does back leave the trip as before. Back on an assistant's sheet does what its Escape and Close
do, whatever its step: it closes the sheet (not stepping back within it as its own Back button
does), applying nothing during the check, and does nothing while what was accepted is saved. Back
on a camera clock's dialog cancels it. "Add a place" and the trip's other dialogs (renaming a
place, renaming or deleting the trip, an import's summary) are not layers yet. Each layer adds a step to the browser's history when it
opens and takes it away when it closes some other way (Close, Escape, a swipe, Save, a cover's
tile chosen, the width crossing; for Settings, a tap outside it; for a pin's card, a tap outside it, its marker selected again or the map moving), so back never lands on a step where nothing closes. The address does not change, so a
link to the trip still opens it with nothing open, and so does reloading. The trip page's own
round back button leaves the trip in one press, whatever is open.

Back on the to-do list closes it and shows the map, as the list's own back arrow does. What the
list opens in its place keeps the list's step under its own: the edit form that "Edit time" and
"Type a name" open (on a phone with the sheet it is in), an assistant's sheet, and choosing logs
started from that form. Back from it, or Discard after back asked about changes, returns
to the list in one press. Closed any other way (Save, Cancel, Close, Escape, a merge or a delete confirmed) it shows
the trip as before, and the list's step goes with it. What opens over the list without taking its
place, a point picked for a row, the list's "Choose a place", a camera clock's dialog or the photo
viewer opened from a row's photos ([photo-import.md](photo-import.md), "After import"), or
Settings, closes back to the list.

A row's words show its log in the trip ([photo-import.md](photo-import.md), "After import"). The
list closes but keeps its step, under everything opened from there: a phone's sheet, the photo
viewer, an edit form, choosing logs, a pin's card, Settings, each closing first on back as usual. Back on
that step returns to the list as it was: the same scroll position, as near as rows that left
allow, with focus on the row's words, or on the list's heading when the row has left. The step
lasts however far the user goes in the trip meanwhile, scrolling, choosing or editing other logs,
so back from anywhere still returns to the list, where the user came from. The "To do" button reopens the list in the same step, at the same scroll
position, as back would, and closes a pin's card as any opening of the list does. The step goes,
so back never lands where nothing closes, when nothing is left on the list, when an import or a
location history import starts, and when something that is not a layer opens ("Add a place", the
trip's and a place's dialogs other than Settings, an import's summary); the trip page's own back leaves the trip as
always. Only then, or when the list is closed with its back arrow or back on the list itself, is
the scroll position forgotten, so the list opens next at the top. The list keeps its scroll the
same way when back returns to it from what it opened in its place, such as an edit form. Nothing the trip offers waits
while the list's step is kept: the phone's "+", the trip menu and choosing logs work as on the
bare trip. The demo's list has the same step (["Read-only view"](#read-only-view)).
- The to-do list takes the list's place, at the same width. When the cards come back, after the
  to-do list or an import's progress, the current log is in view again, on a phone in the middle
  of the row.

### Adding to a trip

- **An empty trip** (no logs) shows, where the timeline would be, "No photos yet", an "Import
  photos" button and an "Add a place by hand" link, with no other text; the map shows "Your places
  will appear here". On a phone this is a panel along the bottom, where the cards would be. While
  the trip is empty nothing else on screen offers adding, so there is one place to start; the
  map's "Add a place here" ([map.md](map.md), "Adding a place on the map") and dropping photos
  still work, as they are not on screen.
- **Once the trip has a log**, the empty panel goes and the add control appears: on a phone a
  round "+" at the bottom right, above the cards; on a desktop an "Add" button at the right of the
  title bar. Either opens the trip's add menu, "Import photos" and "Add a place". The phone's "+"
  shows "×" while its menu is open, and a tap anywhere else closes it.
- The phone's "+" steps aside while the map is being moved by a finger, so it never covers what
  is being looked at, and comes back a moment after the map settles. It is hidden while a log's sheet is open, while logs are being chosen ("Choosing logs"), while
  "Add a place" or "Find points with an assistant" is open or a point is being picked on the map, and while the trip has work running
  ([trips.md](trips.md), "Deleting a trip"); the desktop's Add button waits instead, as the add
  menu does ([map.md](map.md), "Adding a place"). The phone's "+" is hidden too while the to-do
  list covers the screen. While the trip has other work running (an export, a delete, a place
  being saved, a dropped folder being read) or "Add a place" is open, the empty trip's button and
  link wait too.
- **While photos import**, the import's progress takes the place of the empty panel, or of the
  cards on a trip that has logs: on a phone the same panel along the bottom, on a desktop the
  timeline's column. It reads "Importing photos" with how many files are done ("58 of 100") and a
  bar filling up, then "Placing photos…" while the photos are placed and saved, then "Naming
  places…" while names are looked up for the places it made, until the import's summary opens ([photo-import.md](photo-import.md), "Choosing photos"). The map stays as it was.
  An open to-do list closes when an import starts, and "To do" is not offered while it runs; it
  comes back when the summary opens, and the summary's "Open to-do list" is a second way back.
  An open log's sheet gives way to the progress too, and is back when the import ends, unless
  the import placed photos: the map then shows them and their first log is current instead
  ([photo-import.md](photo-import.md), "After import"). When the
  cards come back, the current log is in view again ("Layout").
- Choosing from the menu moves focus to what the choice opened: the "Add a place" panel, or the
  import's summary once the import ends, since the button it was opened from is hidden or waits.
- When an import ends the empty state, the map frames what the import placed and the first log in
  that frame becomes current ([photo-import.md](photo-import.md), "After import"), even when an
  earlier log has no place. When it placed nothing, the first log becomes current, as when a trip
  opens ("Following the map").
- Neither is offered where nothing can be saved: the read-only view and the demo.

## Days

- A day heading shows the day number and the date, "Day 5 Wed 16 Dec", on a phone and on a
  desktop, and nothing else (the user's decision, December 2026: the day's first place was
  usually the hotel or breakfast, and often only coordinates, so it said little about the day).
  An expanded group's name follows it only while the group's stops are in view ("A group in the
  timeline", "The expanded group's name"). On a phone and on a desktop the heading of the day in
  view stays in view ("Layout").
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

- **A log's title** is its own title when the user gave it one, and otherwise its place's name,
  its place's coordinates when the place has none, the name of its place to find, or "Note" for a
  log without a place (the user's decision, December 2026, after a trip to Shanghai where a log at
  an unnamed point was really "捷運上", on the metro). A log with its own title shows that title
  alone, wherever a log is named: its card, its sheet and the photo viewer, the logs "Move to…"
  offers, the line saying which log is between logs being merged, and the merge's dialog. The place
  line is not added; the place still shows in the edit form's Place and on the map's pin. A log
  without a title of its own looks as it did before titles.
- A log without a place appears in order like any other, with no place name. It is a note, not an
  error. A log with a place to find shows its name instead, with "No point on the map"
  ([map.md](map.md), "Places without a point").
- A log without a description shows its photos alone.
- Consecutive logs at the same place are shown as separate logs, never merged on their own. The
  user may edit them, merge them into one ("Merging logs") or delete them ("Deleting logs").
- On a phone, tapping a log opens it (see "Layout"); on a desktop the card already shows it all.
  Either is where the user edits its title, time, place, description and photos (see "Editing a log").
- A log's time is its earliest photo's unless the user set it ("Editing a log"). The log's day
  comes from its time, as for any log.
- A card's time, in the card, the sheet and the log's rows on the to-do list, runs from the log's time to its last photo whose time
  came from the photo, when that is later, and is the log's time alone otherwise. A photo whose
  time came from the file (often when it was copied) never stretches the range, and a time the
  user set is shown alone, "21:30 · set by you": the user said when, and each photo still shows
  its own time where it is shown large. (On a trip to Shanghai, December 2026, a log whose time
  the user set to 21:30 read "21:30 – 11:04 +2", to a photo's file time two days later.)

## Editing a log

The user's decisions on the prototype: editing is one form, photos move by selecting them, and a
log is split by moving its later photos to a new log.

- **Edit** sits in the phone's sheet head beside Close, and at the top right of a desktop card. It
  turns the sheet or the card into one form: title, time, place, description and photos. **Save** applies
  all of it in one save of the trip; **Cancel** undoes all of it, including moves and a rename made
  in the form. Escape cancels, or closes the form's own dialog first when one is open, or stops a
  point being picked. The back button does the same, except where Escape would cancel a form
  that has changes: back is easy to press by accident on a phone, so it asks "Discard your
  changes?" with Discard and Keep editing (back again, or Escape, keeps editing). A form without
  changes just closes. Back does nothing while a save runs. A save that
  fails shows the error and keeps the form as it was.
- One form is open at a time. While it is, Edit on other logs waits, adding to the trip waits as it
  does while "Add a place" is open, and the to-do list and the pin card's Rename are not offered,
  except the form's own "See all to do", which closes the form first.
  The edited log stays current: scrolling the row and choosing a marker or a visit on the map do not
  change it, except a marker tapped to pick a place. On a phone the sheet rises for the form but
  keeps a strip of map above it, does not close by dragging, and shows Cancel and Save in place of
  Close. When the window's width crosses between the arrangements, the form moves with its log
  into the card or the sheet, its values kept.
- **Title**: at the top of the form, above the date. Its placeholder, in grey, is the title the
  log has without one of its own: its place's name or coordinates, or as "Logs in the timeline"
  says. Under it: "Shown instead of the place's name. Leave empty to use it." An empty or blank
  title is no title, and a title is kept as typed otherwise, spaces at its ends aside. The form's
  heading follows what is typed, and the placeholder follows a place changed in the form.
- **Time**: a date and a time, read and written as the clock showed them in the log's own zone,
  by the same rule as a photo's time ([concepts.md](../concepts.md), "Time"). Until the user sets
  it, the form says the time follows the first photo. A time the user sets is kept when later
  imports add photos, and the card and the sheet mark it "set by you" beside the time; the form
  offers "Use the first photo's time" to go back. A log without photos has no such mark or link:
  its time is always the user's. Setting the time of a log with no place whose photos have no
  coordinates places it, on Save, where the photos and logs around that time agree, marked
  estimated, as an import places a photo with no coordinates; otherwise it stays with no place
  ([photo-import.md](photo-import.md), "A time the user sets on a log with no place").
- **Place** (the user's decision, December 2026, from a prototype: "Change" beside "Rename"
  read as two ways of naming the place, and naming an unnamed place was the to-do item shown
  twice): the place's name or coordinates, the name to find with "No point on the map", or "No
  place", with **Rename** and **Move** beside it, Rename only for a place on the map. While the
  form shows the "To do" box, the box is shown in the field's place, and Move is a quiet link
  "Move to another place" under it. Move opens "Choose a place", which offers, top to bottom, the
  search field of "Add a place", then "Pick a point on the map" and the trip's places that have a
  log, those visited nearest in time to this log first, each with how many logs it has, the current
  one marked. Removing a log's place is not offered.
- **Searching for the place to move to** (the user's decision, January 2027: "why can't I search, or
  type coordinates, there?"): the field is "Add a place"'s own ([map.md](map.md), "By name" and
  "What a map app shares, and coordinates"), with its rules and its words. It searches by name when
  the user stops typing, biased around the places of the day the log is on (as saved, not as the
  form's date may have it), else the trip's, else the map's view, and sends nothing until the user
  types: it is only ever a search the user starts. The field does not take focus when the dialog
  opens, so a phone's keyboard does not cover the places below; text typed in it does not name a
  point then picked on the map, which stays unnamed as any picked point. What a map app shares, and
  a pair of coordinates typed or pasted, are read on the device and offered as a suggestion, as
  typed coordinates are in "Add a place"; here even a pasted point waits to be picked, since there
  is no confirm step to go on to. A link that cannot be read, a search that finds nothing or fails,
  and being offline say so as there. "Add without a point" is not offered: a log is moved to a
  place, not to a name to find. Picking a suggestion moves the log there, as a picked point does: a
  result with the provider identifier of a place the trip has is that place, even one left with no
  logs, so the trip never holds one place twice; otherwise the nearest place that has a log within a
  few meters (25 m) is, unless both have provider identifiers and they differ ([map.md](map.md),
  "The same place is not added twice", without "Add as a new place"). Otherwise it is a new place,
  made on Save, named as the result or the shared link names it and editable with Rename before
  Save; a search result's place takes its provider identifier and the source `search`, one read from
  a link or coordinates the source `manual`. A result with no name (bare coordinates, a dropped
  pin's link) makes an unnamed place, shown by its coordinates and looked up as a picked point is.
  The dialog closes and the form shows the place's name. It is a sheet on a phone and a dialog on a
  desktop, as the rest of "Choose a place" is.
- A point
  is picked as in "Add a place" ([map.md](map.md), "Adding a place on the map"), the pin showing
  the tapped point until "Use this point", or "Use this place" for a marker ([map.md](map.md),
  "Picking a point"): only on the drawn base map, a marker means its place, and a point within a few meters of one of the trip's places
  that has a log is that place, its name shown before Save. The form does not offer "Add as a new
  place" there, as "Add a place" does: a log is moved to where it was, and a separate place a few
  steps away is made with "Add a place". Otherwise the point is a new hand-placed place, unnamed,
  showing its coordinates until named. It is made only when the form is saved. On a phone the sheet hides while a point is being
  picked and comes back with the form as it was.
- **Renaming the place**: Rename opens a text input under the field, holding the place's own name
  as the form has it, so a name given earlier in the form (empty for an unnamed one), with OK and the hint "Renames it in every log there (3 logs)", the
  number being how many logs that is ("1 log" for one). OK, or Enter, puts the name in the form
  and closes the input; like the form's other changes, the rename applies on Save, in every log
  at the place, and Cancel undoes it. An empty name leaves the place unnamed, shown by its
  coordinates. Escape, or back, closes an open input first, dropping what was typed, as it closes
  the form's own dialog. A name typed in an open input but not confirmed with OK is not lost to
  Save: Save applies it as OK would.
- **Help with the name** (the user's request, December 2026): while Rename's input is open, a row
  of smaller buttons under its hint offers "Nearby places" and "Open in maps", for the place as
  the form has it (a point picked in the form counts before Save). Neither changes the trip, so
  neither waits for work running on it.
  - "Nearby places" asks the points-of-interest service about the place's point, only when tapped,
    as the to-do list asks about one place, with its wait ([map.md](map.md), "Points of interest
    need no key", "A service that does not answer"). While it asks, the line under it says
    "Looking up nearby places" and the button waits. Then it shows the nearest five, nearest
    first (a tie by name), as buttons in the words of the to-do list's candidates
    ("Kurama-dera · Place of worship · 0 m"), or "No nearby place found". Tapping one puts its name
    in the input, in place of what was typed; the input stays open, and OK, Enter or Save applies
    it as a typed name. A candidate's name saved as it was chosen also gives the place that
    candidate's provider identifier, as choosing it on the to-do list does; a name typed, or
    changed after choosing, is the user's and leaves the identifier as Rename does. Tapping
    "Nearby places" again asks again.
  - A lookup that cannot be made says so on that line: "Couldn't look up nearby places: the map
    service is busy." or "…didn't answer.", which are not errors, or "…something went wrong with
    the map service.", with the whole error a click away ([map.md](map.md), "A busy service").
    Offline nothing is asked, and a network lost while it asks counts as offline: "No network, so
    nearby places can't be looked up."
  - What it finds is only shown: it is not saved on the place and is not one of the form's
    changes. Closing the input (OK, Escape, back), changing the log's place with Move, Cancel or
    Save drops it, and a lookup still on its way is given up, so it never shows later.
  - "Open in maps" opens the point in a map app as the to-do list's row does
    ([photo-import.md](photo-import.md), "Dealing with the to-do list", "Name places").

  The "To do" box, below, keeps its own buttons and has neither.
- **To do** (the user's decisions, December 2026, from prototypes): a box in the orange of the
  to-do list's status line, in place of the place field, shown while the log, as saved, has no
  title of its own and holds photos at a place on "Name places"
  ([photo-import.md](photo-import.md), "Name places"), and the form has neither changed the
  log's place nor renamed it. It holds, in order:
  - the header "Name this place · 40.009, 116.463", with the place's coordinates, in capitals as
    the box's titles are;
  - the place's state in the words of its row in the list: "Several places nearby", "A place
    nearby", or "A place nearby, not close enough to be sure", with the candidates as buttons; "No suggested
    names"; or, while a lookup is owed, what looking up says about it ("Looking up", "Waiting",
    "Waiting for network"). Choosing a candidate names the place at once, as in the list, apart
    from the form's Save and Cancel: the box goes, and the place shows its new name;
  - a text input "Type a name" with OK, and under it the hint "Names it in every log there (3
    logs)", counted as Rename's. OK, or Enter, names the place as Rename does: in the form,
    applied on Save, undone by Cancel. The box then goes, as the form has renamed the place, and
    stays gone even if Rename then empties the name; the field shows the typed name with Rename
    and Move. OK waits while nothing but spaces is typed. A name typed and not confirmed is one of
    the form's changes: Save applies it as OK would, and back asks about it. Escape there cancels
    the form, as it does from any of the form's fields. Typed text goes with the box: once a
    candidate chosen, or a lookup, names the place, Save keeps that name;
  - a row of smaller buttons: "Open in maps", as on the row; "Look up again", which asks about
    this one place as the list's "Look up again" asks about all of them, shown when the list's own
    would be (no lookup is running or due to run by itself, the user's decision, January 2027) and
    this place has no candidates (if, while "Look up names automatically" is On, it gets no answer,
    the app looks again as on the list, at every place owed a lookup); and "No name needed", as on the row, which saves at once, apart from the form's
    Save and Cancel, and leaves the box in its marked state, below, with no note on the trip page;
  - for a log at a place the user marked "No name needed" ([photo-import.md](photo-import.md),
    "No name needed"), and otherwise shown as above, the box keeps its header, "Type a name" with
    OK and its hint, and "See all to do (N)", but has no state line, candidates, "Look up again"
    or "Open in maps": its row of smaller buttons holds only "No name needed · Undo" (the user's
    decision, December 2026, from a prototype). Undo puts the place back on the list at once, with
    its candidates, and the box shows its state on the list again; unlike the note's Undo, a place
    put back this way is owed no lookup, as a place answered with nothing found is. A name given
    there names the place, which ends the choice;
  - at its foot, a quiet link "See all to do (N)", N being the trip page's to-do count, which
    closes the form and opens the to-do list. A form with changes first asks "Discard your
    changes?", as back does: Discard closes it and opens the list, Keep editing stays. It waits
    only while the form saves, as the trip page's "To do" waits for no other work. Closing the
    form this way, like any way other than back, takes the list's step with it when the form was
    opened from the list ("Layout"), and the list it opens has a step of its own, so one back
    from it shows the map.

  The read-only view and the demo have no form, so no box; its candidates and "Look up again"
  wait while the trip has work running. A candidate's name, "No name needed" and its "Undo"
  are not among the form's changes: Cancel keeps them and back does not ask about them.
- **Description**: a text area.
- **Photos**: the log's photos with their times. Tapping selects them, several at once. "Move to…"
  offers "A new log" at the same place and the logs nearest in time to this one; the moved photos
  leave the form and move on Save. A new log made this way is at the log's place, carries its "to
  do" mark for no place if it had one, its place to find if it had one, keeps that the user set or confirmed the place if they had,
  and takes its time from its earliest photo. It has no title of its own and no chosen cover,
  even when a moved photo was the log's chosen cover. A log written by hand that photos move into keeps its
  time as the user's, shown "set by you", and keeps vouching for its place
  ([photo-import.md](photo-import.md), "No coordinates"). Moving never leaves a log with no
  photos: with all of its photos selected, or all of those not being removed, Move waits and says
  "A log keeps at least one photo." Merging and deleting logs are their own steps ("Choosing
  logs"), though "Delete log" is in the form.
- **A new log at another place** (the user's decision, January 2027: the photos split off were
  taken somewhere else): under "A new log", "Move to…" offers a second dashed choice, "A new log at
  another place…". It opens "Choose a place" as Move does for the log itself ("Place", "Searching
  for the place to move to"): the search field, "Pick a point on the map" and the trip's places
  that have a log. Choosing one moves the photos, on Save, into a new log at that place, made as
  "A new log" is but at the chosen place, which is the user's (it vouches in later imports), with
  no "to do" mark for no place and no place to find. A suggestion or a picked point is that place
  or a new one by the same rules as when moving the log itself, the new place made on Save. Cancel,
  Escape and back in "Choose a place" go back to "Move to…" with the photos still selected; picking a point on
  the map that is cancelled goes back to the form, the photos still selected.
- **Removing photos** (the user's decision, December 2026, from a prototype): each of the log's
  photos has a small × in its corner. It marks the photo to be removed: the photo is dimmed with
  "Undo" on it, which unmarks it, and it cannot be selected (marking a selected photo unselects
  it). A note under the photos says what Save will do, "1 photo will be removed when you save."
  ("3 photos will…"), or, when every photo the log had is marked and no photo is being added,
  "All 2 photos will be removed. The log stays, without photos." ("The photo will be removed. The
  log stays, without photos." for a log's only photo). Save removes them from the trip
  as deleting a log removes its photos ("Deleting logs", "What goes"); Cancel unmarks them. A new
  photo has no ×, as it cannot be taken out on its own.
  - The log stays, with its title, place or place to find, and description. Its time follows its
    earliest photo left, a photo being added included, unless the user set it, and "time may be
    wrong" comes or clears with that photo, as when photos are added.
  - A log left with no photos (every photo marked, none added) keeps the time it had, or the one
    set in the form, and is then a log written by hand: its time is the user's, with no "set by
    you" mark and no "Use the first photo's time" (the form stops offering it once every photo is
    marked), it has no to-do reasons (a log written by hand is never marked, "Reviewing imported
    logs"), it vouches for its place at its time in later imports as such a log does
    ([photo-import.md](photo-import.md), "No coordinates"), and it cannot be merged.
  - With every photo marked and photos being added, the note says "2 photos will be removed when
    you save." as for some.
  - Adding a photo that is in this log and marked to be removed unmarks it.
  - Once photos are moved in the form, the × of the last photo left waits, as moving never leaves
    a log with no photos; Cancel undoes the move.
  - When a removed photo was the log's chosen cover, the log's cover follows the rule again ("A
    log's own cover").
  - The log counts as one whose photos the user set, so no later import takes photos from it or
    regroups it ([concepts.md](../concepts.md), "Invariants").
- **Adding photos** (the user's decision on the prototype): "Add photo" sits beside the Photos
  label, in a log with photos or without. It opens the device's picker for photos, the same one
  "Import photos" opens, so in the Android app it keeps locations; several can be chosen at once.
  Each photo chosen is read as an import reads it ([photo-import.md](photo-import.md), "Reading
  metadata"). Each photo Save will add or move here appears in the form's photos marked "new",
  with a note under them saying what Save will do, one line per photo, naming the place the form
  will save the log at, so one changed in the form is the one named: "IMG_2231.jpg will be added to Kasuga-taisha (place chosen by
  you). It keeps its own time 13:50." A log without a place says "to this log" instead. Save adds
  them; Cancel, Escape included, discards them. A new photo cannot be selected to move, nor taken
  out on its own before Save. "A log keeps at least one photo" counts only the photos it had that
  are not being removed.
  - The photo keeps its own time, its zone as an import reads it, and its own coordinates, even
    far from the log's place: the user chose the log, so it goes there and is not marked
    estimated. The log keeps its place and counts as one whose photos the user set, so no later
    import takes photos from it. A photo with coordinates and a time from the photo vouches for
    the log's place at its own time, as the user said it was there
    ([photo-import.md](photo-import.md), "No coordinates").
  - The log's time follows its earliest photo unless the user set it, as "Time" says. A log
    written by hand keeps its time as the user's and keeps vouching for its place, as when photos
    move into it.
  - A photo with no capture time shows its file's time, and its line says "No time in the photo,
    so it shows the file's time". Whenever adding photos changes a log's photos, this log's and the
    log a photo leaves, and the log's time follows its photos, the log is on the to-do list for
    "time may be wrong" exactly when its time follows a photo whose time came from the file, so
    the reason comes or clears with it ([photo-import.md](photo-import.md), "Dealing with the to-do
    list"). A time the user set is never on the list for it.
  - A photo already in the trip (the same content, [photo-import.md](photo-import.md),
    "Duplicates") is moved, not copied: its line says "IMG_2231.jpg is already in this trip, at
    Nara Park on Day 2. It will move to Kasuga-taisha" ("in a log without a place" for one with
    none), and Save moves it as "Move to…" does: its estimated mark clears, the log it leaves
    counts as one whose photos the user moved and its time follows its earliest photo left unless
    the user set it, and when it was that log's chosen cover, that log's cover follows the rule
    again ("A log's own cover"). When it would leave its log with no photos (it is that log's only photo, or
    every photo of that log is chosen), it is not added and shows no tile, and its line, the same
    for either case, says "IMG_2231.jpg would leave its log at Nara Park on Day 2 with no photos.
    A log keeps at least one photo, so move it from there" ("its log without a place on Day 2" for
    one with none). One already in this log says "is already in this log" and changes nothing; one chosen twice is added once.
  - Each line is worked out from the trip as saved, before the form's other changes: a photo of
    this log selected to move is "already in this log", and Move still takes it.
  - A file that is not a photo, or a photo the app cannot open yet, is not added and its line
    says why, in the words of an import's summary; one that cannot be read shows its error as
    itself ([implementation-guidelines.md](../implementation-guidelines.md), "Errors").
  - While photos are being read, Save waits. The reduced copies are written before the trip is
    saved, as an import's are ([photo-import.md](photo-import.md), "When something fails"); a save
    that fails keeps the form, its new photos included.
- Marks clear as the user deals with them ([photo-import.md](photo-import.md), "Dealing with the
  to-do list"): giving a log a place clears its "no place" reason, setting its time clears "time may
  be wrong" (as does adding a photo with a time of its own that the log's time then follows), and choosing a different place, or moving a photo to another log, clears the estimated
  marks of the photos concerned.
- A log whose chosen cover Save moves out, to another log or to a new one, follows the rule
  again, and the log the photo joins keeps its own cover ("A log's own cover").
- A log the user has edited this way is never regrouped or taken photos from by a later import or
  by a change of the to-do list's gap ([concepts.md](../concepts.md), "Invariants").
- While the trip has work running, Edit and Save wait.

## Choosing logs

The user chooses logs in the timeline to merge, delete or group them ("Groups"), together or one
at a time. Merging
came first (December 2026): on a trip to Shanghai, one place had ended up as four logs in a row,
imported before visits on one day were joined ([photo-import.md](photo-import.md), "One log per
visit"), and logs already in a trip are never merged on their own. Deleting came next (the user's
decision, December 2026, from a prototype), with choosing started from the logs themselves.

- **Starting.** A long press on a log's card, on a phone, and a right click or a long press on a
  desktop card (a held mouse button included), anywhere on it, its photos included, starts
  choosing with that log ticked. "Select logs…" in the trip's menu starts it with none ticked, and
  "Merge with…" at the foot of a log's edit form with that log ticked. "Select logs…" was "Merge
  logs…" until the user's decision of January 2027, since choosing logs also deletes and groups
  them; it is offered whenever the trip has a log, as deleting or grouping needs no pair that can be
  merged, and the bar's line says why "Merge N logs" waits when the logs chosen cannot be merged ("What
  can be merged"). "Merge with…" is offered only for a log that can be merged, while the trip has
  two or more logs that can be, at least one of them with a place. "Merge with…" waits while the form has changes, saying "Save or cancel your changes
  first", and while the trip has work running; choosing it closes the form. A long press, a right
  click and "Select logs…" wait while the trip has work running, a form is open, "Add a place",
  "Find points with an assistant" or "Name places with an assistant" is open, the to-do list is
  open, or a point is being picked; a right click that does not start choosing does what the
  browser does. Starting closes a phone's open sheet, so the row of cards is in view. A long press
  that moves is a scroll and starts nothing, as on the map ([map.md](map.md), "Adding a place on
  the map"), and lifting the finger after one that started choosing does not untick the log.
- **Choosing.** The timeline stays where it is, on a phone the row of cards and on a desktop the
  list: starting to choose and ticking or unticking a log never scroll it or move a card (a loop
  drawn on the map is the one exception, "Drawing around places"), so the
  card tapped stays under the finger (the user's report, December 2026: on a phone a ticked card
  jumped to the far right of the row). Every log gets a checkbox; tapping its card ticks or unticks it, instead of opening
  it on a phone or making it current on a desktop. A long press or a right click on a card while
  choosing ticks or unticks it as a tap does. A desktop card's photo controls (the main photo,
  previous and next, the thumbnails) work as usual, and the photo viewer opens. A bar shows
  Cancel, "Delete" (outlined in red), "Group" or "Remove from group" ("Groups"), and "Merge N logs", on a phone just above the cards and on a
  desktop at the foot of the list, with one line above the buttons saying why Merge waits, when
  it does. The map works as usual: a marker scrolls to its log and makes it current, and ticks
  nothing. Scrolling the cards still changes the current log, but the map stays still, so a loop
  is drawn over the view the user set (the user's decision, January 2027; [map.md](map.md), "Map
  and timeline together"). While drawing around places it does not ("Drawing around places"). While logs are chosen, a log's sheet does not open; Edit, adding to the trip (dropping
  photos included) and the trip menu's items that change the trip ("Import location history…",
  "Camera clocks…", "Rename trip", "Delete trip") wait; and the to-do list and the pin card's
  Rename are not offered. When the window's width crosses between the arrangements, the choice is
  kept and the bar moves with the timeline. Cancel, Escape and back end choosing with nothing
  changed. Escape on a dialog open over the choosing (Settings, the kept location history)
  closes only that dialog, and the logs stay chosen.

### Drawing around places

A big site can be many logs at many points, so the user can tick them by drawing a loop around
their places on the map instead of tapping each card (the user's decision, December 2026, from a
prototype, after the Forbidden City on Day 5 of a trip to Beijing became fifteen logs).

- **Draw.** While choosing logs, the map shows a round "Draw" button with a lasso icon, at its
  bottom right, on a phone just above the bar. It is not offered on the plain drawing shown
  without WebGL ([map.md](map.md), "Map provider"). Pressing it starts drawing and closes an open
  pin's card; it shows pressed while drawing, and pressing it again, Escape, back or Done stops
  drawing with what is ticked kept. There is no way to draw with the keyboard; ticking cards
  stays the way to choose without a pointer.
- **While drawing**, the map does not pan or zoom and its markers do not respond: one finger or
  the mouse held down draws a freehand line that follows it, in the color of the day being viewed
  (below), with a light fill of that color inside; a second finger does nothing. On a phone the
  trip's name with its back and menu buttons fades out (the "+" and "To do" are already hidden
  while choosing), the row of cards folds away and the bar shows only "Draw around the places to
  group" and Done, so the map has the room. On a desktop the title bar, the list and its bar stay;
  what floats over the map goes, except "Draw", the map's attribution and any notice, and the same line and Done float at the top of
  the map. All of it is back when drawing stops. On a desktop, anything pressed outside the map (a card,
  its photo, a bar's button, the title bar's Add and menu) stops drawing first and then does what it does, so
  drawing is never under another layer; scrolling the list does not stop it. When the window's
  width crosses between the arrangements, drawing stops. Drawing is a layer for the back button
  ("Layout"): when it stops any other way, its step goes, so after a loop that caught logs one
  back ends choosing.
- **Letting go** closes the loop, joining its end to its start. A tap, or a line too short to
  enclose anything (a scribble smaller than about a finger's width across, or a swipe with almost nothing across it), is ignored and
  drawing goes on. A line not yet let go when drawing stops (Escape, back, the width crossing) is
  dropped.
- **What the loop catches.** Every log of the day being viewed whose place's point is inside the
  loop is caught, whether its place shows as its own marker or inside a group's marker
  ([map.md](map.md), "Groups on the map"). The day being viewed is taken when the finger or the
  mouse goes down: on a phone the day of the card that was in the middle of the row when drawing
  started, and on a desktop the day of the heading at the top of the list, which scrolling the
  list while drawing changes (the user's decision: near the end of a day, the middle of a
  desktop's list is already the next day). Logs of other days at the same places, such as the
  hotel, are not caught, and logs without a point never are.
- **The logs between.** A group is one run of logs ("Groups"), so the logs of that day between
  the first and the last caught, whose places are outside the loop or who have none, are ticked
  too. Their cards carry a small "in between" tag beside the checkbox.
- **After a loop catches logs**, what was ticked before is replaced by them and the logs between,
  and drawing stops by itself, so the map pans again. The bar's line reads "15 logs · +2 in
  between", counting every ticked log and then how many of them carry the tag, or "15 logs" when
  none does. The timeline scrolls so the first ticked card is the first in view, on a phone at the
  row's left beside the day's heading, and that log becomes current: it stays current, though
  not in the middle, until the row is scrolled by hand ("Following the map"), and the map follows it as for a log the app makes current, which moves nothing while its
  place is in view ([map.md](map.md), "Map and timeline together"). A collapsed group any of whose stops a loop ticks expands, as a tap on its card does
  while choosing ("A group in the timeline", "What a tap does").
  Each place the loop caught is ringed in teal on the map while a log of it caught by the loop
  stays ticked. The loop stays drawn on the map until the choice is cleared, the next loop that
  catches something, or choosing ends.
- **A loop that catches one log** ticks only it, replacing what was ticked, stops drawing, and the
  bar's line reads "1 log · Choose two or more".
- **A loop that catches nothing** disappears when let go, leaving what was ticked and an earlier
  loop as they were, and drawing goes on; the line "Draw around the places to group" reads "No
  places of Day 5 inside" until the next loop.
- **Ticking by hand after a loop.** The ticked logs are one run, so only its ends can change: a
  tap on the first or last ticked card unticks it, and a tap on the card just before the first or
  just after the last ticks it, the bar's line counting again. A log added this way has no tag,
  and a tagged log keeps its tag. A tap on a collapsed group's card expands the group and ticks
  nothing, as while choosing ("A group in the timeline", "What a tap does"). A tap on any other card ticks or unticks
  nothing and the bar's line says why until the next tap, loop or Clear: "Only the first or last
  log can be unticked" for a ticked card, "Only the log just before or after can be added" for
  another. A long press and a right click do as a tap. When the last ticked log is unticked, the
  loop and its rings go and ticking is as before a loop.
- **The bar's lines.** The line about the loop (its count, "1 log · Choose two or more", or why a
  tap did nothing) comes first; why Merge waits and why Group waits follow, each on its own line,
  as without a loop, except that Merge's line for fewer than two logs is not shown while the
  loop's line says "Choose two or more".
- **Clear.** Once any log is ticked, the bar offers "Clear", which unticks every log, removes the
  loop and its rings, and keeps choosing; ticking is then as before a loop. Choosing without a
  loop is as described above ("Choosing logs"), with Clear added.
- Group, Merge and Delete act on the ticked logs as they always do: Group opens its dialog
  ("Making a group") and makes the usual group.

### Merging logs

- **What can be merged.** A log can be merged when it has at least one photo and does not have a
  place to find: one with a place, or one without a place, such as a log the to-do list holds for
  photos with no place (the user's decision, December 2026: on a trip to Shanghai, a log of
  photos with no place, taken just after a restaurant's 19:44–19:54, belonged with the
  restaurant). Two or more such logs one after another in the timeline: no other log is
  between them, whatever its place, so coming back after going somewhere else stays a separate
  log ([photo-import.md](photo-import.md), "One log per visit"). Their places may differ (the
  user's decision, December 2026: on the Bund, two logs in a row about 110 m apart had become two
  unnamed places, as an import counts photos as one place only within 100 m), and logs on
  different days can be merged. Otherwise "Merge N logs" waits and the line says why, the first
  of these that applies:
  - fewer than two chosen: "Choose two or more logs one after another";
  - a chosen log that cannot be merged: "<title> at 15:10 has no photos" for one written by hand,
    "<title> at 15:10 has no point on the map" for one with a place to find, naming
    the first such log in the timeline by its title and time (with its day, "on Day 3 at 15:10",
    when the chosen logs are not all on one day), and adding "and 2 more can't be merged" when
    there are more;
  - another log between them: "<title> at 15:10 is between them", naming the first log in the
    way by its title and time (with its day, "on Day 3 at 15:10", when the chosen logs are not all
    on one day), and "<title> at 15:10 and 2 more are between them" when there are more. A log
    between them blocks whatever its place, until it is chosen;
  - no chosen log has a place: "Choose at least one log with a place", since the merged log
    needs one to be at.
- **Confirming.** "Merge N logs" opens a dialog, "Merge N logs into one?", showing the log it will
  make: its title ("Logs in the timeline"), which is the place kept's name or coordinates when no
  chosen log has a title of its own, day and time (marked "set by you" when it is the user's), its photo count with
  how many are estimated, and its description. When the chosen logs are at more than one place
  (a log without a place is at none), the dialog asks which place the merged log keeps, offering only the places of chosen logs that
  have one, one choice per place by its name, or its
  coordinates when it has none, with how many of the chosen logs' photos are there and the time
  of its first chosen log, so two places with the same name can be told apart ("FamilyMart · 3
  photos · from 10:00"). The choice starts on a named place over an unnamed one, then the one
  with the most of those photos, then the one whose first chosen log is earliest. The preview
  follows the choice. When the place kept has no name and a named place would be removed, a line
  says so, "The name Shanghai Tower goes with its place", naming each such place when there are
  several ("The names Shanghai Tower and The Bund go with their places"); a named place another
  log is still at stays, and is not named. When any two of the places are more
  than 1 km apart, a line says how far apart the farthest two are, rounded up to a tenth of a
  kilometre, "These places are 2.3 km apart"; it warns and does not stop the merge.
  When more than one time is offered, the dialog then asks which time the merged log keeps,
  right below the choice of place and above the lines on names and distance (the user's decision, December 2026: in Beijing, a
  merge showed "Tue 15 Dec · 18:00 set by you" with no way to keep the photos' time instead).
  The times offered are each chosen log's time, and the time of the earliest photo of all the
  chosen logs when no chosen log has it, so logs at different times always ask; equal times
  (the same instant) are offered once, as the first of them in this order: a time the user set,
  then the earliest photo's, then the first log's in the timeline, whose zone and title it shows. Each choice reads as its
  time, with its day ("Tue 15 Dec · 18:00") when the times offered are not all on one day, then
  where it comes from: "set by you" for a time the user set on a chosen log (also when it is the
  earliest photo's), "first photo" for the
  earliest photo's, otherwise the title of the log whose time it is ("15:10 · Wangfujing"). They
  are in time order, and the choice starts where the merged log's time would be without asking
  ("The merged log"), so a user who does not touch it gets the same log. The preview follows the
  choice. Merge applies it in one save of the trip, and
  waits, as "Merge N logs" does, while the trip has work running (an export, say); Cancel,
  Escape and back go back to choosing, and do nothing while the save runs. A save that fails
  shows the error and leaves the trip and the choice as they were.
- **The merged log.** One log at the place kept, holding every photo of the chosen logs. It is
  the earliest chosen log, kept, and the other chosen logs are gone.
  - Its time is the time chosen ("Confirming"). Without a choice, it follows its earliest photo,
    which is the earliest chosen log's time, unless any chosen log has a time the user set: the
    earliest of those is kept instead and is the user's ("set by you", "Editing a log"). The
    first photo's time keeps following the earliest photo, unless the user set that same time on
    a chosen log ("set by you" in the choice): it stays the user's. Any other time chosen is the user's,
    a chosen log's time the user set as much as one that followed that log's photos, since the
    user picked it over the first photo's.
  - Its title is the first title of its own among the chosen logs, in time order, or none.
  - Its description is the chosen logs' descriptions that are not empty, in time order, separated
    by a blank line.
  - Each photo keeps its own time and coordinates, even far from the place kept. A photo keeps its
    estimated mark when its log was already at the place kept: marks follow the photos, as when
    photos are moved. A photo whose log was at another place loses it, as when a log is given a
    different place ("Editing a log"): the user chose where it goes. A photo whose log had no
    place joins the place kept without an estimated mark, as when the to-do list's "Give it a
    place" places its log ([photo-import.md](photo-import.md), "No place"): the user said where it
    was. When its time follows the earliest photo, its "time may be wrong" reason is that of the
    chosen log holding that photo, since its time is that log's, so a time the user said was
    right stays off the to-do list; when that log's time was the user's, it has the reason
    exactly when that photo's time came from the file, as a log whose time follows a photo does
    ("Editing a log", "Photos"). With a time the user set it has none ([photo-import.md](photo-import.md), "Dealing with the to-do list"). It
    keeps any other reason a chosen log had, except "no place": it has a place, so a log without
    one that was on the to-do list for it leaves the list.
  - It counts as a log whose photos the user moved, and as one whose place the user set when the
    chosen logs were at more than one place (the user chose it), any chosen log had no place (the
    user said where its photos were, so the merged log vouches for the place at its own time, as
    a log placed from the to-do list does) or any chosen log's place was set by the user, so no later import regroups it or takes photos from it
    ([concepts.md](../concepts.md), "Invariants").
  - Its cover is the kept log's chosen cover, when it had one whose photo is among the merged
    log's photos. Any other chosen log's chosen cover is dropped, so without the kept log's the
    merged log's cover follows the rule ("A log's own cover").
  - It is a stop of a group when any chosen log was ("Groups", "When stops change").
  - Photo files keep their names, which follow each photo's own time, not its log's
    ([trip-format.md](../trip-format.md), "Layout").
  - The place kept keeps its own name, candidates and marks. Each other chosen place that no log
    is at any more is removed, with its name, its candidates and its marks; a place another log
    is still at stays. Unlike a place an edit leaves with no logs ([map.md](map.md), "Editing a
    place"), the user has said these places are one.
  - Choosing ends, and the merged log is current and in view, on a phone in the middle of the row.
    A pin card open for a place the merge removed closes.
- Merging is not undone as such: the merged log's photos can be moved back to new logs
  ("Editing a log", "Photos").

### Deleting logs

- **What can be deleted.** Any one or more chosen logs, whatever they are: logs written by hand,
  logs without a place and logs with a place to find included. "Delete" waits while no log is
  chosen and while the trip has work running.
- **Confirming.** "Delete" opens a dialog, "Delete 2 logs and 7 photos?", counting the chosen
  logs and the photos they hold ("Delete 1 log and 1 photo?", and "Delete 1 log?" when they hold
  no photos), with the line "The photos are removed from this trip." when they hold any, and
  Cancel and Delete, Delete in red. Delete applies it in one save of the trip, and waits while the
  trip has work running; Cancel, Escape and back go back to choosing, and do nothing while the
  save runs. A save that fails shows the error and leaves the trip and the choice as they were.
- **What goes.** The chosen logs and their photos leave the trip, and each place one of them was
  at that no log is at any more is removed, with its name, its candidates and its marks, as a
  merge removes the places it empties ("The merged log"); a place another log is still at stays.
  The photos' reduced copies are removed from the trip's folder once the trip is saved
  ([trip-format.md](../trip-format.md), "Deleting photos"). A deleted photo is not remembered:
  importing it again brings it back as a new photo, in whatever log the import puts it
  ([photo-import.md](photo-import.md), "Duplicates").
- **After.** Whether the delete started from choosing or from a log's edit form, choosing or the
  form ends (on a phone with its sheet, so the row of cards is in view), and a note shows for a few seconds over the map, as "Found names
  for 2 places" does, "2 logs deleted" ("1 log deleted"). The current log stays current when it
  was not deleted; otherwise the first log after it that is left becomes current, or the last log
  left when none is after it, and it is in view, on a phone in the middle of the row. A trip with
  no log left shows what an empty trip shows ("Adding to a trip"). A pin card open for a place
  the delete removed closes.
- **From the edit form.** "Delete log", a red text button at the foot of a log's edit form, above
  Cancel and Save, opens the same dialog for that log, counting the photos it has as saved. It
  waits while the trip has work running, while the form saves and while photos being added are
  read, and not for the form's changes: Delete drops them with the log, and the form closes; Cancel goes back to the form as
  it was.
- A delete is not undone. It asks first, and the dialog says how many photos go.

## Groups

A group gathers a run of logs that are parts of one big site under its name, so the timeline
reads "故宫博物院 · 11:18–13:27 · 12 stops · 20 photos" once instead of twelve unnamed points (the
user's decisions, December 2026, from a prototype, after the Forbidden City on Day 5 of a trip to
Beijing became about twelve logs and twenty photos, most at unnamed points). What a group is, and
which logs are its stops, is in [concepts.md](../concepts.md), "Group".

### Making a group

- **Group.** While choosing logs ("Choosing logs"), the bar offers "Group" beside Delete and
  Merge. It waits while fewer than two logs are chosen, while the trip has work running, and while
  a chosen log, or one between them, is already a stop of a group: groups do not hold groups, and
  one is not taken over by another ([concepts.md](../concepts.md), "Group"). In that last case a
  second line under the bar's line says why, "Hall of Supreme Harmony at 11:42 is in 故宫博物院
  already", naming the first such log in the timeline as Merge's line does.
- **The logs between.** A group is one run of logs in time order, so the logs between the first
  and the last chosen are taken in, whether chosen or not. The dialog lists them before anything
  is saved: "Also takes in 3 logs between them", then each by its title and time.
- **The dialog.** "Group N logs", counting the logs between, with a name field and, under it, up
  to six names to pick from, each once: first the names of the stops' places and the points of
  interest their unnamed places were offered, the ones named or offered for the most stops first;
  then what looking up points of interest around the middle of the stops' places finds, nearest
  first, in the language of the place, as "Nearby places" in a log's edit form are found ("Editing
  a log", "Help with the name"). The lookup is made once, when the dialog opens, and its lines
  while it waits, offline, busy or failed are those of "Help with the name". When no stop has a
  place there is no lookup. Picking a name fills the field; the user can still type. A group needs
  a name: "Group" waits while the field is empty or spaces. Cancel, Escape and back go back to
  choosing.
- **After.** "Group" saves the group in one save of the trip; choosing ends, the group's card is
  in view, collapsed, on a phone in the middle of the row, its first stop is current unless a stop
  of it already was, and focus is on the card. A save that fails shows the error and leaves the
  trip and the choice as they were.
- Any logs can be grouped: logs with a place, logs without one, logs with a place to find, logs
  written by hand, logs on more than one day.

### A group in the timeline

- **Its card** stands where its first stop would be, one card for the whole run: the group's
  name and its time, from its first stop's time to the latest end among its stops' times ("Logs in
  the timeline"), "故宫博物院 · 11:18–13:27", how many stops and photos it has ("12 stops · 20
  photos"; "2 stops" without photos), a chevron, and a "⋯" button whose menu holds Rename and
  Ungroup (not offered in the read-only view and the demo, where the card has no "⋯"). On a phone
  the card is the size of a log's card, at the card size chosen ("Layout"), its picture a mosaic of up to four photos: first the group's cover ("A group's own cover"), then
  the covers of stops spread from its first to its last, each stop's cover as its own card would
  show it, the one the user chose or else the rule's ("A log's own cover"), a photo already shown
  skipped; on a desktop it is a card in the list shown like a
  log's, with every photo of the group (see "Opening a group"), starting on the group's cover. A group without photos has no
  picture. There is no row of buttons on the card (the user's decision, December 2026, from a
  prototype); the one "Change cover" button over an open group's large photo is not such a row ("A
  group's own cover").
- **What a tap does.** The chevron expands or collapses the group. A tap anywhere else on the
  card opens the group ("Opening a group"). A long press, or on a desktop a right click or a held
  mouse button, starts choosing logs with none ticked and expands the group, so its stops can be
  chosen; while choosing, the card has no checkbox and a tap on it expands the group. Choosing
  otherwise starts as it always does ("Choosing logs").
- **Expanding.** The chevron shows the stops one by one, and so does opening the group from its
  marker or tag on the map, which expands it ([map.md](map.md), "Selecting a group's marker"; the
  user's decision, December 2026). On a phone, where the
  timeline is a row, it points right ("▸"): its stops slide out to the right of the card in the
  same row, in time order, as their own cards, with a thin line under them, and the chevron, now
  "◂", pulls them back. On a desktop it points down ("▾") on the card's title row, and up ("▴")
  while expanded, with the stops indented under the card and a line beside them (the user's
  decisions, December 2026). Its name for assistive
  technology is "Show 12 stops", or "Hide stops" while expanded. Stops behave as any log's card
  does: on a phone tapping one opens its sheet, on a desktop it is current when clicked, and each
  can be edited, chosen, merged and deleted. Groups are collapsed when the trip opens, and which
  are open is kept while the trip stays open, also when the width crosses between the
  arrangements; it is not saved.
- **The expanded group's name** (the user's decision, December 2026) sits by the day heading,
  not under the stops. On a phone, while the card nearest the middle of the row is the group's
  card or one of its stops, the heading of that day, which stays at the row's left edge, reads
  "● Day 5 Wed 16 Dec · 故宫博物院 ◂ ⋯": the same height and font as any day heading, the
  name in the heading's font at weight 600, then the chevron that pulls the stops back and the
  group's "⋯" menu, each a small icon with a touch target of 44 px. When the middle of the row
  moves off the group, the heading is a plain day heading again. On a desktop, while any stop of
  an expanded group is in view, a second line under the day heading, which stays in view as the
  heading does, reads "故宫博物院 · 11:18–13:27 ▴ ⋯", its chevron collapsing the group and its "⋯"
  the group's menu. Collapsing from the heading or the line brings the group's card into view with
  focus on it, as the chevron pressed is gone. In the read-only view and the demo neither has a "⋯".
- **Opening a group** (the user's decision, December 2026, from a prototype: the whole site seen
  at once, without opening each log). A group opens as a log does: on a phone in the usual sheet,
  on a desktop as its card, which shows it all. It is titled with its name and its time, "故宫博物院
  · 11:18–13:27", and holds every photo of its stops, in time order of its stops and each stop's
  photos in its own order, shown as a log shows its photos (the one shown large with its stop's
  title, its own time and its position, "Hall of Supreme Harmony · 11:42 · 3 / 20", and the
  thumbnails under it), starting on the group's cover, its large photo carrying the "Change cover"
  button ("A group's own cover"). It has no edit control and no stops of its own to tap: the chevron is
  for those. Opened from its card it stays as it was; opened from its marker or tag on the map, its
  card also expands, its current stop's card in view (the user's decision, December 2026). Opening
  it makes its first stop current, unless a stop of it already is, and the map
  frames the places of its stops, clear of what overlaps the map, as opening a trip fits its
  places ([map.md](map.md), "Map and timeline together"); a group none of whose stops has a place
  moves the map no more than opening a log without a place does. The map keeps that frame, fitting it again when the map's space
  changes, until the user moves the map or a log outside the group becomes current. On a phone the sheet closes as a log's does, and is a layer for the
  back button as a log's sheet is ("Layout").
- **The photo viewer.** Tapping the large photo of an open group opens the usual photo viewer
  ("Layout") on that photo, across every photo of the group in the same order, each captioned with
  its stop: on a phone the head shows "Hall of Supreme Harmony · 11:42 · 3 / 20"; on a desktop the
  viewer is titled with the group's name, and the line under it names the stop, its day and date,
  and the photo's time and position. The open group's photo follows the viewer, as a log's does;
  the current log does not. Closing it returns to the open group on the last photo shown, with
  focus on that photo.
- **A stop's marker while a group is open.** Selecting on the map the marker of a place one of
  its stops is at expands the group in the timeline and goes to that stop: the stop becomes
  current and is in view, and on a phone the sheet shows that stop instead of the group.
- **Across midnight.** A group sits in the day of its first stop, its time marked "+1", "+2" when
  it ends on a later date, as a card's is. Its stops stay with it when expanded, with no day
  heading between them, each on a later date marked with its date shift. A day whose only logs are
  stops of a group in an earlier day shows no heading, and is counted, as a day with no logs is
  ("Days").
- **The current log.** A collapsed group's card stands for its stops. On a phone, when it is the
  card nearest the middle of the row, its first stop becomes current, unless a stop of it already
  is; an expanded group's card does the same, its first stop sitting right beside it. The card is marked current while any of its stops is current. The map follows the current
  log as usual ("Following the map"). Anything that shows a stop of a collapsed group in the
  timeline expands the group first, so the stop's own card is in view: a marker selected on the
  map, a visit chosen on a pin's card, a to-do row's words, a merge or a delete leaving a stop
  current.
- **Rename.** "Rename" in the card's "⋯" menu opens a dialog with the name field and the names to
  pick from, as when making it. Save waits while the field is empty; Cancel, Escape and back
  close it. Focus returns to the "⋯" button.
- **Ungroup.** "Ungroup" in the card's "⋯" menu removes the group at once, leaving its stops as
  they were and in view, with focus on the first stop's card, and a note shows for a few seconds
  over the map, "Ungrouped 故宫博物院", with "Undo". Its chosen cover goes with it.
- **Removing stops.** While choosing, when every chosen log is a stop of one group, the bar offers
  "Remove from group" in Group's place, for one stop or more. It saves at once and shows the note
  "Removed 2 stops from 故宫博物院" with "Undo"; choosing ends, with focus on the first removed
  stop's card. The group's stops either side of each removed stop stay groups, each with the same
  name: removing a stop from the middle leaves two groups called 故宫博物院, and a side left with
  one stop leaves that stop ungrouped. Each part records the stops it holds then ("When stops
  change"). A chosen cover stays with the part whose stops hold its photo, and the other part's
  cover follows the rule ("A group's own cover"). Groups left from an expanded group stay expanded.
- **The note and Undo.** Undo puts the groups back as they were before, their names, their
  stops and their chosen covers, expanded or collapsed as they were. The note is the trip page's note, as "Removed from to
  do" is ([photo-import.md](photo-import.md), "No name needed"): a newer note of any kind replaces
  it, and only the latest can be undone. It goes when choosing logs starts, so a stop cannot be
  grouped again before Undo. Undo waits while the trip has work running, and the note stays
  meanwhile: its few seconds count from when the work ends.
- Group, Rename, Ungroup and "Remove from group" wait while the trip has work running. Rename and
  Ungroup also wait while logs are being chosen, a log is being edited or a place added. While a
  stop's edit form is open, its group's chevron does not collapse the group, and while any log's
  edit form is open a tap on a group's card does not open it; on a phone, an open group's sheet steps aside while logs are being chosen.

### A group's own cover

A group's cover (the user's decision, December 2026) is the photo the user chose for it ("A log's
own cover"), while that photo is in one of the group's stops; otherwise it is its first stop's
cover, chosen or by the rule. It shows as the group's marker on the map ([map.md](map.md), "Groups
on the map"), as the first photo of its card, the one an open group starts on, and in sharing as
an image, where one photo stands for the group ([sharing.md](sharing.md), "Step 2"). The other
tiles of its card keep each stop's own cover ("A group in the timeline"). Loading is as for a log's
cover ([photo-import.md](photo-import.md), "Marks in the timeline"): a chosen cover still loading
keeps its place, and one whose copy fails to load gives way to the rule and stays chosen.

- **Change cover** (the user's decision, January 2027, as for a log). The open group's large photo,
  in a phone's group sheet and on a desktop's group card, carries the same "Change cover" button,
  shown and waiting as a log's does; a phone's collapsed group card in the row has none. Its picker
  is a log's, with the group's name under its title: "Automatic" shows the first stop's cover,
  chosen or by the rule, then come every photo of the group in the open group's order, named
  "Photo 5 of 9, Hall of Supreme Harmony, 11:55". A choice is saved at once as an edit of the group
  ([sync.md](sync.md), "Conflicts"), and the group's card, marker and open group follow. On a
  desktop an expanded group's card and its stops' cards each carry their own button on their own
  photo, and the picker's subtitle says whose cover it changes. The picker also closes when its
  group goes.

- **When the photo leaves the group** the group's cover follows the rule again: the photo removed
  in its log's edit form or moved to a log that is not a stop, or its log deleted, removed from the
  group, merged into a log of another group, or moved out of the span by its time
  ("When stops change"). Moving the photo to another stop of the same group keeps it. Ungroup
  removes the group with its cover ("A group in the timeline", "Ungroup").
- **When a group divides**, as removing stops from its middle does ("A group in the timeline",
  "Removing stops"), the part whose stops hold the cover photo keeps it, and the other part's cover
  follows the rule.
- **Groups never combine.** A group cannot be made over a stop of another group, and merging logs
  from two groups makes a stop of only one of them ("Making a group"; "When stops change",
  "Merging"), so no group takes another's cover. Spans kept apart because they would overlap are
  worked out each time ("When stops change"): a cover whose photo counts, for now, only for the
  other group is read as the rule, and dropped as below.
- A group's cover naming a photo not in its stops is ignored and dropped at the next save, which
  is not an edit of the group ([trip-format.md](../trip-format.md), "trip.json").

### When stops change

A group records its stops: the logs it was made with, the chosen ones and those between. Its span
runs from the earliest recorded stop to the latest, wherever their times move, and every log in
that span is a stop ([concepts.md](../concepts.md), "Group"). A log joining is not recorded, and
changes nothing in the trip. When a recorded stop leaves, by the user's hand or because an import
or a clock correction removed its log, it goes from the record; when it was the first or last
recorded stop, the stop next to it inside the span is recorded in its place, so the logs that had
joined stay.

- **A log that comes to lie inside the span joins**: one an import adds, a log added by hand, a
  log split off a stop ("Move to… A new log") that lands between the stops, a log whose time the
  user edits into the span, or one a change of photos, a camera's clock or sync moves there. A
  log that joined this way leaves when its time moves out of the span again.
- **The span moves with its stops.** When an import puts an earlier photo in the first stop, or a
  camera's clock is corrected for photos of the group, the stops keep together and the span
  follows them, taking in whatever log now lies inside it. When the clock of only some stops'
  camera is corrected by hours, the span stretches over everything between, and shrinks back when
  the correction is undone; nothing is recorded meanwhile. A log split off the last stop that lands
  after it is not a stop.
- **A stop leaves by the user's hand**: removed from the group ("Removing stops"), deleted
  ("Deleting logs"), merged away (below), or given a time, in its edit form, with a log that is
  not a stop of the group between it and the group's other stops. A stop corrected by a few
  minutes past the group's end, with nothing in the way, stays and the span follows it.
- **Deleting stops** leaves the group with the rest; it does not split it.
- **Merging** ("Merging logs"). The merged log is a stop of the group whose span its time falls
  in, else of the first group, in time order, that a chosen log was a stop of, and is recorded in
  that group only. So merging across a
  group's edge, on either side, grows the group to the merged log; chosen logs from two groups,
  the end of one and the start of the next, make a stop of the earlier group, and the later one
  loses its first stop.
- **Spans that would overlap**, as only times moving or sync can make, are kept apart: the group
  that starts first, or, starting at the same log, the one with the smaller identifier, ends
  before the other's first stop; its stops after that count for the other group when they lie in
  its span, and for none otherwise. This is worked out each time and recorded nowhere, so it
  undoes itself when the times move back.
- A group with fewer than two stops is not shown; its stops stay as they are. It goes from the
  trip when fewer than two of its recorded stops are left in the trip, as
  [trip-format.md](../trip-format.md), "trip.json", says.

## Following the map

The map shows where the current log happened:

- On a phone the timeline is a row under the map with one card in full view, so scrolling
  chooses: the current log is the card nearest the middle of the row. The row glides freely
  under the finger (the user's report, December 2026: on Android the row felt stuck, stopping
  each time with a card in the middle, where other apps' rows glide). It never snaps to a card:
  a fling keeps its momentum and stops wherever it stops, and nothing scrolls the row after the
  user's own scroll ends. The current log changes as cards pass the middle, without moving the
  row; the map follows the current log once the row stops, not on every card that passes, except
  while logs are chosen ("Choosing logs").
  Scrolls the app makes itself (a marker tapped, a row of the to-do list, an import's frame, the
  cards returning or changing size) still bring the log's card to the middle.
- On a desktop the list sits beside the map with many entries in view, so scrolling the list does
  not change the current log. Clicking a card makes it current. The first log is current when
  the trip opens.
- A row of the to-do list's words make its log current as a card chosen in the timeline does,
  and it stays current while the row of cards scrolls to it, even when it cannot reach the middle
  ([photo-import.md](photo-import.md), "After import").
- When the current log has a place, the map moves to it and highlights its marker and the line
  segment leading to it, as [map.md](map.md), "Map and timeline together", says. Other markers stay as
  they are.
- When the current log has no place, the map keeps its previous position. The user is never left
  looking at nothing.
- When an import's summary opens and the map frames what the import placed, the first log in that
  frame becomes current and the timeline scrolls to it, so the current log is always on the map
  ([photo-import.md](photo-import.md), "After import"). From there, scrolling or clicking moves the
  map as above.
- Selecting a marker on the map scrolls the first log at that place (or the current log, when it
  is at that place) to the middle of the timeline, as far as the timeline can scroll, and makes
  it current. It stays current while the timeline
  scrolls there, even when it cannot reach the middle. The map does not move or zoom for it
  ([map.md](map.md), "Map and timeline together").
- After a loop drawn on the map ticks logs, the first ticked log becomes current and the timeline
  scrolls so its card is the first in view; on a phone it stays current, though not in the middle,
  until the row is scrolled by hand ("Drawing around places").
- The timeline has no separate control for jumping across a long trip; the open question is in
  [open-questions.md](../open-questions.md), "Jumping through a long trip".

The two views should feel like one. On a phone, scrolling the story moves the pin. At any size,
tapping the pin jumps to that part of the story.

## Reviewing imported logs

Logs created by photo import ([photo-import.md](photo-import.md)) arrive in the timeline in time
order like any other. A log holding photos whose place was estimated says how many ("1 of 4
estimated"), and one on the import's to-do list (no place, a time from the file, or at a place to name, without a title of its own) carries a
"to do" mark, until the user deals with it ([photo-import.md](photo-import.md), "Dealing with the
to-do list"), so a freshly imported trip can be reviewed by scrolling it once. Marks come from the
import, or from a time the user set placing a log with no place ([photo-import.md](photo-import.md),
"A time the user sets on a log with no place"), except the mark of a log at a place to name, which is worked out from the place; a log written by hand without a place is a note and is never marked. A log with a place to
find is on the to-do list, but its card says "No point on the map" rather than carrying the mark
([map.md](map.md), "Places without a point").

## Read-only view

A shared trip ([sync.md](sync.md), "Read-only sharing") opens in the same timeline and map, with
editing removed: no editing a log, no choosing a cover of a log or a group ("A log's own cover",
"A group's own cover"), no choosing logs (a long press or a right click on a card
does nothing of the app's own), so no merging, deleting or grouping logs, no changing a group ("Groups"), no renaming a place, no adding places, no import, and the to-do
list, where shown, only for reading. The demo trip is the same. A log still opens to be read on
a phone, and on a desktop the cards and the photo viewer work as usual. Groups show as in the
trip, and expanding and opening them work as usual.
The Share button stays, since sharing a trip as an image saves nothing
([sharing.md](sharing.md)).
Its Settings sheet is the demo's: "Language" and, at phone size, "Card size", with no "Look up
names automatically" (the user's decision, January 2027; [trips.md](trips.md), "Several trips",
"Settings").
Everything else, including the map following the current log, the back button on the to-do list
and a log shown from one of its rows ("Layout"), behaves the same.

## Not in scope

- Filtering or searching logs. Scroll, or use the map.
- Groupings made by the app (by place, by category). Days, and the user's own groups ("Groups"),
  only. The user asked for groups after a trip to Beijing, December 2026: one big site seen stop by
  stop read as a dozen unrelated logs. A group the app suggests after an import is open
  ([open-questions.md](../open-questions.md), "Suggesting a group").
- Statistics (distance, countries, counts).
