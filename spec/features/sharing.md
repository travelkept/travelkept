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

### Step 1: Choose what to share

- Logs grouped by day, headed as the timeline's days are, each with a checkbox, its title and its
  photos. Nothing is ticked at first.
- Tapping a log ticks or unticks it with all its photos. Tapping a photo ticks or unticks that
  photo. A log is ticked while any of its photos is, so unticking its last photo unticks it. A log
  with no photos is ticked on its own.
- "Select all", "Clear" and a count, "3 logs · 8 photos".
- A photo with no copy on this device is dimmed, says "Not on this device", can't be ticked and is
  not counted. A photo still being read ([timeline.md](timeline.md), "Photos at both sizes") is a
  plain tile that can be ticked; the dialog's photos are read first, and step 2 says "Loading
  photos…" and draws the image once the photos it needs are read.
- "Next" waits until some layout fits what is ticked, and says why none does.

### Step 2: Layout

A live preview, and three layouts. One that does not fit is disabled with its reason.

| Layout | Holds | Needs |
|---|---|---|
| Postcard | One photo, nearly to the edges, with the place and date over it | 1 photo |
| Trip route | Title, dates, a numbered route map, a list of the stops and 4 photos | Logs in 2 different cities |
| Collage | 4, 6 or 9 photos, and a caption if the user writes one | 4 photos |

- Chosen at first: the postcard for one log, the trip route for two or more when it fits, else the
  first that fits.
- While the city of any ticked place is not known, two places at least 10 km apart also count as
  two cities, so the trip route works offline.
- What fits and what is chosen are decided as step 2 opens, with the cities known then, and again
  only when it is opened again.
- Photos are the first ticked ones in time order: the postcard's the first, the collage's the first
  4, 6 or 9. The trip route takes the first ticked photo of each of the first four stops, and with
  fewer stops the next ticked photos.
- A cover the user chose wins where a layout picks one photo for a log or a group, as long as
  that photo is ticked (the user's decision, December 2026; [timeline.md](timeline.md), "A log's
  own cover", "A group's own cover"). The postcard shows the chosen cover of the first ticked log instead of the first
  ticked photo. When every ticked photo is in the stops of one group, the group's chosen cover
  comes before that. The trip route takes, for each of its first four stops, its first log's
  chosen cover instead of its first ticked photo, and fills with the next ticked photos, skipping
  one already used. The collage is unchanged. No layout shows a whole group as one point, so a
  group's cover is used only by the postcard.
- A stop is a run of ticked logs at one place, numbered in time order. A stop with no point is
  listed and has no dot.
- The map is a plain drawing of the stops' points joined in order, with no map tiles, so it needs no
  network and carries no attribution.

### Reading it on a phone

The image is mostly seen on a phone, shrunk to the screen's width, so its words are sized by the
image's width: everything but the TravelKept mark is large enough to read there. The trip route's
stop list stands in a block of its own, in two or three columns when it is long. Stops it has no
room for are counted at its end, "+5 more". Their dots stay on the map.

### Options

- Shape: 1:1, 4:5 (the first) or 9:16.
- Place:
  - City only (the first): each place's city. Stops in a row in one city share one label, "1–2
    Kyoto · 3 Osaka". Each keeps its own dot and number.
  - Exact name: the log's own title, else its place's name, else its place to find's name. An
    unnamed place shows nothing.
  - Hidden: no places. The stop list reads "Stop 1 · 22 Oct".
- On or off, all on at first: the time (offered for one log only), the trip title, the map (trip
  route only) and the TravelKept mark.
- A collage writes no place, time or trip title, so it offers none of those, only the shape, the
  mark and the theme.
- Theme: light (the first) or dark.

### Cities

- A place's city is looked up as its log is ticked, at the pace of the app's other lookups
  ([map.md](map.md), "Asking for many places at once"), in the app's choice of names.
- A city found is kept with its place and the point it was looked up for, and looked up again once
  the place has moved ([trip-format.md](../trip-format.md), "trip.json"). In the demo and the
  read-only view it is kept only while the dialog is open.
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
- In the Android app "Download" saves to Downloads ([platform.md](../platform.md), "Its
  capabilities"). A native share sheet there comes later.

### Privacy

An image never shows coordinates (an unnamed place shows as no place), a log's description or an
email address, and the file carries no photo metadata.

### When it fails

Closing the share sheet says nothing. Any other failure shows "Couldn't share the image",
"Couldn't copy the image" or "Couldn't save the image", with its details.

## Not in scope

- Sharing a link to a trip is deferred ([sync.md](sync.md), "Read-only sharing"). To hand someone a
  whole trip, export it and they import it ([trips.md](trips.md), "Exporting a trip"), which sends
  everything in the trip.
