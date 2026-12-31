# dev-setup

Fabian Fernandez's personal Claude Code plugin marketplace — reusable Claude
Code agents, skills, and hooks I install across projects, instead of
re-copying `.claude/` config into every repo by hand.

## Install

Add this marketplace once per machine:
```bash
claude plugin marketplace add FabianFdz/dev-setup
```
(or, working from a local clone: `claude plugin marketplace add /path/to/dev-setup`)

Then install a plugin in any project:
```bash
claude plugin install sprint-runner@fabian-dev-setup
```

Update everything after pulling changes:
```bash
claude plugin marketplace update fabian-dev-setup
```

## Plugins

### [sprint-runner](plugins/sprint-runner/)

Agents for a developer's daily work on a Jira or Azure DevOps sprint. You
decide; the agents prepare, build, review and document.

| Command | Use it to | Example |
|---|---|---|
| `/sprint` | Take a ticket from your sprint to a PR ready for review, then choose the next one | `/sprint` or `/sprint ABC-123` |
| `/sprint-planner` | Find missing information, dependencies and ambiguities before starting | `/sprint-planner mine` |
| `/review-pr` | Review a PR against its ticket, the company's standards and the stack's best practices | `/review-pr 318` |
| `/onboard` | Understand a new business with a checklist made for your role | `/onboard` |
| `/epic-creator`, `/epic` | Plan and build your own epics, without a tracker | `/epic-creator let users save favorites` |

`/sprint` always follows the same path, and never merges:

```
ticket -> architect -> coder <-> pr-reviewer -> documenter -> PR -> next ticket?
```

All agents share two sets of notes, kept in `.sprint-runner/` inside your clone
and never committed:

- **Decision history** (`history/INDEX.md`, plus one file per ticket): what was
  decided, why and by whom. New tickets are checked against it.
- **People map** (`people/PEOPLE.md`): who works on what, an org chart, and who
  to ask, each fact with its source.

To start, connect your tracker and run `/sprint-planner mine`, which only reads.
The [plugin README](plugins/sprint-runner/README.md) has the setup and the
details.

> Upgrading from 0.1.0? The epic pipeline that was `/sprint` is now `/epic`.

## Layout

```
.claude-plugin/marketplace.json   # marketplace manifest, lists the plugins below
plugins/
  sprint-runner/                    # one plugin = one self-contained directory
```

Adding a new plugin means creating `plugins/<name>/` with its own
`.claude-plugin/plugin.json`, then adding an entry to
`.claude-plugin/marketplace.json`.
