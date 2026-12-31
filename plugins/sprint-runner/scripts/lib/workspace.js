'use strict';
/**
 * Local workspace shared by /sprint, /sprint-planner, /review-pr and /onboard.
 *
 * Unlike /epic's handoffs (committed with the project), everything here is
 * private to one developer's clone: it is listed in .git/info/exclude, so it
 * never shows up in a PR and never touches the team's .gitignore. It sits
 * outside .claude/ because Claude Code asks for approval on every write there.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const WORKSPACE_REL = '.sprint-runner';
const EXCLUDE_LINE = `/${WORKSPACE_REL}/`;

// Jira keys (ABC-123) and Azure DevOps ids (123). IDs become directory names,
// so nothing else is accepted.
const TICKET_ID = /^(?:[A-Za-z][A-Za-z0-9_]*-\d+|\d+)$/;

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function repoRoot(cwd = process.cwd()) {
  return git(['rev-parse', '--show-toplevel'], cwd);
}

function workspacePaths(root) {
  const base = path.join(root, WORKSPACE_REL);
  return {
    base,
    configPath: path.join(base, 'config.json'),
    activePath: path.join(base, 'active-ticket'),
    ticketsDir: path.join(base, 'tickets'),
    historyDir: path.join(base, 'history'),
    peopleDir: path.join(base, 'people'),
    sprintsDir: path.join(base, 'sprints'),
    reviewsDir: path.join(base, 'reviews'),
    onboardingDir: path.join(base, 'onboarding'),
  };
}

function initWorkspace(root) {
  const paths = workspacePaths(root);
  for (const dir of [paths.ticketsDir, paths.historyDir, paths.peopleDir, paths.sprintsDir, paths.reviewsDir, paths.onboardingDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const excludePath = path.resolve(root, git(['rev-parse', '--git-path', 'info/exclude'], root));
  const current = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, 'utf8') : '';
  if (!current.split(/\r?\n/).includes(EXCLUDE_LINE)) {
    fs.mkdirSync(path.dirname(excludePath), { recursive: true });
    const separator = current === '' || current.endsWith('\n') ? '' : '\n';
    fs.appendFileSync(excludePath, `${separator}${EXCLUDE_LINE}\n`);
  }
  return paths;
}

module.exports = { WORKSPACE_REL, TICKET_ID, git, repoRoot, workspacePaths, initWorkspace };
