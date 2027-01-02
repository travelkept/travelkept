# TravelKept

[![privacy check](https://github.com/travelkept/travelkept/actions/workflows/privacy-check.yml/badge.svg)](https://github.com/travelkept/travelkept/actions/workflows/privacy-check.yml)
[![release](https://img.shields.io/github/v/release/travelkept/travelkept?include_prereleases)](https://github.com/travelkept/travelkept/releases)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Your trip, built from your photos and kept on your own device.

TravelKept turns the photos you took on a trip into a timeline and a map: each place you visited,
when, and the photos from it. It runs in the browser and installs like an app. There is no
server and no account: your trips stay in your browser's storage, and you can export a trip as a
zip at any time.

**Status: alpha.** Things will change, including the app's address.

## Features

**Photos on a map and a timeline.** Each photo lands on the day and the place it was taken, and
the map draws the route from place to place.

<img src="docs/images/trip-desktop.png" width="720" alt="A trip on a desktop: the day's cards and photos beside the map of Nara, with the route between its places">

<table>
  <tr>
    <td width="270"><img src="docs/images/group-phone.png" width="260" alt="A group's sheet: Tōdai-ji, 2 stops, 5 photos"></td>
    <td><strong>Tap a pin or a card</strong> to open that stop and its photos. Stops that belong together, such as a temple's gate and hall, can be grouped.</td>
  </tr>
  <tr>
    <td width="270"><img src="docs/images/todo-phone.png" width="260" alt="The to-do list: an estimated place, a place to find and a place to name"></td>
    <td><strong>A to-do list</strong> gathers what needs you, such as photos with no place or an estimated one, and places to name or find later.</td>
  </tr>
  <tr>
    <td width="270"><img src="docs/images/history-phone.png" width="260" alt="The Location history sheet: 2 placed from location history, 1 still without a place"></td>
    <td><strong>Location history</strong> from your phone (Google Maps Timeline, or a GPX track) places photos that came without a location, where it covers their time.</td>
  </tr>
  <tr>
    <td width="270"><img src="docs/images/export-phone.png" width="260" alt="The trip menu with Export trip highlighted"></td>
    <td><strong>Export a trip</strong> as a zip, with smaller copies of its photos, and import it on another device.</td>
  </tr>
  <tr>
    <td width="270"><img src="docs/images/chinese-phone.png" width="260" alt="The trip in Traditional Chinese: 待辦 · 3, 第 1 天"></td>
    <td><strong>English and 繁體中文.</strong> The app also works offline once opened, and installs like an app.</td>
  </tr>
  <tr>
    <td width="270"><img src="docs/images/settings-phone.png" width="260" alt="The Settings sheet: language, with English and 繁體中文, and card size"></td>
    <td><strong>Nothing to set up.</strong> Settings (language, card size on a phone, whether place names are looked up) is there if you want it.</td>
  </tr>
</table>

The pictures use made-up trips, made by `npm run readme-shots`.

## Use it

Open **https://travelkept.github.io/travelkept/**.

- On an iPhone or iPad, add it to the home screen (Share, then Add to Home Screen) before your
  first trip: it keeps its own trips.
- On Android, get the Android app when the site offers it: only the app can read where your
  photos were taken.
- On a computer, install it when Chrome or Edge offers, or in Safari: File, then Add to Dock.
- Your trips and photos stay on your device unless you sign in and sync them to your own Google
  Drive.
- Google Drive sync is in internal testing (invited testers only).
- Looking up place names sends the coordinates, plus the words you type when you search
  ([where your data goes](#where-your-data-goes)).
- Keys for maps, when those come, are your own, entered in the app and kept on your device.
- Trips belong to the address you used. If the address changes, export your trips and import them
  at the new one.

## Where your data goes

| Host | What is sent | When |
|---|---|---|
| This site (GitHub Pages) | Nothing of yours: the app's own files are downloaded | Opening the app |
| `tiles.openfreemap.org` | The map area in view | Viewing the map, or sharing a route as an image |
| `photon.komoot.io` | Coordinates, plus the words you type when you search | Searching, picking a point, looking up names, cities for a shared image |
| `overpass-api.de` | The coordinates of places to name | Looking up names when Photon is busy |
| `accounts.google.com` | Google's sign-in window, and your account's email when it renews your sign-in | Only when you tap "Sign in with Google", or renew it |
| `www.googleapis.com`, `oauth2.googleapis.com` | Your trips, to your own Google Drive | Only if you're an invited tester of Drive sync (internal testing) |

- **Nothing else leaves your device.** Your trip names, notes and photos go only to your own
  Drive, if you sync; your location history never leaves. The coordinates sent to look up names
  come from your photos and location history.
- **How it's checked:** the page is held to the table above by a
  [content security policy](scripts/allowed-hosts.ts), and the
  [privacy check](tests/e2e/built-privacy.spec.ts) walks the app through a trip on every change,
  with the services faked, and fails if anything goes elsewhere
  ([spec](spec/platform.md#where-data-goes)).
- **This proves the code in this repository.** The app shows the commit it runs at the foot of
  Settings, and each deploy's commit is on the
  [Deployments](https://github.com/travelkept/travelkept/deployments/github-pages) page.

## Host your own copy

A fork can publish its own copy with GitHub Pages:

1. Fork the repository into **an organization of its own**, or plan a custom domain. Browsers
   share storage across a whole origin, so a copy at `<you>.github.io` beside your other sites
   would let those sites read its trips ([spec/platform.md](spec/platform.md), "Hosting and
   keys").
2. In the fork's settings, set **Pages → Source** to **GitHub Actions**.
3. Under **Secrets and variables → Actions → Variables**, add `PAGES` with the value `true`.
4. Push to `main`. Once every check passes, the app is published.

## Develop

What the app should do is in [`spec/`](spec/README.md); how to work on it is in
[`AGENTS.md`](AGENTS.md). `npm run dev` starts it locally, `npm run verify:local` runs the checks a change needs before it
is pushed, and `npm run verify` runs every check, as CI does on every pull request.

## License

[MIT](LICENSE). Forks are welcome; if you publish your own copy, please give it
a different name and icon so people don't mistake it for this one.

The HEIC decoder ([libheif](https://github.com/strukturag/libheif) with libde265, built for the
browser by [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7, which is libheif
1.23) is LGPL-3.0. It ships
unmodified as its own files, loaded only when needed, so it can be replaced; its licence and every
other bundled package's are listed in `licenses.md` in each build, and its source is at those
links.
