import { describe, expect, test, vi } from "vitest";
import { importRefusal, refusal } from "./refusal";

// spec/platform.md, "Working offline", "Update the app": refusing a trip from a newer version
// checks for a new version at once.
describe("refusal", () => {
  test("a trip from a newer version says to update, and checks for a new version", () => {
    const check = vi.fn();

    const report = refusal("Trip \"kyoto\"", "Couldn't read trip \"kyoto\"", { reason: "newer-version", detail: "schemaVersion 9" }, check);

    expect(report.summary).toContain("was saved by a newer version of the app. To open it, update the app");
    expect(check).toHaveBeenCalledTimes(1);
  });

  test("any other refusal says what failed, and checks for nothing", () => {
    const check = vi.fn();

    const report = refusal("Trip \"kyoto\"", "Couldn't read trip \"kyoto\"", { reason: "invalid", detail: "not JSON" }, check);

    expect(report.summary).toBe("Couldn't read trip \"kyoto\": not JSON");
    expect(check).not.toHaveBeenCalled();
  });
});

// spec/features/trips.md, "A file that cannot be imported".
describe("importRefusal", () => {
  test("a file from a newer version says to update, and checks for a new version", () => {
    const check = vi.fn();

    const report = importRefusal({ reason: "newer-version", detail: "schemaVersion 9" }, check);

    expect(report.summary).toBe("This trip file was made by a newer version of TravelKept. Update the app to import it.");
    expect(report.details).toContain("schemaVersion 9");
    expect(check).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["not-trip-file", "This isn't a TravelKept trip file."],
    ["damaged", "This trip file is damaged or incomplete."],
  ] as const)("a %s refusal says so in plain words, and checks for nothing", (reason, words) => {
    const check = vi.fn();

    expect(importRefusal({ reason, detail: "the raw message" }, check).summary).toBe(words);
    expect(check).not.toHaveBeenCalled();
  });

  test("shows the cause on its own line, the raw message staying in the details", () => {
    const report = importRefusal({ reason: "damaged", detail: "invalid zip data", cause: "The zip can't be opened." }, vi.fn());

    expect(report.cause).toBe("The zip can't be opened.");
    expect(report.details).toContain("invalid zip data");
  });
});
