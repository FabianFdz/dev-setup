---
name: review-pr
description: Review a pull request against its Jira or Azure DevOps ticket, the company's standards and the stack's best practices, which it keeps in .claude/context/review-standards.md. Use when the user asks to review a PR, or to find or refresh the review standards.
argument-hint: "<PR number or URL> [refresh] | standards"
allowed-tools: Bash(node:*), Bash(git fetch:*), Bash(git diff:*), Bash(git show:*), Bash(git log:*), Bash(git rev-parse:*), Bash(gh pr view:*), Read, Glob, Grep, Task
---

# /review-pr — review against ticket, standards and stack

Arguments: `$ARGUMENTS`

Read `${CLAUDE_PLUGIN_ROOT}/TRACKERS.md` first.

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/ticket-flow.js" init 2>&1 || true`

## 1. PR
Read it from its host. With no number, use the current branch's PR; if there is
none, list the open ones and ask. The PR must belong to this repo: if the URL is
for another one, say so and stop, because the standards wouldn't apply.

Fetch its head and base and note the commits. **Don't check it out**: the user's
working tree stays as it is, and the PR's code is never run.

## 2. Standards
Launch `sprint-runner:standards-researcher` if
`.claude/context/review-standards.md` doesn't exist, if the arguments say
`refresh` or `standards`, or if the major version of something in its stack no
longer matches the repo. Otherwise reuse it and say when it was generated.

If it found no company standards, ask the user where they live (wiki, document,
another repo) and run it again with that, or go on without them if there are
none. Don't pass best practices off as company rules.

With `standards`, stop here and summarize the file.

## 3. Ticket
Look for the id in the PR's linked work items, title, branch, body and commits.
Fetch that ticket and write the snapshot next to the review, as
`.sprint-runner/reviews/pr-<N>-ticket.md`. If there are several, ask
which one it is for. If there is none, or no access, ask for the id or go on
without it, and say in the result that ticket fit was not reviewed.

## 4. Review
Launch `sprint-runner:pr-reviewer` with:
- `range: <base sha>...<head sha>`
- `ticket`, `standards`, `history: .sprint-runner/history/INDEX.md`
- `output: .sprint-runner/reviews/pr-<N>.md`; if it exists, first rename
  it to `pr-<N>-<previous head, short>.md` and pass it as `previous`

## 5. Result
Open each blocking finding at the reviewed commit and confirm it; drop or
downgrade what doesn't hold, and tell the user. Then show the verdict, ticket
fit, the findings by severity with `path:line`, and what wasn't checked.

Ask which findings to post, if any. **Post nothing before that.** Show the exact
text first, and check that the PR's head hasn't moved. Post as comments: an
approval or a request for changes goes out in the user's name, so only if they
ask for it.
