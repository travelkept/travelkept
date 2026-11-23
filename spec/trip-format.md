# Trip format

How a trip is kept as files. The same layout is used on the device, in Drive and in a shared
folder, so a trip moves between them by copying files, never by converting them. A user who
stops using the app keeps a folder they can still read ([principles.md](principles.md), "Own your
data").

## Layout

One folder per trip:

```
<trip id>/
  trip.json                  the trip, its places, logs and photo records
  photos/<content hash>.jpg  the reduced copy of each photo
  originals/<content hash>.* the original, only in the exact original mode
```

- **Photos are named by the content hash of the file the user imported.** The same photo always
  has the same name, so a duplicate is found by name, and a photo file never changes once
  written: sync uploads it once and never compares it again.
- **Reduced copies are JPEG**, the format every browser and image viewer opens. A user browsing
  the folder sees their photos without the app.
- **Originals** are kept only where [photo-import.md](features/photo-import.md), "Keeping
  originals", allows: in remote storage, never in the browser's own storage. Their extension says
  how they were kept (`.jxl` for a recompressed JPEG, otherwise the original's own).
- **Everything else is in `trip.json`.** A trip of a few weeks has hundreds of logs, a size one
  file handles easily, and one file is one write to keep consistent.

## trip.json

Plain JSON, indented, readable in a text editor. One object:

| Field | Holds |
|---|---|
| `format` | The format version, `1` |
| `trip` | Identifier, name and home zone |
| `places` | Each place: identifier, coordinates, name if any, source (`search`, `manual`, `inferred`), and the map provider's identifier for it if any |
| `logs` | Each log: identifier, time, creation time, place identifier if any, description if any |
| `photos` | Each photo: content hash, log identifier, time, where the time came from, coordinates as read (`present` with values, `absent`, `stripped`) |

The fields follow [concepts.md](concepts.md); the code's types are the precise definition.

- **Times are written for people.** An instant is an ISO 8601 UTC time
  (`2026-10-22T04:21:19Z`); a zone is an offset (`+09:00`) or a zone name (`Asia/Tokyo`); each
  time records where its zone came from (`metadata`, `coordinates`, `trip`, `user`).
- **Identifiers are opaque strings.** Nothing may parse meaning out of them.
- **Each photo record carries its content hash**, which is also its file name under `photos/`.

## Changing the format

- **Adding a field does not change the version.** Readers treat a missing optional field as
  absent, and keep fields they do not know when they write the file back, so an older app on one
  device does not erase what a newer one on another device added. Sync's change times and deletion records arrive this
  way ([sync.md](features/sync.md), "Conflicts").
- **Anything else raises the version**: removing or renaming a field, or changing what one means.
  The app upgrades an older trip when it opens it and writes the new version back. It refuses a
  newer version than it knows, saying the app needs updating, and never rewrites it.
- **Every `trip.json` read is checked** against the format before the app uses it, wherever it
  came from ([implementation-guidelines.md](implementation-guidelines.md), "Static checks"). A
  file that fails the check is reported, never partly loaded.

## Where the folders live

- **On the device**, in the browser's private file storage for the app. This is the copy the app
  reads and writes ([sync.md](features/sync.md), "Overview").
- **In Drive**, in the app's hidden space, one folder per trip; a shared trip's folder is copied to
  a visible folder ([sync.md](features/sync.md), "Read-only sharing").
- **Out of the app**, a trip can be saved as a single archive of its folder, and an archive saved
  this way can be opened again. This is the backup that needs no Drive.
