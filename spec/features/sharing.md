# Sharing

## Sharing as an image

A picture of some moments of a trip, to send to whoever the user likes. It is made on the device
and goes nowhere until the user shares, copies or saves the file
([principles.md](../principles.md), "Own your data"). Nothing to set up and no sign-in.

Both steps are one dialog. The back button, the phone's and the browser's, goes from step 2 to
step 1, and from step 1 closes it ([timeline.md](timeline.md), "Layout").

The trip screen has a Share button at the top right, on a phone and a desktop. It is offered in
the demo and the read-only view too ([timeline.md](timeline.md), "Read-only view"), since an image
saves nothing to the trip. An empty trip has no button, and it is gone while logs are chosen to
merge, like To do.

The image's own words and dates (its header's dates and stop count, the day labels) are written in
the interface language; the trip's title and the places' names stay as they are
([platform.md](../platform.md), "The interface language"). The wording quoted below is the English.

### Step 1: Choose what to share

- Logs grouped by day, headed as the timeline's days are, each with a checkbox, its title and its
  photos. Nothing is ticked at first.
- A group ([concepts.md](../concepts.md), "Group") is one block, in the day of its first stop, with
  the mosaic of its card ([timeline.md](timeline.md), "A group in the timeline"), its name and count
  of stops, "故宫博物院 · 11", and a checkbox. It is closed at first; its chevron opens it to its
  stops, each a log as below. Opening ticks nothing.
- A group's checkbox is ticked while every stop is, empty while none is, and shows "−" otherwise,
  whichever photos are ticked. Tapping it empty or on "−" ticks every stop with all its photos;
  tapping it ticked unticks them all. "Select all" and "Clear" take groups in.
- Tapping a log ticks or unticks it with all its photos. Tapping a photo ticks or unticks that
  photo. A log is ticked while any of its photos is, so unticking its last photo unticks it. A log
  with no photos is ticked on its own.
- A group left open is still open on coming back from step 2.
- "Select all", "Clear" and a count, "3 logs · 8 photos".
- A photo with no copy on this device is dimmed, says "Not on this device", can't be ticked and is
  not counted. A photo still being read ([timeline.md](timeline.md), "Photos at both sizes") is a
  plain tile that can be ticked; the dialog's photos are read first, and step 2 says "Loading
  photos…" and draws the image once the photos it needs are read.
- "Next" waits until some layout fits what is ticked, and says why none does.

### Step 2: Layout

A live preview, and three layouts. One that does not fit is disabled with its reason.

| Layout | Holds | Needs | Reason when it does not fit |
|---|---|---|---|
| Postcard | One photo, nearly to the edges, with the place and date over it | 1 photo | "Needs a photo" |
| Trip route | Title, a line of dates, cities and stops, and a numbered drawing of the route with a photo tile for each point | 2 logs with a place | "Needs 2 logs with a place" |
| Collage | 3 to 9 photos filling the image, and a caption if the user writes one | 3 photos | "Needs 3 photos" |

- Chosen at first: the postcard for one log, the trip route for two or more when it fits, else the
  first that fits.
- What fits does not depend on cities, so it works offline.

#### Covers

A cover the user chose wins wherever a layout picks one photo for a log or a group, as long as that
photo is ticked (the user's decision, December 2026; [timeline.md](timeline.md), "A log's own
cover", "A group's own cover").

- A log's cover here is the one its card shows: the one chosen for it, else the rule's
  ([photo-import.md](photo-import.md), "Marks in the timeline").
- A group's cover is the one chosen for it, else its first stop's cover, chosen or by the rule. A
  group's block in step 1 shows it first, as its card does.
- The collage picks by time alone, so covers do not change it.

#### Postcard

- With more than one photo ticked, a "Photo" row shows the ticked photos, and the one tapped is the
  postcard's.
- At first it is the first ticked log's cover if that is ticked, else the first ticked photo. A
  postcard made only from one group's stops starts on the group's cover if that is ticked.
- A chosen photo that is unticked gives way to the one at first.
- The place, date and time over it are those of the photo's log.

#### Trip route

- One point for each ticked log, numbered in time order, two logs at one place included. A log with
  no point has its tile and number, and no dot.
- The route lies on the real map, the trip's own base map with the same look and the same labels
  in the local language ([map.md](map.md), "Map provider"): a line through the dots in log order, as
  on the trip's map. Each part's map fills the part, under its tiles, with a thin rim of paper inside its frame, and is
  fitted to its dots, north up, so that every dot's centre is at least a dot's width inside the
  space between the tile columns. A part with one place, or places very close together, is shown
  no closer than a few streets around them (zoom 16 on a map drawn at 2.5 times its pixels, so its
  labels read on a phone).
- Each dot stands at its place's true position. Where two would overlap, the later of them (placed
  from the outermost in) moves to the nearest spot that clears the others by 4 px, and no further:
  a dot moves only as far as overlapping needs, however far that is, since a cap would let one
  number hide another. Two logs at one place are two dots side by side.
