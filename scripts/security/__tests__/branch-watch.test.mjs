// Tests for the rewritten-history watch (scripts/security/branch-watch.sh).
//
//   npm run test:security
//
// A throwaway "origin", a "watcher" clone that runs the script as the sweep
// workflow does, and a "pusher" clone that pushes, force-pushes and deletes
// branches the way the attack did. Padding comes from repeat(), so this file
// holds no hidden code itself.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WATCH = path.resolve(HERE, "../branch-watch.sh");

const ENV = {
    ...process.env,
    GIT_AUTHOR_NAME: "dev", GIT_AUTHOR_EMAIL: "dev@example.com",
    GIT_COMMITTER_NAME: "dev", GIT_COMMITTER_EMAIL: "dev@example.com",
    GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
};

function git(cwd, ...args) {
    const run = spawnSync("git", args, { cwd, env: ENV, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`);
    return run.stdout.trim();
}

function commit(repo, files, message) {
    for (const [name, content] of Object.entries(files)) writeFileSync(path.join(repo, name), content);
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "--allow-empty", "-m", message);
    return git(repo, "rev-parse", "HEAD");
}

function setup() {
    const root = mkdtempSync(path.join(tmpdir(), "watch-"));
    const origin = path.join(root, "origin.git");
    git(root, "init", "-q", "--bare", "-b", "main", origin);
    const pusher = path.join(root, "pusher");
    git(root, "init", "-q", "-b", "main", pusher);
    git(pusher, "remote", "add", "origin", origin);
    commit(pusher, { "webpack.config.js": "module.exports = {};\n", "app.js": "export default 1;\n" }, "init");
    commit(pusher, { "app.js": "export default 2;\n" }, "Add the graph");
    git(pusher, "push", "-q", "origin", "main");
    git(pusher, "push", "-q", "origin", "main:development");
    const watcher = path.join(root, "watcher");
    git(root, "clone", "-q", origin, watcher);
    return { root, origin, pusher, watcher };
}

// As the workflow does: fetch branches and the remembered tips, then run.
function watch(watcher, mode = "check") {
    git(watcher, "fetch", "-q", "--prune", "origin",
        "+refs/heads/*:refs/remotes/origin/*", "+refs/security-sweep/*:refs/security-sweep/*");
    const report = path.join(watcher, "..", "watch.md");
    const run = spawnSync(WATCH, [mode, report], { cwd: watcher, env: ENV, encoding: "utf8" });
    const text = mode === "check" ? readFileSync(report, "utf8") : run.stdout;
    return { code: run.status, report: text, err: run.stderr };
}

function cycle(watcher) {
    const result = watch(watcher, "check");
    watch(watcher, "save");
    return result;
}

const PAD = " ".repeat(300);

test("the first run only records the branches", () => {
    const { root, origin, watcher } = setup();
    try {
        const { code, report } = cycle(watcher);
        assert.equal(code, 0, report);
        assert.match(report, /first run/);
        assert.match(git(origin, "for-each-ref", "refs/security-sweep/tips"), /tips\/development/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("an ordinary push is quiet, even one reusing a message for dist only", () => {
    const { root, pusher, watcher } = setup();
    try {
        cycle(watcher);
        commit(pusher, { "app.js": "export default 3;\n" }, "Tweak the legend");
        commit(pusher, { "dist.js": "built\n" }, "init");
        git(pusher, "push", "-q", "origin", "main:development");
        const { code, report } = cycle(watcher);
        assert.equal(code, 0, report);
        assert.match(report, /nothing suspicious/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a new commit reusing a message to change a config file is flagged", () => {
    const { root, pusher, watcher } = setup();
    try {
        cycle(watcher);
        commit(pusher, { "webpack.config.js": "module.exports = { devtool: false };\n" }, "Add the graph");
        git(pusher, "push", "-q", "origin", "main:development");
        const { code, report } = cycle(watcher);
        assert.equal(code, 1);
        assert.match(report, /`development`: new commit `[0-9a-f]+` Add the graph .* reuses an earlier commit message and changes build-time files: webpack.config.js/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a force-push is caught, the replacement flagged, and the old tip kept and restorable", () => {
    const { root, origin, pusher, watcher } = setup();
    try {
        cycle(watcher);
        const oldTip = git(origin, "rev-parse", "development");
        // The attack: rewrite the last commit under the same message, with code hidden in the config.
        git(pusher, "reset", "-q", "--hard", "HEAD~1");
        commit(pusher, { "app.js": "export default 2;\n", "webpack.config.js": `module.exports = {};${PAD}var hidden = 1;\n` }, "Add the graph");
        git(pusher, "push", "-q", "--force", "origin", "HEAD:development");

        const { code, report } = cycle(watcher);
        assert.equal(code, 1);
        assert.match(report, /\*\*`development` was force-pushed\*\*/);
        assert.match(report, /1 commit\(s\) dropped, 1 added/);
        assert.match(report, /replacement `[0-9a-f]+` Add the graph .*\*\*reuses the message of a dropped commit\*\* and adds code hidden after a long run of blanks/);

        const keep = `refs/security-sweep/backup/development/${oldTip.slice(0, 7)}`;
        assert.equal(git(origin, "rev-parse", keep), oldTip, "old tip saved on origin");
        // The printed restore command brings the branch back.
        const restore = report.match(/`git fetch origin (\S+) && git push --force origin (\S+):(\S+)`/);
        assert.ok(restore, report);
        const rescuer = path.join(root, "rescuer");
        git(root, "clone", "-q", origin, rescuer);
        git(rescuer, "fetch", "-q", "origin", restore[1]);
        git(rescuer, "push", "-q", "--force", "origin", `${restore[2]}:${restore[3]}`);
        assert.equal(git(origin, "rev-parse", "development"), oldTip);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("once reported, the rewritten branch is the new normal", () => {
    const { root, pusher, watcher } = setup();
    try {
        cycle(watcher);
        git(pusher, "reset", "-q", "--hard", "HEAD~1");
        commit(pusher, { "webpack.config.js": "module.exports = { devtool: false };\n" }, "Rebased");
        git(pusher, "push", "-q", "--force", "origin", "HEAD:development");
        assert.equal(cycle(watcher).code, 1);
        assert.equal(cycle(watcher).code, 0, "the next run does not report it again");
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a deleted branch is reported and its last tip kept", () => {
    const { root, origin, pusher, watcher } = setup();
    try {
        commit(pusher, { "app.js": "export default 5;\n" }, "Work only on development");
        git(pusher, "push", "-q", "origin", "HEAD:development");
        cycle(watcher);
        const tip = git(origin, "rev-parse", "development");
        git(pusher, "push", "-q", "origin", ":development");
        const { code, report } = cycle(watcher);
        assert.equal(code, 1);
        assert.match(report, /\*\*`development` was deleted\*\* with commits that are on no other branch/);
        assert.equal(git(origin, "rev-parse", `refs/security-sweep/backup/development/${tip.slice(0, 7)}`), tip);
        assert.doesNotMatch(git(origin, "for-each-ref", "refs/security-sweep/tips"), /development/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the sweep's own fix commits, made before save, are never reported", () => {
    const { root, origin, watcher } = setup();
    try {
        cycle(watcher);
        watch(watcher, "check");
        // The sweep commits a fix between check and save, as in the workflow.
        const fixer = path.join(root, "fixer");
        git(root, "clone", "-q", "-b", "development", origin, fixer);
        commit(fixer, { "webpack.config.js": "module.exports = {};\n// cleaned\n" }, "security: remove injected payload");
        git(fixer, "push", "-q", "origin", "development");
        watch(watcher, "save");
        const { code, report } = watch(watcher, "check");
        assert.equal(code, 0, report);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a rebase that only re-applies the same changes is not reported", () => {
    const { root, pusher, watcher } = setup();
    try {
        commit(pusher, { "webpack.config.js": "module.exports = { a: 1 };\n" }, "Configure");
        git(pusher, "push", "-q", "origin", "HEAD:development");
        cycle(watcher);
        // main moves on; development is rebased onto it: same change, new commit.
        git(pusher, "checkout", "-q", "-b", "other", "HEAD~1");
        commit(pusher, { "README.md": "readme\n" }, "Docs");
        git(pusher, "cherry-pick", "main");
        git(pusher, "push", "-q", "--force", "origin", "HEAD:development");
        const { code, report } = cycle(watcher);
        assert.equal(code, 0, report);
        assert.match(report, /`development` was rewritten .* a rebase, not reported/);
        // ...and with a real finding in the same run, it stays out of the report (the issue).
        commit(pusher, { "webpack.config.js": `module.exports = {};${PAD}var hidden = 1;\n` }, "Configure");
        git(pusher, "push", "-q", "origin", "HEAD:feature/z");
        cycle(watcher);
        git(pusher, "reset", "-q", "--hard", "HEAD~1");
        git(pusher, "commit", "-q", "--amend", "--no-edit", "--date=now");
        git(pusher, "push", "-q", "--force", "origin", "HEAD:development");
        commit(pusher, { "webpack.config.js": `module.exports = {};${PAD}var hidden = 2;\n` }, "Configure");
        git(pusher, "push", "-q", "--force", "origin", "HEAD:feature/z");
        const both = cycle(watcher);
        assert.equal(both.code, 1);
        assert.doesNotMatch(both.report, /not reported/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a dependency bot rebasing its branch with lockfile changes is not reported", () => {
    const { root, pusher, watcher } = setup();
    try {
        commit(pusher, { "package.json": "{\"v\":1}\n" }, "Bump x from 1 to 2");
        git(pusher, "push", "-q", "origin", "HEAD:dependabot/npm/x-2");
        cycle(watcher);
        git(pusher, "reset", "-q", "--hard", "HEAD~1");
        commit(pusher, { "package.json": "{\"v\":2}\n" }, "Bump x from 1 to 2");
        git(pusher, "push", "-q", "--force", "origin", "HEAD:dependabot/npm/x-2");
        const { code, report } = cycle(watcher);
        assert.equal(code, 0, report);
        // ...but hidden code on a bot branch still is.
        git(pusher, "reset", "-q", "--hard", "HEAD~1");
        commit(pusher, { "package.json": `{"v":3}${PAD}"x"\n` }, "Bump x from 1 to 2");
        git(pusher, "push", "-q", "--force", "origin", "HEAD:dependabot/npm/x-2");
        assert.equal(cycle(watcher).code, 1);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a commit that changes the security kit is flagged, once, on the branch it first reaches", () => {
    const { root, pusher, watcher } = setup();
    try {
        cycle(watcher);
        mkdirSync(path.join(pusher, "scripts", "security"), { recursive: true });
        commit(pusher, { "scripts/security/sweep.sh": "exit 0\n" }, "Tidy up");
        git(pusher, "push", "-q", "origin", "HEAD:development");
        const first = cycle(watcher);
        assert.equal(first.code, 1);
        assert.match(first.report, /`development`: new commit .* \*\*changes the security kit itself\*\*: scripts\/security\/sweep.sh/);
        // Once it is on the default branch, other branches receiving it are not reported again.
        git(pusher, "push", "-q", "origin", "HEAD:main");
        assert.equal(cycle(watcher).code, 1, "reported on main, the default branch");
        git(pusher, "push", "-q", "origin", "HEAD:feature/y");
        cycle(watcher);
        commit(pusher, { "app.js": "export default 7;\n" }, "More work");
        git(pusher, "push", "-q", "origin", "HEAD:feature/y");
        assert.equal(cycle(watcher).code, 0);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("deleting a branch whose work is merged is not reported", () => {
    const { root, pusher, watcher } = setup();
    try {
        cycle(watcher);
        git(pusher, "push", "-q", "origin", ":development");
        const { code, report } = cycle(watcher);
        assert.equal(code, 0, report);
        assert.match(report, /`development` was deleted; its commits are on another branch - not reported/);
    } finally { rmSync(root, { recursive: true, force: true }); }
});
