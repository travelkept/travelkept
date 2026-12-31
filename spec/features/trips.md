# Trips

A trip is the workspace everything else lives in ([concepts.md](../concepts.md), "Trip"). This
doc covers creating, choosing, renaming, deleting, exporting and importing trips.

## Creating a trip

- The user gives a **name**, which is required, and a **home zone**, prefilled with the device's
  current zone and editable. The home zone only fills in times that carry no zone of their own
  ([concepts.md](../concepts.md), "Time").
- The app makes the trip's identifier ([trip-format.md](../trip-format.md), "trip.json"); the
  user never sees or types it.
- The trip is saved at once, empty, so importing photos into it is the next step, not part of
  creating it.
- A date range is not asked for at creation; the timeline already spans the trip's logs. The
  optional range in [concepts.md](../concepts.md), "Trip", can be set later.
- Until the app is installed, the form says how to install it, below any error from importing
  a trip ([platform.md](../platform.md), "Installing"). Creating the first trip asks the browser
  to keep the app's storage.
- Opened from the trip list, the form has a way back to the list. Creating opens the new trip.
- When Recently deleted holds a trip, the form has a "Recently deleted" link, so the last trip
  deleted can still be restored ("Deleting a trip").
- On a device with no trip, the form also has a "Sign in with Google" link, so a user who syncs
  on another device restores their trips here instead of starting over
  ([sync.md](sync.md), "Signing in").
- Signed in, the form of a device with no trip has the list's account button at its top right in
  the link's place, so the sync status and "Sign out" stay within reach.

## Several trips

A device holds any number of trips. With none, the app opens to the new-trip form. With one or
more, it opens to the trip list. A trip in Recently deleted ("Deleting a trip") does not count,
so a device whose trips are all there has none.

- **The list** has one row per trip: its cover (the first photo of its first log, or a plain
  tile), its name, the span of its logs ("20 – 24 Oct 2026", or "No logs yet") and its photo
  count. The span is the first and last logs' local dates, as the timeline shows them; a trip's
  own optional date range ([concepts.md](../concepts.md), "Trip") is not built yet.
- **Order**: trips with no logs first, then by first day, newest first, and by name where those
  tie, as a person sorts names (letter case and accents aside). A trip that cannot be read comes last.
- **On the list**: "New trip" and "Import a trip", the account button at the top right
  ([sync.md](sync.md), "Signing in"), and a way to "Recently deleted" when it holds a trip
  ("Deleting a trip"). Until the app is installed, the install steps
  show above the list ([platform.md](../platform.md), "Installing").
- **Opening**: tapping a row opens the trip. The trip screen has a way back to the list.
- **A menu on each row** of a trip that can be read offers "Rename trip", "Export trip" and
  "Delete trip", as the trip menu does, so a trip can be renamed, exported or deleted without
  opening it. While a trip is
  being imported, the row menus and the Delete of a trip that cannot be read wait, as "Import a
  trip" and "New trip" do.
- **Menus** (on a row, the trip menu, the trip's add menu, and the map's "Add a place here"): one
  is open at a time. A menu
  closes when an item is chosen, when its button is tapped again, on a tap outside it, or on
  Escape; a tap outside only closes it, so a tap meant to dismiss never opens a trip. A dialog
  that opens over a menu, such as an import's summary, is the exception: a tap on it closes the
  menu and acts on the dialog. Escape or choosing an item returns focus to where the menu was opened from: its
  button, or the map for the map's menu.
- **The address follows the open trip** (`?trip=<id>`, beside any other part of the address), so
  a reload stays in that trip and the browser's back returns to the list. A trip opened from a
  link goes back to the list, never out of the app. Opening, creating or importing a trip adds
  an entry after the list, so back returns to the list; the new-trip form is not an entry of its
  own. Deleting a trip replaces its entry with the list, so back never leads to a trip that is
  gone. An address naming a trip the device does not hold opens the list, or the new-trip form
  when there is no trip, with a notice that the trip is not on this device. An address naming a
  trip in Recently deleted does the same with the notice "That trip is in Recently deleted";
  the trip is not opened until it is restored. An address naming a
  trip that cannot be read opens the list, where its row says why, and the address loses the
  trip.
