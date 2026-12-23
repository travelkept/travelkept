# Sync

Every device holds a full copy of the user's trips. Google Drive, in the user's own account, is
the meeting point that brings copies into agreement. There is no server of the project's in the
path ([principles.md](../principles.md), "Own your data").

## Overview

- All reads and writes happen against the device's local copy. The app is fully usable with no
  connection ([principles.md](../principles.md), "Offline first").
- When connected and signed in, the app pushes local changes to Drive and pulls changes other
  devices pushed. This runs in the background and on demand.
- The unit of sync is the trip. Each trip is stored in Drive as its own record plus its photos.
- Sync is optional. A user who never signs in has a single-device app that works completely.

## What is stored in Drive

Each trip is a folder in the layout of [trip-format.md](../trip-format.md), the same as on the
device.

- One record per trip holding the trip, its places, logs and photo references.
- The reduced-size photo copies, stored once each and referenced from the record.
- The originals, only when the user has chosen a mode that keeps them
  ([photo-import.md](photo-import.md), "Keeping originals"). They upload in the background after
  the reduced copies, so a trip is usable on other devices before its originals arrive.
- Nothing else: no account data, no app settings, no keys. Settings are per device.

The data lives in a space Drive sets aside for the app, invisible in the user's normal Drive
browsing, so it cannot be moved or edited by accident. The user can still see its size and delete
it from Drive's own settings, which is the user's way to start over. A trip the user shares is the
exception: it moves to a visible folder, because Drive cannot share the hidden space (see
"Read-only sharing").

## Conflicts

Two devices can edit the same trip while apart. The rule is **last edit wins, per item**:

- Each place, log, photo and group carries the time it was last changed. On sync, for each item, the
  copy with the later change replaces the other.
- Deletions win over edits made before the deletion and lose to edits made after it.
- A group ([concepts.md](../concepts.md), "Group") is an item like a log, with its own change
  time: its name and its recorded stops change when the user changes the group or a recorded stop
  leaves ([timeline.md](timeline.md), "When stops change"), and ungrouping deletes it.
  A log joining a group's span changes neither the log nor the group, so an import on one device
  that only adds logs never overrides a rename on another, and dropping a group whose recorded stops are gone
  ([trip-format.md](../trip-format.md), "trip.json") is not an edit either. Groups that two devices made over the same logs are kept
  apart by the rule for spans that overlap ([timeline.md](timeline.md), "When stops change").
- A trip is never merged at the whole-trip level. Two devices adding different logs to the same
  trip both keep their logs.

Edits change only the items they are about: renaming a place changes the place, not the logs at
it; moving photos changes those photos and the logs they leave and join; the to-do list's gap
changes the trip. A log's time that follows its photos needs care in a merge
([open-questions.md](../open-questions.md), "A log's derived time under sync").

This can lose an edit when the same field of the same log is changed on both devices within one
sync gap. For one person with two devices that is rare, and the rule is one the user can predict
([principles.md](../principles.md), "Simple rules over clever ones"). If it proves wrong in
practice, the evidence goes in [open-questions.md](../open-questions.md) before anything smarter
is built.

## Failure

- A sync that fails leaves the local copy untouched and tries again later. The user sees a status
  (synced, pending, failed with reason) but is never blocked.
- Signing out stops sync and keeps the local copy. Signing in on a new device pulls everything.
- Drive quota or permission errors are shown as such, with the action the user can take.

## Read-only sharing

A user can let someone else view a trip, read-only, without the project hosting anything. The
user's Drive serves it; the app only reads.

How it works:

- The user shares a trip from the app. The trip's record and photos are copied to a visible
  folder in the user's Drive and that folder is set to "anyone with the link can view". The app
  gives the user a share link: the app's own address with the folder's identifier attached.
- A viewer opens the link and sees the trip. Nothing to install, no sign-in, nothing to paste.
  The app reads the folder through Drive's public access and shows the trip's timeline and map
  in a read-only view.
- The folder's identifier travels in the part of the link that browsers do not send to the
  server hosting the app, so the host never learns which trips are being viewed.
- A link pasted into a chat shows the app's generic title and no preview of the trip. A
  per-trip preview needs a server to produce it, which the project does not run.
- Unsharing is turning the folder back to private in Drive, from the app or from Drive itself.
  The link stops working at once. Deleting the folder does the same.
- The shared copy is a snapshot of the trip at share time and on each later sync of that trip,
  so it stays current while the user keeps syncing; it is never edited by the viewer.

What the user must understand before sharing, and the app must say:

- Anyone holding the link can see and download the trip's photos.
- Drive may refuse to serve a publicly shared file that is downloaded heavily in a short time.
  Sharing is for people the user knows, not for publishing.

Reading a public file needs an API key for Drive, which is free and carries no billing. The hosted
copy of the app may bundle a Drive-only key restricted to its own domain so a viewer needs nothing
set up. This is the one key the user does not supply, and it grants access to nothing the public
link does not already grant.

Only read-only viewing is in scope. Viewing is a different mode of the same timeline and map, not
a different app: a viewer sees exactly what the owner sees, minus editing.

## Not in scope

- Real-time or collaborative editing. Sync is between one user's devices. Sharing is one-way.
- Sync providers other than Google Drive, for now. The app talks to remote storage through an
  interface that names no provider ([implementation-guidelines.md](../implementation-guidelines.md),
  "Structure"), so another can be added later without touching the rest. A backend run by the
  project is deferred, not ruled out; see [open-questions.md](../open-questions.md).
- Sharing originals. A shared trip carries only the reduced copies, whatever mode the owner
  keeps originals in.
