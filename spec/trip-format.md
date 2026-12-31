# Trip format

How a trip is kept as files. The same layout is used on the device, in Drive and in a shared
folder, so a trip moves between them by copying files, never by converting them. A user who
stops using the app keeps a folder they can still read ([principles.md](principles.md), "Own your
data").

## Layout

One folder per trip:

```
<trip id>/
  trip.json                              the trip, its places, logs and photo records
  photos/2026-10-22_13-21-19_3f9a1c2e04d7.jpg     the reduced copy of each photo
  originals/2026-10-22_13-21-19_3f9a1c2e04d7.jxl  the original, only in the exact original mode
  deleted.json                           only for a trip that has been in Recently deleted
```

- **A photo's files share one name**, differing only in extension, so the reduced copy and the
  original of a photo are found together by eye and by the app. Every rule below applies to both.
- **The name is the photo's local time, then its hash:** `YYYY-MM-DD_HH-MM-SS_<hash>`.
  - The time is the photo's time as the clock showed it where it was taken, the time the
    timeline shows, so sorting a folder by name sorts it by time.
  - The hash is the first 12 hexadecimal characters of the content hash of the file the user
    imported. It tells apart photos taken in the same second, and it is how the app finds a
    photo's files: by the hash at the end of the name, never by the whole name.
  - A photo with no capture time is named `undated_<hash>`, so those sort together after the
    dated ones and read as needing a time. A time taken from the file's modification date does
    not count, since it is usually when the file was copied.
- **Names follow edits.** When the user changes a photo's time, its files are renamed to match,
  and an undated photo gets a dated name once it has a time. This matters most when a camera's
  clock is corrected and all its photos move at once; a stale name would sort them among the
  phone's photos in the wrong order. Renaming is safe because both files are the app's own
  copies; the user's own photo stays wherever they keep it, untouched. Renaming moves no data, in Drive or
  on the device. If a rename is interrupted, the hash still finds the files and the app corrects
  the name the next time it opens the trip.
- **Deleting photos.** When the user deletes logs, or removes photos in a log's edit form
  ([timeline.md](features/timeline.md), "Deleting logs"), `trip.json` is saved first without
  them, then their files are removed. A removal that fails, or a stop between the two, leaves
  files no record names, which are ignored, as an interrupted replace leaves them ("Where the
  folders live"), and never exported. Only files whose hash no photo in the saved `trip.json`
  has are removed, so a photo imported again meanwhile keeps its file; the delete is work running
  on the trip until its files are removed. That same save records the deleted items in `removed`
  ("trip.json"), so sync deletes them on the other devices; imports do not read the records.
- **The reduced copy carries its own metadata.** It is JPEG, the format every browser and image
  viewer opens, with the photo's time, zone offset and coordinates written into it as the photo's
  own metadata. A photo copied out of the folder, or a folder without its `trip.json`, still says
  when and where each photo was taken. Editing a photo's time or coordinates rewrites the reduced
  copy's metadata, the only case in which the copy changes after it is written. It holds only
  what the photo itself said: its capture time when the time came from the photo (never a
  file's date, and with its camera's clock correction applied), its offset only when the photo recorded one (never a zone the app inferred from
  coordinates or the trip), and its coordinates when present (never the zeros of stripped ones).
  It holds no orientation, since its pixels are already upright. In a shared file, the copy of a
  photo of a log at a place shown as area only holds a rounded point instead, or none ("Where the
  folders live").
- **The reduced copy is at most 1600 pixels on its long edge**, JPEG at quality 0.8, about a
  tenth of a phone photo's size. Copies written before this size (2048 pixels, quality 0.85) are
  kept as they are; only new imports use it, and nothing is encoded again.
- **The original is never rewritten.** It is kept only where
  [photo-import.md](features/photo-import.md), "Keeping originals", allows: in remote storage,
  never in the browser's own storage. Its extension says how it was kept (`.jxl` for a
  recompressed JPEG, otherwise the original's own). Edits rename it but never change its content,
  since its point is to give back the imported file exactly.
- **Everything else is in `trip.json`.** A trip of a few weeks has hundreds of logs, a size one
  file handles easily, and one file is one write to keep consistent.

## trip.json

Plain JSON, indented, readable in a text editor. One object:

| Field | Holds |
|---|---|
| `schemaVersion` | The version of this format, `2` ("Changing the format"). Named as in other JSON formats that version their own structure, and not plain `version`, which would read as the trip's own revision |
| `trip` | Identifier, name, home zone, the gap that groups photos that cannot be placed, in minutes, if the user chose one (`0` is off; absent is five minutes), and the cameras whose clock the user corrected or said was right (`cameraClocks`: each one's camera, as photos name it, and its correction in whole minutes, positive when the camera was behind, `0` when its clock is right, and its own `changedAt`; a camera at most once, and a correction beyond the 48 hours the app offers is read as written), and, for a trip imported from a shared file, `importedFrom`: who shared it (`sharedBy`, if the file named someone) and when it was imported (`at`, an instant) ("Where the folders live") |
| `places` | Each place: identifier, coordinates, name if any, source (`search`, `manual`, `inferred`; a found point the user accepted is `manual`), the map provider's identifier for it if any, and, for an unnamed place, the points of interest offered to name it (found by an import or by looking up names on the to-do list) (`candidates`: each one's name, kind as the provider's tag, distance in metres, provider identifier), and, for an unnamed place the app still owes a lookup of points of interest, including one the user asked to look up again, `lookUp: true` (written only when true; absent in files from before it, which are read as owing none), and, for an unnamed place the user said needs no name ([photo-import.md](features/photo-import.md), "No name needed"), `noNameNeeded: true` (written only when true; such a place is not looked up, whatever else it carries; ignored once the place has a name, and dropped when the place is named or its name is cleared), and, for a place shown as area only in a shared file, `approximate: true`: its coordinates are rounded to about 1 km (written only when true) |
| `logs` | Each log: identifier, time, creation time, place identifier if any, the place to find if it has no place (`toFind`: its name, and its area if any; a log with both a place and a place to find, as an older app can write by giving it a place, is read as having the place only, and an empty name as no place to find), its own title if any, description if any, why it is on the to-do list, if the import left it there, and what the user set by hand: its time, its place (set or confirmed), its photos (moved in or out), each written only when true, and `private: true` for a log the user marked private ([timeline.md](features/timeline.md), "Editing a log"; written only when true) |
| `groups` | Each group of logs ([concepts.md](concepts.md), "Group"): identifier, name, and its stops as the user last set them (`logs`: log identifiers, in time order when written). Absent when the trip has none |
| `photos` | Each photo: identifier, content hash, log identifier, time (with the clock correction of its camera applied), where the time came from, the camera that took it if its metadata named one, coordinates as read (`present` with values, `absent`, `stripped`; `present` ones rounded for a place shown as area only carry `approximate: true`), `private: true` for a photo the user marked private (written only when true), and how its place was estimated, if it was (`neighbours`, `history` for location history, or `set-time` for a log placed from the time the user set, [photo-import.md](features/photo-import.md), "A time the user sets on a log with no place") |
| `changedAt` | On `trip`, on each entry of `cameraClocks`, and on each place, log, group and photo: when it was last changed, an instant ([sync.md](features/sync.md), "Conflicts"). Absent in older files, which reads as never changed |
| `removed` | What was deleted from the trip, for sync: each record's `kind` (`place`, `log`, `photo`, `group`), `id` and `at`, the instant. A record of a kind the app does not know is kept as it is. Absent when nothing was, and in a partial file |
| `sharedBy` | Only in a shared file: the name the user gave as "Your name (optional)", at most 100 characters. Absent when none was given |
| `partial` | Only in a shared file, always there: `true` when something was left out ([trips.md](features/trips.md), "Exporting a trip"), else `false`. A file with `partial` or `sharedBy` at its top level is read as a shared file. Absent in every other file |

The fields follow [concepts.md](concepts.md); the code's types are the precise definition.

- **Times are written for people.** An instant is an ISO 8601 UTC time
  (`2026-10-22T04:21:19Z`); a zone is an offset (`+09:00`) or a zone name (`Asia/Tokyo`); each
  time records where its zone came from (`metadata`, `coordinates`, `trip`, `user`).
- **Identifiers are opaque strings** of letters, digits, `-` and `_`, at most 100 characters,
  unique within their list. Nothing may parse meaning out of them. The limit keeps a trip's
  identifier safe as its folder's name.
- **A trip's folder is named by its identifier.** A `trip.json` whose trip identifier differs from
  its folder's name fails the check, since saving it would write to another folder and leave its
  photos behind.
- **Each photo record carries its full content hash**: the SHA-256 of the imported file, as 64
  lowercase hexadecimal characters. Duplicates are found by it, not by file name, so no two photo
  records of a trip share one.
- **Zone offsets** lie between `-12:00` and `+14:00`, the range clocks on Earth use.
- **A photo with no keeping mode** was kept as a reduced copy only, the default
  ([photo-import.md](features/photo-import.md), "Keeping originals").
- **A photo's clock correction is not stored.** The correction applied to a photo's time is the
  one the same file's `cameraClocks` gives its camera (none if it gives none), for a photo that
  names a camera and whose time came from the photo. It is worked out when the file is read, so an
  older app that corrects a clock cannot leave it stale.
- **A group is read from its stops.** Its span runs from the earliest of its listed logs to the
  latest, in the order the timeline sorts by, and every log in it is a stop
  ([timeline.md](features/timeline.md), "When stops change"); logs that join are not written into
  the list, so a log an older app adds or moves, knowing nothing of groups, lands in a group or
  out of it by the same rule. A listed log the trip no longer has is ignored and dropped at the
  next save; an older app, or another device, deleting a group's first or last stop can so let
  logs that had only joined fall out of it. A group with fewer than two listed logs the trip still
  has, or with no name, is dropped at the next save; one whose span holds fewer than two stops
  for any other reason is only not shown. Dropping is not an edit of the group
  ([sync.md](features/sync.md), "Conflicts"). Group identifiers are unique, as all identifiers are.
- **Empty text is no text.** An empty name, title or description is not written, and reads as
  absent; so does a title of spaces only.

## deleted.json

When a trip was last deleted and last restored
([trips.md](features/trips.md), "Deleting a trip"). It is beside `trip.json` rather than in it, so
a delete is not an edit of the trip: deleting and restoring never touch `trip.json`, and a trip
that cannot be read can be deleted all the same.

| Field | Holds |
|---|---|
| `schemaVersion` | The version of this file, `1` |
| `deletedAt` | When the trip was last deleted, an instant |
| `restoredAt` | When it was last restored, an instant; absent if never |

- **The trip is in Recently deleted** when `deletedAt` is not before `restoredAt`: at the same
  time, the delete wins ([sync.md](features/sync.md), "Conflicts"). Two copies merge by taking
  the later of each. A delete or restore is stamped after the one it undoes, even by a device
  whose clock is behind.
- **The 30 days** count from `deletedAt`; a `deletedAt` in the future shows 30 days left.
- It is checked when read and follows "Changing the format": unknown fields are kept, and a
  newer version is never rewritten, so such a trip can be removed but not restored or replaced.
  One that fails the check, or is empty from a failed write, leaves the trip in Recently deleted
  with no time to count from; Restore writes it anew.
- It is left out of exports and ignored on import.

## Changing the format

- **A field whose values can grow** (how a photo's place was estimated, why a log is on the to-do list)
  reads a value it does not know as a generic one ("estimated", "to do") and keeps it as it is
  when writing back. A new value there does not change the version.
- **Adding a field does not change the version.** Readers treat a missing optional field as
  absent, and keep fields they do not know when they write the file back, at any depth, so an
  older app on one device does not erase what a newer one on another device added. Sync's change times and
  deletion records arrive this way ([sync.md](features/sync.md), "Conflicts").
- **Anything else raises the version**: removing or renaming a field, or changing what one means.
  The app upgrades an older trip when it opens it and writes the new version back. It does not
  read a newer version than it knows, even partly: it shows an error saying the app needs
  updating, and never rewrites the file.
- **Version 2** (decided December 2026) changed what coordinates mean: a place's or a photo's
  may be rounded, marked `approximate`, and an older app would show the rough point as exact. A
  version 1 file holds nothing approximate, so it upgrades with no other change. The app reads
  both and writes 2 on every save, so an older app on another device that syncs the trip cannot
  open it until it is updated, and says so.
- **Every `trip.json` read is checked** against the format before the app uses it, wherever it
  came from ([implementation-guidelines.md](implementation-guidelines.md), "Static checks"). A
  file that fails the check is reported as an error naming the field at fault, never partly
  loaded, and never shown as if the trip did not exist.

## Where the folders live

- **On the device**, in the browser's private file storage for the app. This is the copy the app
  reads and writes ([sync.md](features/sync.md), "Overview"). A browser without this storage,
  as some private windows are, cannot keep a trip, so the app says so and asks for a regular
  window rather than hold trips in memory that a reload would lose. Storage that exists but fails
  when opened is an error, and is shown as one
  ([implementation-guidelines.md](implementation-guidelines.md), "Errors"). The app asks the
  browser to keep this storage, and an app added to an iPhone's home screen or a Mac's Dock has
  storage of its own, apart from the browser's ([platform.md](platform.md), "Installing").
- **Kept location history**, the part of an imported history covering a trip's dates
  ([location-history.md](features/location-history.md), "What is kept"), is a file on the device
  only, `.history/<trip id>.json` at the top of the app's storage, beside the trips' folders and
  never inside one, so nothing that copies a trip's folder (an export, Drive, a shared folder)
  ever carries it. A dot cannot start a trip's identifier, so it is never read as a trip or as a
  folder a stopped import left. It holds the days kept, as ranges of local dates, and the stays and
  recorded positions within them, and is checked when read, as `trip.json` is; one that fails the
  check is an error, never read as nothing kept.
- **In Drive**, in the app's hidden space, one folder per trip, named by the trip's identifier, with
  `trip.json`, `deleted.json` and `photos/` as the device keeps them; a trip shared by a link, once
  that is built, is copied to a visible folder ([sync.md](features/sync.md), "Read-only sharing"). Photo files are
  matched by the hash in their names: one whose name differs is renamed, never uploaded again. A
  device that writes a `trip.json` to Drive also uploads the copy of each photo whose time or
  coordinates changed from the one there. Two folders for one trip, as two first uploads at once can
  leave, are merged into the older. Beside the trips' folders, `removed/<trip id>.json` records each
  trip removed for good: `schemaVersion` (`1`), `id`, and `at`, an instant. A record that cannot
  be read (not JSON, a newer version, another id than its file's name, no instant) leaves the trip
  its file names alone: never uploaded or downloaded, and reported. Kept location history is never
  uploaded.
- **Out of the app**, a trip can be exported as a single archive of its folder, and an archive
  exported this way can be imported again, to keep, to move to another device or browser with no
  Drive, or to give to someone else. Keeping trips safe from a lost device is Drive's job, not
  this. There are two kinds, laid out the same way:
  - **The full archive**, from "Export first" ([trips.md](features/trips.md), "Deleting a trip"),
    takes the trip out of the app whole: its `trip.json` as the device keeps it, private marks
    and `importedFrom` included.
  - **The share export**, from Export trip ([trips.md](features/trips.md), "Exporting a trip"),
    holds what its sheet chose. Its `trip.json` has no `importedFrom` and no private marks, and
    carries `partial`, and `sharedBy` when the sheet named someone, at its top level ("trip.json"). With private items left out,
    it has neither them nor their unknown fields, nor the photo files of photos it leaves out,
    and when partial it has no `removed`, so it records no deletion of what it left out.
  - **A place shown as area only** has, in a share export, its point snapped to the centre of a
    grid cell about 1 km across (0.01° of latitude, and as wide in longitude, by distance), the
    same for every point in the cell, with `approximate: true`. It keeps its name and loses its
    provider identifier, candidates, `lookUp` and unknown fields. Each photo of a log at it has its present
    coordinates snapped the same way, marked `approximate`, and no unknown fields. Its reduced
    copy has its location removed and the rounded point written in when its coordinates are
    present, whatever its record said before; its pixels are not encoded again. A copy that
    cannot be rewritten fails the export, so no exact position is ever in the file. Every other
    copy is the device's, byte for byte.
  - The archive is a zip holding one folder, named by the trip's identifier, with the trip's
    files as the device keeps them, but only the photo files a record in `trip.json` names: a
    file left by a delete or a replace that stopped halfway is not taken. Entries are stored, not compressed, since JPEG does
    not shrink. Any computer opens it without the app.
  - Importing reads any zip of that folder, compressed or not, so a user may unzip one, look, and
    zip the folder again with any tool. A `\` in an entry's path is read as `/`, as some
    Windows tools write it. Entries such as `__MACOSX/` and names starting with a dot
    are ignored first. What is left must be one folder, holding `trip.json`, named as the trip's
    identifier. A `trip.json` at the top of the zip, two folders, or a folder renamed are each
    reported as such.
  - Its `trip.json` is checked as one read from the device. Only `trip.json` and the reduced
    copies of the trip's photos, found by the hash in their names, are taken from it. A path
    leaving the folder fails the whole archive. A photo with no file in the archive opens
    without its copy, as one whose copy is missing on the device.
  - `sharedBy` and `partial` are read on import, to preview the file and warn before a replace
    ([trips.md](features/trips.md), "Exporting a trip"), and never written to the device, Drive or
    a later export. Importing a share export as a new trip, a kept copy or a replace sets
    `trip.importedFrom`, which on its own changes no change time (a replace is an edit anyway). A full archive never
    sets it, and a merge leaves it as it was.
  - Importing writes the photos first and `trip.json` last, and removes what it wrote if anything
    fails, so a trip is never partly imported. A folder without `trip.json`, or with an empty one,
    is what the app leaves when it stops during an import, a trip's first save or a delete. It is
    not a trip: it is not listed, and the next import of that trip replaces it.
  - **Replacing** a trip the device holds writes in its folder: first the archive's photos, then
    `trip.json` in one write, then it removes the photo files the new record does not name. A
    stop before `trip.json` leaves the old trip whole; a stop after leaves the new one whole.
    Either may leave photo files no record names, which are ignored. A same name means the same
    time and hash, so the same picture. The new `trip.json` is stamped as an edit of the device's
    version ("trip.json", `changedAt`): what differs is changed now and what the archive lacks is
    recorded in `removed`, so the replace still holds after a sync. Where the device's version
    cannot be read, everything is changed now. A new trip and a kept copy keep the archive's times.
    For a trip in Recently deleted, `restoredAt` is written after `trip.json`; a stop between the
    two leaves the new trip whole, still in Recently deleted.
  - **Keeping both** writes the archive's trip under a new identifier and folder: only `trip.id`
    and the name change, besides `importedFrom` for a share export; everything else, unknown
    fields and photo files included, is kept.
  - **Merging** writes in the device's folder: first the archive's photo files the device does
    not have, by hash, then the merged `trip.json` in one write ([trips.md](features/trips.md),
    "Exporting a trip"; [sync.md](features/sync.md), "Conflicts"). It removes no photo file and
    records nothing in `removed`. A photo whose time the archive's version changed later is
    renamed and its copy rewritten, as an edit does ("Layout"). A stop before `trip.json` leaves
    the device's version whole.
  - **Deleting** a trip first moves it to Recently deleted, which keeps its folder and its kept
    location history as they are and writes only `deleted.json`. "Delete now" and the removal
    after 30 days ([sync.md](features/sync.md), "Deleting a trip") remove it for good: its kept
    location history first, then its `trip.json`, then its folder, so a removal that stops
    halfway leaves a folder that is not a trip, and never a kept history for a trip that is gone.
    A trip the account's Drive holds is first recorded as removed, on the device until Drive has it
    ([sync.md](features/sync.md), "Deleting a trip").