- **A trip that cannot be read** (a broken `trip.json`, or one from a newer version) is a row
  that says so, with the error one tap away; the other trips still open, and it can be deleted.
  A newer version's row also checks for a new version of the app
  ([platform.md](../platform.md), "Working offline", "Update the app"). A folder that is not a
  trip ([trip-format.md](../trip-format.md), "Where the folders live") is not listed.

## Renaming a trip

- **Rename trip** is in the trip menu and in the trip's row menu on the list, before "Export
  trip". It opens a dialog, as a place's rename does ([map.md](map.md), "Editing a place"), with
  the name prefilled and selected, "Save" and "Cancel". Enter saves and Escape cancels.
- The name is required, as when creating: surrounding spaces are dropped, and Save is not offered
  for a name that leaves nothing.
- Saving changes only the trip's name, in one save of `trip.json`
  ([trip-format.md](../trip-format.md), "trip.json"); the identifier, logs, places and photos stay
  as they were. The title over the map, the trip's row and its place in the list's order, and the
  file name of later exports follow the new name. A save that fails says so and leaves the trip as
  it was saved.
- Rename is not offered while the trip has photos, an export or an import being processed, as
  Delete is not, and Save waits while such work runs, so a save never overwrites the work's.
  Inside a trip it also waits, as "Merge logs…" does, while a log's edit form, "Add a place", an
  assistant's sheet or the to-do list is open, or logs are being chosen to merge. It is not offered for a trip that
  cannot be read, since the app never rewrites a file it cannot read, nor in the read-only view or
  the demo, where nothing is saved. Saving is work the update notice waits for
  ([platform.md](../platform.md), "Working offline"). The dialog is not a layer for back yet
  ([timeline.md](timeline.md), "Layout").

## Deleting a trip

- **Delete trip** is in the trip menu and in the trip's row menu on the list. A confirm asks
  "Delete <name>?" and says "It moves to Recently deleted on this device, where you can restore
  it for 30 days." It offers "Export first", "Delete" and "Cancel". "Export first" saves the
  whole trip at once, as a backup: no sheet, nothing left out, private marks kept, saved as
  Save saves it ("Exporting a trip"). It leaves the confirm open. A trip that cannot be read has
  no name to give, so the confirm asks "Delete this trip?".
- **Recently deleted** holds a deleted trip for 30 days, on every device once synced. The trip
  list has a quiet "Recently deleted · N" row under it, only while it holds a trip, and the
  new-trip form a link ("Creating a trip"). The screen has a way back to the list and one entry
  per trip, most recently deleted first: the trip's cover in grey, its name, its span, "N days
  left", "Restore" and "Delete now".
- **Back** from the screen: opening it adds a history entry, as opening a trip from the list
  does ("Several trips"), so the browser's back and "Back to trips" both return to the list, or
  to the new-trip form it was opened from. A reload there opens the list, or the new-trip form.
