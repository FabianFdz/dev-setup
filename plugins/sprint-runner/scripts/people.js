#!/usr/bin/env node
'use strict';
/**
 * Who's who: people seen in tickets, PRs, git history and docs, what they
 * usually do, and who reports to whom. Agents add facts as names come up;
 * people/PEOPLE.md is generated from people/people.json, never edited.
 *
 * Work facts only, each with a source. Local to the clone, like the rest of
 * .sprint-runner/.
 *
 * Usage:
 *   add <name> --source <where> [--does <area>]... [--role <r>] [--team <t>]
 *              [--reports-to <name>] [--alias <handle>]... [--inferred yes]
 *   find <text>            people matching a name, area, role or team
 *   merge <from> <into>    two names turned out to be one person
 *   remove <name>
 *
 * Exit codes: 0 = ok · 1 = refused; the reason is on stderr and nothing changed.
 */
const fs = require('node:fs');
const path = require('node:path');
const { repoRoot, initWorkspace } = require('./lib/workspace');

const FLAGS = ['source', 'does', 'role', 'team', 'reports-to', 'alias', 'inferred'];
const REPEATABLE = ['does', 'alias'];
const MAX_LENGTH = 120;

function refuse(message) {
  throw new Error(message);
}

const key = (text) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/^@/, '').replace(/\s+/g, ' ').trim();

function clean(label, value) {
  const text = (value || '').replace(/\s+/g, ' ').trim();
  if (!text) refuse(`${label} is empty`);
  if (text.length > MAX_LENGTH) refuse(`${label} is longer than ${MAX_LENGTH} characters — keep it to a short fact`);
  if (label !== 'source' && /\S@\S+\.\S/.test(text)) refuse(`${label} looks like an email address — use the name or handle`);
  return text;
}

function parseAdd([name, ...rest]) {
  const fact = { name: clean('name', name), does: [], alias: [] };
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i].replace(/^--/, '');
    if (!rest[i].startsWith('--') || !FLAGS.includes(flag)) refuse(`unknown option "${rest[i]}"`);
    const value = clean(flag, rest[i + 1]);
    if (REPEATABLE.includes(flag)) fact[flag].push(value);
    else fact[flag] = value;
  }
  if (!fact.source) refuse('--source is required: ticket id, PR, file or "human"');
  return fact;
}

const names = (person) => [person.name, ...person.aliases].map(key);

function findPerson(people, name) {
  return people.find((p) => names(p).includes(key(name)));
}

function getOrCreate(people, name) {
  let person = findPerson(people, name);
  if (!person) {
    person = { name, aliases: [], role: null, team: null, reportsTo: null, does: [], lastSeen: null };
    people.push(person);
  }
  return person;
}

/** What a source states, or the human says, is never replaced by an inference. */
function setFact(person, field, fact) {
  const current = person[field];
  if (current && current.source === 'human' && fact.source !== 'human') return;
  if (current && !current.inferred && fact.inferred) return;
  person[field] = fact;
}

function addDoes(person, what, sources) {
  let entry = person.does.find((d) => key(d.what) === key(what));
  if (!entry) person.does.push((entry = { what, sources: [] }));
  for (const source of sources) if (!entry.sources.includes(source)) entry.sources.push(source);
}

function similar(people, person) {
  const words = new Set(key(person.name).split(' '));
  return people
    .filter((p) => p !== person)
    .filter((p) => {
      const other = key(p.name).split(' ');
      return other.every((w) => words.has(w)) || [...words].every((w) => other.includes(w));
    })
    .map((p) => p.name);
}

function assertNoCycle(people, person) {
  const seen = new Set();
  for (let p = person; p; p = p.reportsTo && findPerson(people, p.reportsTo.value)) {
    if (seen.has(p)) refuse(`"${person.name}" would end up reporting to themselves`);
    seen.add(p);
  }
}

// --- Commands ---------------------------------------------------------------------

function add(people, args, today) {
  const fact = parseAdd(args);
  const from = { source: fact.source, inferred: Boolean(fact.inferred) };
  const person = getOrCreate(people, fact.name);
  for (const alias of [fact.name, ...fact.alias]) {
    const owner = findPerson(people, alias);
    if (owner && owner !== person) refuse(`"${alias}" is already ${owner.name} — use "merge" if they are the same person`);
    if (!owner) person.aliases.push(alias);
  }
  if (fact.role) setFact(person, 'role', { value: fact.role, ...from });
  if (fact.team) setFact(person, 'team', { value: fact.team, ...from });
  if (fact['reports-to']) {
    const manager = getOrCreate(people, fact['reports-to']);
    manager.lastSeen = today;
    setFact(person, 'reportsTo', { value: manager.name, ...from });
    assertNoCycle(people, person);
  }
  for (const what of fact.does) addDoes(person, what, [fact.source]);
  person.lastSeen = today;
  const maybeSame = similar(people, person);
  return { saved: person.name, ...(maybeSame.length && { maybeSamePersonAs: maybeSame }) };
}

function find(people, [text]) {
  const wanted = key(clean('text', text));
  return people.filter((p) =>
    [...names(p), p.role?.value, p.team?.value, ...p.does.map((d) => d.what)].some((v) => v && key(v).includes(wanted)),
  );
}

