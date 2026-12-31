#!/usr/bin/env node
'use strict';
/**
 * State machine for /sprint: one tracker ticket (Jira / Azure DevOps) from
 * intake to a PR that is ready for review.
 *
 *   intake -> design -> code -> review -> document -> pr -> ready
 *                         ^        |
 *                         +--------+  (changes requested)
 *
 * Only this script writes state.json. A phase completes only when its artifact
 * is verifiable (file exists, commits exist, branch pushed), never because an
 * agent said so. "document" always comes before "pr".
 *
 * Every command also regenerates history/INDEX.md, the decision history that
 * later tickets are checked against (see lib/history.js).
 *
 * Usage:
 *   init                                             create the local workspace
 *   list                                             every ticket started here
 *   start <id> --provider jira|ado --branch <name> --base <branch>
 *   use <id>                                         make a started ticket active
 *   park                                             leave the active ticket for later
 *   next                                             print the next action as JSON
 *   done <phase> [--url <pr-url>]                    complete a phase
 *   reopen                                           back to code (PR feedback, failed CI)
 *   more-reviews                                     allow another round of reviews
 *
 * Exit codes: 0 = ok · 1 = refused; the reason is on stderr and nothing changed.
 */
const fs = require('node:fs');
const path = require('node:path');
const { TICKET_ID, WORKSPACE_REL, git, repoRoot, workspacePaths, initWorkspace } = require('./lib/workspace');
const { historyProblems, writeIndex } = require('./lib/history');

const PHASES = ['intake', 'design', 'code', 'review', 'document', 'pr'];
const MAX_REJECTIONS = 3;
const PROVIDERS = ['jira', 'ado'];

const AGENTS = { design: 'architect', code: 'coder', review: 'pr-reviewer', document: 'documenter' };

const DOC_FILE = /(?:^|\/)(?:docs?|documentation|wiki)\/|\.(?:md|mdx|markdown|rst|adoc)$/i;

class Refused extends Error {}

function refuse(message) {
  throw new Refused(message);
}

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i];
    if (!name.startsWith('--') || args[i + 1] === undefined) refuse(`expected "--flag value", got "${name}"`);
    flags[name.slice(2)] = args[i + 1];
  }
  return flags;
}

function tryGit(args, root) {
  try {
    return git(args, root);
  } catch {
    return null;
  }
}

function assertTicketId(id) {
  if (!id || !TICKET_ID.test(id)) refuse(`"${id}" is not a Jira key (ABC-123) or an Azure DevOps id (123)`);
}

function assertBranchName(name, root) {
  if (!name || name.startsWith('-') || tryGit(['check-ref-format', '--branch', name], root) === null) {
    refuse(`"${name}" is not a valid branch name`);
  }
}

function assertHistory(ctx, state) {
  const problems = historyProblems(path.join(ctx.paths.historyDir, `${state.id}.md`), state.id);
  if (problems.length) refuse(problems.join('\n  '));
}

function hasContent(file) {
  return fs.existsSync(file) && fs.readFileSync(file, 'utf8').trim() !== '';
}

function ticketDir(ctx, id) {
  return path.join(ctx.paths.ticketsDir, id);
}

function loadState(ctx, id) {
  const file = path.join(ticketDir(ctx, id), 'state.json');
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return refuse(`${file} is not valid JSON: ${e.message}`);
  }
}

function saveState(ctx, state) {
  state.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(ticketDir(ctx, state.id), 'state.json'), `${JSON.stringify(state, null, 2)}\n`);
}

function activeState(ctx) {
  if (!fs.existsSync(ctx.paths.activePath)) return null;
  const id = fs.readFileSync(ctx.paths.activePath, 'utf8').trim();
  assertTicketId(id);
  return loadState(ctx, id) || refuse(`active ticket ${id} has no state.json`);
}

function requireActive(ctx) {
  return activeState(ctx) || refuse('no active ticket — run "start" or "use" first');
}

function assertCleanTree(ctx) {
  const dirty = git(['status', '--porcelain', '--untracked-files=no'], ctx.root);
  if (dirty) refuse(`uncommitted changes in tracked files:\n${dirty}`);
}

function assertOnBranch(ctx, state) {
  const current = git(['rev-parse', '--abbrev-ref', 'HEAD'], ctx.root);
  if (current !== state.branch) refuse(`on branch "${current}", expected "${state.branch}"`);
}

function assertNoOpenQuestion(ctx, state) {
  if (openQuestion(ctx, state)) refuse('questions.md has an unanswered question');
}

function resetFromCode(state) {
  for (const phase of ['code', 'review', 'document', 'pr']) state.phases[phase] = 'pending';
  state.reviewedSha = null;
}

/** Moves a finished review aside so its verdict can never be counted twice. */
function archiveReview(dir) {
  const current = path.join(dir, 'review.md');
  if (!fs.existsSync(current)) return;
  let n = 1;
  while (fs.existsSync(path.join(dir, `review-${n}.md`))) n++;
  fs.renameSync(current, path.join(dir, `review-${n}.md`));
}

