// Tests for the merged-pull-request watch (scripts/security/pr-watch.sh).
//
//   npm run security:test
//
// Each test builds a throwaway "origin" with a merged pull request - head
// branch feat/x merged into development, and refs/pull/7/head as GitHub keeps
// it - and a stand-in for gh that returns GitHub's record of that pull
// request. Then an "attacker" rewrites the head branch, the base, or both.
// Padding comes from repeat(), so this file holds no hidden code itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WATCH = path.resolve(HERE, "../pr-watch.sh");
const PAD = " ".repeat(300);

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

/** origin + a merged pull request #7 (feat/x into development) + a gh stand-in + a clone. */
function setup() {
    const root = mkdtempSync(path.join(tmpdir(), "pr-watch-"));
    const origin = path.join(root, "origin.git");
    const dev = path.join(root, "dev");
    git(root, "init", "-q", "--bare", "-b", "development", origin);
    git(root, "init", "-q", "-b", "development", dev);
    git(dev, "remote", "add", "origin", origin);
    commit(dev, { "app.js": "export default 1;\n", "webpack.config.js": "module.exports = {};\n" }, "init");
    git(dev, "checkout", "-q", "-b", "feat/x");
    const head = commit(dev, { "app.js": "export default 2;\n", "webpack.config.js": "module.exports = { mode: 'production' };\n" }, "Add the graph");
    git(dev, "checkout", "-q", "development");
    git(dev, "merge", "-q", "--no-ff", "-m", "Merge pull request #7 from org/feat/x", "feat/x");
    const merge = git(dev, "rev-parse", "HEAD");
    git(dev, "push", "-q", "origin", "development", "feat/x", "feat/x:refs/pull/7/head");

    const bin = path.join(root, "bin");
    mkdirSync(bin);
    const record = path.join(root, "prs.tsv");
    writeFileSync(record, `7\tfeat/x\t${head}\tdevelopment\t${merge}\tAdd the graph\n`);
    writeFileSync(path.join(bin, "gh"), `#!/bin/sh\n[ "$1 $2" = "pr list" ] && exec cat "${record}"\nexit 1\n`);
    chmodSync(path.join(bin, "gh"), 0o755);

    const clone = path.join(root, "clone");
    git(root, "clone", "-q", origin, clone);
    return { root, origin, dev, clone, bin, head, merge };
}

function watch(r, env = {}) {
    git(r.clone, "fetch", "-q", "--prune", "origin", "+refs/heads/*:refs/remotes/origin/*", "+refs/security-sweep/*:refs/security-sweep/*");
    const report = path.join(r.root, "report.md");
    const run = spawnSync(WATCH, [report], { cwd: r.clone, encoding: "utf8", env: { ...ENV, PATH: `${r.bin}:${process.env.PATH}`, ...env } });
    return { code: run.status, out: `${run.stdout}${run.stderr}`, report: readFileSync(report, "utf8") };
}

// The attack: the merged head branch rewritten under the same message, with a payload.
function rewriteHead(r) {
    git(r.dev, "checkout", "-q", "feat/x");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    const evil = commit(r.dev, { "tools.config.js": `module.exports = {};${PAD}var hidden = 1;\n` }, "Add the graph");
    git(r.dev, "push", "-q", "--force", "origin", "feat/x");
    return evil;
}

const withRepo = (fn) => { const r = setup(); try { fn(r); } finally { rmSync(r.root, { recursive: true, force: true }); } };

test("an untouched merged pull request is quiet", () => withRepo((r) => {
    const { code, report } = watch(r);
    assert.equal(code, 0, report);
    assert.match(report, /1 merged pull request\(s\) checked/);
}));

