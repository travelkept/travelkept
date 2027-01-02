/** The Google sign-in client this build names, "" for none (vite.config.ts). Only src/main.tsx reads it. */
declare const __SIGN_IN_CLIENT_ID__: string;
/** The app's version, from package.json (vite.config.ts; spec/platform.md, "Versions"). Read through appVersion in src/platform. */
declare const __APP_VERSION__: string;
/** The short commit the build is made from, "" when it could not tell (vite.config.ts; spec/platform.md, "Versions"). Read through appVersion in src/platform. */
declare const __APP_COMMIT__: string;
