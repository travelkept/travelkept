# TravelKept

Your trip, built from your photos and kept on your own device.

TravelKept turns the photos you took on a trip into a timeline and a map: each place you visited,
when, and the photos from it. It runs in the browser and installs like an app. There is no
server and no account: your trips stay in your browser's storage, and you can export a trip as a
zip at any time.

**Status: alpha.** Things will change, including the app's address.

## Use it

Open **https://travelkept.github.io/travelkept/** and install it when the app offers (on an
iPhone: Share, then Add to Home Screen).

- Your trips and photos never leave your device. Keys for maps or Google Drive, when those come,
  are your own, entered in the app and kept on your device.
- Trips belong to the address you used. If the address changes, export your trips and import them
  at the new one.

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
[`AGENTS.md`](AGENTS.md). `npm run dev` starts it locally, and `npm run verify` runs every check.

## License

[MIT](LICENSE). Forks are welcome; if you publish your own copy, please give it
a different name and icon so people don't mistake it for this one.
