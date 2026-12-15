import { describe, expect, it } from "vitest";
import type { LogId } from "../domain";
import { mergeReason } from "./merge-words";

// spec/features/timeline.md, "Merging logs", "What can be merged": the line says why the merge waits.

const tea = { title: "Teahouse", time: "13:00", day: 1 };
const yu = { title: "Yu Garden", time: "11:00", day: 1 };

describe("mergeReason", () => {
  it("says nothing when the logs can be merged", () => {
    expect(mergeReason({ kind: "ok" }, [], [1, 1])).toBeUndefined();
  });

  it("asks for two or more when fewer are chosen", () => {
    expect(mergeReason({ kind: "too-few" }, [], [])).toBe("Choose two or more logs at one place, one after another");
  });

  it("says the logs are at different places", () => {
    expect(mergeReason({ kind: "different-places" }, [], [1, 1])).toBe("These logs are at different places");
  });

  it("names the one log in the way by its title and time", () => {
    expect(mergeReason({ kind: "between", logs: ["t" as LogId] }, [tea], [1, 1])).toBe("Teahouse at 13:00 is between them");
  });

  it("names the first log in the way and counts the rest", () => {
    expect(mergeReason({ kind: "between", logs: ["y" as LogId, "t" as LogId, "z" as LogId] }, [yu, tea, tea], [1, 1])).toBe("Yu Garden at 11:00 and 2 more are between them");
  });

  it("names the day when the chosen logs are not all on one", () => {
    expect(mergeReason({ kind: "between", logs: ["t" as LogId] }, [tea], [1, 3])).toBe("Teahouse on Day 1 at 13:00 is between them");
    expect(mergeReason({ kind: "between", logs: ["t" as LogId, "y" as LogId] }, [tea, yu], [1, 3])).toBe("Teahouse on Day 1 at 13:00 and 1 more are between them");
  });
});
