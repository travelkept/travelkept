# Working on the trip app

- **Intent lives in [`spec/`](spec/README.md).** Read the relevant feature doc before changing
  behavior. When the spec and the code disagree, the spec is the intent.
- **How to build is in [`spec/implementation-guidelines.md`](spec/implementation-guidelines.md).**
- **A change is done when `npm run verify:local` passes and CI's verify is green.**
  `verify:local` runs the type check, lint, module boundaries, unused-code check, unit tests and
  build, then the end-to-end specs changed since `origin/main` or importing a changed helper
  (fetch `main` first). A change to app code usually reaches no spec that way, so also run the
  specs that exercise it: `npm run e2e -- <spec files>`. The full end-to-end suite is CI's job,
  on every pull request: do not run it locally. A pull request is reported ready only once CI's
  verify is green, and is never merged before.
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
  run, and a short "Tested" list saying what a user would see. No test names, tools or code.
  Upload screenshots with GitHub CLI 2.106 or later: reference each as `![caption](./shot.png)`
  in a body file, then `gh pr edit <number> --body-file body.md --attach ./shot.png ...`. Only
  that markdown form is rewritten to the uploaded image; an `<img>` tag is not. Where `gh pr edit`
  cannot run (a cloud session allows no GitHub GraphQL), commit the screenshots to the pull
  request's branch under `pr-shots/<number>/`, link each by that commit's id
  (`https://github.com/<owner>/<repo>/raw/<commit>/pr-shots/<number>/shot.png`), then delete them
  in the next commit: the squash merge leaves them out of `main`, and GitHub keeps the pull
  request's commits, so the links last. Never rewrite the branch's history afterwards.
- **A pull request description is read by skimming.** In this order:
  - one or two sentences on what it does;
  - the screenshots, as one table with a row per screen and phone and desktop side by side;
  - "What changed": about five one-line bullets in plain words;
  - "Also changes": behaviour that changed outside the feature, if any;
  - "Tested": about six lines, each covering a group of behaviours, not one line per test.

  Spec sections, privacy notes, deferred work and test-only changes go in a collapsed
  `<details><summary>Details for reviewers</summary>` block at the end. Short and true beats
  complete.

## Areas

`src/` is divided into areas with enforced boundaries (`.dependency-cruiser.mjs`,
`eslint.config.js`). Create an area's directory when its first code lands.

| Area | Holds | May import |
|---|---|---|
| `src/domain` | Pure rules: trips, logs, places, photos, time, import placement, sync merge | nothing |
| `src/storage` | The device's local copy | `domain` |
| `src/providers` | Map, Drive and photo sources, each an interface with a real implementation, plus a fake when it needs the network or a key | `domain` |
| `src/platform` | What the current environment can do | nothing |
| `src/ui` | Screens | each area's `index.ts` |
| `src/main.tsx` | Composition root: picks implementations and wires the areas | each area's `index.ts` |

## Feature flow

Every change that ends in a pull request follows `/feature-flow <what to build>`
(`.claude/skills/feature-flow/SKILL.md`): plan, checked by `spec-reviewer`; tests first, by
`test-designer`; code, by `implementer`; coverage, by `spec-reviewer`; then the pull request,
whose description `pr-reviewer` checks until no finding remains that the main session agrees with. Small changes run only the last
steps. The agents are in `.claude/agents/`.

What to build next is settled with `/pm` (`.claude/skills/pm/SKILL.md`): it keeps the list in
the Alpha issue, has `designer` prototype what the user will see, asks the user a few questions
on the prototype, and hands each settled line to `/feature-flow`.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Start the app locally on the device's own trips; the demo trip (`tests/demo-trip.ts`) is at `/?demo` |
| `npm run verify:local` | The checks, then only the end-to-end specs changed since `origin/main` or importing a changed helper: what a change runs before it is pushed |
| `npm run checks` | Type check, lint, module boundaries, unused code, unit tests and build, without end-to-end tests |
| `npm run verify` | Every check and the full end-to-end suite, as CI runs it on every pull request |
| `npm run test` | Unit, property and fixture tests only |
| `npm run e2e` | End-to-end tests at phone and desktop sizes (`both-*` specs run at both, `one-*` at phone size only); screenshots go to `test-results/`. First run `npx playwright install chromium` |
| `npm run fixtures` | Regenerate `tests/fixtures/photos` after editing `scripts/make-photo-fixtures.mjs` |
| `npm run map-fixtures` | Regenerate `tests/fixtures/map/tiles` after editing `scripts/make-map-fixtures.mjs` |
| `npm run icons` | Regenerate `public/icons` after editing `scripts/make-icons.mjs` |
| `npm run readme-shots` | Regenerate the README's pictures in `docs/images` from the demo trip, after a screen they show changes |

`tools/exif-test.html` is a standalone page for checking by hand whether a device keeps photo location;
see `spec/platform.md`.