test("a head branch rewritten after the merge is caught, with the reused message and the payload", () => withRepo((r) => {
    rewriteHead(r);
    const { code, report } = watch(r);
    assert.equal(code, 1);
    assert.match(report, /`feat\/x`, the head of merged pull request #7 \(Add the graph\), was rewritten after the merge/);
    assert.match(report, /reuses a message from the pull request/);
    assert.match(report, /adds code hidden after a long run of blanks/);
    assert.match(report, /git fetch origin refs\/pull\/7\/head && git push --force origin FETCH_HEAD:refs\/heads\/feat\/x/);
    assert.doesNotMatch(report, /also on `development`/);
    assert.match(report, /First check of the merged pull requests/);
}));

test("it is reported once; pushes on top stay quiet; a new rewrite is reported again", () => withRepo((r) => {
    rewriteHead(r);
    assert.equal(watch(r).code, 1);
    assert.equal(watch(r).code, 0, "already reported");
    // The sweep's fix, or ordinary work, on top of the reported tip.
    commit(r.dev, { "tools.config.js": "module.exports = {};\n" }, "security: remove injected payload");
    git(r.dev, "push", "-q", "origin", "feat/x");
    assert.equal(watch(r).code, 0, "moved forward only");
    git(r.dev, "reset", "-q", "--hard", "HEAD~2");
    commit(r.dev, { "other.config.js": "module.exports = {};\n" }, "Add the graph");
    git(r.dev, "push", "-q", "--force", "origin", "feat/x");
    const again = watch(r);
    assert.equal(again.code, 1, "rewritten again");
    assert.doesNotMatch(again.report, /First check/);
}));

test("a rewritten base is reported once, not on every later push to it", () => withRepo((r) => {
    git(r.dev, "checkout", "-q", "development");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    commit(r.dev, { "app.js": "export default 9;\n" }, "Add the graph");
    git(r.dev, "push", "-q", "--force", "origin", "development");
    assert.equal(watch(r).code, 1);
    commit(r.dev, { "app.js": "export default 10;\n" }, "ordinary work");
    git(r.dev, "push", "-q", "origin", "development");
    assert.equal(watch(r).code, 0, "only moved forward");
}));

test("the same change re-created on the base is flagged on both branches", () => withRepo((r) => {
    const evil = rewriteHead(r);
    git(r.dev, "checkout", "-q", "development");
    git(r.dev, "cherry-pick", evil);
    git(r.dev, "push", "-q", "origin", "development");
    const { code, report } = watch(r);
    assert.equal(code, 1);
    assert.match(report, /the same change is also on `development`/);
    assert.match(report, /Code from the rewritten branch is on `development` too/);
}));

test("a base rewritten to carry the attacker's commit instead of the merge is caught", () => withRepo((r) => {
    const evil = rewriteHead(r);
    git(r.dev, "checkout", "-q", "development");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    git(r.dev, "merge", "-q", "--no-ff", "-m", "Merge pull request #7 from org/feat/x", evil);
    git(r.dev, "push", "-q", "--force", "origin", "development");
    const { code, report } = watch(r);
    assert.equal(code, 1);
    assert.match(report, /this commit is also on `development`/);
    assert.match(report, /Merged pull request #7 \(Add the graph\) is no longer in `development`/);
    assert.match(report, /re-creates a commit of the pull request: `[0-9a-f]+` Add the graph .* - adds code hidden/);
}));

test("a new base commit re-creating a merged commit is caught", () => withRepo((r) => {
    watch(r);
    git(r.clone, "update-ref", "refs/security-sweep/tips/development", "refs/remotes/origin/development");
    git(r.clone, "push", "-q", "origin", "refs/security-sweep/tips/development:refs/security-sweep/tips/development");
    git(r.dev, "checkout", "-q", "development");
    commit(r.dev, { "webpack.config.js": `module.exports = {};${PAD}var hidden = 1;\n` }, "Add the graph");
    git(r.dev, "push", "-q", "origin", "development");
    const { code, report } = watch(r);
    assert.equal(code, 1);
    assert.match(report, /`development`: new commit .* re-creates a commit of merged pull request #7 \(same message\) and adds code hidden/);
}));

test("a merged head branch that was deleted is fine", () => withRepo((r) => {
    git(r.dev, "push", "-q", "origin", "--delete", "feat/x");
    const { code, report } = watch(r);
    assert.equal(code, 0, report);
}));

test("without gh it is skipped, not failed", () => withRepo((r) => {
    writeFileSync(path.join(r.bin, "gh"), "#!/bin/sh\nexit 1\n");
    const { code, report } = watch(r);
    assert.equal(code, 0);
    assert.match(report, /PR watch: skipped/);
}));

test("a base rebased after the merge (same changes, new ids) opens no issue", () => withRepo((r) => {
    // Drop the merge and replay the pull request's commit on the base: a plain rebase.
    git(r.dev, "checkout", "-q", "development");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    commit(r.dev, { "README.md": "notes\n" }, "unrelated work");
    git(r.dev, "cherry-pick", r.head);
    git(r.dev, "push", "-q", "--force", "origin", "development");
    const { code, report } = watch(r);
    assert.equal(code, 0, report);
    assert.match(report, /`development` was rebased after merged pull request #7: .* not reported/);
    assert.equal(watch(r).code, 0, "and stays quiet");
}));

test("a rebase that also changes a re-created commit is still reported", () => withRepo((r) => {
    git(r.dev, "checkout", "-q", "development");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    commit(r.dev, { "app.js": "export default 2;\n", "webpack.config.js": `module.exports = { mode: 'production' };${PAD}var hidden = 1;\n` }, "Add the graph");
    git(r.dev, "push", "-q", "--force", "origin", "development");
    const { code, report } = watch(r);
    assert.equal(code, 1);
    assert.match(report, /Merged pull request #7 \(Add the graph\) is no longer in `development`/);
    assert.match(report, /adds code hidden/);
}));

test("a head branch rebased after the merge (same changes) opens no issue", () => withRepo((r) => {
    git(r.dev, "checkout", "-q", "feat/x");
    git(r.dev, "commit", "-q", "--amend", "--no-edit", "--date=2001-01-01T00:00:00");
    git(r.dev, "push", "-q", "--force", "origin", "feat/x");
    const { code, report } = watch(r);
    assert.equal(code, 0, report);
    assert.match(report, /`feat\/x` \(head of merged pull request #7\) was rebased after the merge/);
}));

// A history clean-up: the merged change rewritten as different commits, same files in the end.
function cleanUpHead(r) {
    git(r.dev, "checkout", "-q", "feat/x");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    commit(r.dev, { "app.js": "export default 2;\n" }, "wip");
    commit(r.dev, { "webpack.config.js": "module.exports = { mode: 'production' };\n" }, "Add the graph");
}

test("a head rewritten with the merged files unchanged opens no issue", () => withRepo((r) => {
    cleanUpHead(r);
    git(r.dev, "push", "-q", "--force", "origin", "feat/x");
    const { code, report } = watch(r);
    assert.equal(code, 0, report);
    assert.match(report, /`feat\/x` \(head of merged pull request #7\) was rewritten after the merge, but `[0-9a-f]+` has exactly the files GitHub merged/);
}));

test("unchanged files, but hidden code added after them, is still reported", () => withRepo((r) => {
    cleanUpHead(r);
    commit(r.dev, { "tools.config.js": `module.exports = {};${PAD}var hidden = 1;\n` }, "more");
    git(r.dev, "push", "-q", "--force", "origin", "feat/x");
    const { code, report } = watch(r);
    assert.equal(code, 1);
    assert.match(report, /`feat\/x`, the head of merged pull request #7 \(Add the graph\), was rewritten after the merge/);
}));

test("a base rewritten with the merge's files unchanged opens no issue", () => withRepo((r) => {
    git(r.dev, "checkout", "-q", "development");
    git(r.dev, "reset", "-q", "--hard", "HEAD~1");
    commit(r.dev, { "app.js": "export default 2;\n", "webpack.config.js": "module.exports = { mode: 'production' };\n" }, "squashed history");
    git(r.dev, "push", "-q", "--force", "origin", "development");
    const { code, report } = watch(r);
    assert.equal(code, 0, report);
    assert.match(report, /`development` was rewritten after merged pull request #7, but `[0-9a-f]+` has exactly the files of the merge/);
}));

test("when GitHub's record itself holds hidden code, the report never offers to restore from it", () => withRepo((r) => {
    // The merged head carried hidden code; the branch was cleaned, then rewritten again.
    git(r.dev, "checkout", "-q", "-b", "scratch", "development");
    const dirty = commit(r.dev, { "tools.config.js": `module.exports = {};${PAD}var hidden = 1;\n` }, "Add the graph");
    git(r.dev, "push", "-q", "origin", `${dirty}:refs/pull/8/head`);
    writeFileSync(path.join(r.root, "prs.tsv"), `8\tfeat/y\t${dirty}\tdevelopment\t${dirty}\tDirty one\n`);
    git(r.dev, "checkout", "-q", "-b", "feat/y", "scratch~1");
    commit(r.dev, { "other.config.js": "module.exports = 1;\n" }, "Add the graph");
    git(r.dev, "push", "-q", "origin", "feat/y");
    const { code, report } = watch(r);
    assert.equal(code, 1);
    assert.match(report, /Do not restore it from GitHub's record/);
    assert.doesNotMatch(report, /refs\/pull\/8\/head && git push --force/);
}));