function merge(people, [fromName, intoName]) {
  const from = findPerson(people, fromName || '') || refuse(`"${fromName}" not found`);
  const into = findPerson(people, intoName || '') || refuse(`"${intoName}" not found`);
  if (from === into) refuse('both names are already the same person');
  people.splice(people.indexOf(from), 1);
  into.aliases.push(from.name, ...from.aliases);
  for (const field of ['role', 'team', 'reportsTo']) {
    if (!from[field]) continue;
    if (into[field]) setFact(into, field, { ...from[field], inferred: true });
    else into[field] = from[field];
  }
  for (const d of from.does) addDoes(into, d.what, d.sources);
  for (const p of people) if (p.reportsTo && key(p.reportsTo.value) === key(from.name)) p.reportsTo.value = into.name;
  assertNoCycle(people, into);
  return { merged: from.name, into: into.name };
}

function remove(people, [name]) {
  const person = findPerson(people, name || '') || refuse(`"${name}" not found`);
  people.splice(people.indexOf(person), 1);
  for (const p of people) if (p.reportsTo && key(p.reportsTo.value) === key(person.name)) p.reportsTo = null;
  return { removed: person.name };
}

// --- PEOPLE.md --------------------------------------------------------------------

const cell = (text) => (text || '—').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const shown = (fact) => (fact ? `${fact.value}${fact.inferred ? ' (inferred)' : ''}` : '');
const byEvidence = (a, b) => b.sources.length - a.sources.length;

function renderAreas(people) {
  const areas = new Map();
  for (const person of people) {
    for (const { what, sources } of person.does) {
      const id = key(what);
      if (!areas.has(id)) areas.set(id, { what, who: [] });
      areas.get(id).who.push({ name: person.name, sources });
    }
  }
  return [...areas.values()]
    .sort((a, b) => a.what.localeCompare(b.what))
    .map(({ what, who }) => {
      const list = who.sort(byEvidence).map((w) => `${w.name} (${w.sources.length})`).join(', ');
      const evidence = who[0].sources.slice(-3).join(', ');
      return `| ${cell(what)} | ${cell(list)} | ${cell(evidence)} |`;
    });
}

function renderChart(people) {
  const reports = (manager) => people.filter((p) => p.reportsTo && findPerson(people, p.reportsTo.value) === manager);
  const line = (p, depth) => {
    const role = [shown(p.role), p.team && shown(p.team)].filter(Boolean).join(', ');
    const link = p.reportsTo?.inferred ? ' — reporting line inferred' : '';
    return [`${'  '.repeat(depth)}- **${p.name}**${role ? ` — ${role}` : ''}${link}`, ...reports(p).flatMap((r) => line(r, depth + 1))];
  };
  const roots = people.filter((p) => !p.reportsTo);
  const chart = roots.filter((p) => reports(p).length).flatMap((p) => line(p, 0));
  const loose = roots.filter((p) => !reports(p).length).flatMap((p) => line(p, 0));
  return [...(chart.length ? chart : ['No reporting lines known yet.']), ...(loose.length ? ['', '### Reporting line unknown', '', ...loose] : [])];
}

function renderPeople(people) {
  return people.map((p) => {
    const does = [...p.does].sort(byEvidence).slice(0, 5).map((d) => `${d.what} (${d.sources.length})`).join(', ');
    return `| ${[p.name, p.aliases.join(', '), shown(p.role), shown(p.team), does, p.lastSeen].map(cell).join(' | ')} |`;
  });
}

function render(people) {
  const sorted = [...people].sort((a, b) => a.name.localeCompare(b.name));
  return [
    '# People',
    '',
    'Generated by `people.js` — do not edit. The number is how many different',
    'sources show that person on that area: it tells you who to ask, not how good',
    'or busy anyone is.',
    '',
    '## Who to ask',
    '',
    '| Area | People | Latest evidence |',
    '|---|---|---|',
    ...renderAreas(sorted),
    '',
    '## Org chart',
    '',
    ...renderChart(sorted),
    '',
    '## Everyone',
    '',
    '| Name | Also known as | Role | Team | Usually works on | Last seen |',
    '|---|---|---|---|---|---|',
    ...renderPeople(sorted),
    '',
  ].join('\n');
}

/** One shared file, several agents: read-change-write runs one at a time. */
function withLock(dir, work) {
  const lock = path.join(dir, '.lock');
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() > deadline) refuse(`${lock} is held — if no agent is running, delete it and try again`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try {
    return work();
  } finally {
    fs.rmdirSync(lock);
  }
}

const COMMANDS = { add, find, merge, remove };

function main() {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (!Object.hasOwn(COMMANDS, command || '')) refuse(`usage: people.js ${Object.keys(COMMANDS).join('|')}`);
    const { peopleDir } = initWorkspace(repoRoot());
    const dataPath = path.join(peopleDir, 'people.json');
    const result = withLock(peopleDir, () => {
      const people = fs.existsSync(dataPath) ? JSON.parse(fs.readFileSync(dataPath, 'utf8')) : [];
      const output = COMMANDS[command](people, args, new Date().toISOString().slice(0, 10));
      if (command !== 'find') {
        fs.writeFileSync(dataPath, `${JSON.stringify(people, null, 2)}\n`);
        fs.writeFileSync(path.join(peopleDir, 'PEOPLE.md'), render(people));
      }
      return output;
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    console.error(`✖ ${(e.stderr || e.message).toString().trim()}`);
    process.exit(1);
  }
}

main();
