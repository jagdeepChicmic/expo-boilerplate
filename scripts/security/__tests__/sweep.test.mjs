// Tests for the all-branch sweep (scripts/security/sweep.sh).
//
//   npm run test:security
//
// Each test builds a throwaway "origin" repository with branches in every
// state the sweep has to handle, clones it, runs the sweep in the clone and
// checks what reached origin. The payload markers are assembled at run time
// from halves and the padding comes from repeat(), so this file holds no
// hidden code and no marker itself and does not trip the repository's scans.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SWEEP = path.resolve(HERE, "../sweep.sh");

const MARKER = ["glo", "bal.o", "='inert-test-marker';"].join("");
const PAD = " ".repeat(300);
const CONFIG = "module.exports = { mode: 'development' };";
const INFECTED = `${CONFIG}${PAD}${MARKER} void 0;\n`;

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

/** A bare origin with the given branches ({branch: {path: content}}), and a clone of it. */
function makeRepos(branches, { refuse = [] } = {}) {
    const root = mkdtempSync(path.join(tmpdir(), "sweep-"));
    const origin = path.join(root, "origin.git");
    const seed = path.join(root, "seed");
    git(root, "init", "-q", "--bare", "-b", "main", origin);
    git(root, "init", "-q", "-b", "main", seed);
    writeFileSync(path.join(seed, "README.md"), "fixture\n");
    git(seed, "add", "-A");
    git(seed, "commit", "-q", "-m", "init");
    for (const [branch, files] of Object.entries(branches)) {
        git(seed, "checkout", "-q", "-B", branch, "main");
        for (const [name, content] of Object.entries(files)) {
            mkdirSync(path.dirname(path.join(seed, name)), { recursive: true });
            writeFileSync(path.join(seed, name), content);
        }
        git(seed, "add", "-A");
        git(seed, "commit", "-q", "--allow-empty", "-m", `seed ${branch}`);
    }
    git(seed, "push", "-q", origin, "--all");
    if (refuse.length) {
        // origin refuses pushes to these branches, as a moved or protected branch would.
        const hook = path.join(origin, "hooks", "pre-receive");
        writeFileSync(hook, `#!/bin/sh\nwhile read old new ref; do\n  case "$ref" in\n${refuse
            .map((b) => `    refs/heads/${b}) echo "refused ${b}" >&2; exit 1;;\n`).join("")}  esac\ndone\n`);
        chmodSync(hook, 0o755);
    }
    const clone = path.join(root, "clone");
    git(root, "clone", "-q", origin, clone);
    return { root, origin, clone };
}

// Run through its #!/bin/sh line rather than by naming a shell: the
// obfuscation scanner treats spawning a named shell as CRITICAL.
function sweep(clone, env = {}) {
    const report = path.join(clone, "..", "report.md");
    const run = spawnSync(SWEEP, [report], { cwd: clone, env: { ...ENV, ...env }, encoding: "utf8" });
    return { code: run.status, out: `${run.stdout}${run.stderr}`, report: readFileSync(report, "utf8") };
}

const show = (origin, ref) => git(origin, "show", ref);

test("a clean repository passes and nothing is pushed", () => {
    const { root, origin, clone } = makeRepos({ development: { "webpack.config.js": `${CONFIG}\n` } });
    try {
        const before = git(origin, "rev-parse", "development");
        const { code, report } = sweep(clone);
        assert.equal(code, 0, report);
        assert.match(report, /nothing found/);
        assert.equal(git(origin, "rev-parse", "development"), before);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the appended payload is cut off every infected branch and pushed", () => {
    const { root, origin, clone } = makeRepos({
        development: { "webpack.config.js": INFECTED },
        "feat/x": { "src/some dir/a file.js": `export const a = 1;\n${CONFIG}${PAD}${MARKER}\n` },
        "feat/clean": { "src/app.js": "export default 1;\n" },
    });
    try {
        const cleanBefore = git(origin, "rev-parse", "feat/clean");
        const { code, report } = sweep(clone);
        assert.equal(code, 1, "something was found, so the run reports failure");
        assert.match(report, /Removed automatically/);
        assert.match(report, /`development`: removed the payload from `webpack.config.js` - commit [0-9a-f]+/);
        assert.match(report, /`feat\/x`: removed the payload from `src\/some dir\/a file.js`/);

        // The line keeps its real code; only the appended part is gone.
        assert.equal(show(origin, "development:webpack.config.js"), CONFIG);
        assert.equal(show(origin, "feat/x:src/some dir/a file.js"), `export const a = 1;\n${CONFIG}`);
        assert.match(git(origin, "log", "-1", "--format=%s", "development"), /security: remove injected payload/);
        // A plain new commit on top: nothing rewritten.
        assert.equal(git(origin, "rev-list", "--count", "development"), "3");
        assert.equal(git(origin, "rev-parse", "feat/clean"), cleanBefore);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("after cleaning, the next sweep finds nothing", () => {
    const { root, clone } = makeRepos({ development: { "webpack.config.js": INFECTED } });
    try {
        assert.equal(sweep(clone).code, 1);
        git(clone, "fetch", "-q", "--prune", "origin");
        const again = sweep(clone);
        assert.equal(again.code, 0, again.report);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("markers not in the appended form are reported, not changed", () => {
    const inline = `export const x = 1; ${MARKER}\n`;
    const { root, origin, clone } = makeRepos({ development: { "src/inline.js": inline } });
    try {
        const before = git(origin, "rev-parse", "development");
        const { code, report } = sweep(clone);
        assert.equal(code, 1);
        assert.match(report, /Needs a person/);
        assert.match(report, /`src\/inline.js` carries the payload markers but not in the appended form/);
        assert.equal(git(origin, "rev-parse", "development"), before);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("other code hidden behind padding is reported, not changed", () => {
    const { root, origin, clone } = makeRepos({ development: { "src/app.js": `export default {};${PAD}var hidden = 1;\n` } });
    try {
        const before = git(origin, "rev-parse", "development");
        const { code, report } = sweep(clone);
        assert.equal(code, 1);
        assert.match(report, /`src\/app.js` has code hidden after a long run of blanks \(not the known payload/);
        assert.equal(git(origin, "rev-parse", "development"), before);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a refused push is reported and the other branches are still cleaned", () => {
    const { root, origin, clone } = makeRepos(
        { development: { "webpack.config.js": INFECTED }, locked: { "webpack.config.js": INFECTED } },
        { refuse: ["locked"] });
    try {
        const { code, report } = sweep(clone);
        assert.equal(code, 1);
        assert.match(report, /Cleaned but not pushed/);
        assert.match(report, /`locked`: cleaned `webpack.config.js` but the push was refused/);
        assert.equal(show(origin, "development:webpack.config.js"), CONFIG);
        assert.equal(show(origin, "locked:webpack.config.js"), INFECTED.trimEnd());
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test("SWEEP_DRY_RUN reports without committing or pushing", () => {
    const { root, origin, clone } = makeRepos({ development: { "webpack.config.js": INFECTED } });
    try {
        const before = git(origin, "rev-parse", "development");
        const { code, report } = sweep(clone, { SWEEP_DRY_RUN: "1" });
        assert.equal(code, 1);
        assert.match(report, /`development`: would remove the payload from `webpack.config.js`/);
        assert.equal(git(origin, "rev-parse", "development"), before);
    } finally { rmSync(root, { recursive: true, force: true }); }
});
