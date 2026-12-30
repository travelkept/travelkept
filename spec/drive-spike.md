# Drive sync: technical spike

Findings from a desk study (December 2026) before Drive sync is built
([features/sync.md](features/sync.md)). Nothing here was run against Google yet: Google's
developer site could not be reached from where the study was done, so some points rest on
Google's documentation as quoted by search results, on the library's published type definitions,
and on known behaviour. Each such point is marked **to verify**, and the checks are listed in
[open-questions.md](open-questions.md), "Drive sign-in on the web" and "The app's space in Drive".
When an item is settled, the outcome moves to the spec it affects and leaves this note.

## Sign-in on the web

The app is a static page with no server. Google Identity Services offers such a page one way to
reach Drive: the **token model** (`google.accounts.oauth2.initTokenClient` and
`requestAccessToken`).

What it gives:

- **An access token, and nothing longer-lived.** The token is handed to the page in a popup's
  answer, with `expires_in` giving its lifetime in seconds. Google's access tokens last one hour
  (3600 seconds). There is no refresh token: a page cannot hold one, since obtaining one needs a
  client secret that only a server can keep.
- **Consent once.** After the user has agreed once, later requests for the same scopes skip the
  consent screen; with `login_hint` set to the signed-in email, they also skip the account
  chooser.
- **A new token needs the popup again.** Each `requestAccessToken` opens a popup window. When
  consent was given and `login_hint` names the account, the popup opens and closes by itself with
  no choice to make (with `prompt: ''`; `prompt: 'none'` asks Google to show nothing at all and
  fail instead). It is still a window the browser has to let open, and browsers block a popup not
  opened by a tap. So **a token cannot be renewed in the background**; renewing it is one tap
  that the user sees as a brief flash. **To verify:** how `prompt: 'none'` and `prompt: ''` behave
  today, and that an installed home-screen app on Android and iOS opens the popup and returns.
- **The email.** Asking for the `email` scope alongside Drive lets the page read the address
  from Google's user-info endpoint with the same token.
- **Third-party cookies are not needed** for the popup, so browsers that block them do not
  break it. **To verify** in Safari.

How often a user would tap: about once per hour of use, and only when the app needs Drive after
the hour is up. Concretely: opening the app the next day finds the token expired; the local copy
opens at once as always, and sync waits for one tap. A user who edits for three hours straight
taps about twice more. A user who never opens the account panel sees only the quiet dot.

**Recommendation.** Use the token model with `login_hint` and `prompt: ''`, keep the token in
memory only (never in storage), and renew it on a tap. Because the hourly renewal is routine and
not a fault, show it as its own quiet state, with a "Sync now" button in the account panel, and keep
"Sign-in expired → Sign in again" for when Google refuses the renewal (access removed, password
changed, account switched). Decided December 2026 as recommended
([features/sync.md](features/sync.md), "Signing in", "Sync status"). The
alternative that removes the tap is a server that holds a refresh token, which the project rules
out ([principles.md](principles.md), "Own your data"; [open-questions.md](open-questions.md),
"A backend run by the project").

## Sign-in in the Android app

Google refuses sign-in inside an embedded web view, Android's included, with the error
`disallowed_useragent`; this has been enforced since 30 September 2021. The Android app shows the
site in exactly such a view ([platform.md](platform.md), "The Android app"), so the web sign-in
cannot run there.

Paths considered:

