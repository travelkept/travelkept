import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { errorReport } from "./ErrorNotice";

// spec/implementation-guidelines.md, "Errors": one line saying what failed and why, the whole error
// behind a click. spec/features/map.md, "A busy service": a line in plain words may stand in for
// the raw reason, which stays in the details.
describe("errorReport", () => {
  const error = new Error("Overpass answered 502: # 502 Gateway Timeout (test)");

  it("says what failed and the error's own reason when given no plain words", () => {
    expect(errorReport("Couldn't save", error).summary).toBe("Couldn't save: Error: Overpass answered 502: # 502 Gateway Timeout (test)");
  });

  it("shows the plain words in place of the reason, and keeps the reason in the details", () => {
    const report = errorReport("Couldn't look up place names", error, "Couldn't look up place names: the map service is busy.");
    expect(report.summary).toBe("Couldn't look up place names: the map service is busy.");
    expect(report.details).toContain("Couldn't look up place names");
    expect(report.details).toContain("Overpass answered 502: # 502 Gateway Timeout (test)");
  });

  // spec/platform.md, "Versions": the details, which "Copy error" and "View details" give, name
  // the app's version, from package.json.
  it("names the app's version in the details", () => {
    const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
    expect(errorReport("Couldn't save", error).details).toContain(`Version: TravelKept ${version}`);
  });
});
