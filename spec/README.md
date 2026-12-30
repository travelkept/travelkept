# Trip app specification

This directory is the ground truth for how the trip app is intended to behave: what it is for,
the concepts it is built on, what each feature does, and the principles that settle design
questions. It is written for the maintainer, for contributors, and for agents working on this
codebase.

The app is a personal travel log: one workspace per trip, places pinned on a map, a day-by-day
timeline of logs and photos, and sync between devices through the user's own Google Drive, with no
server run by the project.

When this spec disagrees with the code or other documentation, the spec describes the intent. The
code is either behind or wrong.

The spec deliberately says nothing about languages, frameworks, databases or libraries. Those are
implementation choices and can change without changing what the app is.

## Layout

| Path | What it holds |
|---|---|
| [`principles.md`](principles.md) | Why the app exists, its goals and non-goals, and the principles that settle design questions |
| [`concepts.md`](concepts.md) | The domain model: trips, places, logs and photos, and how they relate |
| [`platform.md`](platform.md) | Where the app runs, why it is web-first, and the Android app around it |
| `features/` | What each user-facing feature does, its edge cases, and what it deliberately does not do |
| [`features/map.md`](features/map.md) | Pinning places, searching by name, connecting places with lines |
| [`features/timeline.md`](features/timeline.md) | The day-by-day timeline and how it moves with the map |
| [`features/photo-import.md`](features/photo-import.md) | Importing photos in bulk and turning their metadata into logs |
| [`features/trips.md`](features/trips.md) | Creating, listing, renaming, deleting (Recently deleted), exporting and importing trips |
| [`features/location-history.md`](features/location-history.md) | Placing photos from location history the user imports |
| [`features/sync.md`](features/sync.md) | Offline-first storage and sync through Google Drive |
| [`features/sharing.md`](features/sharing.md) | Sharing moments of a trip as an image |
| [`trip-format.md`](trip-format.md) | How a trip is kept as files, on the device, in Drive and in a shared folder |
| [`implementation-guidelines.md`](implementation-guidelines.md) | Principles for writing and reviewing the implementation: structure, checks, and how changes are verified |
| [`drive-spike.md`](drive-spike.md) | Findings on Google sign-in and Drive's app space, ahead of building sync |
| [`open-questions.md`](open-questions.md) | Assumptions still to verify and decisions still to make |
