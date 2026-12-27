import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PROJECT_CLIENT_ID } from "../scripts/sign-in-client.ts";

// The hand-test page for read-only sharing (public/tools/drive-share-test.html) is served with the
// hosted copy, so it must sign in with the project's own client and ask for drive.file alone.
const page = readFileSync(new URL("../public/tools/drive-share-test.html", import.meta.url), "utf8");

describe("the Drive share test page", () => {
  it("signs in with the project's own client ID", () => {
    expect(page).toContain(`const CLIENT_ID = "${PROJECT_CLIENT_ID}";`);
  });

  it("asks for drive.file and the email, and no other Drive scope", () => {
    const scopes = /const SCOPES = "([^"]+)";/.exec(page)?.[1]?.split(" ") ?? [];
    expect(scopes.sort()).toEqual(["https://www.googleapis.com/auth/drive.file", "https://www.googleapis.com/auth/userinfo.email"]);
  });
});

describe("the Drive share test page's hidden-space check", () => {
  it("asks for drive.appdata alone, on a token of its own", () => {
    expect(/const APPDATA_SCOPE = "([^"]+)";/.exec(page)?.[1]).toBe("https://www.googleapis.com/auth/drive.appdata");
  });
});

describe("the Drive share test page's tokens", () => {
  it("never carries permissions the account granted the app before", () => {
    const clients = page.match(/initTokenClient\(\{[\s\S]*?\}\)/g) ?? [];
    expect(clients.length).toBe(2);
    for (const client of clients) expect(client).toContain("include_granted_scopes: false");
  });
});
