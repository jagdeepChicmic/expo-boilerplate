# Supply-chain checks

Protects this repository against obfuscated code being slipped into it: a
payload appended to a config file after hundreds of spaces, so it sits
off-screen in editors and diffs and runs on the next dev server start, build or
install. It is often put back by force-pushing a branch, or by commits that
copy an existing commit's message. Installed with the security kit.

## On your machine

| When                              | What runs                                                                                |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| every `git commit` and `git push` | `scripts/security/check.sh` (git hooks: Husky in `.husky/`, or `.githooks/`)             |
| any time                          | `npm run security:check` (or `pnpm` / `yarn` / `bun`), or `sh scripts/security/check.sh` |
| after changing these scripts      | `npm run security:test`                                                                  |

`check.sh` runs `tripwire.sh` first (plain shell; never runs code from the
tree, so it is safe on an untrusted checkout) and then `obfuscateScan.mjs`
(signatures in `signatures.mjs`).

The hooks are switched on by your package manager's install (`"prepare"`).
Without one, run once per clone: `git config core.hooksPath .githooks`.

Never use `--no-verify` to get past a block: a block means look at the file.

## When a check blocks something you meant

Some things are blocked because a payload needs them, though a project can
use them legitimately too:

- a script that runs on install (`postinstall`, a `prepare` other than the hook setup, ...)
- a config file that starts processes or evaluates code (`child_process`, `createRequire`, `eval`)
- vendored, minified files the scanner flags

The block message gives the exact line to add to
[`allowlist.txt`](allowlist.txt). For a config file you can allow just the
flagged lines (`config-line <path>: <line>`) rather than the whole file
(`config <path>`); a new suspicious line added later is then still blocked.
Run in a terminal, the tripwire shows each flagged config line and asks
`Allow this exact line? [y/N]` — `y` adds the `config-line` entry for you. It
never asks in CI (`CI` set), without a terminal, or with `SECURITY_NO_PROMPT=1`.

Add it **in a pull request of its own**: the
checks on GitHub read the default branch's copy, so a pull request cannot allow
its own changes. Code hidden after long blank runs and packed lines in build
files can never be allowed.

## On GitHub

**Security gate** (`.github/workflows/security-gate.yml`) scans every pull
request with the default branch's copy of the checks, so a pull request cannot
weaken the check that judges it.

**Security sweep** (`.github/workflows/security-sweep.yml`) checks **every
branch**: every 2 hours, on each push to the long-lived branches, and on demand
(Actions > Security sweep > Run workflow).

A force-pushed branch need not carry this workflow, so a push on it starts
nothing; the schedule always runs from the default branch and reaches every
branch. Each run:

1. `branch-watch.sh` compares every branch with its tip from the last run
   (kept on GitHub as hidden refs under `refs/security-sweep/tips/`):
   - **force-pushed** (the new tip no longer contains the old one): lists the
     commits dropped and added, flags replacements that reuse a dropped
     commit's message, and keeps the old tip as
     `refs/security-sweep/backup/<branch>/<sha>`. The issue gives the one-line
     command to restore it; nothing is force-pushed automatically.
   - **a new commit reusing an earlier message** and changing build-time files
     (tool configs, `package.json` and lockfiles, `scripts/`, git hooks,
     workflows) or adding hidden code: flagged.
   - **deleted** with commits that are on no other branch: reported, its last
     tip kept. Deleting a merged branch is not reported.
   - **a new commit that changes the security kit itself** (`scripts/security/`,
     the two workflows, git hooks): flagged, once, on the branch it first reaches.

   A rewrite that only re-applies the same changes (a rebase) is not reported;
   it is listed in the run summary.

2. `pr-watch.sh` checks the recent **merged pull requests** against GitHub's
   own record of them (the head it merged and the merge commit, which no push
   can change):
   - **head branch rewritten after the merge** - e.g. force-pushed with the
     payload under the same commit messages: lists the new commits, flags
     reused messages, and marks those that are **also on the base branch**
     (the same commit, or the same change re-created there);
   - **merge dropped from the base branch** (the base rewritten after the merge),
     with the base commits that re-create the pull request's commits;
   - **new base commits re-creating a merged commit** (same message, different
     commit) that change build-time files or add hidden code.

   Deleting merged branches removes this risk: Settings > General >
   **Automatically delete head branches**.

3. `revert.sh` (runs right after the sweep in step 4): when the code of a rewritten merged pull request reached its
   base branch and adds hidden code, it opens a **pull request reverting those
   commits** (and the sweep's own fixes on the same files). Review and merge it.
   If GitHub does not let Actions open pull requests (Settings → Actions →
   General → **Allow GitHub Actions to create and approve pull requests** is
   off), the same revert commit is pushed directly onto the base instead.
   Repository variable `SECURITY_REVERT_MODE`: `auto` (default), `pr`, `direct`.
   If the files changed since, it does not guess: the issue gives the
   `git revert` command instead.
4. `sweep.sh` removes the known payload from every branch: cut off the line it
   was appended to, committed as a plain commit (never a force-push). Anything
   else suspicious is reported, not changed.
5. The tips are saved again, after the sweep's own fixes.
6. If anything was found: an issue labelled `security-sweep`, assigned to
   `SECURITY_ASSIGNEE` (repository variable, default `jagdeepChicmic`),
   and a red run. GitHub emails both.

The sweeper always comes from the default branch, and it never runs code from
the branches it reads.

Every 2 hours is ~360 runs a month, plus two runs per push to the long-lived
branches (set in the `branches:` lines of both workflows). GitHub's Free plan
has 2,000 private-repo Actions minutes a month for the whole organisation and
bills each run as at
least a minute. Branch protection, which could block force-pushes outright,
needs a paid plan for private repositories, so here they are detected, not
blocked.

## When you get a sweep issue

1. A force-push you did not make: restore the branch with the command in the
   issue. One you did make (a rebase): close the issue.
2. Pull the cleaned branches; do not push from an old clone.
3. The payload is still in older history: find who pushed it (branch log) and
   check that machine.
4. If an infected branch was installed, run or built anywhere, rotate tokens
   and passwords on that machine.