- The map is muted, a little less colourful and under a light wash, so the tiles and the route
  stand out, and is still plainly the map.
- The base map's credit, as its service asks ([map.md](map.md), "Map provider"), is written small
  at the image's bottom left, "OpenFreeMap © OpenMapTiles Data from OpenStreetMap", whether or not
  the TravelKept mark is on.
- With the place "Hidden" there is no map and nothing is asked of the map's service: the route is
  drawn on the drawn background below, with no note, since a map would show where the places are
  (to confirm, [open-questions.md](../open-questions.md), "A map with hidden places").
- While the maps are drawn, the preview is empty, whatever it showed before, and step 2 says
  "Loading map…"; "Share",
  "Download" and "Copy image" wait. The parts' maps are drawn one after another, and all of them
  have 10 seconds. When the map cannot be drawn, the route is drawn on the drawn background
  instead, and step 2 says why in one line:
  - offline, whether it was so from the start or a piece of the map failed while offline (the map
    is fitted to the ticked places, so what the trip's map kept for offline rarely covers it):
    "Map not available offline: a drawn background is used";
  - a browser that cannot draw the map: "This browser can't draw the map: a drawn background is
    used";
  - the map's style failing, or the maps not all drawn within the 10 seconds: "Map couldn't load:
    a drawn background is used". While online, this is also an error, shown as the trip's map
    shows one ([map.md](map.md), "Map provider").
  Online, once the map's style has loaded, a piece of its data that fails, a tile say, leaves that
  piece of the map plain, as on the trip's map, and is an error; the map is kept. An error's
  notice covers none of the dialog's buttons (on a wide screen it sits at the bottom left while the
  dialog is open). Once fallen back, the dialog stays on the drawn background until it is closed, through going back to
  step 1 and on again.
- The drawn background is not to scale: north stays up and east right, but crowded places are spread
  out over the drawing, and dots are moved apart so that none overlap. Behind it lies a pale pattern
  of road-like lines and a band like water, decoration only: made up, not taken from where the trip
  went, with no labels, and so no credit.
- Each point has a tile with its number, its label and a photo: the log's cover if ticked, else its
  first ticked photo, else none. Tiles stand in columns at the sides, each joined to its dot by a
  thin line that crosses no tile. A tile stands on its dot's side while the columns have room, and
  no two lines to one column cross.
- Places in clusters more than 150 km apart each get a part of the drawing with its own tiles, in
  the order of their first points: stacked top to bottom on a 4:5 or 9:16 image, side by side on a
  1:1 one, wrapping into a grid when there are too many for that. Wherever two points that follow each
  other in time are in different parts, a dashed line joins them, going round through the gaps between
  parts and along the image's margin so that it crosses no tile, and the line through a part's dots
  breaks there: a trip that leaves a part and comes back draws no line across the time away. A log with no
  point is in the part of the one before it. Each part is framed, with a gap between the frames; a
  route of one part is framed when it has a map, and not on the drawn background.
- The header is the trip's title, then "5 – 9 Dec · Beijing · Shanghai · 26 stops": the dates of the
  ticked logs; the two cities most of them are in, a tie going to the earlier one, with "+1" and so
  on for more; and the number of ticked logs. Cities are left out while none is known and when the
  place is hidden.

#### Collage

- The first 9 ticked photos in time order, or all of them from 3 to 9. They fill the image, with no
  margins or empty places, at every shape. The caption and the mark lie over them.

