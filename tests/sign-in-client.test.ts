import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import config from "../vite.config";
import { PROJECT_CLIENT_ID, signInClientId } from "../scripts/sign-in-client";

// Test values are put together here, so a secret scanner reading the source does not take them
// for real credentials.
const clientHost = ["apps", "googleusercontent", "com"].join(".");

// Which Google sign-in client a build bundles: spec/platform.md, "Hosting and keys", "The Google
// sign-in client is built in" and "Where it is named". The project's own client is one line in
// scripts/sign-in-client.ts, used locally and by the project's own continuous integration; a fork
// names its own in the repository variable GOOGLE_CLIENT_ID, and a fork's build without it has no
// sign-in, never the project's client. A value not shaped like a client ID is refused, so the
// variable cannot carry a secret. "" means no sign-in.

const clientShape = /^\d+-[0-9a-z]+\.apps\.googleusercontent\.com$/;
const forkClient = `123456789012-abcdef0123456789abcdef0123456789.${clientHost}`;

describe("the client a build names", () => {
  it("keeps the project's own client empty or shaped like a client ID", () => {
    expect(PROJECT_CLIENT_ID).toMatch(/^(?:\d+-[0-9a-z]+\.apps\.googleusercontent\.com)?$/);
  });

  it("uses the project's client on a developer's machine", () => {
    expect(signInClientId({})).toBe(PROJECT_CLIENT_ID);
    expect(signInClientId({ GITHUB_REPOSITORY: "" })).toBe(PROJECT_CLIENT_ID);
  });

  it("uses the project's client in the project's own continuous integration", () => {
    expect(signInClientId({ GITHUB_REPOSITORY: "travelkept/travelkept" })).toBe(PROJECT_CLIENT_ID);
  });

  it("gives a fork's build no sign-in when the fork names no client, never the project's", () => {
    expect(signInClientId({ GITHUB_REPOSITORY: "alice/travelkept" })).toBe("");
  });

  it("uses the client the repository variable names, in a fork", () => {
    expect(signInClientId({ GITHUB_REPOSITORY: "alice/travelkept", GOOGLE_CLIENT_ID: forkClient })).toBe(forkClient);
  });

  it("uses the client the variable names, locally and in the project's own integration too", () => {
    expect(signInClientId({ GOOGLE_CLIENT_ID: forkClient })).toBe(forkClient);
    expect(signInClientId({ GITHUB_REPOSITORY: "travelkept/travelkept", GOOGLE_CLIENT_ID: forkClient })).toBe(forkClient);
  });

  it("treats an empty variable as not set", () => {
    expect(signInClientId({ GOOGLE_CLIENT_ID: "" })).toBe(PROJECT_CLIENT_ID);
    expect(signInClientId({ GITHUB_REPOSITORY: "alice/travelkept", GOOGLE_CLIENT_ID: "" })).toBe("");
  });
});

describe("a variable that is not a client ID", () => {
  const notClients: [string, string][] = [
    ["an OAuth client secret", ["GOCSPX", "abcdefghijklmnopqrstuvwxyz12"].join("-")],
    ["a Google API key", ["AIza", "SyA-abcdefghijklmnopqrstuvwxyz12345"].join("")],
    ["an access token", "ya29.a0AfH6SMBexampletokenvalue"],
    ["an address", "https://alice.github.io/travelkept/"],
    ["a client ID with capitals", `123456789012-ABCdef.${clientHost}`],
    ["a client ID with words around it", `id 123456789012-abcdef.${clientHost}`],
    ["a client ID with something after it", `123456789012-abcdef.${clientHost}.example.com`],
    ["a client ID with no number", `abc-abcdef.${clientHost}`],
    ["a client ID with a line break after it", `123456789012-abcdef.${clientHost}\n`],
  ];
  for (const [what, value] of notClients) {
    it(`refuses ${what}, saying what shape it expects`, () => {
      expect(() => signInClientId({ GOOGLE_CLIENT_ID: value })).toThrow(/apps\.googleusercontent\.com/);
      expect(() => signInClientId({ GITHUB_REPOSITORY: "alice/travelkept", GOOGLE_CLIENT_ID: value })).toThrow(Error);
    });
  }

  it("never gives anything but none or a client-ID-shaped value, whatever the environment", () => {
    fc.assert(
      fc.property(fc.option(fc.string(), { nil: undefined }), fc.option(fc.string(), { nil: undefined }), (clientId, repository) => {
        let named: string;
        try {
          named = signInClientId({ GOOGLE_CLIENT_ID: clientId, GITHUB_REPOSITORY: repository });
        } catch {
          // Refused: only a non-empty value that is not shaped like a client ID may be.
          expect(clientId !== undefined && clientId !== "" && !clientShape.test(clientId)).toBe(true);
          return;
        }
        expect(named === "" || clientShape.test(named), named).toBe(true);
      }),
    );
  });
});

describe("what the build bundles", () => {
  // Vite inlines every `define` into the bundle, so only the client ID, the app's version and the
  // commit it is built from, all public (spec/platform.md, "Hosting and keys", "Versions"), are defined.
  it("defines three constants, the client ID, the app's version and its commit, and nothing else", () => {
    expect(Object.keys(config.define ?? {}).sort()).toEqual(["__APP_COMMIT__", "__APP_VERSION__", "__SIGN_IN_CLIENT_ID__"]);
  });

  it("defines the commit as a short commit or nothing, as a string", () => {
    expect(JSON.parse(String(config.define?.__APP_COMMIT__))).toMatch(/^([0-9a-f]{7})?$/);
  });

  it("defines the version as package.json's, as a string", () => {
    const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(JSON.parse(String(config.define?.__APP_VERSION__))).toBe(version);
  });

  it("defines it as the client this environment names, as a string", () => {
    const defined: unknown = config.define?.__SIGN_IN_CLIENT_ID__;
    expect(typeof defined).toBe("string");
    expect(JSON.parse(String(defined))).toBe(signInClientId(process.env));
  });
});
