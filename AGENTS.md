# Working on the trip app

- **Intent lives in [`spec/`](spec/README.md).** Read the relevant feature doc before changing
  behavior. When the spec and the code disagree, the spec is the intent.
- **How to build is in [`spec/implementation-guidelines.md`](spec/implementation-guidelines.md).**
- **A change is done when `npm run verify` passes.** It runs the type check, lint, module
  boundaries, unused-code check, tests and build. Run it before reporting completion.
- **Every correction becomes a check.** When something was wrong, the fix includes a type, a lint
  rule or a test that would have caught it. Do not add a sentence here instead.
- **Never suppress a check.** No `eslint-disable`, no `@ts-ignore`, no `@ts-expect-error`. If a
  rule is wrong, change the rule in its configuration and say why.

- **Commit messages are one line, at most 60 characters,** starting with a type such as `feat:`,
  `fix:`, `doc:` or `chore:`. No body and no trailers; detail goes in the pull request. The only
  exception is the `Signed-off-by` line ([DCO](https://developercertificate.org)), which a hook
  adds for you; do not write it yourself. The hooks in `.githooks/` enforce all of this.
- **Pull requests are squash-merged** with the PR title as the commit subject and the PR description
  as its body, so the detail lands in `main`'s history. The title follows the same one-line rule.
  The [DCO GitHub App](https://github.com/apps/dco) checks that every commit in a pull request is
  signed off by its author.
- **A pull request shows its evidence**
  ([implementation-guidelines.md](spec/implementation-guidelines.md), "Verification by running"):
  screenshots of every screen it changes at both phone and desktop sizes, from the end-to-end
  run, and a short "Tested" list, one
  line per behavior checked, saying what a user would see. No test names, tools or code.
  Upload screenshots with GitHub CLI 2.106 or later: reference each as `![caption](./shot.png)`
  in a body file, then `gh pr edit <number> --body-file body.md --attach ./shot.png ...`. Only
  that markdown form is rewritten to the uploaded image; an `<img>` tag is not.

## Areas

`src/` is divided into areas with enforced boundaries (`.dependency-cruiser.mjs`,
`eslint.config.js`). Create an area's directory when its first code lands.

| Area | Holds | May import |
|---|---|---|
| `src/domain` | Pure rules: trips, logs, places, photos, time, import placement, sync merge | nothing |
| `src/storage` | The device's local copy | `domain` |
| `src/providers` | Map, Drive and photo sources, each an interface with a real and a fake implementation | `domain` |
| `src/platform` | What the current environment can do | nothing |
| `src/ui` | Screens | each area's `index.ts` |
| `src/main.tsx` | Composition root: picks implementations and wires the areas | each area's `index.ts` |

## Feature flow with subagents

For a feature-sized change, the main session plans and hands each step to an agent in
`.claude/agents/`: `spec-reviewer` checks the plan against the spec; `test-designer` writes the
tests from the spec before any code; `implementer` writes code until they pass and `npm run verify`
succeeds; `spec-reviewer` then confirms every case the spec distinguishes is tested. Once the pull
request is open, `pr-reviewer` reads its description and checks every line is true, clear and
short, with tests and screenshots to match. Small changes skip all but `pr-reviewer`.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Start the app locally, showing the demo trip until storage exists |
| `npm run verify` | Run every check |
| `npm run test` | Unit, property and fixture tests only |
| `npm run e2e` | End-to-end tests at phone and desktop sizes (`both-*` specs run at both); screenshots go to `test-results/`. First run `npx playwright install chromium` |
| `npm run fixtures` | Regenerate `tests/fixtures/photos` after editing `scripts/make-photo-fixtures.mjs` |

`tools/exif-test.html` is a standalone page for checking by hand whether a device keeps photo location;
see `spec/platform.md`.
