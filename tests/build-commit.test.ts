import { describe, expect, it } from "vitest";
import { buildCommit } from "../scripts/build-commit";

// spec/platform.md, "Versions": the version is shown with the short commit of the build, read from
// continuous integration's GITHUB_SHA, else from git, and left out when neither can tell.
describe("buildCommit", () => {
  const sha = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
  const noGit = () => undefined;

  it("takes the first 7 characters of continuous integration's commit", () => {
    expect(buildCommit({ GITHUB_SHA: sha }, () => { throw new Error("git is not asked when CI names the commit"); })).toBe("a1b2c3d");
  });

  it("asks git when continuous integration names none", () => {
    expect(buildCommit({}, () => `${sha}\n`)).toBe("a1b2c3d");
  });

  it("gives nothing for a build with neither, such as one from a zip", () => {
    expect(buildCommit({}, noGit)).toBe("");
  });

  it("bundles nothing that is not a commit", () => {
    expect(buildCommit({ GITHUB_SHA: "ghp_secret-token" }, noGit)).toBe("");
    expect(buildCommit({}, () => "fatal: not a git repository")).toBe("");
  });
});
