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
- The user adds a place by searching for a name, by pasting what a map app shares (a link, or a
  name and address with a link) or a pair of coordinates, or by picking a point on the map. A
  place search cannot find can be written down without a point and found later ("Places without
  a point").
- Selecting a marker shows the place and the logs at it; the timeline scrolls to match.
- A group of logs ([concepts.md](../concepts.md), "Group") shows, zoomed out, as one marker
  with its name and how many stops it has, and, zoomed in, as its stops inside a soft shaded
  outline with its name ("Groups on the map").

## Adding a place

"Add a place", in the trip's add menu, opens one field. The user types or pastes a name, as they
would copy it from Google Maps, or pastes what a map app shares or a pair of coordinates, and
picks or confirms where it is. Confirming adds a log at that place ([concepts.md](../concepts.md),
"Log"), since a place nobody wrote about would not show in the timeline. The new log becomes
current: the timeline scrolls to it and the map pans to it. It is not offered in the read-only
view ([timeline.md](timeline.md), "Read-only view") or the demo, which have nowhere to save.
On a desktop the panel takes the list's place beside the map; on a phone it is a sheet over the
lower part of the map. Something pasted that holds a point goes straight to the confirm step;
coordinates typed by hand are offered as a suggestion to pick, so a half-typed pair does not jump
ahead. While the panel is open, and while the trip has work running ([trips.md](trips.md),
"Deleting a trip"), the add menu waits, so two changes never save over each other.

- **The confirm step** shows the place: its name, the line placing it (a search result's, or the
  address shared beside a link) or else its coordinates, and a marker on the map behind, which pans
  to it clear of the panel, so a point read wrong is seen before it is added. The marker is only a
  preview, the one thing on the map the timeline does not show, and goes with the step; the map
  stays where the preview left it, as after the user moved it. The plain drawing shown without
  WebGL shows the preview too. It asks for:
  - **its name**, when the place is new: the result's or link's name, editable, and may be left
    empty, in which case the place shows its coordinates. A log has no name of its own; the card
    shows its place's. A place the trip already has keeps its name, which the step shows (see
    "The same place is not added twice").
  - **the log's date and time**, a date input and a time input of the browser's own, read in the
    place's own zone (from its coordinates, as a photo's are, else the trip's home zone
    ([concepts.md](../concepts.md), "Time")), with the zone shown beside them. They start at now
    when now falls within the trip (its first log's day to its last's) or the trip has no logs;
    otherwise, as when adding a place after coming home, one minute after the current log ends
    (its last photo, or its own time when it has none), so the new log lands on the day the user
    is looking at without falling inside that visit. A time that does not exist or exists twice on
    that day, at a change of clocks, is read as a photo's is ([concepts.md](../concepts.md),
    "Time").
  - When the chosen time falls outside the trip, the step says how (so many days after its last
    day, so a new day is added at the end; or before Day 1, so the days are numbered again from
    it) and Add becomes "Add anyway". A trip with no logs has no span, and nothing is said.
- **The log is written by hand**: it has no photos and no to-do mark ([photo-import.md](photo-import.md),
  "After import"). Like any log with a place and no photos, it vouches for that place at its
  time in later imports ([photo-import.md](photo-import.md), "Placing photos", "No
  coordinates").
- **The same place is not added twice.** A result with the provider identifier of a place the
  trip has uses that place. Otherwise a point within a few metres (25 m) of one of the trip's
  places uses the nearest, unless both have provider identifiers and they differ, which makes them
  two places. This is tighter than an import's short walk ([photo-import.md](photo-import.md),
  "Placing photos", "Near an existing place"), since the user picked this exact point. The confirm
  step then shows that place's name and, for a match by distance only (not by identifier),
  offers "Add as a new place" instead, for the shop next door to a hotel the trip already has;
  choosing it shows the name field, as for any new place, before Add.
- **Back** on the confirm step returns to the field with what was typed or pasted still in it and
  its suggestions shown again, so another result can be picked; a pasted point is then offered as
  a suggestion rather than going straight back to the confirm step.
- **Nothing is created until the user confirms.** A search with no result, something that cannot
  be read, or Cancel leaves the trip as it was. Adding is work the update notice waits for
  ([trips.md](trips.md), "Deleting a trip"); a save that fails says so and leaves the trip as it
  was saved.

### By name

- Suggestions come from the place search service ("Map provider") while the user types, after a
  short pause, so a search is not sent for every letter. Each suggestion shows the place's name and
  a line placing it (street, town, country). Results should match what the same text finds on
  Google Maps itself, since that is where the user copied it from. Only the latest search's answer
  is shown.
- A search that finds nothing says so, that a full map link or coordinates can place what
  search does not know, and offers to add it without a point ("Places without a point"). A search that fails is an error, shown as one, with
  its details one tap away ([implementation-guidelines.md](../implementation-guidelines.md),
  "Errors").