- **Restore** brings the trip back to the list as it was, with no message.
- **Delete now** removes the trip for good after a confirm, "Delete <name> for good?" ("Delete
  this trip for good?" for one that cannot be read), "It is removed for good from this device.
  This cannot be undone.", with "Cancel" and "Delete now". When a location history is kept for
  the trip on this device, readable or not, it adds "The location history kept for it goes too."
  ([location-history.md](location-history.md), "What is kept"). After 30 days a trip is no longer
  listed, here or among the trips. One no account's Drive has had is removed for good the next
  time the app lists trips; one that syncs is removed by the next sync after the 30 days
  ([sync.md](sync.md), "Deleting a trip"); a removal that fails says "Couldn't remove a trip
  deleted 30 days ago", with the error a click away, and is tried again at the next listing.
- When the screen empties it goes back to the list, or to the new-trip form when there is no
  trip, replacing its history entry, so back never returns to an empty screen.
- **Once the device has synced to an account**, by an upload or a download, the confirms speak of every device and Google Drive
  ([sync.md](sync.md), "Deleting a trip"), except for a trip kept on this device, and Delete now
  for a trip never uploaded.
- Delete is not offered while the trip has photos, an export or an import being processed, even
  when that work was started and the trip left and opened again: work belongs to the trip, not
  to the screen. A second photo import into a trip waits the same way, so two imports never
  overwrite each other. Delete, Restore and Delete now are themselves work the update notice
  waits for ([platform.md](../platform.md), "Working offline"), as is adding a place
  ([map.md](map.md), "Adding a place").
- After deleting, the list shows, or the new-trip form if no trip is left. Deleting from the list
  stays on the list, and adds no entry to the browser's history.
- A move, restore or Delete now that fails says so, with the error a click away ("Couldn't
  delete the trip", "Couldn't restore the trip"). A move or restore that fails leaves the trip
  where it was; so does a Delete now that fails before removing anything, while one that stops
  partway leaves what the order of removal leaves ([trip-format.md](../trip-format.md),
  "Deleting"). A replace whose last step fails says "Couldn't import the trip" and leaves the
  new trip in Recently deleted ("Exporting a trip").
- **A trip that cannot be read** can be deleted too, from its row, and goes to Recently deleted
  like any other. Its entry there is the list's unreadable row, with the days left, "Restore" and
  "Delete now".
- **When the time of deletion cannot be read** ([trip-format.md](../trip-format.md),
  "deleted.json"), the trip is in Recently deleted and is never removed by the 30 days. Its
  entry comes after the others and says "Can't tell when it was deleted", with the error a click
  away, "Restore" and "Delete now". One written by a newer version of the app shows no days and
  no "Restore", says "…saved by a newer version of the app. To restore it, update the app", and
  checks for a new version, as a newer version's row
  does.

## Exporting a trip

- **Export trip** is in the trip menu, beside the trip's title, and in the trip's row menu on the
  list. It shares the trip as one file (the user's decision, December 2026, from a prototype): it
  opens a sheet, a bottom sheet on a phone and a dialog on a desktop, which shows, in order:
  - what the file holds: "Trip data and reduced photos. No originals."
    ([photo-import.md](photo-import.md), "Keeping originals");
  - its estimated size, counting only the photos the file will hold and following the choices
    below: "152 photos · about 45 MB";
  - a switch "Leave out private", on by default, with what is marked private: "3 logs and 12
    photos are private", or "Nothing is marked private" ([timeline.md](timeline.md), "Editing a
    log"). A private log's photos count as private;
  - "Show as area only": the trip's places, each with a checkbox, an unnamed one shown by its
    rounded coordinates. A place chosen keeps its name, but its point, and the positions of the
    photos of its logs, are rounded to about 1 km in the file
    ([trip-format.md](../trip-format.md), "Where the folders live"). A note says: "Positions
    already placed on photos travel with them, unless the place is area only. Your location
    history is never in the file.";
  - "Your name (optional)", which the person importing the file sees as "Shared by". It is
    remembered on the device, for every trip;
  - "Export" and "Cancel".
- **The choices are remembered** per trip, on the device; they are not synced.
- **Export** then shows its progress, "Preparing… 40 of 152 photos". Building the file is work in
  progress on the trip until the file is built. Closing the sheet while it builds stops it; a
  sheet with its file ready holds no work, so Rename and Delete are offered again. Saving it is
  work again until the save ends, as an export always was (in the Android app, until Android says
  it is saved).
- **Share or save.** With the file ready, the sheet offers "Share" first, and "Save". Share hands
  the file to the device's share sheet, to send it by a chat app or mail; it needs a tap of its
  own. Where the browser cannot share this file, or sharing fails for any reason but the user
  closing the share sheet, the sheet offers Save alone, with the note "This browser can't share
  this file. Save it, then send it from your files." Closing the share sheet is not an error and
  says nothing. Save saves the file where the browser saves downloads. The Android app, which
  cannot use a browser download, offers Save alone, with no note, since saving is its way: the file is saved to the phone's Downloads
  folder under the same name, and Android says "Saved to Downloads". A save that fails is an
  error shown as other export failures are.
- **What is left out.** With "Leave out private" on, the file has no private log, no photo of
  one, no private photo, no log whose photos are all private (its place and time come from them;
  decided December 2026), no place that only those logs were at, and no such log as a stop of a
  group; a group left with fewer than two stops is not in it. A file with something left out is
  partial ([trip-format.md](../trip-format.md), "trip.json"). Showing a place as area only leaves
  nothing out. The file never holds the private marks themselves, nor where the trip was itself
  imported from, nor the location history kept for the trip
  ([location-history.md](location-history.md), "What is kept").
- The file is named by the trip's name and its first day, `Japan & Hawaii 2026-10-20.zip`. The
  first day is the first log's local date, as the timeline shows it; a trip with no logs uses its
  name alone. Characters a file name cannot hold (`/ \ : * ? " < > |` and control characters)
  become `-`, leading dots and spaces are dropped, and the name is cut to 100 characters, as a
  person counts them, before `.zip`, so a letter or emoji is never split. A name that leaves
  nothing is saved as `trip.zip`.
- **Import a trip** is on the trip list and on the new-trip form. Once a file is picked, a preview
  shows the trip's name, the span of its logs, "12 logs · 152 photos", and "Shared by Mina" when
  the file names who shared it, with "Import" and "Cancel". Import opens the trip as it was
  exported. A trip the device holds is previewed by the choice below instead.
- **A trip imported from a shared file** (one made by Export trip, not by "Export first") says
  so, quietly, on its row in the list and as the first line of the trip menu, which does nothing
  when tapped: "Imported from a file · Mina", or "Imported from a file" when the file names no
  one. It is an ordinary trip otherwise: it can be edited, and syncs to the user's Drive like any
  other when signed in. A place shown as area only keeps its pin, and its cards, the phone's sheet,
  its pin card, the log's edit form, "Choose a place" and the to-do list's name rows say
  "Approximate area" beside its name.
- **A trip the device already holds** is one with the same identifier: an earlier or later
  version of the same journey. A trip with the same name and another identifier is simply
  another trip. Importing one asks, showing both versions side by side (name, span of logs,
  photo count, log count), and "Shared by" under the file's version when it names someone:
  - **Replace**: after a confirm that the device's version is removed, the zip's version takes
    its place, keeping the identifier. It counts as an edit of the device's version
    ([trip-format.md](../trip-format.md), "Where the folders live"), so it holds after a sync.
    Replacing a trip in Recently deleted, which the device holds like any other, restores it.
    For a partial file, or one with places shown as area only that the device holds exactly, the
    confirm adds what the device's version loses: "This file was shared with some things left
    out. Replacing removes 3 logs and 12 photos of this device's version that the file doesn't
    have, and 2 places become approximate areas." A part whose count is 0 is not said.
  - **Keep both**: the zip is imported as a new trip, with a new identifier and its name followed
    by " (copy)", or " (copy 2)" and so on when that name is taken, the names of trips in Recently
    deleted included.
  - **Merge**: the file's version is merged into the device's, item by item, by sync's rules
    ([sync.md](sync.md), "Conflicts"): what the file adds is added, and of an item both hold, the
    later change wins; at the same change time the device's is kept. Merge never deletes: what the
    file lacks, or records as deleted, stays. It never puts a
    rough point over an exact one: a place or photo that is an approximate area in the file and
    exact on the device keeps the device's point, and the device's private marks, and the stops a
    file left out of a group, stay. It removes nothing, so it asks no confirm, and it opens the
    trip.
  - **Cancel**: nothing changes.
  - When the device's version was saved by a newer version of the app, Replace and Merge are not
    offered, since the app never rewrites a file it cannot read; the choice says why. When the
    device's version is broken, Replace is offered and says that version cannot be read, and Merge
    is not, having nothing to merge into. A trip in Recently deleted is offered Replace and Keep
    both, not Merge; one in Recently deleted by a newer version of the app is not offered Replace
    either, since restoring it would rewrite that file.
- A folder that is not a trip is replaced without asking
  ([trip-format.md](../trip-format.md), "Where the folders live").
- Replacing and merging are work the update notice waits for, like importing. Replace and Merge
  are not offered while the device's version has photos, an export or an import being processed;
  the choice says to wait, and Keep both stays offered.
- **A file that cannot be imported** says why in plain words, above the list or the form, which
  stays as it was, with the error a click away
  ([implementation-guidelines.md](../implementation-guidelines.md), "Errors"):
  - "This isn't a TravelKept trip file." for a file that is not a zip;
  - "This trip file is damaged or incomplete." for a zip that cannot be opened, a broken
    `trip.json`, or a folder not laid out as a trip's ([trip-format.md](../trip-format.md), "Where
    the folders live"), with the cause on a second line, such as a `trip.json` at the top of the
    zip, two folders, or a folder renamed;
  - "This trip file was made by a newer version of TravelKept. Update the app to import it.",
    which also checks for a new version of the app ([platform.md](../platform.md), "Working
    offline", "Update the app").
