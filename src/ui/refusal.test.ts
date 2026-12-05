import { describe, expect, test, vi } from "vitest";
import { refusal } from "./refusal";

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