1. **Native authorization, token handed to the page (recommended).** Android's own Google
   authorization (`AuthorizationClient.authorize` in Google Play services' `play-services-auth`)
   asks for the Drive scopes in a system sheet, and returns an access token to the app with no
   server. Once the user has agreed, later calls return a fresh token **with no user interaction
   at all**, so the hourly tap of the web does not exist in the app. The app passes the token to
   the page through the existing bridge, and the page uses Drive exactly as on the web. The
   authorization result carries no email; adding the `email` scope and asking Google about the
   token gives it (its `tokeninfo` endpoint, below).
2. **Custom Tabs with the browser's OAuth flow.** A Custom Tab is a real browser, so Google
   allows it, but the answer must come back into the app through a redirect. Google turns off
   custom-scheme redirects for new Android clients by default (**to verify** whether they can
   still be turned on), and a web client's redirect to the
   site would land in the browser's storage, not the app's page. It needs more code than path 1
   and still renews by tapping.
3. **Sign in in the phone's browser, sync there only.** No change to the app; users who want sync
   on Android use the site in Chrome. The app and Chrome keep separate trips
   ([platform.md](platform.md), "The Android app", "Its own storage"), so the app's trips would
   never sync. Acceptable only as a stopgap.

Decided December 2026: path 1, with phones without Google Play services syncing through the
site in the browser ([platform.md](platform.md), "The Android app"). What it means for the app:

- **A third capability on the bridge**: "get a Google token", with "sign out". The app has
  three capabilities, not two ([platform.md](platform.md), "The Android app"). The page decides when to ask, as it does for photo access, and the token never leaves
  memory.
- **An Android OAuth client** in the project's Google Cloud project, registered with the app's
  package name and the SHA-1 of the release signing key. The key never changes, so the client
  never needs updating. Debug builds are not registered, so sign-in works only in the signed
  release (decided December 2026). A fork's app needs its own client, registered with the fork's
  package and key.
- **The token's email and lifetime.** The authorization result carries neither, and Play services
  may hand back a cached token with less than an hour left. The page asks Google's `tokeninfo`
  endpoint once per token, which gives the email, the seconds left and the granted scopes; the web
  keeps its user-info call.
- **The messages.** The answer to the page's `hello` says whether the phone can sign in. The page
  sends `sign-in` with the account for a renewal (nothing shown; refused if Google needs the user)
  or none for a fresh sign-in, and the token it had before, which the app drops from Play services'
  cache. It is told, in order, granted with the token, refused, closed, or failed. `sign-out`
  revokes the app's access for the account. The exact messages are in `AppBridge.java`.
- **A dependency on Google Play services.** The APK grows by the library (a few hundred KB, to
  verify), and phones without Google Play services (some sold in mainland China, de-Googled
  phones) get no sync in the app; the rest of the app works as before. Ownership verification
  in the Cloud console needs a Play listing, which the app does not have; it is optional.
- **Hand-checklist items** ([android/CHECKLIST.md](../android/CHECKLIST.md)): signing in, a token
  arriving after an hour without a tap, signing out, refusing consent.

## The app's space in Drive

The app keeps synced trips in Drive's application data folder (`appDataFolder`), reached with the
`drive.appdata` scope ([features/sync.md](features/sync.md), "What is stored in Drive").

- **Hidden and private to the app.** The user does not see it in Drive, and other apps cannot read
  it. The user can see its size and delete it in Drive's settings, under the apps that use Drive.
- **Counted against the user's storage.** Files there use the user's own Google storage, shared
  with Gmail and Google Photos (15 GB on a free account). Photos are what fills it: a trip of 1000
  reduced copies at about 300 KB is about 300 MB; originals can be ten times that. "Drive is full"
  must be a clear status with "Manage storage" as its action
  ([features/sync.md](features/sync.md), "Sync status").
- **Size.** No separate limit for the space; Drive's own limits apply (a single file up to 5 TB,
  750 GB uploaded per user per day). Neither is near a trip's size.
- **Folders and listing.** Folders can be made inside the space, so one folder per trip works.
  Listing asks for `spaces=appDataFolder` and pages through results (up to 1000 per page), so a
  device can list a trip's photos and compare them with its own without fetching any.
  **To verify:** listing speed for a trip of several thousand photos, and whether asking for
  changes since the last sync (Drive's changes list) works for the space, which would let a sync
  skip listing everything.
- **No sharing.** Files in the space cannot be shared, which is why a shared trip is copied to a
  visible folder with `drive.file` ([features/sync.md](features/sync.md), "Read-only sharing").
- **No trash.** **To verify:** whether files in the space can be trashed. The app does not rely
  on it either way: Recently deleted is the app's own record, synced like a trip
  ([features/sync.md](features/sync.md), "Deleting a trip"), and the files are removed for good
  after 30 days.
- **Request limits** are per user and per minute; a sync that exceeds them gets a "rate limit"
  answer and waits before trying again. A first sync of a large library should upload a few files
  at a time.

**Recommendation.** Keep `appDataFolder` as planned, one folder per trip, reduced copies first and
originals after ([features/sync.md](features/sync.md), "What is stored in Drive"). Show the
space's size in the account panel so a user can see what the app uses, and treat "storage full"
as the most likely failure.

## Consent screen

The scopes asked for are `drive.appdata`, `drive.file` (asked from the first sign-in, so sharing needs no second consent) and `email`. Google lists both Drive
scopes as recommended, non-sensitive scopes, which need the app's brand verified (name, logo,
home page, privacy policy) but no security assessment. Until the consent screen is published, only
test users added in the Cloud console can sign in. **To verify** before alpha: the scopes'
classification, and the steps to publish.

## Sources

- Google Identity Services, "Using the token model" and its JavaScript reference:
  <https://developers.google.com/identity/oauth2/web/guides/use-token-model>,
  <https://developers.google.com/identity/oauth2/web/reference/js-reference>
- Type definitions for Google Identity Services (`prompt`, `login_hint`, `expires_in`, the popup
  errors `popup_failed_to_open` and `popup_closed`):
  <https://github.com/DefinitelyTyped/DefinitelyTyped/blob/master/types/google.accounts/index.d.ts>
- Google, "Upcoming security changes to Google's OAuth 2.0 authorization endpoint in embedded
  webviews" (2021):
  <https://developers.googleblog.com/2021/06/upcoming-security-changes-to-googles-oauth-2.0-authorization-endpoint.html>
- Android, "Authorize access to Google user data" (`AuthorizationClient`, one-hour tokens, no
  interaction once granted, Android client with package name and SHA-1):
  <https://developer.android.com/identity/authorization>
- Drive API, "Store application-specific data": <https://developers.google.com/workspace/drive/api/guides/appdata>
- Drive API, "Usage limits": <https://developers.google.com/workspace/drive/api/guides/limits>
- Google One Help, "How your Google storage works" (hidden app data counts toward storage):
  <https://support.google.com/googleone/answer/9312312>
