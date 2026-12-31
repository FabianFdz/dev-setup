'use strict';
/** Run with: node --test plugins/sprint-runner/scripts/*.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const FLOW = path.join(__dirname, 'ticket-flow.js');
const URL = 'https://example.com/pr/1';

function makeRepo(t) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ticket-flow-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const root = path.join(tmp, 'work');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', path.join(tmp, 'origin.git')]);
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', path.join(tmp, 'origin.git'));

  const run = (...args) => {
    const r = spawnSync('node', [FLOW, ...args], { cwd: root, encoding: 'utf8' });
    return r.status === 0 ? JSON.parse(r.stdout) : { error: r.stderr };
  };
  const commit = (file, content = `${Math.random()}\n`) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
    git('add', file);
    git('commit', '-q', '-m', `change ${file}`);
  };
  const artifact = (id, name, content = 'x\n') =>
    fs.writeFileSync(path.join(root, '.sprint-runner/tickets', id, name), content);
  commit('app.js');
  git('push', '-q', 'origin', 'main');
  const history = (id, content = historyFile(id)) =>
    fs.writeFileSync(path.join(root, '.sprint-runner/history', `${id}.md`), content);
  const index = () => fs.readFileSync(path.join(root, '.sprint-runner/history/INDEX.md'), 'utf8');
  return { root, git, run, commit, artifact, history, index };
}

const historyFile = (id, extra = '') =>
  `# ${id}: Title\n\n- **Areas:** app.js\n- **Summary:** Uses a | b${extra}\n- **Related:** None\n\n## Decisions\n\n### D1: Pick b\n- **Why:** simpler\n`;

function startTicket(repo, id = 'ABC-1') {
  return repo.run('start', id, '--provider', 'jira', '--branch', `feature/${id}`, '--base', 'main');
}

function reachReview(repo, id = 'ABC-1') {
  startTicket(repo, id);
  repo.artifact(id, 'ticket.md');
  repo.run('done', 'intake');
  repo.artifact(id, 'design.md');
  repo.history(id);
  repo.run('done', 'design');
  repo.commit('app.js');
  repo.run('done', 'code');
}

function reachDocument(repo, id = 'ABC-1') {
  reachReview(repo, id);
  repo.artifact(id, 'review.md', 'verdict: approved\n');
  repo.run('done', 'review');
}

test('walks a ticket to a ready PR, documenting before the PR opens', (t) => {
  const repo = makeRepo(t);
  assert.equal(repo.run('next').action, 'pick-ticket');
  reachReview(repo);
  assert.equal(repo.run('next').agent, 'pr-reviewer');
  repo.artifact('ABC-1', 'review.md', 'verdict: approved\n');
  assert.equal(repo.run('done', 'review').next, 'document');

  assert.match(repo.run('done', 'pr', '--url', URL).error, /at "document"/);
  assert.equal(repo.run('next').agent, 'documenter');
  repo.commit('docs/usage.md');
  repo.artifact('ABC-1', 'docs.md');
  assert.equal(repo.run('done', 'document').next, 'pr');

  assert.equal(repo.run('next').action, 'open-pr');
  assert.match(repo.run('done', 'pr', '--url', URL).error, /push the branch/);
  repo.git('push', '-q', 'origin', 'feature/ABC-1');
  assert.equal(repo.run('done', 'pr', '--url', URL).next, 'ready');

  const next = repo.run('next');
  assert.equal(next.action, 'pick-ticket');
  assert.equal(next.prUrl, URL);
  assert.equal(repo.git('status', '--porcelain'), '', 'the workspace must stay out of git');
});

test('the next ticket branches from base, not from the previous ticket', (t) => {
  const repo = makeRepo(t);
  reachDocument(repo);
  repo.artifact('ABC-1', 'docs.md');
  repo.run('done', 'document');
  repo.git('push', '-q', 'origin', 'feature/ABC-1');
  repo.run('done', 'pr', '--url', URL);
  startTicket(repo, 'ABC-2');
  assert.equal(repo.git('rev-parse', 'HEAD'), repo.git('rev-parse', 'origin/main'));
  assert.deepEqual(repo.run('list').map((s) => [s.id, s.phase]), [['ABC-1', 'ready'], ['ABC-2', 'intake']]);
});

test('requested changes go back to the coder, and the old verdict is not reused', (t) => {
  const repo = makeRepo(t);
  reachReview(repo);
  repo.artifact('ABC-1', 'review.md', 'verdict: changes-requested\n');
  assert.equal(repo.run('done', 'review').next, 'code');
  repo.commit('app.js');
  assert.equal(repo.run('done', 'code').next, 'review');
  assert.match(repo.run('done', 'review').error, /review.md is missing/);
});

test('stops for the human after three rejections in a row', (t) => {
  const repo = makeRepo(t);
  reachReview(repo);
  for (let i = 0; i < 3; i++) {
    repo.artifact('ABC-1', 'review.md', 'verdict: changes-requested\n');
    repo.run('done', 'review');
    if (i < 2) {
      repo.commit('app.js');
      repo.run('done', 'code');
    }
  }
  assert.equal(repo.run('next').action, 'review-limit');
  repo.run('more-reviews');
  assert.equal(repo.run('next').agent, 'coder');
});

test('source changed while documenting is reviewed again before the PR', (t) => {
  const repo = makeRepo(t);
  reachDocument(repo);
  repo.commit('app.js');
  repo.artifact('ABC-1', 'docs.md');
  const result = repo.run('done', 'document');
  assert.deepEqual(result.reviewAgain, ['app.js']);
  assert.equal(result.next, 'review');
  repo.artifact('ABC-1', 'review.md', 'verdict: approved\n');
  assert.equal(repo.run('done', 'review').next, 'pr');
});

test('an unanswered question blocks progress until it has an answer', (t) => {
  const repo = makeRepo(t);
  startTicket(repo);
  repo.artifact('ABC-1', 'ticket.md');
  repo.artifact('ABC-1', 'questions.md', '# Question\n\nWhich role?\n\n## Answer\n');
  assert.equal(repo.run('next').action, 'ask-question');
  assert.match(repo.run('done', 'intake').error, /unanswered/);
  repo.artifact('ABC-1', 'questions.md', '# Question\n\nWhich role?\n\n## Answer\nAdmin\n');
  assert.equal(repo.run('next').action, 'intake');
});

test('refuses unsafe ids, dirty trees, existing branches and a second open ticket', (t) => {
  const repo = makeRepo(t);
  assert.match(startTicket(repo, '../evil').error, /not a Jira key/);
  assert.match(repo.run('start', '7', '--provider', 'ado', '--branch', '--force', '--base', 'main').error, /valid branch/);
  repo.git('branch', 'feature/9');
  assert.match(startTicket(repo, '9').error, /already exists/);
  fs.appendFileSync(path.join(repo.root, 'app.js'), 'wip');
  assert.match(startTicket(repo).error, /uncommitted/);
  repo.git('checkout', '-q', 'app.js');
  startTicket(repo);
  assert.match(startTicket(repo, 'ABC-2').error, /still at "intake"/);
});

test('design needs a history entry, and the index lists every ticket worked on', (t) => {
  const repo = makeRepo(t);
  startTicket(repo);
  assert.match(repo.index(), /^\| ABC-1 \| — .*\| intake \|/m);
  repo.artifact('ABC-1', 'ticket.md');
  repo.run('done', 'intake');
  repo.artifact('ABC-1', 'design.md');
  assert.match(repo.run('done', 'design').error, /history\/ABC-1.md is missing/);
  repo.history('ABC-1', '# ABC-1: Title\n\n- **Areas:** app.js\n\n## Decisions\n');
  const { error } = repo.run('done', 'design');
  assert.match(error, /Summary/);
  assert.match(error, /Decisions" is empty/);
  repo.history('ABC-1');
  assert.equal(repo.run('done', 'design').next, 'code');
  assert.match(repo.index(), /^\| \[ABC-1\]\(ABC-1\.md\) \| Title \| app\.js \| Uses a \\\| b \| 1 \| code \| — \| \d{4}-/m);
});

test('history outlives the ticket folder, and "None" is a valid list of decisions', (t) => {
  const repo = makeRepo(t);
  repo.run('init');
  repo.history('ABC-9', '# ABC-9: Old\n\n- **Areas:** api\n- **Summary:** Nothing decided\n\n## Decisions\nNone\n');
  repo.run('init');
  assert.match(repo.index(), /\[ABC-9\]\(ABC-9\.md\) \| Old \| api \| Nothing decided \| 0 \| — \|/);
});

test('a parked ticket frees the slot and resumes on its branch where it was', (t) => {
  const repo = makeRepo(t);
  reachReview(repo);
  repo.run('park');
  assert.equal(repo.run('next').action, 'pick-ticket');
  startTicket(repo, 'ABC-2');
  repo.run('park');
  assert.equal(repo.run('use', 'ABC-1').phase, 'review');
  assert.equal(repo.git('rev-parse', '--abbrev-ref', 'HEAD'), 'feature/ABC-1');
});

test('reopen sends a ready PR back through code, review and docs', (t) => {
  const repo = makeRepo(t);
  reachDocument(repo);
  repo.artifact('ABC-1', 'docs.md');
  repo.run('done', 'document');
  repo.git('push', '-q', 'origin', 'feature/ABC-1');
  repo.run('done', 'pr', '--url', URL);
  assert.equal(repo.run('reopen').prUrl, URL);
  assert.equal(repo.run('next').agent, 'coder');
});
