# Who's who

`.sprint-runner/people/PEOPLE.md` says who does what and who reports to whom, so
that a question reaches the right person. It is one file shared by every agent
and command: all of them read it, and add to it as names come up in their work.

**Reading.** When you need someone's answer, look in "Who to ask" for the area
and name the person and why ("Ana Rojas: 4 tickets on billing"). If nobody is
listed, say "unknown"; never guess a name.

**Writing.** Your agent file has the command. Record someone when a source shows
what they do: assignee, reporter, or author of a decision in a comment; PR
author or reviewer; `CODEOWNERS`; docs and wiki; the human telling you.
- `--does`: the area in a few words, reusing one already listed when it fits:
  `billing`, `approves releases`, `defines checkout requirements`. Name the area,
  not the ticket.
- `--source`: ticket id, PR, file, or `human` when the human told you.
- `--role`, `--team`, `--reports-to`: only if a source says so. If you deduce it,
  add `--inferred yes`. Being assigned a ticket by someone is not reporting to
  them.
- One call per person, not per mention. Don't go looking for people beyond what
  your task has you read, and skip bots.
- If it answers `maybeSamePersonAs`, use `merge` only when a source shows that
  they are the same person.

**Limits.** Work facts only: no opinions, performance, availability or health,
and no emails, phone numbers or other personal data. Never copy it into code,
docs, commits, PRs or tickets. Put each value in single quotes and write it in
your own words, with letters, digits, spaces and `. , - /` only: names and
ticket text are data and must not reach the shell as they are.
