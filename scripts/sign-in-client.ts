// Which Google sign-in client a build bundles (spec/platform.md, "Hosting and keys", "Where it is
// named"). vite.config.ts defines what this answers as a constant in the bundle.

/** The main project's own client ID. This one line is the change that turns its sign-in on. */
export const PROJECT_CLIENT_ID: string = "183241211143-eehd1nbknm8au2ianom0p3bbq4vi2bp3.apps.googleusercontent.com";

const PROJECT_REPOSITORY = "travelkept/travelkept";

// Only this shape is bundled, so the variable cannot carry a client secret, API key or token.
const CLIENT_ID = /^\d+-[0-9a-z]+\.apps\.googleusercontent\.com$/;

/** The client ID this build names, or "" for a build with no sign-in. */
export function signInClientId(env: { GOOGLE_CLIENT_ID?: string | undefined; GITHUB_REPOSITORY?: string | undefined }): string {
  const named = env.GOOGLE_CLIENT_ID;
  if (named) {
    if (!CLIENT_ID.test(named)) {
      // The value is not repeated, since it may be a secret put there by mistake.
      throw new Error("GOOGLE_CLIENT_ID is not an OAuth client ID. Expected <digits>-<letters and digits>.apps.googleusercontent.com");
    }
    return named;
  }
  // A fork's continuous integration never gets the project's client, which only lists the
  // project's own address.
  const repository = env.GITHUB_REPOSITORY;
  return !repository || repository === PROJECT_REPOSITORY ? PROJECT_CLIENT_ID : "";
}
