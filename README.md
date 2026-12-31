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

- **[sprint-runner](plugins/sprint-runner/)** — agents for a developer's daily
  work. `/onboard` helps you understand a new business, `/sprint-planner`
  checks that a Jira or Azure DevOps sprint is ready to work on, `/ticket`
  takes a ticket to a PR ready for review, `/review-pr` reviews against the
  ticket and the company's standards, and `/epic-creator` + `/sprint` run your
  own epics without a tracker. See the
  [plugin README](plugins/sprint-runner/README.md).

## Layout

```
.claude-plugin/marketplace.json   # marketplace manifest, lists the plugins below
plugins/
  sprint-runner/                    # one plugin = one self-contained directory
```

Adding a new plugin means creating `plugins/<name>/` with its own
`.claude-plugin/plugin.json`, then adding an entry to
`.claude-plugin/marketplace.json`.
