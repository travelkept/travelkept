// Copies the two scripts the page loads into www/vendor, so the APK needs no network.
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("www/vendor", { recursive: true });
copyFileSync("node_modules/@capacitor/core/dist/capacitor.js", "www/vendor/capacitor.js");
copyFileSync("node_modules/exifr/dist/full.umd.js", "www/vendor/exifr.js");
