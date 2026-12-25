# Implementation guidelines

Principles for implementing the trip app, to apply when writing code and when reviewing it. Most
of the code will be written by agents, so these guidelines are about making their output
trustworthy without reading every line.

This doc explains the rules and why they exist. The rules themselves live in the repository's
configuration (boundary checks, lint rules, types, tests), which is the single source of truth.
When this doc and the configuration disagree about a detail, fix whichever is wrong; do not
restate configuration here.

## Where to invest

In order. Reach for a later item only when an earlier one cannot do the job.

1. **Structure that makes the wrong thing impossible to write.** Module boundaries and interfaces.
2. **Static checks that reject the wrong thing.** Types, lint rules, boundary checks.
3. **Running the app and looking.** Tests against fixtures and fakes, with evidence kept.
4. **Properties checked over generated inputs.** For the few places where examples are not enough.
5. **Prose.** This doc and the agent instructions, for what needs judgment.

The codebase is the largest input to every agent that works on it. A workaround or a bypassed
check left in the code is copied by the next change, so it is removed, not tolerated.

**Every correction becomes a check.** When a change gets something wrong, the fix includes a type,
a lint rule or a test that would have caught it. A sentence added to a doc is not a fix.

## Structure

The code is divided into areas with one responsibility each, and imports between them are
restricted and enforced mechanically.

| Area | Responsibility | May depend on |
|---|---|---|
| **domain** | Trips, logs, places, photos; time rules; placing imported photos; merging for sync | nothing |
| **storage** | The device's local copy | domain |
| **providers** | Map, Drive and photo sources, each an interface with implementations | domain |
| **platform** | What the current environment can do | nothing |
| **ui** | Screens | the public interface of the others |

A single composition point at startup chooses implementations and wires the areas together. It is
the only place that may depend on everything.

The Android app ([platform.md](platform.md), "The Android app") is a separate project in
`android/`, outside these areas and outside the web app's checks. It is built by its own
continuous-integration workflow, and the web app never depends on it: the web side of its bridge
is in the platform area, which answers as a browser does when no app is there.

- **The domain is pure.** No network, no storage, no clock, no browser globals. Time and
  identifiers are passed in. This is what makes the rules in [concepts.md](concepts.md) and
  [sync.md](features/sync.md) testable exhaustively and fast.
- **Each area exposes one public interface.** Nothing outside an area reaches into its internals,
  so an area can be rewritten without touching its callers.
- **Third-party services appear only inside provider implementations.** The rest of the app sees
  the interface. This is what keeps the map replaceable ([map.md](features/map.md), "Map
  provider") and keeps keys out of everything else. A link the user follows to another site,
  such as "Open in maps", is not a service the app calls: it needs no key and is never fetched,
  so the platform area may build it.
- **Provider interfaces are named for what they do, not who does it.** Remote storage is "keep
  and fetch a trip's record and photos, make a trip public and return its link", not a mirror of
  Drive's API. Drive is one implementation; the in-memory fake is another; a different service
  must be able to be a third without changing the interface.
- **Code asks about capabilities, never about platforms.** "Can this environment read photo
  coordinates?" is answered in one place. No other code checks which device or browser it is on.
  The Android app ([platform.md](platform.md)) changes those answers in one place, not in many branches.
- **Fakes are first-class.** Every provider interface that needs the network or a key has an
  in-memory implementation kept beside it, and the same contract tests run against the fake and
  the real one so the fake cannot drift. A provider that runs entirely on the device, such as
  reading photos or finding a zone from coordinates, is tested through its real implementation
  on the fixture photos instead: a fake would only hand back what it was given.

## Static checks

- **Types carry the spec's invariants.** A log cannot be constructed without a time. A place
  records whether it was searched, hand-placed or inferred. A photo's coordinates are present,
  absent, or stripped by the device, as three distinct cases
  ([photo-import.md](features/photo-import.md)). Adding a case must fail compilation everywhere
  it is not handled.
- **Identifiers and times have their own types.** A trip's identifier is not interchangeable with
  a log's; a time is an instant with a zone, not a bare timestamp.
- **Data crossing a trust boundary is validated.** Anything read back from Drive, anything parsed
  from a photo, and above all a trip opened from someone else's share link
  ([sync.md](features/sync.md), "Read-only sharing") is checked against a schema before the
  domain sees it. Inside the boundary, types are trusted and not re-checked.
- **Checks explain the fix.** A boundary or lint failure says what to do instead, in terms an
  agent can act on, so the response is to fix the cause and not to route around the check.
- **Checks are not suppressed.** Disabling a rule inline or silencing the type checker is itself
  a failure. If a rule is wrong, change the rule.
- **Unused code is removed.** Dead files and exports are detected and deleted, because they read
  as examples.
- **Comments explain why.** Intent, trade-offs and non-obvious constraints. A comment never
  justifies skipping a rule.
- **Two comment markers, both plain words.** `TODO:` marks work still to do, with when it
  becomes needed. `NOTE:` marks a deliberate limit a reader might take for a mistake, with what
  it costs and when to revisit it. Other markers are refused by the lint, since a reader has to
  know what a marker means for it to help.

## Verification by running

- **One command verifies everything**: static checks, unit tests, property tests, end-to-end
  tests. Continuous integration runs it on every pull request, and a change is not done until it
  passes there. Before pushing, a change runs the same checks with only the end-to-end tests it
  touches or that exercise the code it changes; the full end-to-end suite is continuous
  integration's job.
- **End-to-end tests first.** Behavior a user can see is tested end to end, in a real browser,
  the way the user meets it; that is where real problems show. Unit tests are for three things
  only: rules with many cases, such as each way a file can be malformed, and properties over all
  inputs; code with no screen to drive it; and only through public functions, an area's
  interface or a module's exports, never its internals.
- **Every screen is tested at phone and desktop sizes.** A change to anything on screen is
  checked, and its screenshots taken, at both, since the two layouts differ
  ([timeline.md](features/timeline.md), "Layout"). End-to-end specs named `both-*` run at both
  sizes and are the default for anything on screen; `phone-*` and `desktop-*` are for what exists
  at one size only.
- **Behaviour the same at either size runs once.** `one-*` specs hold what does not depend on
  the layout: what is saved, placed, named, merged or refused, and the words it uses. They run
  once, at phone size, drive the phone's route (no mouse, right-click, wheel, or keys a phone
  has none of) and take no screenshots. A test goes to `one-*` only when nothing in it depends
  on the layout. A flow reached differently at each size (a sheet or a card, touch or mouse,
  long press or right-click) keeps at least one test at each size, in `both-*` or in `phone-*`
  and `desktop-*`.
