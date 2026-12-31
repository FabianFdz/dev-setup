---
name: sprint
description: Work through your current Jira or Azure DevOps sprint — shows where it stands, takes the ticket you choose to a PR that is ready for review, then offers the next one by priority.
disable-model-invocation: true
argument-hint: "[ticket id]"
allowed-tools: Bash(node:*), Bash(git status:*), Bash(git diff:*), Bash(git log:*), Read, Write, Edit, Glob, Grep, Task
---

# /sprint — your current sprint, one ticket at a time

Arguments: `$ARGUMENTS`

Shows where the sprint stands and takes the ticket the human picks through
architect → coder ⇄ pr-reviewer → documenter → PR, then asks which one is next.
The sprint and its tickets belong to the tracker: never create, split or
re-plan them here.

Running `/sprint` authorizes you to push the ticket's branch and open its PR.
It does not authorize merging, force-pushing, or writing to the tracker.

Talk to the human in their language. Code, commits, docs and the PR follow the
repo's.

Read `${CLAUDE_PLUGIN_ROOT}/TRACKERS.md` and
`${CLAUDE_PLUGIN_ROOT}/TICKET-CONTRACT.md` before anything else.

## State

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/ticket-flow.js" init 2>&1 || true`
!`node "${CLAUDE_PLUGIN_ROOT}/scripts/ticket-flow.js" list 2>&1 || true`

`FLOW` below means `node "${CLAUDE_PLUGIN_ROOT}/scripts/ticket-flow.js"`. It is
the only thing that writes `state.json`. When it refuses, the reason is real:
fix the cause or tell the human. Never edit the state to get past it.

## Before the first ticket
0. If `.claude/handoffs/current/status.json` exists, this project has an epic in
   progress from when this command ran epics. Say that `/epic` continues it, and
   ask whether to go on here.
1. Tracker configuration, per `TRACKERS.md`.
2. If `.claude/context/review-standards.md` is missing, launch
   `sprint-runner:standards-researcher`. The coder and the reviewer both use it.
   Tell the human it exists and that committing it is up to them.

## With an id in the arguments
- Not in the list → **Start a ticket**.
- In the list, not `ready` → `FLOW use <id>`, then the loop.
- `ready` → the human wants changes on an open PR. `FLOW use <id>`, collect the
  PR's unresolved comments and failed checks plus what the human says, confirm
  what will be addressed, `FLOW reopen`, then the loop, passing that feedback to
  the coder.

Without an id: continue the active ticket if it isn't ready, else pick one.

## The loop
Run `FLOW next`, do what it says, repeat. Don't pause between mechanical steps.

| `action` | What to do |
|---|---|
| `pick-ticket` | **Pick a ticket** |
| `intake` | **Intake**, then `FLOW done intake` |
| `run-agent` | Launch `sprint-runner:<agent>` (below), wait, then `FLOW done <phase>` |
| `ask-question` | Ask the human the question itself, write the reply under `## Answer` in `<dir>/questions.md` and, dated, under `## Clarifications` in `<dir>/ticket.md`; loop. The agent deletes the file once it has used the answer |
| `review-limit` | Show the findings that keep coming back and ask: another round with their guidance (`FLOW more-reviews`), or stop here |
| `open-pr` | **Open the PR** |
| `stop` | Report `reason` and stop |

**Launching an agent.** Every prompt has `mode: ticket`, `ticket`, `dir`,
`history`, `branch` and `base`, plus the PR feedback if any. `pr-reviewer` instead gets
`range: origin/<base>...HEAD`, `ticket: <dir>/ticket.md`,
`standards: .claude/context/review-standards.md`, `output: <dir>/review.md`,
`history: .sprint-runner/history/INDEX.md` and the `previous` reviews. One agent at a time.

If `done` refuses because the agent left something unfinished, relaunch it once
with the exact message. If it refuses again, stop and report. If the agent wrote
`questions.md`, don't call `done`: loop.

**People.** You read tickets, comments and PRs too: record who does what, by the
rules in `${CLAUDE_PLUGIN_ROOT}/PEOPLE.md`, with
`node "${CLAUDE_PLUGIN_ROOT}/scripts/people.js" add '<name>' --does '<area>' --source '<ticket, PR or human>'`.

## Pick a ticket
1. Query the current sprint for the human's open tickets, by priority. Show a
   short overview first: sprint name and days left, their tickets by state, and
   their open PRs from this flow with review and check status.
2. A PR with requested changes or failed checks comes before new work: offer it
   first (see **With an id in the arguments**, `ready`). Leave out the other
   `ready` ones, and mark those already started.
3. If `.sprint-runner/sprints/` has a report for this sprint, use it to
   mark tickets with pending items or unfinished dependencies, and say how old
   it is. If there is none, offer once to run `/sprint-planner mine` first.
4. **Always ask which one**, even if only one is left: list them in priority
   order with id, title, priority and what blocks each, and recommend the
   highest one that isn't blocked. Never start one unasked.

None left, or the human says stop: summarize the PRs opened and finish.

## Start a ticket
1. Fetch it. If it's closed, assigned to someone else, or outside the current
   sprint, say so and ask before going on.
2. If it needs code from an unmerged PR, ask: wait and pick another, or branch
   from that PR's branch, whose PR will then target it.
3. Name the branch the way the repo names them (look at recent remote branches);
   by default `feature/<id>-<short-slug>`, or `fix/…` for a bug.
4. `FLOW start <id> --provider <jira|ado> --branch <branch> --base <baseBranch>`

It refuses if there are uncommitted changes. That is the human's work: ask what
to do with it. Never stash, commit or discard it yourself.

## Intake
1. Write `<dir>/ticket.md` in the `TRACKERS.md` format, keeping any
   `## Clarifications` already there.
2. Is it workable? You need a clear outcome, criteria you could test, and no
   dependency still missing. Look in the comments, links, parent, code and
   `.sprint-runner/history/INDEX.md` first: it may have been decided already. If
   the ticket contradicts a past decision, show both and ask.
3. Ask the human everything that is missing at once, and record the answers
   under `## Clarifications`. If someone else has to answer, say who (from
   `.sprint-runner/people/PEOPLE.md`) and why them, and offer to leave this
   ticket and pick another.

To leave a ticket for later: `FLOW park`, then pick another. `FLOW use <id>`
brings it back where it was.

## Open the PR
1. `git fetch origin <base>`. If the branch conflicts with it, `FLOW reopen` and
   have the coder merge the base in, so that the result gets reviewed again.
2. `git push -u origin <branch>`. If it's rejected, someone else pushed: report
   it, never force.
3. If `prUrl` is set, that PR is updated already: skip to 5.
4. Write `<dir>/pr.md` using the repo's PR template, or: what changed and why,
   ticket link, how each criterion was verified, docs updated, risks. Only
   claims that `design.md`, `review.md`, `docs.md` and the coder's report back
   up. Open the PR against `<base>`, ready for review (not a draft), with the
   ticket id in the title.
5. `FLOW done pr --url <url>`
6. Look at the checks once. If one failed because of this change, `FLOW reopen`
   and pass the failure to the coder. If they're still running, say so; don't
   call them green.
7. Report the PR link, what was built, open suggestions from the review, and
   anything not verified. Then loop: `next` will ask for the next ticket.
