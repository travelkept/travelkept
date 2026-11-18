# Photo import

Importing photos is how most of a trip's logs get created. The user selects many photos at once;
the app reads each photo's capture time and coordinates, creates a log per photo, places it on the
map when it can, and puts everything it could not decide in front of the user.

## Overview

1. The user selects photos from their device.
2. For each photo the app reads capture time, time zone offset if present, and coordinates if
   present. Nothing is uploaded anywhere during this step; reading happens on the device.
3. Each photo becomes a log at its capture time, in the trip being imported into.
4. Photos taken close together in time and place form a visit. A visit with coordinates gets a
   place: an existing place of the trip if one is close enough, otherwise a new place matched
   against nearby points of interest, marked as inferred.
5. A photo without coordinates becomes a log without a place and is listed for review.
6. The app shows a summary: how many photos, how many placed, how many need review.

A single photo added to a log by hand goes through the same reading, with the user choosing the
place directly.

## Reading metadata

Metadata is a head start, never a decision ([principles.md](../principles.md), "Never trust
metadata"). The app reads what it can and shows the user what it found.

- Capture time is taken from the photo's metadata. If absent, the file's modification time is used
  and the log is marked for review, since that time is often the download or copy time.
- Coordinates are taken from the photo's metadata. Coordinates that are present but zeroed or
  invalid count as absent, and the app says they were stripped rather than missing (see "Platform
  limits").
- Time zone comes from the metadata's offset when present, else from the coordinates, else from
  the trip's home zone ([concepts.md](../concepts.md), "Time").
- Formats the browser cannot display are converted to one it can for the stored copy. The
  metadata is read from the original before conversion.

## Placing photos

A place is meant to be what the user would call it: a temple, a restaurant, a station. A bare
point with an address is the fallback, not the goal.

- **Visits.** Photos are taken in time order. Consecutive photos close in both place and time
  belong to one visit, so walking around one temple for an hour gives one visit, and coming back
  to the hotel in the evening gives another. Grouping chains from photo to photo, so a visit can
  cover a large site. All photos of a visit share one place, and the review asks about the visit
  once, not about each photo.
- **Near an existing place:** if any photo of a visit is within a short walking distance of a
  place already in the trip, the visit's logs point at that place. Two visits to the same hotel
  share its place.
- **Otherwise a new place**, marked as inferred so the user can tell it from a place they chose.
  The map provider is asked for points of interest near the visit, such as sights, restaurants and
  shops ([map.md](map.md), "Map provider"):
  - When exactly one candidate is close and clearly the likely one, the place takes its name.
  - Otherwise the place stays unnamed and the review offers the nearest few candidates, nearest
    first, with their kind and distance. Photo coordinates are often tens of meters off, and a
    busy street has many candidates within that, so the app does not guess between them.
  - With no provider available, the place stays unnamed and shows its coordinates until the user
    names it or matches it later.
  - The place keeps the visit's own coordinates, not the candidate's. They came from the user's
    photos, so they are the user's data.
- **No coordinates:** the log gets no place. The review list suggests a place from the logs
  immediately before and after it in time, when both exist and share a place. The user confirms,
  picks another place, or leaves it unplaced.

The user can change any of this afterwards: move a log to a different place, rename or move an
inferred place, or split a visit the app grouped into two.

## Review

Import ends with a review step, not a silent result.

- A summary line: total photos, placed, time-only, no usable metadata.
- A list of what needs attention: visits with an inferred place to name or confirm, logs with no
  place, and logs with an uncertain time. Each row shows the photos, what the app decided, and
  why. A visit's row offers its candidates, a search for another name, leaving the place unnamed,
  and splitting the visit. The layout of this list is decided when it is built.
- Nothing is lost by skipping review. Unreviewed logs stay marked in the timeline
  ([timeline.md](timeline.md), "Reviewing imported logs") and can be dealt with later.

## Duplicates

Importing the same photo twice creates one log, not two. A photo is the same if its content
matches a photo already in the trip, so re-running an import after adding a few photos is safe.

## Keeping originals

Every imported photo is kept as a reduced copy sized for viewing on a screen. Whether the original
is kept as well is the user's choice, from two modes:

| Mode | What is kept | Guarantee | Space per photo, typical |
|---|---|---|---|
| **Reduced copy only** (default) | The reduced copy | None for the original; it stays wherever the user keeps it | about a fifth of the original |
| **Exact original** | The reduced copy, and the original compressed without loss | The original file can be recovered byte for byte | about four fifths of the original, on top of the copy |

- **Order of work.** Reduced copy only comes first and is the default. Exact original follows.
  A third mode that trades a small loss for much less space is deferred
  ([open-questions.md](../open-questions.md), "A smaller lossy original mode").
- **Where originals live.** In remote storage only (Drive, or a local folder the user chose), never
  in the browser's own storage, which is too small and too easily cleared. With no remote storage
  set up, the exact original mode is unavailable and the app says why.
- **Changing the mode affects new imports only.** Photos already imported keep exactly what was
  stored for them; nothing is converted, deleted or uploaded again. Each photo records which
  mode it was kept in, so a trip can hold photos kept different ways. Importing a photo again
  does not add an original to it; the duplicate rule still applies.
- **Compressed once.** An original is compressed a single time, from the file the user imported.
  It is never recompressed from an already compressed copy, since every lossy pass loses more.
- **Formats the exact mode cannot shrink.** When the original is not in a format that can be
  recompressed without loss, the exact mode keeps the file unchanged.
- **The space cost is shown before it is spent.** Choosing a mode shows an estimate for the trip's
  photos against the space left in the user's storage.
- **Getting the original back.** A photo kept in the exact mode can be downloaded as the
  recovered original, in the format it was imported in.

## Platform limits

- **Android browsers never receive photo coordinates.** The operating system zeroes them for any
  app without a media-location permission that browsers cannot hold. The app detects the zeroed
  pattern and tells the user that location was stripped by the device, with the suggestion to
  import from a desktop. Capture time is unaffected. Details and the upgrade path in
  [platform.md](../platform.md).
- **Photos that passed through messaging apps or screenshots** usually have no metadata at all.
  They import as time-only logs at best.
- **Desktop import keeps everything** the photo originally had, provided the photo reached the
  desktop by a route that preserves it. The verified route is in [platform.md](../platform.md),
  "The Android photo-location limit".

## Not in scope

- Reading the device's photo library automatically. The user selects what to import.
- Editing photos beyond rotation to match their orientation metadata.
