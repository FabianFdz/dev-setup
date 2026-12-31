#!/usr/bin/env node
'use strict';
/**
 * Checks that a /sprint-planner report follows its template and covers every
 * ticket it was asked to cover.
 *
 * Usage: node check-sprint-plan.js <report.md> <ticket-id>...
 * Exit codes: 0 = valid · 1 = problems, listed on stderr.
 */
const fs = require('node:fs');

const SECTIONS = ['Pending items', 'Dependencies', 'Issues'];

function checkPlan(markdown, ticketIds) {
  const problems = [];
  const lines = markdown.split(/\r?\n/);
  if (!/^# Sprint \S/.test(lines.find((l) => l.trim()) || '')) problems.push('first line must be "# Sprint <iteration>"');

  const tickets = new Map();
  let ticket = null;
  let section = null;
  for (const line of lines) {
    const ticketHeading = line.match(/^## Ticket #?(\S+)\s*$/);
    const sectionHeading = line.match(/^### (.+?)\s*$/);
    if (ticketHeading) {
      ticket = { summary: '', sections: new Map() };
      section = null;
      if (tickets.has(ticketHeading[1])) problems.push(`${ticketHeading[1]}: appears twice`);
      tickets.set(ticketHeading[1], ticket);
    } else if (/^## /.test(line)) {
      problems.push(`unexpected heading "${line.trim()}"`);
    } else if (ticket && sectionHeading) {
      section = sectionHeading[1];
      ticket.sections.set(section, '');
    } else if (ticket && section) {
      ticket.sections.set(section, ticket.sections.get(section) + line.trim());
    } else if (ticket) {
      ticket.summary += line.trim();
    }
  }

  for (const id of ticketIds) if (!tickets.has(id)) problems.push(`${id}: missing from the report`);
  for (const [id, t] of tickets) {
    if (!ticketIds.includes(id)) problems.push(`${id}: not one of the requested tickets`);
    if (!t.summary) problems.push(`${id}: no summary`);
    if ([...t.sections.keys()].join('|') !== SECTIONS.join('|')) {
      problems.push(`${id}: sections must be exactly: ${SECTIONS.join(', ')}`);
    }
    for (const [name, body] of t.sections) if (!body) problems.push(`${id}: "${name}" is empty — write "None"`);
  }
  return problems;
}

function main() {
  const [file, ...ids] = process.argv.slice(2);
  if (!file || ids.length === 0) {
    console.error('Usage: node check-sprint-plan.js <report.md> <ticket-id>...');
    process.exit(1);
  }
  const problems = checkPlan(fs.readFileSync(file, 'utf8'), ids);
  if (problems.length) {
    for (const p of problems) console.error(`✖ ${p}`);
    process.exit(1);
  }
  console.log(`✓ ${ids.length} ticket(s) covered.`);
}

if (require.main === module) main();

module.exports = { checkPlan };
