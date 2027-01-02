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

## Use it

Open **https://travelkept.github.io/travelkept/** and install it when the app offers (on an
iPhone: Share, then Add to Home Screen).

- Your trips and photos stay on your device unless you sign in, and then they go to your own
  Google Drive. Looking up place names sends only the coordinates, plus the words you type when
  you search ([where your data goes](#where-your-data-goes)). Keys for maps, when those come, are
  your own, entered in the app and kept on your device.
- Trips belong to the address you used. If the address changes, export your trips and import them
  at the new one.

## Where your data goes

| Host | What is sent | When |
|---|---|---|
| This site (GitHub Pages) | Nothing of yours: the app's own files are downloaded | Opening the app |
| `tiles.openfreemap.org` | The map area in view | Viewing the map, or sharing a route as an image |
| `photon.komoot.io` | Coordinates, plus the words you type when you search | Searching, picking a point, looking up names |
| `overpass-api.de` | The coordinates of places to name | Looking up names when Photon is busy |
| `accounts.google.com`, `www.googleapis.com`, `oauth2.googleapis.com` | Sign-in, and your trips to your own Google Drive | Only if you're an invited tester of Drive sync (internal testing) |

Nothing else receives your trip names, notes, photos or their metadata, or your location history.
"Open in maps" and the Android download are links you choose to open. The browser is held to this
list by a [content security policy](scripts/allowed-hosts.ts), and the
[privacy check](tests/e2e/built-privacy.spec.ts) runs on every change: it walks the app through a
trip and records everything the app tries to send, with the services faked, and fails on anything
else ([spec](spec/platform.md#where-data-goes)). This proves the code in this repository. Every
deploy shows its commit on the [Deployments](https://github.com/travelkept/travelkept/deployments/github-pages)
page, and the app shows the commit it runs at the foot of Settings.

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
