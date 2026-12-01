// Tests for the revert pull requests (scripts/security/revert.sh), run the way
// the workflow runs them: attack -> pr-watch.sh (lists the commits) ->
// sweep.sh (strips the payload) -> revert.sh (prepares the revert).
//
//   npm run security:test
//
// A throwaway origin with merged pull request #7 (feat/x into development), a
// stand-in for gh that returns GitHub's record and logs "pr create". Padding
// comes from repeat(), so this file holds no hidden code itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.resolve(HERE, "..");
const PAD = " ".repeat(300);
const MARKER = ["glo", "bal.o", "='inert-test-marker';"].join("");

const ENV = {
    ...process.env,
    GIT_AUTHOR_NAME: "test", GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "test", GIT_COMMITTER_EMAIL: "test@example.com",
    GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
};

function git(cwd, ...args) {
    const run = spawnSync("git", args, { cwd, env: ENV, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
    return run.stdout.trim();
}

function commit(cwd, files, message) {
    for (const [name, content] of Object.entries(files)) writeFileSync(path.join(cwd, name), content);
    git(cwd, "add", "-A");
    git(cwd, "commit", "-q", "-m", message);
    return git(cwd, "rev-parse", "HEAD");
}

function setup() {
    const root = mkdtempSync(path.join(tmpdir(), "revert-"));
    const origin = path.join(root, "origin.git");
    const dev = path.join(root, "dev");
    git(root, "init", "-q", "--bare", "-b", "development", origin);
    git(root, "init", "-q", "-b", "development", dev);
    git(dev, "remote", "add", "origin", origin);
    commit(dev, { "app.js": "export default 1;\n" }, "init");
    git(dev, "checkout", "-q", "-b", "feat/x");
    const head = commit(dev, { "app.js": "export default 2;\n" }, "Add the graph");
    git(dev, "checkout", "-q", "development");
    git(dev, "merge", "-q", "--no-ff", "-m", "Merge pull request #7 from org/feat/x", "feat/x");
    const merge = git(dev, "rev-parse", "HEAD");
    git(dev, "push", "-q", "origin", "development", "feat/x", "feat/x:refs/pull/7/head");

    const bin = path.join(root, "bin");
    mkdirSync(bin);
    const record = path.join(root, "prs.tsv");
    const ghLog = path.join(root, "gh.log");
    writeFileSync(record, `7\tfeat/x\t${head}\tdevelopment\t${merge}\tAdd the graph\n`);
    writeFileSync(path.join(bin, "gh"), `#!/bin/sh
echo "gh $*" >> "${ghLog}"
case "$1 $2" in
  "pr list") exec cat "${record}" ;;
  "pr create") [ -n "$GH_PR_FAIL" ] && { echo "GraphQL: GitHub Actions is not permitted to create or approve pull requests (createPullRequest)" >&2; exit 1; }
               echo "https://github.com/org/repo/pull/99" ;;
  *) exit 1 ;;
esac
`);
    chmodSync(path.join(bin, "gh"), 0o755);
    const clone = path.join(root, "clone");
    git(root, "clone", "-q", origin, clone);
    return { root, origin, dev, clone, bin, ghLog };
}

// The attack: feat/x rewritten under the same message with the payload in a
// new config file, and the same change put on development.
function attack(r, content = `module.exports = {};${PAD}${MARKER}\n`) {
    git(r.dev, "checkout", "-q", "feat/x");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    const evil = commit(r.dev, { "tools.config.js": content }, "Add the graph");
    git(r.dev, "push", "-q", "--force", "origin", "feat/x");
    git(r.dev, "checkout", "-q", "development");
    git(r.dev, "cherry-pick", evil);
    git(r.dev, "push", "-q", "origin", "development");
}

function step(r, script, args, env = {}) {
    const run = spawnSync(path.join(SCRIPTS, script), args, {
        cwd: r.clone, encoding: "utf8", env: { ...ENV, PATH: `${r.bin}:${process.env.PATH}`, ...env },
    });
    return { code: run.status, out: `${run.stdout}${run.stderr}` };
}

// As the workflow: fetch, PR watch (listing reverts), sweep, revert.
function workflow(r, env = {}) {
    git(r.clone, "fetch", "-q", "--prune", "origin", "+refs/heads/*:refs/remotes/origin/*", "+refs/security-sweep/*:refs/security-sweep/*");
    const list = path.join(r.root, "reverts.tsv");
    rmSync(list, { force: true });
    step(r, "pr-watch.sh", [path.join(r.root, "pr.md")], { SECURITY_REVERT_LIST: list, ...env });
    step(r, "sweep.sh", [path.join(r.root, "sweep.md")], env);
    const report = path.join(r.root, "revert.md");
    const run = step(r, "revert.sh", [list, report], env);
    return { ...run, list: existsSync(list) ? readFileSync(list, "utf8") : "", report: readFileSync(report, "utf8") };
}

const revertBranches = (r) => git(r.origin, "for-each-ref", "--format=%(refname:short)", "refs/heads/security/");
const withRepo = (fn) => { const r = setup(); try { fn(r); } finally { rmSync(r.root, { recursive: true, force: true }); } };

test("the attacker's commit on the base gets a revert pull request that removes it", () => withRepo((r) => {
    attack(r);
    const { code, list, report } = workflow(r);
    assert.equal(code, 0, report);
    assert.match(list, /^development\t7\t[0-9a-f]{40}$/m);
    assert.match(report, /revert pull request opened: https:\/\/github.com\/org\/repo\/pull\/99/);
    assert.match(readFileSync(r.ghLog, "utf8"), /gh pr create --base development --head security\/revert-development-/);

    const branch = revertBranches(r);
    assert.match(branch, /^security\/revert-development-[0-9a-f]+$/);
    // The attacker's file is gone again; everything else is as merged.
    assert.throws(() => git(r.origin, "cat-file", "-e", `${branch}:tools.config.js`));
    assert.equal(git(r.origin, "show", `${branch}:app.js`), "export default 2;");
    // One commit, and no commit on the way puts the payload back.
    assert.equal(git(r.origin, "rev-list", "--count", `development..${branch}`), "1");
    assert.match(git(r.origin, "log", "-1", "--format=%s", branch), /^security: revert code from rewritten pull request\(s\) #7$/);
    // Nothing was merged: development itself is unchanged by the revert.
    assert.doesNotMatch(git(r.origin, "log", "--format=%s", "development"), /^Revert/m);
}));

test("it does not run again for the same finding", () => withRepo((r) => {
    attack(r);
    workflow(r);
    const again = workflow(r);
    assert.equal(again.list, "", "already reported, nothing listed");
    assert.equal(revertBranches(r).split("\n").length, 1);
}));

test("when the files changed since, it does not guess: no branch, a command for a person", () => withRepo((r) => {
    attack(r);
    // Ordinary work on the same file before the sweep runs.
    git(r.dev, "pull", "-q", "origin", "development");
    commit(r.dev, { "tools.config.js": `module.exports = { a: 1 };${PAD}${MARKER}\n// later edit\n` }, "Tune the tools");
    git(r.dev, "push", "-q", "origin", "development");
    const { report } = workflow(r);
    assert.match(report, /could not prepare the revert automatically/);
    assert.match(report, /git switch -c security\/revert-development-[0-9a-f]+ origin\/development && git revert /);
    assert.equal(revertBranches(r), "");
}));

test("commits without hidden code are left to a person, not reverted", () => withRepo((r) => {
    attack(r, "module.exports = { mode: 'production' };\n");
    const { list, report } = workflow(r);
    assert.equal(list, "");
    assert.equal(report, "");
    assert.equal(revertBranches(r), "");
}));

test("a dry run reports what it would open, and pushes nothing", () => withRepo((r) => {
    attack(r);
    const { report } = workflow(r, { SWEEP_DRY_RUN: "1" });
    assert.match(report, /would revert \(mode auto, from #7\)/);
    assert.equal(revertBranches(r), "");
}));

test("a rewritten base gets no revert pull request: it is restored from its backup instead", () => withRepo((r) => {
    // development rewritten: the merge of #7 dropped, its commit re-created with a payload.
    git(r.dev, "checkout", "-q", "development");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    commit(r.dev, { "app.js": "export default 2;\n", "tools.config.js": `module.exports = {};${PAD}${MARKER}\n` }, "Add the graph");
    git(r.dev, "push", "-q", "--force", "origin", "development");
    const { list, report } = workflow(r);
    assert.equal(list, "", "nothing listed for revert");
    assert.equal(report, "");
    assert.equal(revertBranches(r), "");
    assert.match(readFileSync(path.join(r.root, "pr.md"), "utf8"), /Restore `development` from its backup/);
}));

test("no revert on a base rewritten since the last run, even when a commit copies an older pull request's message", () => withRepo((r) => {
    // The last run remembered development's tip.
    git(r.clone, "fetch", "-q", "origin", "+refs/heads/*:refs/remotes/origin/*");
    git(r.clone, "update-ref", "refs/security-sweep/tips/development", "refs/remotes/origin/development");
    git(r.clone, "push", "-q", "origin", "refs/security-sweep/tips/development:refs/security-sweep/tips/development");
    // development rewritten; the new commit reuses the merged pull request's message.
    git(r.dev, "checkout", "-q", "development");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    commit(r.dev, { "tools.config.js": `module.exports = {};${PAD}${MARKER}\n` }, "Add the graph");
    git(r.dev, "push", "-q", "--force", "origin", "development");
    const { list } = workflow(r);
    assert.equal(list, "");
    assert.equal(revertBranches(r), "");
    // revert.sh refuses by itself too, given such a list.
    const forced = path.join(r.root, "forced.tsv");
    writeFileSync(forced, `development\t7\t${git(r.origin, "rev-parse", "development")}\n`);
    const run = step(r, "revert.sh", [forced, path.join(r.root, "forced.md")]);
    assert.match(run.out, /was rewritten: \*\*restore it from its backup\*\*/);
    assert.equal(revertBranches(r), "");
}));

test("when Actions may not open pull requests, the revert is pushed straight onto the base", () => withRepo((r) => {
    attack(r);
    const { code, report } = workflow(r, { GH_PR_FAIL: "1" });
    assert.equal(code, 0, report);
    assert.match(report, /pushed directly onto `development`/);
    // The attacker's file is gone from development itself, the rest is as merged.
    assert.throws(() => git(r.origin, "cat-file", "-e", "development:tools.config.js"));
    assert.equal(git(r.origin, "show", "development:app.js"), "export default 2;");
    assert.match(git(r.origin, "log", "-1", "--format=%s", "development"), /^security: revert code from rewritten pull request\(s\) #7$/);
    // No leftover revert branch, and a second run does nothing more.
    assert.equal(revertBranches(r), "");
    const again = workflow(r, { GH_PR_FAIL: "1" });
    assert.doesNotMatch(again.report, /pushed directly|could not/);
}));

test("SECURITY_REVERT_MODE=pr never pushes onto the base", () => withRepo((r) => {
    attack(r);
    const before = git(r.origin, "rev-parse", "development");
    const { report } = workflow(r, { GH_PR_FAIL: "1", SECURITY_REVERT_MODE: "pr" });
    assert.match(report, /pull request could not be opened/);
    assert.match(revertBranches(r), /^security\/revert-development-/);
    // Only the sweep's own fix moved development; no revert commit on it.
    assert.doesNotMatch(git(r.origin, "log", "--format=%s", `${before}..development`), /^security: revert/m);
}));

// The issue's step-by-step section, made from the real reports of this attack.
function playbook(r) {
    const all = path.join(r.root, "all.md");
    writeFileSync(all, ["pr.md", "revert.md", "sweep.md"].map((f) => {
        const p = path.join(r.root, f); return existsSync(p) ? readFileSync(p, "utf8") : "";
    }).join("\n"));
    return spawnSync(path.join(SCRIPTS, "playbook.sh"), [all], { encoding: "utf8" }).stdout;
}

test("the issue says what was done and what to do: revert pull request", () => withRepo((r) => {
    attack(r);
    workflow(r);
    const out = playbook(r);
    assert.match(out, /### Done automatically by the security kit/);
    assert.match(out, /Cut the hidden code out.*\n(.*\n)*\s+- `development`/);
    assert.match(out, /#7 \(branch `feat\/x`\)/);
    assert.match(out, /Opened a revert pull request.*\n\s+- `development`: https:\/\/github.com\/org\/repo\/pull\/99/);
    assert.match(out, /### What you need to do, in order/);
    assert.match(out, /\d\. \*\*Review and merge the revert pull request/);
    assert.match(out, /\d\. \*\*Delete the rewritten head branch/);
    assert.match(out, /\d\. \*\*Find who pushed it/);
    assert.doesNotMatch(out, /direct revert|Restore the rewritten base/);
}));

test("the issue says what was done and what to do: direct revert", () => withRepo((r) => {
    attack(r);
    workflow(r, { GH_PR_FAIL: "1" });
    const out = playbook(r);
    assert.match(out, /Reverted the attacker's whole commits directly.*\n\s+- `development` \(commit `[0-9a-f]+`\)/);
    assert.match(out, /\d\. \*\*Check the direct revert commit/);
    assert.doesNotMatch(out, /Review and merge the revert pull request/);
}));

test("no findings, no playbook", () => {
    const empty = path.join(mkdtempSync(path.join(tmpdir(), "pb-")), "r.md");
    writeFileSync(empty, "");
    assert.equal(spawnSync(path.join(SCRIPTS, "playbook.sh"), [empty], { encoding: "utf8" }).stdout, "");
});
