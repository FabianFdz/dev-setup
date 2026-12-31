'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn, spawnSync } = require('node:child_process');

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'people-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', root]);
  const run = (...args) => {
    const r = spawnSync('node', [path.join(__dirname, 'people.js'), ...args], { cwd: root, encoding: 'utf8' });
    return r.status === 0 ? JSON.parse(r.stdout) : { error: r.stderr };
  };
  return { run, root, md: () => fs.readFileSync(path.join(root, '.sprint-runner/people/PEOPLE.md'), 'utf8') };
}

test('ranks who to ask by distinct sources and draws the org chart', (t) => {
  const { run, md, root } = setup(t);
  run('add', 'Ana Rojas', '--source', 'ABC-1', '--does', 'billing', '--role', 'Backend dev', '--reports-to', 'Luis Mora');
  run('add', 'ana rojas', '--source', 'ABC-1', '--does', 'Billing');
  run('add', 'Ana Rojas', '--source', 'ABC-2', '--does', 'billing');
  run('add', 'Beto Paz', '--source', 'PR 4', '--does', 'billing');
  assert.match(md(), /\| billing \| Ana Rojas \(2\), Beto Paz \(1\) \| ABC-1, ABC-2 \|/);
  assert.match(md(), /- \*\*Luis Mora\*\*\n {2}- \*\*Ana Rojas\*\* — Backend dev/);
  assert.match(md(), /### Reporting line unknown\n\n- \*\*Beto Paz\*\*/);
  assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }), '');
});

test('an inference never replaces a stated fact, and the human wins', (t) => {
  const { run, md } = setup(t);
  run('add', 'Ana', '--source', 'CODEOWNERS', '--role', 'QA lead');
  run('add', 'Ana', '--source', 'ABC-1', '--role', 'Tester', '--inferred', 'yes');
  assert.match(md(), /QA lead/);
  run('add', 'Ana', '--source', 'human', '--role', 'Product owner');
  run('add', 'Ana', '--source', 'wiki', '--role', 'QA lead');
  assert.match(md(), /Product owner/);
});

test('flags possible duplicates and merges them', (t) => {
  const { run, md } = setup(t);
  run('add', 'José Vega', '--source', 'ABC-1', '--does', 'auth', '--alias', 'jvega');
  assert.deepEqual(run('add', 'Jose', '--source', 'ABC-2', '--does', 'auth').maybeSamePersonAs, ['José Vega']);
  run('merge', 'Jose', 'José Vega');
  assert.match(md(), /\| auth \| José Vega \(2\) \|/);
  assert.equal(run('add', '@jvega', '--source', 'ABC-3').saved, 'José Vega');
  assert.equal(run('find', 'auth').length, 1);
});

test('agents writing at the same time do not lose each other\'s people', async (t) => {
  const { run, root } = setup(t);
  await Promise.all(
    Array.from({ length: 8 }, (_, i) => new Promise((resolve) => {
      spawn('node', [path.join(__dirname, 'people.js'), 'add', `Person ${i}`, '--source', 'x', '--does', 'shared area'], { cwd: root }).on('close', resolve);
    })),
  );
  assert.equal(run('find', 'shared area').length, 8);
});

test('refuses facts with no source, emails and reporting cycles', (t) => {
  const { run } = setup(t);
  assert.match(run('add', 'Ana').error, /--source is required/);
  assert.match(run('add', 'ana@acme.com', '--source', 'x').error, /email/);
  run('add', 'Ana', '--source', 'x', '--reports-to', 'Luis');
  assert.match(run('add', 'Luis', '--source', 'x', '--reports-to', 'Ana').error, /reporting to themselves/);
});
