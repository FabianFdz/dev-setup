'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkPlan } = require('./check-sprint-plan');

const ticket = (id) => `## Ticket ${id}\nSummary.\n\n### Pending items\nNone\n\n### Dependencies\n- ABC-9 (Unassigned): shares a table\n\n### Issues\nNone\n`;

test('accepts the template', () => {
  assert.deepEqual(checkPlan(`# Sprint 12\n\n${ticket('ABC-1')}\n${ticket('#42')}`, ['ABC-1', '42']), []);
});

test('reports missing tickets, sections and empty bodies', () => {
  const problems = checkPlan('# Sprint 12\n\n## Ticket ABC-1\nSummary.\n\n### Pending items\n\n### Issues\nNone\n', ['ABC-1', 'ABC-2']);
  assert.equal(problems.length, 3);
  assert.match(problems.join('\n'), /ABC-2: missing/);
  assert.match(problems.join('\n'), /sections must be exactly/);
  assert.match(problems.join('\n'), /"Pending items" is empty/);
});
