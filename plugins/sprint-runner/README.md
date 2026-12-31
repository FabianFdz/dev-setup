# sprint-runner

A Claude Code plugin with agents for a developer's daily work:

| Command | What it does |
|---|---|
| `/onboard` | Interviews you about your role, stack and responsibilities, builds a checklist to understand the business, and works through it with you |
| `/sprint-planner` | Reads every ticket in the current sprint and reports missing information, dependencies (also unwritten ones) and ambiguities |
| `/sprint [id]` | Works through your current Jira or Azure DevOps sprint: takes the ticket you pick to a PR ready for review, docs included, then asks which one is next |
| `/review-pr <n>` | Reviews a PR against its ticket, the company's standards and the stack's best practices |
| `/epic-creator`, `/epic` | Runs your own epics, with no tracker, from idea to merged PRs |

Works alongside your project's own `CLAUDE.md` — its agents follow it and never
edit it. Its own rules live in `CONTRACT.md`, bundled inside the plugin, and
every agent is told to read it first.

## Install

Once, per machine — register this repo as a marketplace:
```bash
claude plugin marketplace add FabianFdz/dev-setup
```
(or, working from a local clone: `claude plugin marketplace add /path/to/dev-setup`)

Then, in any project you want it in:
```bash
claude plugin install sprint-runner@fabian-dev-setup
```

To always stay on the latest version, enable auto-update for the
marketplace (off by default for third-party marketplaces): `/plugin` ->
**Marketplaces** -> `fabian-dev-setup` -> **Enable auto-update**. Claude Code
then checks in the background and prompts `/reload-plugins` when there's a
new version.

Otherwise, update manually:
```bash
claude plugin marketplace update fabian-dev-setup
```

## Connect your tracker

`/sprint-planner`, `/sprint` and `/review-pr` read Jira or Azure DevOps through
an MCP server or the vendor's CLI. One is enough:

```bash
# Jira: MCP (then run /mcp to log in), or the CLI
claude mcp add --transport http atlassian https://mcp.atlassian.com/v1/mcp/authv2
acli jira auth login --web
```
```bash
# Azure DevOps: MCP, or the CLI
claude mcp add --transport stdio azure-devops -- npx -y @azure-devops/mcp YOUR_ORG
az extension add --name azure-devops && az login
```

PRs go through `gh` (GitHub) or `az repos` (Azure Repos), whichever matches your
`origin`. On other hosts `/sprint` pushes the branch and hands you the PR text.
The plugin only reads the tracker: it never changes a ticket unless you ask.

## Tracker workflow

```
/sprint-planner        # is the sprint ready? add "mine" for your tickets only
/sprint                # pick from your sprint, or /sprint ABC-123
/review-pr 123         # review someone's PR; asks before it posts anything
/onboard               # the first day at a new company; run again to continue
```

`/sprint` runs, on a branch cut from your base branch:

```
intake -> architect -> coder <-> pr-reviewer -> documenter -> PR -> next ticket?
```

It stops to ask you when the ticket is missing something, after three reviews
in a row that request changes, and before each new ticket. It never merges. If
your reviewers ask for changes, `/sprint ABC-123` picks the PR up again.

`scripts/ticket-flow.js` decides the order, not the agents: the PR can't open
before the docs step is done, and source code touched after the review goes back
to the reviewer.

Each ticket leaves its decisions behind in `.sprint-runner/history/`: one file
per ticket (what was decided, why, what was discarded, by whom) and an
`INDEX.md` table that lists them all. Later tickets, sprint reports and reviews
read the index and open only what is related. If a new ticket contradicts an old
decision, you are asked. The history is local to your clone: back it up if you
move to another one.

All agents share one people map: each notes who does what as names come up in
tickets, PRs, docs or your answers. `.sprint-runner/people/PEOPLE.md` shows who
to ask for each area, an org chart and everyone seen so far, each fact with its source. It holds work
facts only and stays in your clone. To correct it, tell the agent, or run
`people.js merge` or `people.js remove`.

The review standards live in `.claude/context/review-standards.md`, with a
source for each rule. Commit it if you want your team to share it; your own
additions go under `## Manual`, which is never rewritten. `/review-pr standards`
refreshes it. Claude Code protects `.claude/`, so it asks for your approval when
that file is written.

## Epic workflow

For personal projects without a tracker. Up to 0.1.0 this was `/sprint`: if you
have an epic halfway through, continue it with `/epic`.

`/epic` runs planner → architect → [you merge the design PR] → (coder →
reviewer → [you merge]) per ticket → documenter. It stops only for a question,
an error or a PR that needs merging.

```
/epic-creator add a "favorite desks" list users can star and filter by
/epic   # runs planner -> architect -> ... automatically, pausing only to
          # ask you a question, report an error, or confirm a PR merge
/epic   # run again after each pause (a merge you confirmed, a question
          # you resolved, or a sprint that just closed) to keep going
...
```

`/epic` bootstraps `.claude/handoffs/current/` and `docs/epics/` in the
target project on first use — nothing to set up by hand beyond installing
the plugin. It needs `git` and `gh` (GitHub CLI) on your PATH, and `node` for
its own scripts (no other dependency — the schema validator is
hand-rolled, zero npm packages).

## What lives where

- **In the plugin** (never copied into your project): the agents, the skills,
  `CONTRACT.md`, `TICKET-CONTRACT.md`, `TRACKERS.md`, `PEOPLE.md`, the schemas and the
  scripts.
- **In your project, git-tracked** — only with `/epic`: `docs/epics/`,
  `docs/adr/`, `docs/sprint-history/`, `.claude/handoffs/` and
  `.claude/memory/`. The other commands only add
  `.claude/context/review-standards.md`, and leave committing it to you.
- **In your clone only**: `.sprint-runner/` holds ticket snapshots,
  designs, reviews, the decision history, the people map, sprint reports and your onboarding. It is listed in
  `.git/info/exclude`, so it never reaches a PR.

## Extending

- **`/epic`**: create `agents/{name}.md`, add its transitions to
  `scripts/lib/handoff.js` and the agent enum in `schemas/handoff.schema.json`,
  and teach `scripts/next-step.js` the new routing.
- **`/sprint`**: phases and their checks are `PHASES`, `AGENTS` and `COMPLETE`
  in `scripts/ticket-flow.js`.
- **Another tracker or PR host**: add it to `TRACKERS.md` (and a tracker to
  `PROVIDERS` in `scripts/ticket-flow.js`).

Tests: `node --test plugins/sprint-runner/scripts/*.test.js`
