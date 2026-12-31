---
name: sprint-planner
description: Check whether the tickets in the current Jira or Azure DevOps sprint are ready to work on — missing information, dependencies (also unwritten ones) and ambiguities — and write a sprint report. Use when the user asks to plan, review or prepare their sprint.
argument-hint: "[mine | ticket ids | sprint name]"
allowed-tools: Bash(node:*), Read, Glob, Grep, Task
---

# /sprint-planner — is this sprint ready to work on?

Arguments: `$ARGUMENTS`

Read `${CLAUDE_PLUGIN_ROOT}/TRACKERS.md` first. This only reads the tracker.

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/ticket-flow.js" init 2>&1 || true`

1. **Configuration**, per `TRACKERS.md`.
2. **Sprint.** The current one, unless the arguments name another. If there are
   several active ones, ask.
3. **Tickets.** List every open ticket in the sprint, for the whole team, with
   id, title, state, priority and assignee. Check that you got every page.
   - Report on: all of them by default; only the user's with `mine`; only those
     given if there are ids.
   - The rest is context: a dependency on a teammate's ticket counts even when
     the report covers only the user's.
   - More than 25 to report on: say how many and ask whether to do all or `mine`.
4. **Analyze.** Launch `sprint-runner:sprint-planner` with `config`,
   `iteration`, `report`, `context` and
   `output: .sprint-runner/sprints/sprint-<iteration>.md` (turn anything
   but letters, digits, `.` and `-` in the name into `-`).
5. **Verify.** Run this yourself; if it fails, send the agent back with the
   message:
   ```sh
   node "${CLAUDE_PLUGIN_ROOT}/scripts/check-sprint-plan.js" <output> <ids…>
   ```
6. **Show** the report as it is, then outside it: what to ask today and to whom,
   and a suggested order that respects the dependencies. Offer to draft the
   comments for the tickets that need answers; post one only if the user
   approves its text.
7. If the user answers a pending item, record it under `## Clarifications` in
   that ticket's `ticket.md` and update the report.

`/sprint` reads this report when it offers the next ticket.