### Reading it on a phone

The image is mostly seen on a phone, shrunk to the screen's width, so its words are sized by the
image's width: everything but the TravelKept mark and a map's credit is large enough to read
there. So that tiles stay
large enough, a trip route has at most 16 points, 12 on a 1:1 image. Past that:

1. Each group whose stops are all ticked becomes one point, the largest first, until the route fits.
   It stands at the middle of its stops' places, with the group's cover (the group's first ticked
   photo in time order if the cover is not ticked), labelled with the group's name, or in "City only" its first stop's city.
2. Then, again and again, the two neighbours in time that are nearest to each other become one
   point, the earlier pair on a tie. It keeps the first one's tile and position, labelled "Meridian
   Gate +2": the logs merged in are counted, and with no label it reads "+2". A log with no point is
   merged into the one before it, else the one after, only when no two neighbours have a point.

A label too long for its tile is cut short, keeping its "+2".

### Options

- Shape: 1:1, 4:5 (the first) or 9:16.
- Place. Until the user picks one, the trip route shows "Exact name" and the others "City only"; one
  picked stays for every layout.
  - City only: each place's city, on a trip route on each tile.
  - Exact name: the log's own title, else its place's name, else its place to find's name. An
    unnamed place shows nothing.
  - Hidden: no places.
- On or off, all on at first: the time (offered for one log only), the trip title and the
  TravelKept mark.
- A collage writes no place, time or trip title, so it offers none of those, only the caption, the
  shape and the mark.
- There is no theme to choose: every image, of every layout, is light, whatever the look of the
  app or the device; the dialog itself still follows the app's look (the user's decision, January
  2027).

### Cities

- Cities are used only to label places and in the trip route's header.
- A place's city is looked up as its log is ticked, at the pace of the app's other lookups
  ([map.md](map.md), "Asking for many places at once"), in the app's choice of names.
- A city found is kept with its place and the point it was looked up for, and looked up again once
  the place has moved ([trip-format.md](../trip-format.md), "trip.json"). In the demo and the
  read-only view it is kept only while the dialog is open.
- For the device's own trips, what the lookup answered is also kept for 60 days for the cell of
  about 11 m around the point, "no city" included, so a place there in any trip is not looked up
  again ([map.md](map.md), "Lookups kept on the device"). The demo and the read-only view neither
  read nor keep it.
- A place whose lookup failed, offline included, or found no city shows with no place in "City
  only". In "City only" the options also say how lookups stand: "Looking up cities…" while one is
  out, then "City not known for 2 places" if any is left.

### Output

- "Share" hands a JPEG to the system's share sheet where it takes files. Elsewhere "Download" saves
  the JPEG. In a browser whose clipboard takes images, "Copy image" copies a PNG, and reads "Copied"
  for a few seconds once it has. The Android app does not offer it.
- The JPEG is made as soon as the preview is drawn, since a share sheet opens only straight from a
  tap; "Share" and "Download" wait for it. The PNG is made only when "Copy image" is tapped.
- The file is named by the trip and its first day, "Japan 2026-10-20.jpg".
- In the Android app "Download" saves the image to Pictures/TravelKept, an album in the phone's
  gallery and Google Photos, and Android says "Saved to Pictures/TravelKept"
  ([platform.md](../platform.md), "Its capabilities"). A native share sheet there comes later.

### Privacy

An image never shows coordinates (an unnamed place shows as no place), a log's description or an
email address, and the file carries no photo metadata. A trip route's map shows where its places
are, as a map does: streets and labels around them, at the true positions.

Drawing a trip route's map asks the base-map service for the areas of its parts, as opening the
trip's map does ([map.md](map.md), "What is sent"). Nothing else leaves the device until the user
shares, copies or saves the image.

### When it fails

Closing the share sheet says nothing. Any other failure shows "Couldn't share the image",
"Couldn't copy the image" or "Couldn't save the image", with its details.

## Not in scope

- Sharing a link to a trip is deferred ([sync.md](sync.md), "Read-only sharing"). To hand someone a
  whole trip, export it and they import it ([trips.md](trips.md), "Exporting a trip"), which sends
  everything in the trip.
