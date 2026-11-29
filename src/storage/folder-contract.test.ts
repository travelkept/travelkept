import { describe, it } from "vitest";
import { folderContract } from "./folder-contract";
import { fakeFolder } from "./trip-store";

// The device folder runs the same checks in a real browser: tests/e2e/phone-device-folder.spec.ts.
describe("fakeFolder", () => {
  it.each(folderContract)("$name", ({ check }) => check(fakeFolder()));
});