- Searching is biased toward where the user is likely adding a place, so a common name ("一蘭", a
  chain's branch, "長谷寺" in Kamakura rather than Nara) resolves to the right one: around the
  places of the current log's day, else (when that day has none) all the trip's places, else
  (when the trip has none) the map's current view; the plain drawing shown without WebGL has no
  view to give. When the chosen places, or the view, reach further than about 60 km from their
  middle (a radius), there is no bias, and the next source is not tried:
  the middle of a trip between two cities is countryside, and biasing there ranks worse than not
  biasing. A bias only ranks; a place elsewhere is still found.
- **A near match comes first.** The search service weighs its bias lightly, so an exact name far
  away can outrank the place nearby (a trip in Shanghai, "豫园", and shops of that name in Japan
  listed first). So when there is a bias, suggestions within that same distance (about 60 km) of
  it are shown first, then the rest, each group in the order the answers are joined (next bullet); when near ones would fill
  the list, its last place goes to the best match elsewhere, so a place elsewhere is still found.
  The service is also asked to weigh its bias over about that distance. With no bias, that joined order
  is kept.
- **Traditional and Simplified Chinese find the same place.** The search service knows a place
  by the name its map data gives, often in one script only (Shanghai's Yu Garden is "豫园", not
  "豫園"), while Google Maps finds it from either. So a name with Chinese characters that differ
  between the scripts is also searched for in the other script: its Simplified form when any
  character has one (text mixing the scripts included), else its Traditional form, so at most
  two searches go out. It is converted on the device with a table of common characters; a
  character with more than one Traditional form, such as 后 or 台, is converted only toward
  Simplified. Japanese names written with characters Traditional Chinese shares (東京, 鎌倉) are
  searched in Simplified too, and keep their own answer first. The answers are joined, the typed
  text's answer first, then the other's, a place found by both shown once; when the typed
  text's answer would fill the list, its last place goes to the other's best result, so the
  place known only in the other script still shows. Suggestions wait for
  both answers; one that never comes is given up on as any search is ("Map provider"). When one
  of them fails and the other finds nothing, the search has failed, shown as an error, never as
  nothing found. Japanese forms (桜 for 櫻) are not converted
  ([open-questions.md](../open-questions.md), "Japanese character forms in search").
- Names come in the place's own language, as on the signs there and as people on the spot and
  map apps there use them: 故宫博物院 in Beijing, 京都駅 and 清水寺 in Kyoto, whatever the device's
  language. So do a suggestion's line (street, city, country: "音羽道, 京都市, 日本") and the
  line saying what is at a picked point ("Adding a place"). This follows the user's trips in Beijing
  and Kyoto (December 2026): English names ("Kyoto", "Palace Museum") match neither the signs nor
  what a local or a map app there says. The search service is always asked for the place's own
  names explicitly: left out, it answers in the browser's language preference instead, which on
  most devices is English. Text typed in another language than the place's own, English
  included, may find fewer places this way ([open-questions.md](../open-questions.md),
  "Searching in English for the place's own names"); what a map app shares, and picking a point
  on the map, cover those.
- The place keeps only what it needs: the coordinates of the result the user picked, its name and
  the provider's identifier for it, naming the provider and the object (`osm:W336641107`), so one
  provider's identifiers are never compared with another's ([trip-format.md](../trip-format.md),
  "trip.json"). What the
  provider's terms allow to be kept is in "Map provider". Its source is `search`.
- Searching needs the network. Offline, the field says so and still reads what a map app shares
  and coordinates.

### What a map app shares, and coordinates

What a map app shares is read on the device, with no service asked and no key, online or
offline. A link pasted, alone or inside shared text, is never sent to the search service.

- **Amap (高德地图)** shares its place's name, a kind ("高档型"), its address and a short link, one
  to a line. The name is read from the text and searched for; the address is shown on the confirm
  step but not searched, since full addresses are rarely found ("Map provider"), and the kind is
  dropped. Amap's longer links carry the
  point and are read too: a share link (`uri.amap.com/marker?position=<lng>,<lat>&name=…`) and the
  links a short one leads to (`wb.amap.com/?p=<id>,<lat>,<lng>,<name>,<address>`, `m.amap.com/…`).
  Amap's coordinates inside mainland China (not Hong Kong, Macau or Taiwan) are in China's GCJ-02
  system, not the GPS system the map uses, and are converted on the way in, or the place would
  land a few hundred metres off.
- **Google Maps** shares a short link, sometimes after a name and address. A full link is read
  for its point: the place's own (`…!3d<lat>!4d<lng>…`) before the view's centre
  (`…/place/…/@<lat>,<lng>,17z…`), which may be off the place. A link to a search or to
  directions has no point of a place in it, whatever `@` it carries. The place's name is read from
  the link (`/place/<name>/`, decoded) or the text, but not when it is only the pin's coordinates
  (a dropped pin's `35°00'53.0"N…`).
- **Coordinates**: `35.0147, 135.678`, latitude first, separated by a comma, a space or a semicolon.
  A pair that cannot be a point on Earth (a latitude beyond 90, or a longitude beyond 180) says
  so, and says latitude comes first.
- **A short link** (`maps.app.goo.gl/…`, `goo.gl/maps/…`, `surl.amap.com/…`) holds no point until
  it is opened, which the browser does not let the app do ([open-questions.md](../open-questions.md),
  "Short map links"). When the text has a name, the name is searched for, as if typed; else an
  address alone is. Otherwise the field warns that the link cannot be read here. On a desktop
  it offers to open the link in a new tab and says to copy the full link from the address bar
  once the map has loaded, and paste it back. On a phone, where opening it leads into the map
  app and no full link can be copied, it says to type the place's name instead.
- **Something that cannot be read** (a short link alone, a link with no point, a link the app does
  not read, coordinates not on Earth) is shown as a warning, set apart from the field's ordinary
  notes, so it reads as "this did not work" at a glance.
- **A link the app does not read** (from another map app, or any other site) is not guessed at.
  Pasted beside a name, the name is searched for; alone, the field says the app reads links from
  Google Maps and Amap, and coordinates.
- **A link with no point in it** (an Amap place page that is only an identifier, a Google
  search or directions link, or a Google place link with only an address and Google's own
  identifier, as the app's share leads to) is not guessed at: the field says the link has no position in it,
  and to open the place itself and copy its link.
- A place read from a link or coordinates has the link's name when it carries one; its
  coordinates are the link's. Its source is `manual`, as a point picked on the map is: the user chose that
  exact point.

## Adding a place on the map

The user can also pick the point on the map, which leads to the same confirm step as "Adding a
place", at that point, and so to a log there. Picking needs the drawn base map, since a point
picked on a background with no streets would be a guess: it is not offered on the plain drawing
shown without WebGL, or when the base map's style did not load and the plain background stands
in for it ("Map provider"); if that happens while picking, picking stops and says why. Offline,
where only the areas seen before are kept, an area never seen shows blank, and the user sees it.
Like "Add a place", it is not offered in the read-only view or the demo, or while the trip has
work running. The map's menu is not offered while the "Add a place" panel is open: on its
confirm step the preview pin is dragged instead. The map never rotates (not by a right-drag, a
two-finger turn or Shift and an arrow key), so a right-drag cannot be mistaken for a right-click.

- **From the map**: a right-click, or a long press on a touch screen, on the map (not on a
  marker) opens a small menu at that spot with "Add a place here". A plain click or tap stays
  what it is (closing a marker's card) until a point is being placed ("Picking a point"), so panning never starts adding by accident, and a long
  press that moves pans and opens nothing. The menu is one of the app's menus
  ([trips.md](trips.md), "Several trips", "Menus"): it leans away from the map's edges, clear of what covers the map as a marker's
  card is, and closes on a choice, a tap outside, Escape, a wheel over it, or the map moving;
  after a choice or Escape, focus returns to the map. Choosing it
  opens the confirm step at that point; Back from there goes to an empty field.
- **From the panel**: "Pick on the map", in the "Add a place" field step whatever the search
  found. The panel steps aside (on a phone, it shrinks to one line, "Tap the map where it is", with Cancel), and the next
  tap on the map picks the point, opening the confirm step with the red preview pin there; the
  confirm step is this flow's confirming, and nothing is added until "Add" ("Picking a point").
  A tap on a marker picks that place, adding another visit to it,
  with no offer of a new place, since the user chose that place.
  Cancel or Escape stops picking and returns to the field as it was. Whatever was typed or pasted
  is kept: when the place is new, a name read from it becomes the place's name, and an address
  shared beside a link stays the line.
- **What is there**: once a point is picked, the confirm step asks the reverse-geocoding service
  what lies within about 50 m and shows the nearest thing with a name (an address or a building
  with none is passed over) ("Near 嵐山烏冬, 宇多野嵐山山田線,
  京都市, 日本", its line as a search suggestion's), with "Use this name" to take its name, and only
  its name: the place stays hand-placed and keeps no identifier from the lookup. The name field
  stays as it was until the user takes it, since in a busy street the nearest name is often the shop next door. Only the latest
  answer counts. Nothing within 50 m, or offline, shows only the coordinates. A failed lookup
  says so quietly, with its details one tap away ([implementation-guidelines.md](../implementation-guidelines.md),
  "Errors"), and does not stop the user adding the place. When the point uses a place the trip
  already has, what is there is not asked: that place's name is shown.
- A place picked on the map is hand-placed (`manual`), distinct from a searched one, so a later
  look can tell which were exact.
- Pasting coordinates stays the way to place a point without a pointer.

### Picking a point

The one rule for every place the user picks a point on the map: "Pick on the map" in "Add a
place", "Pick a point on the map" in the edit form's Move ([timeline.md](timeline.md), "Editing a
log") and in a to-do row's "Give it a place" ([photo-import.md](photo-import.md), "Dealing with the
to-do list"). A tap that left no mark gave no way to see which point was tapped (the user's report,
December 2026), so the tapped point always shows before it is used.

- **A tap shows the pin at once.** A tap on the map, not on a marker, puts the red preview pin
  ("Moving the preview") at that point straight away, and the step says which point it is.
- **Another tap moves it**, and so does dragging it on the drawn map; a tap on the pin itself
  leaves it where it is. Neither moves the map, except that a point tapped so close under the bar
  that its pin would stand behind the bar brings the map down just enough to show the pin. A quick
  second tap moves the pin and does not zoom: the map's double-tap zoom is off while a point is
  being picked.
- **Nothing is used until the user confirms.**
  - In the edit form and the to-do list, the bar over the map, "Tap the map to pick a point" with
    Cancel, shows the point once tapped: its coordinates ("35.017416, 135.676578"), with "Use this
    point". A point within a few meters of one of the trip's places that has a log is that place
    ([timeline.md](timeline.md), "Editing a log"): the bar says "At <name>", or "At the place at
    <coordinates>" for one with no name, with "Use this place". Using it gives the form the point,
    as before, or saves the to-do row. The bar's words are read out as they change. The bar keeps
    one height, its words on one line (a long name is shortened), so it never grows over a point
    just tapped below it.
  - In "Add a place", the tap opens the confirm step at that point, with what is there ("What is
    there"); nothing is added until "Add". On that step a tap on the map moves the pin, as a drag
    does, once the point is the user's own: a point picked on the map (from the panel or "Add a
    place here") or dragged. A search result's, a pasted point's or a marker's pin is not moved by a
    stray tap until it has been dragged, so an exact point is not lost to a tap meant for panning. The map's
    double-tap zoom is off while a tap moves the pin.
- **A tap on a marker means that place.** In the edit form and the to-do list it becomes the choice,
  shown by the pin on that place and "At <name>" with "Use this place"; it is not used before that,
  since on the to-do list using it saves. A later tap or drag replaces it. In "Add a place"'s field
  step, as before, it picks that place; on the confirm step it opens the marker's card, as anywhere.
- **Cancel, Escape and back** stop picking and leave no pin and no change: the form or list comes
  back as it was.

### Moving the preview

On the confirm step, whatever the point came from, the red preview pin can be dragged on the
drawn map to put the point exactly (the plain drawing shows it but does not drag it). The map
does not move for it. Moving it keeps what the user entered: the name, the date and the time (the
zone shown follows the new point). The point is then the user's own: the place is `manual` and
keeps no provider identifier, since it is no longer that result's point, and the line becomes
the new point's coordinates. "What is there" is asked again for the new point, and the reuse
check ("The same place is not added twice") runs again: a choice of "Add as a new place" holds
while the new point still matches the place it was made against, and is offered afresh when the
point now matches another; a name typed is never dropped, and shows again with the new place. The
date and time keep the values shown and are read in the new point's zone. Back after a move returns to the field and forgets the moved point. While the place is
being saved the pin does not move.

## Places without a point

A place the search cannot find, such as a stall, a small shop or a place known only by a guide's
name, can still be written down, and its point found later, many at once, with an AI assistant
that searches the web (the user's decisions on the prototype, December 2026).

### Adding a place without a point

- **"Add without a point"** is offered in "Add a place" whenever the field holds a name and
  nothing to pick was found: a search that finds nothing, a search that failed, offline, and a
  link with no point in it whose text carries a name. A short link alone, a link the app does not
  read and coordinates not on Earth hold no name, so it is not offered for them. It opens a step
  like the confirm step, with no point and nothing on the map: the name (what was typed, or the
  name read from what was pasted; required), an area ("Town or district, so it can be found",
  optional, prefilled with an address shared beside a link), and the log's date and time, which
  start as the confirm step's do and say "Add anyway" in the same cases. With no point to read a
  zone from, they are read in the trip's home zone, shown beside them. Back and Cancel are as on
  the confirm step.
- Confirming adds a hand-written log with a **place to find**, its name and area, and no place.
  It becomes current; the map keeps its position, as for any log without a place
  ([timeline.md](timeline.md), "Following the map"). A log has a place or a place to find, never
  both ([concepts.md](../concepts.md), "Invariants").
- The log's card and sheet show the name to find where a place's name would be, with "No point on
  the map"; it has no pin, and a day heading's places do not count it. The edit form's Place shows
  the same and Move works as for any log: giving the log a place, by any means, drops its place
  to find ([timeline.md](timeline.md), "Editing a log"). Correcting a place to find's name or
  dropping it is for later ([open-questions.md](../open-questions.md), "Correcting a place to
  find").
- **On the to-do list**, in its own group "Places to find" ([photo-import.md](photo-import.md),
  "Dealing with the to-do list"). The group starts with "These places have a name but no point on
  the map, so they are not on it yet." and "Find points with an assistant". Each row is a place to
  find: logs whose places to find have the same name and area, ignoring case and spaces at their
  ends, are one row, so a place visited twice is found once. A row shows the photos of its logs
  (one blank tile when they have none), its first log's day and time, the name, the area when
  there is one, and "No point on the map". Rows run in the order of their first logs. Each row offers "Give it a place", as the
  "No place" group's rows do ([photo-import.md](photo-import.md), "Dealing with the to-do list"),
  for a user who knows where it is: the choice applies to every log of the row and drops their
  place to find. The heading counts rows ("Places to find · 6"); each log counts in the to-do count as its photos, or as one
  when it has none, as any log on the list does. The card carries no "to do" mark: "No point on
  the map" already says it.
- In the read-only view and the demo, the group shows for reading, without its button.

### Finding points with an assistant

- **The sheet** "Find points with an assistant" says that an assistant with web search, such as
  Claude, ChatGPT or Gemini, can look the places up, and that every point it gives is checked on
  the map before it is used, since an assistant can make up a plausible one. It lists the places,
  "name · area" and the first log's date, and shows the full text that is copied, in a box
  titled "Everything that leaves the app", with the line: "Whoever runs the assistant you paste
  this into (Anthropic, OpenAI or Google) sees exactly this and nothing else from the trip: no
  photos, no coordinates, not the trip's name." It offers "Copy list and instructions", "I already
  have an answer or a file", and Close.
- **The text** is instructions and one line per row, `id | name | area | date`: the id is the row's first log's identifier, so an answer pasted later still finds its row while that log
  is still the row's first (else the answer falls back to the name); an absent
  area is left empty; the date is the first log's local date (`2026-10-20`). The instructions ask
  for a JSON array, one object per line: `{"id", "name", "lat", "lng", "found", "source", "sure"}`,
  with `name` the name of the place it found, `lat` and `lng` null and `found` false when the place
  is not found, `source` the page the point came from, and `sure` false when the assistant is not sure it is the right place, and nothing
  made up.
- **Copying** puts the text on the clipboard and says "Copied. Paste it into your assistant, then
  come back with its answer.", leading on to adding the answer. Where the browser cannot copy, or
  copying fails, it says to select the text in the box and copy it; the box's text can always be
  selected.
- **Adding the answer**: a box to paste the assistant's reply into, or "Choose a file…" for the
  assistant's JSON or Google Takeout's saved places (`.json`, `.geojson`). What was read is said:
  how many points were found, how many places the answer says were not found, and how many
  answers matched no place still to find. "Check N points" starts the check, and Back returns to the list. A file that cannot be
  read says "That file couldn't be read."
- **Reading an answer** is tolerant: the array may be wrapped in prose or a code fence. An answer
  matches a row by its id, else by its name when exactly one row has that name. Of two answers for
  one row, the first counts. A point not on Earth, or `found` false, or `lat` null, is not found.
  `sure` missing counts as sure, and a missing `source` shows as "none given". The app's own list
  pasted back holds no points. Text with no array, or an array of nothing the app reads, says
  "No list of points found in this answer."
- **Google Takeout's saved places** are a GeoJSON feature collection: each feature's point is its
  coordinates (longitude first), its title is `properties.Title` or `properties.location.name`.
  A feature matches the rows with the same name, ignoring case and spaces at its ends, the first
  feature of a title counting. A point at 0, 0 is none (Takeout writes that for a place it keeps
  no point for). Its source reads "Google Maps saved places", and it carries no sure or unsure
  tag. The file is the user's own export, not content from Google's place service, so the terms
  in [open-questions.md](../open-questions.md), "Google Maps terms of use", do not apply.
- **The check** goes through the found points one at a time, "1 of 5". The map shows the point as
  the red preview pin of "Add a place", and the sheet shows the place's name and area, "Found:" the name the answer gives (Takeout's title for a Takeout point; "no name given" when the
  answer has none, never the row's own name), "Source:" its source, "Assistant sure" or "Assistant
  unsure", and the trip's nearest place with how far it is ("120 m from Arashiyama Station"), so a
  point far from the rest of the trip stands out; a trip with no places shows no such line. The
  pin can be dragged to put the point exactly, as in "Moving the preview" (the plain drawing shows
  it but does not drag it). **Accept** keeps the point where the pin is and **Skip** leaves the
  place to find as it is; each moves on to the next.
- **Nothing is applied until the end.** After the last point the accepted ones are saved at once,
  in one write: each accepted row becomes a new place with the row's name, `manual`, since the
  user confirmed that exact point, and every log of the row moves to it, its place to find
  dropped and its place counted as set by the user, so it vouches for the place in later imports.
  The area is not kept. A log whose time's zone came from the trip's home zone keeps its date and
  time as the clock showed them, now read in the zone at the new point, since that is what the
  user typed; a time the user set in another zone is kept as it is. It is always a new place, even
  a few metres from one of the trip's places, unlike "The same place is not added twice": an
  assistant's point is rarely exact, and merging it with a nearby place is for later
  ([open-questions.md](../open-questions.md), "Telling two places apart a short walk from each
  other"). The sheet then says how many places were added and how many are still to find, with
  Close. Not found and skipped places stay on the list, to try again.
- Closing the sheet during the check applies nothing; while the accepted points are being saved,
  neither Close nor Escape closes it. Checking waits while the trip has work
  running; a save that fails says so and leaves the trip as it was saved.
- The sheet is a sheet over the lower part of the map on a phone, and takes the list's place on a
  desktop, as "Add a place" does. It is not offered in the read-only view or the demo. While it is
  open the trip waits as it does while "Add a place" is open: the add menu, the phone's "+", Edit
  and the to-do list are not offered, so the check's save never overwrites another change; and
  saving it is work the update notice waits for ([trips.md](trips.md), "Deleting a trip").

## Editing a place

- Name and coordinates are editable. Dragging a marker moves the place.
- Moving or renaming a place affects every log that references it ([concepts.md](../concepts.md)).
- A single log is moved to another place from its edit form's "Choose a place", which has this
  page's search field at its top (the user's decision, January 2027): a name searched for, what a
  map app shares or a pair of coordinates, each offered as a suggestion, then "Pick a point on the
  map" and the trip's places ([timeline.md](timeline.md), "Editing a log", "Searching for the
  place to move to"). A suggestion is the trip's place when "The same place is not added twice"
  says it is, else a new place made on Save.
- Renaming is offered on the pin card ("Rename", saved at once) and in a log's edit form
  ([timeline.md](timeline.md), "Editing a log"). It says how many logs it renames the place in. An
  empty name leaves the place unnamed, shown by its coordinates, and on the to-do list to be named
  when photos are at it. A rename keeps the place's source, and the app only ever names a place
  that has no name (an import only a place it made), so it never overwrites the user's. Naming a
  place takes it off the to-do list and drops its candidates ([photo-import.md](photo-import.md),
  "Dealing with the to-do list"); moving the place drops the candidates too, since their
  distances were from where it was, and leaves it on the list without them, to be looked up again
  (by the app only while "Look up names automatically" is On, [timeline.md](timeline.md), "Looking up
  names automatically"). Not
  offered in the read-only view or the demo, while the trip has work running, or while a log's edit
  form is open.
- The pin card of a place with no name offers "Open in maps" beside "Rename", which opens the
  place's point in a map app as the to-do list's does ([photo-import.md](photo-import.md),
  "Dealing with the to-do list", "Name places"), so the user can read its name there and come back
  to "Rename". Like "Rename" it is not offered in the read-only view or the demo, or while a log's
  edit form is open; unlike it, it does not wait while the trip has work running, since it changes
  nothing in the trip.
- The log's edit form also helps with the name while Rename's input is open: "Nearby places" and
  "Open in maps" under it ([timeline.md](timeline.md), "Editing a log", "Help with the name"). The
  pin card's Rename has no such row.
- A place left with no logs, after its logs moved to other places, stays in the trip but, as on the
  map, is not offered when choosing a place for a log. Merging logs at different places and deleting logs are the
  exceptions: a place they leave with no logs is removed ([timeline.md](timeline.md), "Merging
  logs", "Deleting logs").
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

## Groups on the map

A group ([timeline.md](timeline.md), "Groups") is a big site seen stop by stop, so from afar it
reads as one thing and from close up as its stops (the user's decision, December 2026, from a
prototype).

- **Zoomed out**, while the places of its stops would fit within about three markers' width on
  screen, across and down, and the map is zoomed out further than street level (zoom 17, the zoom
  opening the group reaches at most, below), the group shows as one marker at the middle of those places, in place of their
  markers: a rounded square, not a round pin, showing the group's cover (its card's first photo: the photo the user chose for
  the group, else its first stop's cover, [timeline.md](timeline.md), "A group's own cover")
  and ringed in its first stop's day's color, with a tag under it giving its name and its stops,
  "故宫博物院 · 12", counted as its card counts them, stops without a place included. The tag is drawn above place pins, so a pin
  beside the group never covers it. A tap on the tag opens the group as the marker does, unless a
  place's pin lies under that very point: that pin gets the tap, so those pins stay tappable (the
  user's decision, December 2026).
  The marker is drawn above place pins, so a pin lying on it never takes a tap meant for the
  group; a place under it is reached by zooming in or from its card (the user's decision, December
  2026). The current log's pin is the one exception: it is drawn in front of every other marker,
  group markers and their tags included, so the log just made current is always seen (the user's
  decision, January 2027: a current log under a group's marker could not be found).
  Its middle is
  the middle of the box around the places it stands for, taken across the date line as the map
  fits places ("Map and timeline together"). It is told apart from a place's visit count, a small round badge on a round pin, by its
  shape and by the name beside the number. Its name and count are the marker's name for a screen
  reader. The route is simplified with it: the places it stands for count as one point at the
  marker, so the line comes in to it and goes out once, and lines between those places are not
  drawn; a line to a place that keeps its own marker (below) is drawn to that marker as usual.
  Only lines that meet the group's point are merged where they repeat; other repeated lines stay,
  each in its day's color.
- **Zoomed in**, past that, the stops' own markers show with the route between them, as any
  places do, and around them a soft shaded outline, the smallest shape that wraps the places of
  its stops with room for their markers inside, in its first stop's day's color, its name written along
  its top. Two stops at one place make a round outline.
- **Selecting a group's marker**, or its tag, opens the group, as tapping its card does
  ([timeline.md](timeline.md), "Opening a group"), and also expands the group's card in the
  timeline, so its stops' cards show (the user's decision, December 2026, replacing the card
  staying collapsed): its first stop becomes current, unless one already is, the timeline scrolls
  to that stop's card, and the map frames its stops' places,
  clear of what overlaps the map, so its stops and its outline show: the frame goes no closer
  than street level, where a group always shows its stops. A group opened from its marker shows
  its stops while it is open, however close together they are on screen, and shows as one marker
  again once the user goes to a log outside it or zooms out (the user's decision, December 2026):
  on a phone the map strip above the sheet is about a third of the screen, too short on a short
  phone to frame the outline at a zoom where the stops spread apart. The group collapses again as
  any expanded group does, by its chevron. It opens no pin card. This is the one time the map zooms in for a tap: the user asked to see inside. While a
  log's edit form is open or logs are being chosen, selecting the marker does nothing, as a tap on
  the card does then ([timeline.md](timeline.md), "A group in the timeline"), and it does nothing
  while a panel (adding a place, the to-do list) stands in for the timeline, where the group's card
  is not shown. While a point is being picked ("Adding a place on the map"), every group shows its
  stops at any zoom, so each of its places can be tapped and picked. Selecting a stop's
  marker while the group is open goes to that stop ([timeline.md](timeline.md), "A stop's marker
  while a group is open").
- **A place visited inside and outside a group.** A place with any log that is not a stop of the
  group, a stop of another group included, keeps its own marker when the group shows as one, and
  its visit count counts all its logs, as before. The group's marker stands only for places whose
  logs are all its stops; a group with no such place has no marker of its own, and shows its
  outline when zoomed in. A stop at a place that keeps its own marker is shown by that marker: it
  carries the halo when that stop is current, and the line runs to it.
- **Stops without places or photos.** Only stops with a place count: a group none of whose stops
  has a place has no marker and no outline, and one whose stops are all at one place shows as one
  marker in that place's, with a round outline when zoomed in; selecting it frames that place as
  closely as the stops show. A group without photos has a blank marker, as a place without photos
  does.
- **The current log.** When the current log is a stop of a group shown as one marker, that marker
  carries the current log's halo and thicker ring, is drawn in front of every other marker as the
  current log's pin would be, and pulses where a place's marker would, and the line leading to it
  is highlighted, whichever of its stops is current. When the map pans to a
  stop, it pans to its place, as for any log, at the zoom it already has.
- **A pin card** open on a place whose marker becomes part of a group's marker goes, as when its
  place has no marker any more ("Map and timeline together"). The card stays above group markers,
  outlines and their names; outlines lie under the route and every marker.
- Groups with the same name, as removing a middle stop leaves ([timeline.md](timeline.md),
  "Removing stops"), are separate groups on the map too.
- The plain drawing shown without WebGL ("Map provider") draws every place, as before, and no
  group.

## Map and timeline together

While logs are being chosen, a loop drawn on the map ticks the logs of the day being viewed whose
places are inside it ([timeline.md](timeline.md), "Drawing around places").

The map and the timeline are two views of the same ordered logs:

- Selecting a marker highlights that place, scrolls the timeline to the first log at it (or to
  the current log, when that is one of its visits), and shows a small card above the marker:
  the day and date of that log and the place's name. The
  map itself stays where it is: the marker was already in view where the user tapped it.
- The card is above everything else on the map: every other marker, the route and its arrows, so
  a pin near the selected one never covers the card or takes a tap meant for it. It is still
  below what floats over the map (the title, the tools, the cards, a sheet, a menu).
- The card closes when the marker is selected again, the map is tapped outside it, or the map
  is moved: by hand (a drag, a pinch, a wheel, a double tap, a key on the map) or to show
  something else (a log made current from the timeline that pans or flies to its place, an
  import's frame, a preview while adding a place). Selecting another marker moves the card to
  that marker rather than only closing it. Nothing else closes it, and nothing the card itself
  does: choosing a visit leaves the map where it is; keys pressed in the card are the card's, not
  the map's; the map keeping its view when its size changes (the window resized, or the phone's
  sheet opening or closing) or when places are added or changed leaves the card above its marker; a log made
  current whose place is already at the centre moves nothing. When its place has no marker any
  more (it was removed, or its last log moved away), the card goes with it.
- The card is a layer for the back button ([timeline.md](timeline.md), "Layout"): back closes it
  and the trip stays. It is the top layer while it is open: anything else that opens over the
  trip (choosing logs, drawing around places, a form, the photo viewer, the to-do list, a camera clock's
  dialog, an assistant's sheet, a point being picked) closes it as it opens, and so does opening
  "Add a place", which takes the map over. A log's sheet on a phone is the exception: it only
  shrinks the map to a strip, and the card stays above its marker there, with its place's name
  inside the strip; back then closes the card first, then the sheet. Choosing "Rename" on the card closes it as the
  rename dialog opens, so back never closes a card hidden under that dialog. A card opened over a
  layer that is already open (a desktop edit form, a log's sheet) closes first on back, then that
  layer.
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
  clicked on a desktop) or from a row of the to-do list ([photo-import.md](photo-import.md),
  "After import"), pans the map to put its place at the centre of the map's visible area, clear
  of what overlaps the map (the header, the cards, a sheet), at the zoom the map already has, as
  a travel app's map does: the trip stays in view around it and nothing zooms in by itself. This
  holds for a place already in view too (the user's decision, January 2027, replacing leaving a
  place well in view where it was). A place far off screen is reached with a flight that eases
  out and back in to the same zoom. A log the app makes current itself (an import's or a group's
  frame, a loop drawn around places, merging, grouping, editing or deleting logs) moves the map
  only when its place is out of view, so the frame the app has just set stays. While logs are
  chosen, the map stays still as the cards are scrolled, so a loop is drawn over the view the user
  set (the user's decision, January 2027; [timeline.md](timeline.md), "Choosing logs").
- The move is an animation the eye can follow, longer for a longer way, up to a couple of
  seconds, and it stays even when the device asks to reduce motion, since it only pans. On
  arriving, the place's marker pulses once, except when the device asks to reduce motion.
- The current log's marker stands out: a thicker ring and a stronger halo in its day's color,
  drawn in front of every other marker ("Groups on the map"). Other markers stay as they are. The segment leading to the current log is highlighted (for a
  place visited twice, the segment to this visit). A log without a place leaves the map where it
  is.
- Panning or zooming by hand is kept until the current log changes, or an import's summary
  frames what it placed ([photo-import.md](photo-import.md), "After import").
- When a place is added by "Adding a place", the map refits every place only while it still shows
  every place; once the user, or a preview, has moved it, it stays where it is. An import frames
  what it placed instead ([photo-import.md](photo-import.md), "After import").
- Opening a trip fits every place in view, clear of what overlaps the map, as closely as that
  allows: the outermost markers, whole with their visit count, just clear of the title and of the
  cards, and of a button in a corner (the to-do list's, "+") only where a marker would lie under it
  (the user's report, January 2027: the fit left about a zoom level of empty map). When the map's space
  changes (the window is resized, the phone sheet opens, the phone's card size changes, or choosing
  logs starts or ends), the current log's place stays in view. On a phone, while logs are chosen,
  what the map keeps clear is the cards and the choosing bar over them, by the bar's measured
  height, at every card size, so no pin stands behind the bar (the lasso report, December 2026:
  after a size change, starting to choose left pins under the bar). While the map still shows every place (nothing flown to, nothing moved by hand), it
  refits every place; otherwise it stays where it is.
- A trip that crosses the date line, or the 0° meridian, fits as one piece and its lines take the
  short way round.
- Neither view ever shows a place or log the other cannot, except the preview of a place being
  added ("Adding a place").

## Map provider

Four roles, each behind a small interface of its own and replaceable on its own
([implementation-guidelines.md](../implementation-guidelines.md), "Structure"): the **base map**
(the streets and labels under the markers), **place search**, **points of interest near a
point** ([photo-import.md](photo-import.md), "Placing photos") and **reverse geocoding**. A trip
never depends on which service drew it.

- **The base map needs no key.** By default it is OpenFreeMap's map, drawn in the browser with
  MapLibre GL JS. OpenFreeMap's public service has no usage limits, needs no registration, keys
  or cookies, and promises nothing about staying (checked December 2026). The attribution it
  asks for is shown on the map at every size; on a narrow map it starts folded behind
  the map's attribution button, one tap away.
- **Labels in the local language.** Labels on the map (places, roads, points of interest, water)
  show each thing's own name, as on the signs there, whatever the device's language; a thing with
  no name of its own in the map's data shows its name in Latin letters, else in English. The
  language of labels and of the names looked up (place search, what is at a point, points of
  interest) is one choice, made in one place for the whole app; today it is always the place's
  own ([open-questions.md](../open-questions.md), "Another language for place names").
- **Markers and lines never need the network.** They come from the trip. When the base map
  cannot load (offline with nothing kept, or the service failing), the map shows a plain
  background with every marker and line. A failure while online, of the style or of the map's
  data, is an error, shown as one. A browser that cannot draw the map at all (no WebGL) shows the
  plain drawing and says so; that drawing marks every place and joins them in log order with one
  line, without day colors, direction, the highlighted segment or a marker's card.
- **Kept for offline.** The base map already seen is kept up to a bounded amount, which
  OpenFreeMap's terms allow (checked December 2026) ([platform.md](../platform.md), "Working
  offline"). A service with a stricter policy is not cached this way.
- **Lookups kept on the device** (the user's decision, January 2027, after a survey of how apps
  on free OpenStreetMap services go easy on them: StreetComplete, Nominatim's usage policy and
  Photon's fair use are the models). The app keeps what the points-of-interest and city lookups
  answered, and answers from it before it asks again, so the same photos imported into another
  trip ask nothing. Kept answers are used by any trip on the device.
  - **Nearby places** are kept for 30 days: each answer for its exact point (to about 0.1 m), and,
    when the answer holds everything in its 100 m circle, the circle too. Such a circle answers any
    point within 25 m of its centre, distances and the 75 m cut worked out on the device as a
    service asked at that point would. Photon's circle holds everything when Photon returned at
    most 15 things, under its 20 by a margin. Overpass's holds everything. From another point a way
    or relation is measured to the box around it, 0 m inside it and else to its edge (the user's
    decision, January 2027: preload runs of stops). So every thing whose outline is within 75 m of
    the point is in a kept answer, no farther than its outline; it may be given nearer, and a point
    inside an area's box but outside its outline gets the area at 0 m, which only adds a candidate.
    A point asked about again gets the answer it was given. A circle is not reused when it holds an
    area found as one the point lies in, which comes with no shape, or when a thing in its answer
    came with neither a point nor a box. Places asked about together that one circle would answer
    are asked about once.
  - **Preload at import** (the user's decision, January 2027: preload runs of stops). Before an
    import names its places, Overpass is asked about the stops close together. The stops are the
    points the import is to look up, in the order visited; consecutive ones under 150 m apart form
    a run, and only runs of 2 or more are sent, so a lone stop is looked up as without a preload. A
    run's stops that nothing kept answers are sent, joined by a line only where consecutive ones
    are under 150 m apart and otherwise each as a point, up to 25 to a query, one query after
    another, a run cut there going on in the next. A query makes one search along each line for
    what is within 100 m of it, asking for each thing's point or box rather than its shape, and not
    for the areas a stop lies in, so that it answers in time in dense places. An area whose edge is
    farther than 100 m from the line is not found. The answer is split on the device into a 100 m
    circle for each stop, which is kept, so the stop is then named on the device and Photon is not
    asked about it. The whole preload has about 8 seconds:
    each query asks Overpass to finish within the whole seconds left less one, 7 at most, and none
    is sent with under 2 seconds left. The first query that fails, is busy, does not answer or runs
    out of time ends the preload, with no error: its points and those not yet sent are looked up
    as without a preload, and nothing is kept of what failed. Only an import preloads: the to-do
    list, "Look up again" and opening a trip do not.
  - **Cities** ([sharing.md](sharing.md), "Cities") are kept 60 days for each cell of about 11 m.
    "No city there" is an answer too, as "nothing nearby" is.
  - Searches and "what is there" at a point are not kept. A busy service, one that does not
    answer and any failure are never kept.
  - **Asking afresh.** "Look up again" ([photo-import.md](photo-import.md), "Look up again") and a
    second tap on "Nearby places" ([timeline.md](timeline.md), "Help with the name") forget what is
    kept for the point, and any circle holding it, and ask the service.
  - A kept answer sends nothing and takes no turn in the pace of asks ("Asking for many places at
    once"). While "Look up names automatically" is Off the app makes no lookup on its own, so
    nothing kept is read for one.
  - It is a cache on this device only, at most 1000 answers of each kind, the oldest dropped
    first: never synced or exported ([trip-format.md](../trip-format.md), "Where the folders
    live"). Each answer records the trips that asked, and goes when the last of them is removed
    for good ([trips.md](trips.md), "Deleting a trip"). One that cannot be read or written is
    passed by and the service asked, with no error, since nothing of the user's is lost: the one
    exception to "An error is shown as itself"
    ([implementation-guidelines.md](../implementation-guidelines.md), "Errors"). Clearing it as a
    trip is removed does fail aloud. The read-only view and the demo neither read nor write it.
- **What is sent.** Drawing the map asks the base-map service for the area in view: opening a
  trip shows its region, so the service learns that region, the device's IP address and the
  app's address. A trip route shared as an image asks for the areas around its ticked places in
  the same way ([sharing.md](sharing.md), "Trip route"). A search sends the text typed, at each pause in typing so partial text too, and its form in
  the other Chinese script when it has one ("By name"); the
  point it is biased toward and how widely to weigh it, which is the middle of the current log's day's places (else the
  trip's, else the map's view, "Adding a place") and so tells the service roughly where the user
  was, or no point when the places spread wider than a city; and the language asked for; with the
  device's IP address and the app's address. Once a point is picked on the map, or the preview
  moved, the app asks what is there, as part of that picking: that sends the exact point where
  the user is putting the place, the language asked for and how far to look, with the same
  addresses. An import, before it names its places, sends Overpass the stops close together: of the
  points it is to look up, in the order visited, those in a run of 2 or more consecutive ones under
  150 m apart that nothing kept answers, joined as a line along each run, up to 25 to a query, with
  how far to look and the kinds of place looked for, without the language ("Lookups kept on the
  device"; the user's decision, January 2027: preload runs of stops). A lone stop is not sent to
  Overpass then. These are points of the lookup described next, and Photon is then asked only about
  the points Overpass did not answer. After a photo import, looking up names for the places it made
  ([photo-import.md](photo-import.md), "Placing photos") sends each new place's point (taken from
  the user's photos), and, to keep places a short walk apart (photo-import.md, "Places a short walk
  apart"), the point of each visit it put at an existing place and that place's point when its
  nearest point of interest is not already known, even when the import made no new place; how far to look, the kinds of place looked for and the language asked
  for, with the same addresses, to Photon (komoot's), one point to a request; when Photon fails,
  is busy or does not answer, the same points, how far to look and the kinds looked for go to
  Overpass, several places to an ask, without the language ("Points of interest need no key"). Whichever answers learns where those photos were
  taken. Looking up names on the to-do list sends the same for the places it asks about, and
  "Nearby places" in a log's edit form the same for that one place, and naming a group
  ([timeline.md](timeline.md), "Groups") the same for the middle of its stops' places.
  While "Look up names automatically" is Off ([timeline.md](timeline.md), "Looking up names automatically"; the user's
  decision, January 2027) the app sends no point for the names of new places, to keep places apart, or for places on the
  to-do list unless the user asks with "Look up again"; searches, "what is there" at a point
  picked, "Nearby places", a group's name and a shared image's cities send what they did.
  A lookup of points of interest sends the point and asks for everything within 100 m of it,
  whichever service answers. A lookup answered from what the device keeps sends nothing ("Lookups
  kept on the device").
  Sharing a trip as an image ([sharing.md](sharing.md), "Cities") looks up the city of each place
  ticked to be shared: that sends the place's point and the language asked for, one point to a
  request, to Photon, at the pace of the other one-point lookups ("Asking for many places at
  once"), with no names and no photos. Nothing
  else about the trip is sent by the app itself; the lists copied for an assistant leave only
  through the user's own paste ("Finding points with an assistant";
  [photo-import.md](photo-import.md), "Naming places with an assistant", whose list holds
  coordinates and times). What a map app shares, and coordinates, are read on the device and
  sent nowhere.
- **A service that does not answer** is given up on after about 8 seconds, and that counts as a
  failure; looking up names on the to-do list ("Asking for many places at once"), and "Nearby
  places" in a log's edit form ([timeline.md](timeline.md), "Editing a log"), wait about 30
  seconds for Overpass, a little longer than the 25 it asks Overpass to finish within, so the app
  never gives up on an answer Overpass is still allowed to send (after a trip of 28 places in
  Japan kept saying the service "didn't answer", December 2026); each of its requests to Photon
  waits about 8 seconds. An import's own lookup, which its summary waits for, keeps the 8 seconds
  in all, Photon and any fallback to Overpass together, so a slow or unreachable service never
  holds the summary back by more than that, except for the preload before it ("Lookups kept on
  the device"), made only when stops lie close together, which may keep the summary waiting up to
  about 8 seconds more (the user's decision, January 2027: preload runs of stops). In that lookup,
  a Photon that does not answer uses the whole 8 seconds and
  Overpass is not asked, and only a Photon that fails or is busy sooner leaves Overpass the rest;
  when the 8 seconds run out, Overpass's request or its wait to ask again is stopped and the ask
  didn't answer, even if Overpass had last said it was busy;
  the places it could not ask about are looked up on the to-do list, with the longer wait. Either way it is a failure, shown as each failure is: a search that fails is an error with its details, a lookup
  of what is there says so quietly. While a search or a lookup is under way, the panel says so
  ("Searching…", "Looking up what is here…"), so a slow service never looks like an answer of
  nothing.
- **A busy service.** Overpass, the points-of-interest fallback, answers 429, 502, 503 or 504
  when it is too busy ("This Overpass API server is currently at capacity", seen on a real trip,
  December 2026), and asks to be asked again later. An answer the browser cannot read at all
  while the device is online ("Failed to fetch") counts as busy too: Overpass's busy and
  time-out pages can come without the headers that let the app read them, so the app cannot
  tell them apart (seen on the same trip, December 2026). Each ask then asks again, after about 1
  second, then about 3, or after the wait its Retry-After asks for when that is no longer than 10
  seconds; after three asks, or a Retry-After asking longer, the ask fails as busy. Each ask is
  given up on as any is. Any other failure is not asked again. Asking again over minutes, for
  the places left to name, is the to-do list's ([photo-import.md](photo-import.md), "Looking up
  names"). A failed lookup is said in one plain sentence: the map service is busy, didn't
  answer, or something went wrong with it, with the service's status code at most; what the
  service wrote back is never shown, nor kept in the error, since it is long, in English, and
  says nothing the user can act on. Photon is not asked again within one ask: when it fails, is
  busy (429, 502, 503, 504, or an answer the browser cannot read) or does not answer, the ask goes
  to Overpass, which is asked again as above; the ask is busy, didn't answer or failed as
  Overpass's last answer was. A lookup the user or the to-do list makes again starts at Photon
  again. An import's preload ("Lookups kept on the device") asks Overpass only once: busy, like
  any failure, ends it at once and nothing is said (the user's decision, January 2027: preload at
  import). A busy answer, like any failure, is never kept ("Lookups kept on the device"). No third service is asked ([open-questions.md](../open-questions.md), "A third
  points-of-interest service").
- **Asking for many places at once.** Looking up names for several places, after an import or on
  the to-do list, takes up to 5 places in one ask. Only the places nothing is kept for are sent,
  and one that another of them would answer waits for that answer ("Lookups kept on the device"). Photon takes one point to a request, so the ask
  sends one request per place, no more than 3 out at once, and, past the first 3, no more than
  about one a second across all the app's lookups of points of interest and of cities
  ([sharing.md](sharing.md), "Cities"), which share both limits (the app's own choice: Photon asks
  for fair use and gives no rate). One that fails fails the ask, the rest are not
  sent, and the ask then goes to Overpass whole. Overpass takes the up to 5 places in one query, holding each place's
  search around its point, and reads the answer back place by place, so each place gets only
  what is near it. Each place costs one search around its point, whose kinds are then picked
  out of what it found, and one look at the areas it lies in, so an ask grows with the places it
  carries and not with the kinds it looks for, and stays well within Overpass's time. A busy Overpass is asked once for many places, not once per place. When one
  ask carries some places and another the rest, each ask's answer is applied as it comes. An
  import's preload ("Lookups kept on the device") comes before these asks and takes up to 25 stops
  of runs in one Overpass query, one search along each run, each query with a server timeout of at
  most 7 seconds (the user's decision, January 2027: preload runs of stops).
- **Place search and reverse geocoding need no key.** By default both are Photon
  (photon.komoot.io; reverse geocoding is its `/reverse`), a search over
  OpenStreetMap's data that allows asking while the user types. Its public service asks to be
  used fairly, throttles heavy use and promises nothing about staying (checked December 2026).
  Names in another language than the place's own, full addresses, and many shops and hotels in
  mainland China are often not found (tried December 2026); what a map app shares, or picking a
  point on the map, covers those ("Adding a place"). Google's search, with the user's own key, is an
  option once its terms are read ([open-questions.md](../open-questions.md), "Google Maps terms
  of use").
- **Points of interest need no key.** They are asked of Photon first (photon.komoot.io's
  `/reverse`, komoot's search over OpenStreetMap's data, the same service as place search), and
  of Overpass (overpass-api.de) only when Photon fails, is busy or does not answer: Overpass's
  public service was too busy to answer on almost every lookup on real trips in Japan and China
  (December 2026). An import's preload is the exception, asking Overpass first, once, about its
  runs of stops close together, and doing without it when it does not answer. It does not look up
  the areas a point lies in ("Lookups kept on the device"; the user's decision, January 2027:
  preload runs of stops). Both find named sights, restaurants, cafés, shops, parks, historic sites
  and stations (OpenStreetMap's `amenity`, `tourism`, `shop`, `leisure` and `historic` tags, and
  `railway=station`, `public_transport=station` and `building=train_station`, since Photon gives
  some stations, such as the Eizan ropeway's, only as their building) within 75 m of a point.
  Each is asked for everything within 100 m, so that its answer can serve points near by
  ("Lookups kept on the device"), and the answer is cut to 75 m before anything is offered or saved.
  Information boards, maps and guideposts (`tourism=information`; Photon's `information`) name no
  place anyone visits and are not offered; nor is land use (`landuse=recreation_ground`), while
  `leisure` areas such as parks are. Nor is street furniture and the small amenities found on
  any street, which a visit is never to: telephones, toilets, vending machines, parking and its
  entrances, ATMs, benches, bins and recycling, drinking water, shelters, post boxes, charging
  stations, fire hydrants, clocks and picnic tables, and the like (after a public telephone
  under 30 m from a temple in Kurama named the place "電話" on a real trip, December 2026); the
  app's list of these kinds is kept in one place, in the points-of-interest provider. They are
  left out of both services' answers, so they are never a candidate a lookup offers. A thing Overpass knows by such a kind and also by a kind that counts
  (`amenity=toilets` and `tourism=attraction`) counts by the second; Photon gives each thing one
  kind, so it is left out there. Candidates kept on places by lookups made before a kind was
  left out stay until the place is named, since "Look up again" does not ask about a place with
  candidates ([photo-import.md](photo-import.md), "Look up again"). Photon gives at most 20
  things for a point, so many left-out things near it could crowd out one that counts
  ([open-questions.md](../open-questions.md), "Photon's answers crowded out"). Photon knows each
  thing by one point and, for an area, its bounding box, so its distance is to the nearer of the
  two, zero when the point lies inside the box, and an area whose own point is further than 100 m
  away may not be found, since Photon looks within 100 m of what it holds for it; asked as a
  fallback, Overpass measures to the area's outline and also finds the areas the point lies in,
  however large. Both give each thing's own name, as place search does ("By name"):
  Photon is asked for the place's own names, and Overpass's are OpenStreetMap's `name`. Both public services
  ask for fair use and promise nothing about staying. A point of interest's kind is kept as
  OpenStreetMap's tag (`amenity=cafe`) and put into words on the screen; its identifier is
  OpenStreetMap's, the same from either, though a thing tagged with two kinds may be given a
  different one by each. Since Photon misses a large area the point lies in, a place inside a
  temple's grounds with a café 10 m away can be named after the café, where Overpass would have
  found both and asked; a point inside an area's box but outside its outline gets the area at
  0 m, which only adds a candidate. Photon finding nothing is an answer, so Overpass is not asked
  then ([open-questions.md](../open-questions.md), "A third points-of-interest service").
  Google's Places is deferred ([open-questions.md](../open-questions.md), "Google Maps terms of
  use").

What the device keeps of lookups ("Lookups kept on the device") is limited by each provider's
terms too. Photon's page (checked January 2027) asks for fair use and says nothing on keeping
answers, which lowers the load. Overpass serves OpenStreetMap's data, whose licence (ODbL) allows
keeping; its usage policy is about load; re-check the policy page
([open-questions.md](../open-questions.md), "Keeping Overpass's answers"). A provider whose terms
forbid storing its answers is never kept.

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
