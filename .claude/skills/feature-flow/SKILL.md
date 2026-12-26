---
name: feature-flow
description: Build a change in the trip app from plan to reviewed pull request, handing each step to the agents in .claude/agents. Use for any change that ends in a pull request; a small change runs only the last steps.
argument-hint: <what to build>
---

# Feature flow

Build: $ARGUMENTS

You are the main session: you plan, brief each agent, judge what comes back, and talk to the
user. Agents start with no context, so every brief names the spec files and sections, the plan,
and the files involved. Treat an agent's report as a claim: check it against the code before
acting on it or repeating it. Each step has a "done when"; do not move on before it holds.

When the change comes from `/pm`, it arrives with the user's decisions, settled on a prototype.
Pass that list to spec-reviewer at steps 1 and 4, and do not reopen a decision without asking.
Show the user decisions and results, never a spec diff or a plan to read (`/pm`, "Talking to the
user").

## 1. Plan

Read the spec sections the change touches (`spec/README.md` lists them). Write the plan: what
changes for the user, the spec sections it follows, the areas and public functions involved,
the tests it needs (end-to-end first, at phone and desktop sizes), and what is out of scope.

Hand the plan to **spec-reviewer**, naming the spec files and sections. Revise for every
finding that holds; for one you reject, say why.

Done when: spec-reviewer has nothing left you agree with. **Stop and ask the user** about any
question the spec leaves open and any finding you rejected that changes what they will see, in a
few lines; wait for their go-ahead. If the user's decisions already settle everything, say so in
one line and go on.

## 2. Tests first

Hand the agreed plan to **test-designer**, with the spec sections and the planned signatures.

Done when: the new tests exist and fail for the reason intended (the feature is missing), not a
typo or import error. Check a few failures yourself.

## 3. Implement

Hand the plan and the list of new tests to **implementer**.

Done when: `npm run verify:local` passes on your own run, with the end-to-end specs that exercise
the changed app code run too (`AGENTS.md`). The full end-to-end suite is left to CI. If
implementer reports a test it thinks is
wrong, decide against the spec; change a test only when the spec says the test is wrong.

## 4. Coverage

Hand the finished change to **spec-reviewer** for its coverage audit.

Done when: every case the spec distinguishes, and every decision the user made, has a test or
the user has agreed to defer it, and no test checks a case the spec does not describe and that
cannot happen. Gaps go back through step 2 and 3.

## 5. Evidence

Look at the end-to-end screenshots of every changed screen at phone and desktop sizes, beside
the prototype if there was one. Fix what looks wrong, with a check that would have caught it. Run
`npm run verify:local` and those end-to-end specs again.

Then commit and open the pull request. When the change comes from `/pm`, the PM decides this
without asking; otherwise **stop and ask the user** first.

## 6. Pull request

Commit and open the pull request as `AGENTS.md` says: one-line title, and a description in the
skimmable order it gives (summary, screenshot table uploaded with `gh pr edit --attach`, a few
"What changed" bullets, "Also changes", a short Tested list, then spec, deferred and other
detail collapsed under "Details for reviewers").

## 7. Review the description

Hand the pull request to **pr-reviewer**. Fix every finding that holds, then run pr-reviewer
again on the new description; edits made from a review often overstate in new ways.

Done when: a pr-reviewer run finds nothing you agree with, and CI's verify is green on the pull
request's last commit, which runs the full end-to-end suite. A failure there goes back through
step 3. After three review rounds, stop and show the user what remains.

## 8. Report

Tell the user, briefly: the pull request link, what changed for a user, what was deferred,
anything an agent flagged that you decided against, and a short list of what to try by hand on a
phone.

## Small changes

Decide the size before step 1 and tell the user which you chose and why; they can overrule it.

A change is **small** when all of these hold:
- No spec file needs to change, and no question the spec leaves open gets decided.
- A user sees nothing new: it fixes behavior back to what the spec already says, or changes
  wording, styling, tests, tooling, docs or code structure only.
- It stays inside one area of `src/`, or touches none.

Anything else is a **feature**, and so is a change you are unsure about.

A small change skips steps 1 to 4: make the change yourself, with the test that would have caught
the problem, then run steps 5 to 8. Every pull request goes through pr-reviewer.
