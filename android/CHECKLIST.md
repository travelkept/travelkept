# Hand checklist for the Android app

The app is a native Android app around the site. Continuous integration only checks that it builds,
so anything that changes the app is tried by hand on a phone before it is released
([spec/platform.md](../spec/platform.md), "The Android app"). Use a phone with Android 14 or later
and a few photos that have locations. Start from a clean install, so uninstall the app first.

## Installing

- [ ] Download `TravelKept.apk` from the repository's latest release, open it, and allow
      installing from the browser when Android asks. The app is called "TravelKept" and has the
      teal pin icon.
- [ ] Installing a newer release over an older one keeps the trips.

## Permissions on first open

- [ ] On first open, Android asks for access to photos before the app shows. Choose "Allow all".
      Android may ask separately to allow locations: allow that too.
- [ ] Uninstall, reopen, and choose "Select photos" instead. Import some photos: the summary says
      to allow access to all photos in Android settings.
- [ ] Uninstall, reopen, and refuse. The summary says the same. Open Android's settings for the app,
      allow all photos, and import again: locations are kept.
- [ ] Closing and reopening the app does not ask again.

## Photos

- [ ] Import photos that have locations from the trip's menu. They are placed on the map from their
      own locations.
- [ ] Import a photo that lost its location before reaching the phone, such as one saved from a
      chat app. The summary says its location was removed before it reached the phone.
- [ ] Import about 100 photos from the camera. While they import, the map can be moved and the
      count rises smoothly, and the summary has no "Couldn't start the background photo reader".

## Location history

- [ ] In Google Maps on this phone, export the Timeline ("Export Timeline data"), and note whether
      the file covers the whole history and holds the shapes
      [spec/features/location-history.md](../spec/features/location-history.md) ("Files read") describes.
- [ ] In a trip with photos that have no location, open the trip's menu and choose "Import location
      history…". The picker shows the exported `.json` file, and a `.gpx` file too when the phone
      has one. Choose the export: the summary says how many photos were placed from location
      history, and they show as estimated, at places that match where you were.
- [ ] A file that is not a location history shows its error, and the trip is as it was.

## Trips

- [ ] Export a trip from Chrome on this phone. Open the app and import that file from "Import a
      trip": the trip opens with its places and photos.
- [ ] Create a trip, force-stop the app in Android's settings, and reopen it: the trip is there and
      no error shows.
- [ ] Export a trip in the app. Android shows "Saved to Downloads", and the file is in the Files
      app under Downloads with the name the browser would give it. Importing it again works.
- [ ] Export a large trip (over 50 MB of photos). The app stays responsive while it saves, and the
      file opens.
- [ ] Export from a trip's menu on the list as well as from inside the trip.
- [ ] Share a trip as an image: tap Share at the top of a trip, tick a log, "Next", then
      "Download". Android shows "Saved to Pictures/TravelKept", the picture is in a TravelKept album
      in the gallery and Google Photos, named as the browser would name it (no ".zip"), and opens. There
      is no "Copy image" button, and the back button goes from step 2 to step 1, then closes.

## Moving around

- [ ] The back button goes back through the app's screens, and closes the app at the trip list.
- [ ] On a trip, open a log, tap its photo: back closes the viewer, then the sheet, then leaves the
      trip for the trip list, then closes the app. Swiping the sheet down closes it too.
- [ ] Turning the phone does not reload the page or lose what was typed.
- [ ] A link to another site, such as the map's attribution, opens in the phone's browser, and
      the back button returns to the app.
- [ ] In a trip with a place that has no name, open the to-do list and tap "Open in maps" on its
      row under "Name places". Android offers the phone's map apps (or opens the only one); the
      chosen app shows a pin at the place, and the back button returns to the list.
- [ ] In mainland China, with Amap installed, "Open in maps" opens the Amap app itself (not a
      browser) on its list of places around the place (周边): restaurants, sights, shops and the
      like near where the photos were taken, not a few hundred metres off.
- [ ] In mainland China, with Amap not installed, "Open in maps" offers the phone's map apps instead.
- [ ] Tap "Open in maps" on the pin card of a place with no name: the same happens.
- [ ] There is no "Install app" hint anywhere.

## Sign-in and sync

Only the signed release can sign in: Google refuses a debug build, whose key is not registered
([spec/platform.md](../spec/platform.md), "The Android app", "Sync"). Use the release APK. A
debug build shows "Couldn't sign in with Google" when signing in.

- [ ] On a phone with Google Play services, the trip list shows the account button. Tap it, then
      "Sign in with Google": Android's own Google sheet asks which account and for access to Drive.
      Agree: the button shows the account's initial and the panel its email.
- [ ] Trips sync: a trip made in the app appears in the browser signed in to the same account, and
      the other way round.
- [ ] Leave the app closed for over an hour, reopen it and edit a trip: it syncs with no tap and
      no Google screen, and "Tap to sync" never shows.
- [ ] Sign out: the button shows the person icon again and the trips stay. Sign in again: Google
      asks which account and for access again. Choosing another account works.
- [ ] In Google's sheet, back out: nothing is said and the app stays signed out. The same when
      declining on the consent screen. Sign in and untick access to the app's own Drive data: a
      notice says Google didn't give access to Drive. Untick only access to the files the app
      makes: it signs in.
- [ ] Sign out in airplane mode: the app is signed out, and Android says it couldn't reach Google.
- [ ] Remove the app's access at myaccount.google.com (Security, third-party connections), then
      edit a trip: the status becomes "Sign-in expired", and "Sign in again" works.
- [ ] Airplane mode while signed in: nothing pops up; the trips sync once back online.
- [ ] If possible, on a phone without Google Play services (a de-Googled phone, or one sold in
      mainland China): there is no account button, and everything else works.
- [ ] With the release before this one installed, the account panel says "To sign in, install the
      latest app" and its link downloads the APK.

## Offline and updates

- [ ] After opening the app once online, turn on airplane mode and reopen the app: the trips open.
      (Opening it for the first time offline shows Android's own error page. That is known.)
- [ ] After a change is merged to the site, open the app online: "A new version is ready" appears,
      and Reload applies it.
