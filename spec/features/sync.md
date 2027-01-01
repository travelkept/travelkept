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

## Signing in

Sign-in is quiet and never nags. The app never asks the user to sign in on its own, and nothing
else waits for it.

- **The account button** sits at the top right of the trip list: the first letter of the account's
  email in a circle once signed in, a plain person icon before. The app does not ask for the
  account's picture, which would need one more permission ("What the app asks for"). Tapping it opens a small panel:
  - signed out: "Sign in with Google", with one line on what it is for (keep trips on every
    device, in the user's own Drive);
  - signed in: the account's email, the sync status in words ("Sync status"), and "Sign out".

  On a desktop the panel is a small box by the button. On a phone it is a sheet from the bottom
  over the dimmed page, and a tap above it closes it.
- **On a fresh device** the new-trip form ([trips.md](trips.md), "Creating a trip") also has a
  "Sign in with Google" link, so a user who already syncs elsewhere restores their trips instead
  of starting an empty one. Signing in there pulls every trip and opens the trip list. While
  signed in with no trip to list, the form has the account button in the link's place.
- **In the Android app** sign-in is Android's own Google sign-in, not the web's, since Google
  refuses sign-in inside the app's embedded page ([platform.md](../platform.md), "The Android
  app"). It looks and behaves the same to the user, and renews with no tap.
- **Where sign-in cannot work, it is not offered**: in the Android app on a phone without Google
  Play services, where sync is had by using the site in the phone's browser instead, and in a copy
  built with no client ID ([platform.md](../platform.md), "Hosting and keys"). There the account
  button and the form's link are not shown, and the app works on that device alone. An Android app
  older than sign-in says to install the latest app instead ([platform.md](../platform.md), "An app
  older than its site").
- **Google's own screens.** "Sign in with Google" opens Google's standard account chooser and
  consent screen. The app bundles its own client ID for this, so the user sets nothing up
  ([principles.md](../principles.md), "Keys belong to the user").
- **What the app asks for**, and nothing more:
  - the app's own hidden space in Drive, where synced trips live ("What is stored in Drive");
  - the files the app itself makes in visible Drive, for sharing ("Read-only sharing"). Asked for
    from the first sign-in, before sharing is built, so sharing never needs a second consent;
  - the account's email address, to show which account is signed in.
  Google's consent screen may let the user untick some of these. Without the app's own space the
  sign-in does not go through, and a notice says Google did not give access to Drive; without the
  visible files, it does, and sharing asks again when it is built.
  There is no server in between: the page receives a short-lived token from Google and talks to
  Drive directly. The token lasts an hour and is kept in memory only, never stored.
- **Renewing in a browser.** A browser cannot renew the token without a tap
  ([drive-spike.md](../drive-spike.md), "Sign-in on the web"). "Sync now" renews it, when it has
  run out, in a window that opens and closes by itself, with no choice to make, and then syncs.
  When there is something to sync, the status says how many trips changed on this device ("Sync
  status"). It is routine, not a fault, and is never shown as one. When it has run out and there
  is nothing to sync, nothing changes: no dot, no prompt, the status reads as while the token
  lasts (decided December 2026), and "Sync now" still pulls what other devices changed. The account
  is remembered on the device, its token never, so a reload is the same as a token run out,
  whatever the status was before. An answer from Google that does not say how long the token
  lasts counts as one hour.
- **Drive refusing a token** that should still last counts as the token run out, except for a
  token granted under 5 minutes ago: that request is tried once more after about 2 seconds, and
  refused again, the status is "Couldn't sync: Google Drive refused access", with "Try again".
- **A renewal that comes back for another account** than the one shown (the browser had signed
  out of it, and the user picked another in Google's chooser) is not taken: the status becomes
  "Sign-in expired", and "Sign in again" lets the user choose.
- **Fresh sign-ins** ("Sign in with Google", "Sign in again") open Google's account chooser;
  Google shows the consent screen only when consent is still needed.
- **Signing out** stops sync, forgets the token and the account, and keeps the device's trips. A
  sync under way writes nothing more. The device remembers which account it last synced with, and
  which account each trip belongs to.
- **A device's first sign-in**, and **signing in with another account** than the one the device
  last synced with, never move the device's trips into the account silently. When the device has
  trips to upload, the app asks "Upload the N trips on this device to <email>?" with "Upload",
  "Keep on this device" and a quiet "Not now", before anything syncs. "Not now" closes the
  question without an answer: nothing syncs, nothing else waits, and it is asked again each time
  the list or the panel is opened until answered. It does not ask when no trip would be uploaded,
  so a device with no trip just pulls. A renewal of the same account is not a sign-in and asks
  nothing. N counts the trips not yet that account's, leaving out Recently deleted ("Deleting a
  trip"), which are never uploaded while they stay there.
- **Trips kept on this device** do not sync, and the account's trips are pulled beside them. Trips
  made after the answer sync with the account. The panel says "N trips kept on this device only",
  counting those in the trip list and not those in Recently deleted, with "Upload them", which
  uploads them to the account signed in. Trips kept from an earlier account stay with it: signing
  back in to it syncs them again. A trip uploaded to the new account stays in the old account's
  Drive too: signed in to the old account, the device skips that copy while it holds the trip as
  the other account's, and once it no longer holds the trip, the copy downloads as the old
  account's ([open-questions.md](../open-questions.md), "A trip in two accounts").
- **A device has synced to an account** from the first trip it uploads to or downloads from that
  account's Drive, noted at once. Writing the record of a removal there, or removing a trip there,
  counts too. A sync that exchanges nothing does not.
- **Trips made apart are never merged.** Trips made separately on two devices stay two trips in
  the list once both sync with the same account, even with the same name and overlapping dates
  (decided December 2026). The app cannot tell a duplicate from two trips that look alike, and
  keeping both loses nothing; the user can delete the one they do not want.

## Sync status

The status is a small dot, on the account button's picture on the trip list and next to the
trip's title inside a trip. Until the dot is built inside a trip, it shows on the account button
only. Tapping the dot (or the account button) shows the status in words
and any action, in the account panel. The dot's look for each state is the design's to settle;
the states and words are:

| State | Words | Action |
|---|---|---|
| Signed out | no dot | "Sign in with Google" |
| Synced | "Synced at 14:32" | "Sync now", not offered offline |
| Syncing | "Syncing 3 of 12" (trips); while a trip's photos move, "Uploading 12 of 28 photos · 43%" or "Downloading 40 of 160 photos · 25%" | none |
| Pending | "Pending: offline, 2 trips changed on this device" | none; sync resumes by itself |
| Failed | "Couldn't sync: Drive is full" (or another reason) | the action for that reason, such as "Manage storage", or "Try again" |
| Token run out | "2 trips changed on this device" | "Sync now", whose tap renews sign-in and syncs |
| Sign-in expired | "Sign-in expired" | "Sign in again" |

Under the photo words are a thin bar and the trip's name, followed when several trips sync by
"· 2 of 3 trips". The numbers are the current trip's photos to send or to fetch, not all it has:
a trip that does both shows Downloading and then Uploading, each from 0, and renames and removals
are not counted. The percent is by number of photos.

"Sync now" shows whenever signed in and no run is going, and syncs everything at once, both ways.
A token that has run out is renewed first ("Signing in"). It is hidden while the browser says it
is offline (Pending, or "Synced at" with nothing waiting), where it could do nothing, and while
Failed, which has its own action.

A token run out is the routine hourly renewal in a browser ("Signing in"), and looks as quiet as
Pending. "Sign-in expired" is only for when Google refuses: access removed, password changed, or
the account gone. The Android app never asks for a tap to renew. The dot never covers the screen,
never opens by itself and never blocks editing ("Failure"). It is green only with "Synced
at <time>". It is grey before anything has synced (as while the first sign-in's question waits),
for pending and for a token run out, blue while syncing, and red for failed and expired.

The app syncs at sign-in (a first sign-in on a device with trips asks first, "Signing in"), a few
seconds after each save, when the device comes back online, every
5 minutes while open, while a token lasts, and on "Sync now" and "Try again". The count is of trips changed on
this device since they last agreed with Drive, and of trips removed for good that Drive does not
know of yet. Offline with nothing waiting reads "Synced at". The time of the last sync is kept, so
a reload reads the same.

## What is stored in Drive

Each trip is a folder in the layout of [trip-format.md](../trip-format.md), the same as on the
device.

- One record per trip holding the trip, its places, logs and photo references.
- The reduced-size photo copies, stored once each and referenced from the record.
- The originals, only when the user has chosen a mode that keeps them
  ([photo-import.md](photo-import.md), "Keeping originals"). They upload in the background after
  the reduced copies, so a trip is usable on other devices before its originals arrive.
- Nothing else: no account data, no app settings, no keys, no kept place lookups
  ([map.md](map.md), "Lookups kept on the device"). Settings are per device.

The data lives in a space Drive sets aside for the app, invisible in the user's normal Drive
browsing, so it cannot be moved or edited by accident. The user can still see its size and delete
it from Drive's own settings, which is the user's way to start over. A trip the user shares is the
exception: it moves to a visible folder, because Drive cannot share the hidden space (see
"Read-only sharing").

## Conflicts

Two devices can edit the same trip while apart. The rule is **last edit wins, per item**:

- The trip, and each camera's clock correction ([photo-import.md](photo-import.md),
  "Correcting a camera's clock"), place, log, photo and group, carries the time it was last changed. On sync, for each item, the
  copy with the later change replaces the other.
- Deletions win over edits made before the deletion and lose to edits made after it; at the same
  time, the delete wins.
- A group ([concepts.md](../concepts.md), "Group") is an item like a log, with its own change
  time: its name, its recorded stops and its chosen cover change when the user changes the group
  or a recorded stop leaves ([timeline.md](timeline.md), "When stops change"), and ungrouping deletes it.
  A log joining a group's span changes neither the log nor the group, so an import on one device
  that only adds logs never overrides a rename on another, and dropping a group whose recorded stops are gone
  ([trip-format.md](../trip-format.md), "trip.json") is not an edit either. Groups that two devices made over the same logs are kept
  apart by the rule for spans that overlap ([timeline.md](timeline.md), "When stops change").
- Each camera's correction is an item of its own, so corrections of two cameras both last, and
  renaming the trip neither loses a correction nor brings back an older one.
- A trip is never merged at the whole-trip level. Two devices adding different logs to the same
  trip both keep their logs.

Edits change only the items they are about: renaming a place changes the place, not the logs at
it; moving photos changes those photos and the logs they leave and join, and an import that adds
photos to a log changes that log, so photos just imported are never lost to a delete made before
the import; choosing a log's cover, or going back to its automatic one, changes the log, and
doing so for a group changes the group (the user's decision, December 2026;
[timeline.md](timeline.md), "A log's own cover", "A group's own cover"); the to-do list's gap
changes the trip. A cover dropped because its photo is no longer in its log or group is not an
edit ([trip-format.md](../trip-format.md), "trip.json"). What the app fills in by itself, a place's offered names and the lookup it
owes, is not an edit, and neither is a place's city ([sharing.md](sharing.md), "Cities"). The
whole-item rule decides which copy of the place is kept, its city with it, and a city lost that way
is looked up again. Between two copies that differ in nothing else, the one with a city is kept.

A merge then keeps the trip whole, which is not an edit either:

- A place a remaining log is at is kept, even if another device deleted it.
- A photo whose log was deleted goes with it, even if the photo was edited later. So a log merged
  into another and edited later on another device comes back without its photos.
- A photo on a camera's clock takes that camera's correction: one corrected or imported on a
  device that had not seen the latest moves by the difference, before logs follow their photos.
- When the two copies hold the same photo twice (the same content, imported on both devices,
  [photo-import.md](photo-import.md), "Duplicates") and one copy is kept, a log's or a group's
  chosen cover naming the copy dropped names the kept copy instead, when the kept copy is in that
  log, or in that group's stops. Otherwise the cover is dropped and the automatic one shows.
- A log whose time the user did not set takes the time its photos give it, and is on the to-do
  list for "time may be wrong" exactly when that time comes from a file
  ([timeline.md](timeline.md), "Editing a log").

One limit: photos that another device placed by estimate at the old times keep those places when
a merge moves their times ([open-questions.md](../open-questions.md), "A clock correction under
sync").

This can lose an edit when the same field of the same log is changed on both devices within one
sync gap. For one person with two devices that is rare, and the rule is one the user can predict
([principles.md](../principles.md), "Simple rules over clever ones"). If it proves wrong in
practice, the evidence goes in [open-questions.md](../open-questions.md) before anything smarter
is built.

## Failure

- A sync that fails leaves the local copy untouched and tries again later. The user sees a status
  (synced, pending, failed with reason) but is never blocked. Drive is written before the device,
  and photos before the `trip.json` that names them. A trip's photos move 4 at a time, and a run
  that follows one cut short sends only those Drive lacks.
- Each failure's status:

| What happened | Status |
|---|---|
| No connection, as the browser says | Pending, or "Synced at" with nothing waiting |
| A request fails at the network while the browser says it is connected, three tries in a row | "Couldn't reach Google Drive", "Try again". The details name the error and the request |
| Drive refuses the token | the token counts as run out: the trips changed on this device, if any wait |
| Drive refuses a token granted under 5 minutes ago, twice | "Couldn't sync: Google Drive refused access", "Try again" |
| A renewal is refused | "Sign-in expired", "Sign in again" |
| No access to Drive | "Couldn't sync: Google didn't give access to Drive", "Sign in again" |
| Drive is full | "Couldn't sync: Drive is full", "Manage storage", which opens Google's storage page |
| Drive is busy, three tries in a row | "Couldn't sync: Drive is busy", "Try again" |
| Drive fails otherwise | "Couldn't sync: Drive didn't answer", "Try again" |
| A trip's copy, on the device or in Drive, cannot be read | "Couldn't sync 1 trip: its file can't be read", "Try again". Neither copy is written, and the other trips sync |
| The record that a trip was removed cannot be read | "Couldn't sync 1 trip: its record of removal can't be read", "Try again". The trip is neither uploaded nor downloaded |
| A trip's copy is from a newer version of the app | the same, "saved by a newer version of the app", "Check for update" |

- Trips skipped for different reasons are counted together, as "Couldn't sync 2 trips: their files
  can't be read", with "Try again". "Check for update" is offered only when every one of them is
  from a newer version.

- A trip with work running, a form, the cover picker or the share dialog open on it, or changed
  while the sync read it, is left for the next run. The share dialog holds sync because the cities
  it finds are saved to the trip ([sharing.md](sharing.md), "Cities"). The cover picker holds it
  because a sync is work on the trip, which would make its tiles wait under the user's tap
  ([timeline.md](timeline.md), "A log's own cover").
- Signing out stops sync and keeps the local copy. Signing in on a new device pulls everything. A
  first sign-in on a device with trips of its own asks before anything syncs ("Signing in").
- Drive quota or permission errors are shown as such, with the action the user can take
  ("Sync status").

## Deleting a trip

Deleting a trip deletes it everywhere: on this device, on the user's other devices at their next
sync, and in Drive. It is not gone at once.

- **Recently deleted.** A deleted trip first goes to "Recently deleted", a list reached from the
  trip list. It stays there for 30 days, synced, so it shows in Recently deleted on every device.
  Restoring it brings it back on every device with its photos, as it was.
- **Never uploaded, never synced while there.** A trip in Recently deleted that was never uploaded
  to the account is not uploaded while it stays there, nor counted as waiting: it stays on the
  device alone, keeps its countdown, and can be restored or removed there. Restored while signed
  in, it uploads like any other.
- **After 30 days** the trip is removed from Drive and from every device. With no server, the
  removal is done by the app: the first signed-in device to sync after the 30 days removes it
  from Drive, and a device that was offline throughout removes its copy at its next sync. A trip
  an account's Drive has had is removed only by a sync, which judges by the device's and Drive's
  deletions together, so a restore made elsewhere is not undone. Until then the device only hides
  it, once its own record says the 30 days are over.
- **"Delete now"** in Recently deleted removes a trip at once, from this device and Drive, after
  a confirm; other devices remove it at their next sync.
- **The confirms** on a device that has synced to an account: Delete trip says the trip is
  deleted from all the user's devices and their Google Drive and can be restored from Recently
  deleted for 30 days; Delete now says "It is removed for good from this device and your Google
  Drive. Your other devices remove it at their next sync. This cannot be undone." What matters
  is that the device has synced, not only that it is signed in. On a device that never has, they
  speak of this device alone ([trips.md](trips.md), "Deleting a trip"). So do both for a trip
  kept on this device ("Signing in"), except one another account's Drive has had, since what is
  done to it is carried there at the next sign-in with that account. Delete trip then says "It
  moves to Recently deleted on this device, and in <that email>'s Google Drive when you next sign
  in with it, where you can restore it for 30 days.", and Delete now "It is removed for good from
  this device, and from <that email>'s Google Drive when you next sign in with it. This cannot be
  undone." Delete now speaks of this device alone too, on
  any device, for a trip that was never uploaded, since its removal never reaches Drive. Delete
  trip keeps the words above once the device has synced, since a listed trip is uploaded at the
  next sync.
- **Never signed in.** Recently deleted works the same on the device alone: 30 days, restore,
  Delete now.
- **Signed out after syncing.** A trip deleted on a device that synced before and is now signed
  out is deleted from Drive and the other devices when that device next signs in to the same
  account, as if it had been deleted then. The confirms still speak of all the user's devices
  and their Google Drive.
- **Originals kept in a local folder** the user chose ([photo-import.md](photo-import.md),
  "Keeping originals"): whether they are deleted too is open
  ([open-questions.md](../open-questions.md), "A deleted trip meeting its own copy").
- **A deleted trip stays deleted.** Drive keeps a record that the trip was deleted and when, so a
  device that still holds it does not bring it back through sync. Restoring records when it was restored, so a later sync brings it back everywhere. A trip
  removed for good is removed for good: its removal beats a restore made on a device that had not
  heard of it. Only the identifier stays removed: an archive of a trip removed for good imports
  as a new trip, "<name> (copy)", and so does any trip a device holds under a removed identifier
  that it never synced with the account.
- **Edits after a delete.** An edit made on another device to a trip deleted elsewhere does not
  bring it back: the delete wins. The edit is kept in the trip in Recently deleted, so restoring
  the trip shows it.

## Read-only sharing

Sharing moments of a trip as an image is built ([sharing.md](sharing.md)). Sharing a link, below,
is deferred. Until then, exporting a trip and importing it elsewhere sends the whole trip
([trips.md](trips.md), "Exporting a trip").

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
set up. Like the sign-in client ID ("Signing in"), the user does not supply it, and it grants
access to nothing the public link does not already grant.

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