- **Unit tests cover the domain** directly. Because it is pure they need no browser and run in
  seconds, so they can be thorough.
- **A photo fixture set is the reference for import.** One photo per case the spec distinguishes:
  coordinates and zone present; coordinates without a zone; no coordinates; coordinates zeroed by
  the device; a format the browser cannot display; no metadata at all; a duplicate. Each has its
  expected outcome recorded beside it. Fixtures are synthetic, generated by a script, and contain
  no one's real photos or locations.
- **End-to-end tests drive the built app** with fake providers wherever a provider needs keys or
  the network, so they need neither. They cover importing the fixture set, the timeline and map moving together, offline
  use, and both phone and desktop sizes.
- **Runs leave evidence.** Screenshots and recordings from end-to-end runs are kept. Review
  looks at this evidence and at the checks' results first, and at the code where those raise a
  question.
- **What cannot be automated is listed and short.** Real map and Drive credentials, and a real
  Android device, are checked by hand from a written checklist, which for the Android app is
  [`android/CHECKLIST.md`](../android/CHECKLIST.md). The page used to establish the
  Android limit stays in the repository, under `tools/`, for re-testing it.

## Errors

- **An error is shown as itself.** Whatever fails, the user sees that it failed and why, in a
  short notice. It is never replaced by a different, friendlier state that hides it, such as an
  empty list.
- **The full error is one click away.** The notice can show the whole error (message, stack, the
  app's environment) and copy it, so it can be pasted into an issue as it is.
- **A missing capability is not an error.** A browser that lacks a feature the app needs is told
  so plainly and what to do instead; that is a limit, not a failure.

## Properties

Some rules are about every possible sequence, not a few examples. These are checked by generating
inputs.

- **Sync merge** ([sync.md](features/sync.md), "Conflicts"): merging is idempotent and
  order-independent; a delete beats earlier edits and loses to later ones; any sequence of edits,
  deletes and syncs across several devices, some offline, ends with every device in the same
  state once all have synced.
- **Import** ([photo-import.md](features/photo-import.md)): importing the same photos twice
  changes nothing; the result does not depend on the order photos were selected in.
- **Timeline** ([timeline.md](features/timeline.md)): ordering is stable; day numbers only move
  forward; a new day starts exactly when a log's local date, read in its own zone, moves forward.

Model checking of the sync protocol is deferred. It becomes worthwhile if recovery from a sync
interrupted partway (a trip's record written, its photos not yet) grows beyond a simple retry.

## Prose

- This spec states intent. Configuration states rules. Neither repeats the other.
- The agent instructions at the repository root are short: where the spec is, how to run
  verification, and that every correction becomes a check.
- A change is submitted with its evidence: the verification result and the screenshots that show
  the behavior.