function openQuestion(ctx, state) {
  const file = path.join(ticketDir(ctx, state.id), 'questions.md');
  if (!hasContent(file)) return null;
  const content = fs.readFileSync(file, 'utf8');
  const answer = content.match(/^##\s*Answer\s*\n([\s\S]*)$/im)?.[1]?.trim();
  return answer ? null : content;
}

function currentPhase(state) {
  return PHASES.find((phase) => state.phases[phase] !== 'done') || null;
}

// --- Commands ---------------------------------------------------------------------

function start(ctx, [id, ...rest]) {
  assertTicketId(id);
  const { provider, branch, base } = parseFlags(rest);
  if (!PROVIDERS.includes(provider)) refuse(`--provider must be one of: ${PROVIDERS.join(', ')}`);
  assertBranchName(branch, ctx.root);
  assertBranchName(base, ctx.root);
  if (loadState(ctx, id)) refuse(`${id} was already started — "use ${id}" resumes it`);

  const active = activeState(ctx);
  if (active && currentPhase(active)) {
    refuse(`${active.id} is still at "${currentPhase(active)}" — finish it, or "park" it for later`);
  }
  assertCleanTree(ctx);

  if (tryGit(['fetch', '--quiet', 'origin', base], ctx.root) === null) refuse(`cannot fetch "${base}" from origin`);
  if (tryGit(['show-ref', '--verify', `refs/heads/${branch}`], ctx.root) !== null) {
    refuse(`local branch "${branch}" already exists — pick another name or ask the human what it is`);
  }
  if (tryGit(['ls-remote', '--exit-code', '--heads', 'origin', branch], ctx.root) !== null) {
    refuse(`branch "${branch}" already exists on origin — someone may be working on it`);
  }
  git(['switch', '--quiet', '--no-track', '-c', branch, 'FETCH_HEAD'], ctx.root);

  const state = {
    id,
    provider,
    branch,
    base,
    baseSha: git(['rev-parse', 'HEAD'], ctx.root),
    phases: Object.fromEntries(PHASES.map((phase) => [phase, 'pending'])),
    rejections: 0,
    reviewedSha: null,
    prUrl: null,
  };
  fs.mkdirSync(ticketDir(ctx, id), { recursive: true });
  saveState(ctx, state);
  fs.writeFileSync(ctx.paths.activePath, `${id}\n`);
  return { started: id, branch, base };
}

function use(ctx, [id]) {
  assertTicketId(id);
  const state = loadState(ctx, id) || refuse(`${id} was never started`);
  if (git(['rev-parse', '--abbrev-ref', 'HEAD'], ctx.root) !== state.branch) {
    assertCleanTree(ctx);
    if (tryGit(['switch', '--quiet', state.branch], ctx.root) === null) refuse(`cannot switch to "${state.branch}"`);
  }
  fs.writeFileSync(ctx.paths.activePath, `${id}\n`);
  return { active: id, branch: state.branch, phase: currentPhase(state) || 'ready' };
}

function park(ctx) {
  const state = requireActive(ctx);
  assertCleanTree(ctx);
  fs.rmSync(ctx.paths.activePath);
  return { parked: state.id, branch: state.branch, phase: currentPhase(state) || 'ready' };
}

function next(ctx) {
  const state = activeState(ctx);
  if (!state) return { action: 'pick-ticket', reason: 'no active ticket' };

  const common = { ticket: state.id, dir: `${WORKSPACE_REL}/tickets/${state.id}`, branch: state.branch, base: state.base, history: `${WORKSPACE_REL}/history/${state.id}.md` };
  const phase = currentPhase(state);
  if (!phase) {
    return { action: 'pick-ticket', ...common, prUrl: state.prUrl, reason: `${state.id} has a PR ready for review` };
  }

  const question = openQuestion(ctx, state);
  if (question) return { action: 'ask-question', ...common, phase, question };

  const current = git(['rev-parse', '--abbrev-ref', 'HEAD'], ctx.root);
  if (current !== state.branch) {
    return { action: 'stop', ...common, phase, reason: `on branch "${current}", expected "${state.branch}" — "use ${state.id}" switches back` };
  }
  if (phase === 'code' && state.rejections >= MAX_REJECTIONS) {
    return { action: 'review-limit', ...common, phase, reason: `${state.rejections} reviews in a row requested changes` };
  }
  if (phase === 'intake') return { action: 'intake', ...common, phase };
  if (phase === 'pr') return { action: 'open-pr', ...common, phase, prUrl: state.prUrl };
  return { action: 'run-agent', agent: AGENTS[phase], ...common, phase };
}

const COMPLETE = {
  intake(ctx, state, dir) {
    if (!hasContent(path.join(dir, 'ticket.md'))) refuse('ticket.md is missing or empty');
  },
  design(ctx, state, dir) {
    if (!hasContent(path.join(dir, 'design.md'))) refuse('design.md is missing or empty');
    assertHistory(ctx, state);
  },
  code(ctx, state, dir) {
    if (Number(git(['rev-list', '--count', `${state.baseSha}..HEAD`], ctx.root)) === 0) refuse('no commits on the ticket branch');
    archiveReview(dir);
  },
  review(ctx, state, dir) {
    const file = path.join(dir, 'review.md');
    if (!hasContent(file)) refuse('review.md is missing or empty');
    const verdict = fs.readFileSync(file, 'utf8').match(/^verdict:\s*(approved|changes-requested)\s*$/im)?.[1]?.toLowerCase();
    if (!verdict) refuse('review.md needs a line "verdict: approved" or "verdict: changes-requested"');
    if (verdict === 'changes-requested') {
      resetFromCode(state);
      state.rejections++;
      return { verdict };
    }
    state.rejections = 0;
    state.reviewedSha = git(['rev-parse', 'HEAD'], ctx.root);
    return { verdict };
  },
  document(ctx, state, dir) {
    if (!hasContent(path.join(dir, 'docs.md'))) refuse('docs.md is missing — list the docs updated, or why none were needed');
    assertHistory(ctx, state);
    const changed = git(['diff', '--name-only', `${state.reviewedSha}..HEAD`], ctx.root).split('\n').filter(Boolean);
    const unreviewed = changed.filter((file) => !DOC_FILE.test(file));
    if (unreviewed.length) {
      // Doc comments in source files are legitimate, but nothing outside
      // prose reaches the PR unreviewed.
      archiveReview(dir);
      state.phases.review = 'pending';
      return { reviewAgain: unreviewed };
    }
    return {};
  },
  pr(ctx, state, dir, flags) {
    if (!/^https:\/\/\S+$/.test(flags.url || '')) refuse('--url must be the https URL of the PR');
    const head = git(['rev-parse', 'HEAD'], ctx.root);
    const remote = tryGit(['ls-remote', 'origin', `refs/heads/${state.branch}`], ctx.root)?.split(/\s/)[0];
    if (remote !== head) refuse(`origin/${state.branch} is not at ${head.slice(0, 8)} — push the branch first`);
    state.prUrl = flags.url;
  },
};

function done(ctx, [phase, ...rest]) {
  if (!PHASES.includes(phase)) refuse(`unknown phase "${phase}" — one of: ${PHASES.join(', ')}`);
  const flags = parseFlags(rest);
  const state = requireActive(ctx);
  const expected = currentPhase(state);
  if (phase !== expected) refuse(`${state.id} is at "${expected || 'ready'}", not "${phase}"`);
  assertNoOpenQuestion(ctx, state);
  assertOnBranch(ctx, state);
  assertCleanTree(ctx);

  state.phases[phase] = 'done';
  const result = COMPLETE[phase](ctx, state, ticketDir(ctx, state.id), flags) || {};
  saveState(ctx, state);
  return { ticket: state.id, completed: phase, ...result, next: currentPhase(state) || 'ready' };
}

function reopen(ctx) {
  const state = requireActive(ctx);
  if (state.phases.code !== 'done') refuse(`${state.id} has not finished coding yet`);
  resetFromCode(state);
  state.rejections = 0;
  saveState(ctx, state);
  return { ticket: state.id, next: 'code', prUrl: state.prUrl };
}

function moreReviews(ctx) {
  const state = requireActive(ctx);
  state.rejections = 0;
  saveState(ctx, state);
  return { ticket: state.id, next: currentPhase(state) || 'ready' };
}

function allStates(ctx) {
  return fs
    .readdirSync(ctx.paths.ticketsDir)
    .filter((id) => TICKET_ID.test(id))
    .map((id) => loadState(ctx, id))
    .filter(Boolean);
}

function refreshIndex(ctx) {
  writeIndex(ctx.paths.historyDir, allStates(ctx).map((s) => ({ ...s, phase: currentPhase(s) || 'ready' })));
}

function list(ctx) {
  const active = activeState(ctx)?.id;
  return allStates(ctx).map((s) => ({ id: s.id, phase: currentPhase(s) || 'ready', branch: s.branch, prUrl: s.prUrl, active: s.id === active }));
}

const COMMANDS = {
  init: (ctx) => ({ workspace: path.relative(ctx.root, ctx.paths.base) }),
  list,
  start,
  use,
  park,
  next,
  done,
  reopen,
  'more-reviews': moreReviews,
};

function main() {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (!Object.hasOwn(COMMANDS, command || '')) refuse(`usage: ticket-flow.js ${Object.keys(COMMANDS).join('|')}`);
    const root = repoRoot();
    initWorkspace(root);
    const ctx = { root, paths: workspacePaths(root) };
    const result = COMMANDS[command](ctx, args);
    refreshIndex(ctx);
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    console.error(`✖ ${e instanceof Refused ? e.message : (e.stderr || e.message).toString().trim()}`);
    process.exit(1);
  }
}

main();
