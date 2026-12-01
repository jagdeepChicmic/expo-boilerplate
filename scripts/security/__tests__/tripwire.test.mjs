// Regression tests for the two supply-chain checks.
//
//   npm run test:security
//
// Uses node's built-in test runner so it has no dependencies and runs before
// npm install if need be. Fixtures are written to a temp directory at run time,
// and the whitespace padding is generated with repeat(), so this file contains
// no hidden code itself and does not trip the repository's own scan.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../../..");
const TRIPWIRE = path.join(REPO, "scripts/security/tripwire.sh");
const SCANNER = path.join(REPO, "scripts/security/obfuscateScan.mjs");

const PADDING = " ".repeat(300);
// Shaped like the real payload - normal line, padding, then code - but inert.
const HIDDEN_LINE = `export default {};${PADDING}var hidden = 1;`;
// Shaped like packer output; assembled at run time so this file does not match itself.
const ID = ["_0", "x1a2b"].join("");
const PACKED = `var ${ID}=["a"];${`var ${ID}=1;`.repeat(50)}`;

function makeTree(files, { git = false } = {}) {
    const dir = mkdtempSync(path.join(tmpdir(), "tripwire-"));
    for (const [name, content] of Object.entries(files)) {
        const file = path.join(dir, name);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, content);
    }
    if (git) {
        spawnSync("git", ["init", "-q"], { cwd: dir });
        spawnSync("git", ["add", "-A"], { cwd: dir });
    }
    return dir;
}

// Executed directly through its #!/bin/sh line rather than by naming a shell:
// the obfuscation scanner rightly treats spawning a named shell as CRITICAL.
// An allow-list for one test: written next to nothing, passed by environment.
function allowEnv(lines) {
    if (lines === undefined) return process.env;
    const file = path.join(mkdtempSync(path.join(tmpdir(), "allow-")), "allowlist.txt");
    writeFileSync(file, `${lines.join("\n")}\n`);
    return { ...process.env, SECURITY_ALLOWLIST: file };
}

function tripwire(dir, allow) {
    const run = spawnSync(TRIPWIRE, [dir], { encoding: "utf8", env: allowEnv(allow) });
    return { code: run.status, out: `${run.stdout}${run.stderr}` };
}

function withTree(files, options, fn) {
    const dir = makeTree(files, options);
    try {
        return fn(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const PACKAGE = JSON.stringify({ name: "fixture", scripts: { prepare: "husky" } }, null, 2);

// ─── tripwire ────────────────────────────────────────────────────────────────

test("tripwire passes on this repository", () => {
    const { code, out } = tripwire(REPO);
    assert.equal(code, 0, out);
});

test("tripwire blocks code hidden behind whitespace padding", () => {
    withTree({ "package.json": PACKAGE, "src/app.js": HIDDEN_LINE }, {}, (dir) => {
        const { code, out } = tripwire(dir);
        assert.equal(code, 1);
        assert.match(out, /src\/app\.js: code hidden/);
    });
});

// Some tracked paths in this repo contain spaces; a word-splitting loop would
// either miss them or report the wrong file.
test("tripwire reports hidden code in a path containing spaces", () => {
    withTree(
        { "package.json": PACKAGE, "src/some dir/a file.js": HIDDEN_LINE },
        { git: true },
        (dir) => {
            const { code, out } = tripwire(dir);
            assert.equal(code, 1);
            assert.match(out, /src\/some dir\/a file\.js: code hidden/);
        }
    );
});

test("tripwire blocks an overlong line in a build-time file", () => {
    const packed = `export default ${JSON.stringify("x".repeat(3000))};`;
    withTree({ "package.json": PACKAGE, "vite.config.mjs": packed }, {}, (dir) => {
        const { code, out } = tripwire(dir);
        assert.equal(code, 1);
        assert.match(out, /vite\.config\.mjs: a line is \d+ characters long/);
    });
});

// Long lines are normal in application source - inline SVG paths, data URIs.
// Only build-time files are held to the length limit.
test("tripwire allows long lines in ordinary source", () => {
    const svg = `export const icon = "M${"0 0 L1 1 ".repeat(400)}";`;
    withTree({ "package.json": PACKAGE, "src/icons.js": svg }, {}, (dir) => {
        const { code, out } = tripwire(dir);
        assert.equal(code, 0, out);
    });
});

test("tripwire blocks createRequire in a config file", () => {
    const config = `import { createRequire } from "module";\nexport default {};\n`;
    withTree({ "package.json": PACKAGE, "vite.config.mjs": config }, {}, (dir) => {
        const { code, out } = tripwire(dir);
        assert.equal(code, 1);
        assert.match(out, /vite\.config\.mjs: spawns processes or evaluates code/);
    });
});

test("tripwire blocks child_process in a git hook", () => {
    const hook = `#!/bin/sh\nnode -e "require('child_process')"\n`;
    withTree({ "package.json": PACKAGE, ".husky/pre-commit": hook }, {}, (dir) => {
        const { code, out } = tripwire(dir);
        assert.equal(code, 1);
        assert.match(out, /\.husky\/pre-commit: spawns processes/);
    });
});

test("tripwire blocks an install-time lifecycle script", () => {
    const pkg = JSON.stringify({ name: "x", scripts: { postinstall: "node setup.js" } });
    withTree({ "package.json": pkg }, {}, (dir) => {
        const { code, out } = tripwire(dir);
        assert.equal(code, 1);
        assert.match(out, /"postinstall" runs on every install: node setup\.js/);
    });
});

test("tripwire blocks a prepare script that is not allowed, and says how to allow it", () => {
    const pkg = JSON.stringify({ name: "x", scripts: { prepare: "node fetch.js" } });
    withTree({ "package.json": pkg }, {}, (dir) => {
        const { code, out } = tripwire(dir);
        assert.equal(code, 1);
        assert.match(out, /package\.json: "prepare" runs on every install: node fetch\.js/);
        assert.match(out, /script package\.json prepare: node fetch\.js/);
    });
});

test("tripwire allows the hook-setup prepare scripts (husky, .githooks)", () => {
    for (const prepare of ["husky", "git config core.hooksPath .githooks || exit 0"]) {
        const pkg = JSON.stringify({ name: "x", scripts: { prepare } });
        withTree({ "package.json": pkg, "src/app.js": "export default 1;\n" }, {}, (dir) => {
            const { code, out } = tripwire(dir);
            assert.equal(code, 0, out);
        });
    }
});

test("tripwire allows an install script listed in the allow-list, and only that one", () => {
    const pkg = JSON.stringify({ name: "x", scripts: { prepare: "svelte-kit sync", postinstall: "patch-package" } });
    withTree({ "package.json": pkg }, {}, (dir) => {
        const allowBoth = ["script package.json prepare: svelte-kit sync", "script package.json postinstall: patch-package"];
        assert.equal(tripwire(dir, allowBoth).code, 0);
        const { code, out } = tripwire(dir, ["script package.json prepare: svelte-kit sync"]);
        assert.equal(code, 1);
        assert.match(out, /"postinstall" runs on every install: patch-package/);
    });
});

test("tripwire checks every package.json of a monorepo, whatever its formatting", () => {
    const oneLine = JSON.stringify({ name: "ui", scripts: { postinstall: "node x.js" } });
    withTree({ "package.json": PACKAGE, "packages/ui/package.json": oneLine }, {}, (dir) => {
        const { code, out } = tripwire(dir);
        assert.equal(code, 1);
        assert.match(out, /packages\/ui\/package\.json: "postinstall" runs on every install/);
    });
});

test("tripwire ignores a dependency that happens to be named like a hook", () => {
    const pkg = JSON.stringify({ name: "x", dependencies: { install: "^0.13.0" }, scripts: { build: "vite build" } }, null, 2);
    withTree({ "package.json": pkg }, {}, (dir) => {
        const { code, out } = tripwire(dir);
        assert.equal(code, 0, out);
    });
});

test("tripwire covers .mts configs, rc files and Storybook", () => {
    const spawn = `import { execSync } from "node:child_process";\nexport default {};\n`;
    for (const name of ["vite.config.mts", ".eslintrc.cjs", ".storybook/main.ts", "gatsby-node.js"]) {
        withTree({ "package.json": PACKAGE, [name]: spawn }, {}, (dir) => {
            const { code, out } = tripwire(dir);
            assert.equal(code, 1, name);
            assert.match(out, /spawns processes or evaluates code/);
        });
    }
});

test("tripwire allows a config listed in the allow-list", () => {
    const config = `import { execSync } from "node:child_process";\nexport default { define: { V: execSync("git rev-parse HEAD") } };\n`;
    withTree({ "package.json": PACKAGE, "vite.config.ts": config }, {}, (dir) => {
        assert.equal(tripwire(dir, ["config vite.config.ts"]).code, 0);
    });
});

test("tripwire allows single config lines, and still blocks any other flagged line", () => {
    const config = `import { execSync } from "node:child_process";\n  export default { define: { V: execSync("git rev-parse HEAD") } };\n`;
    withTree({ "package.json": PACKAGE, "vite.config.ts": config }, {}, (dir) => {
        const blocked = tripwire(dir, []);
        assert.equal(blocked.code, 1);
        assert.match(blocked.out, /line 1: import \{ execSync \} from "node:child_process";/);
        assert.match(blocked.out, /config-line vite\.config\.ts: import \{ execSync \} from "node:child_process";/);

        const line1 = 'config-line vite.config.ts: import { execSync } from "node:child_process";';
        assert.equal(tripwire(dir, [line1]).code, 0, "the only flagged line is allowed");

        writeFileSync(path.join(dir, "vite.config.ts"), `${config}const r = require("child_process");\n`);
        const again = tripwire(dir, [line1]);
        assert.equal(again.code, 1, "a newly added flagged line is blocked");
        assert.match(again.out, /line 3: const r = require\("child_process"\);/);
        assert.doesNotMatch(again.out, /line 1:/);
    });
});

test("the allow-list cannot allow hidden code", () => {
    withTree({ "package.json": PACKAGE, "vite.config.ts": HIDDEN_LINE }, {}, (dir) => {
        const { code } = tripwire(dir, ["config vite.config.ts", "skip vite.config.ts"]);
        assert.equal(code, 1);
    });
});

// ─── obfuscation scanner ─────────────────────────────────────────────────────

// The scanner reads files as text and never imports them, so it is safe to run
// against a hostile fixture.
function scan(dir, allow) {
    const run = spawnSync(process.execPath, [SCANNER], { cwd: dir, encoding: "utf8", env: allowEnv(allow) });
    return { code: run.status, out: `${run.stdout}${run.stderr}` };
}

test("scanner flags whitespace-hidden code as CRITICAL and fails", () => {
    withTree({ "package.json": PACKAGE, "vite.config.mjs": HIDDEN_LINE }, {}, (dir) => {
        const { code, out } = scan(dir);
        assert.equal(code, 1);
        assert.match(out, /\[CRITICAL\] hidden-source/);
    });
});

test("scanner skips build output of the common frameworks", () => {
    const packed = PACKED;
    const tree = { "package.json": PACKAGE, "src/app.ts": "export default 1;\n" };
    for (const d of ["dist", "out", ".next", ".svelte-kit", "storybook-static", ".output"]) tree[`${d}/chunk.js`] = packed;
    withTree(tree, {}, (dir) => {
        const { code, out } = scan(dir);
        assert.equal(code, 0, out);
    });
});

test("scanner skips paths listed as skip in the allow-list", () => {
    const packed = PACKED;
    withTree({ "package.json": PACKAGE, "public/vendor/lib.min.js": packed }, {}, (dir) => {
        assert.equal(scan(dir).code, 1, "flagged without the allow-list");
        const { code, out } = scan(dir, ["skip public/vendor/"]);
        assert.equal(code, 0, out);
    });
});

// Built at run time so this file does not match the patterns it tests.
const EV = ["ev", "al"].join("");

test("eval pattern: a real eval call, not puppeteer's $eval / $$eval", async () => {
    const { SIGNATURES } = await import("../signatures.mjs");
    const sig = SIGNATURES.find((s) => s.name === "direct eval call");
    const hits = (code) => [sig.re].flat().some((re) => re.test(code));
    for (const code of [`${EV}(code)`, `x = ${EV} (s)`, `window.${EV}(code)`, `globalThis.${EV}(code)`]) {
        assert.ok(hits(code), `should flag: ${code}`);
    }
    for (const code of [`page.$${EV}("#a", (e) => e.id)`, `page.$$${EV}("li", (l) => l.length)`, `retrieval(x)`, `my_${EV}(x)`]) {
        assert.ok(!hits(code), `should not flag: ${code}`);
    }
});

// Ordinary, densely written source (a browser test with many selectors and
// $eval calls): its whole-file entropy is above the per-line limit, as about
// half of real source is, and that alone must not fail it.
const DENSE = Array.from({ length: 60 }, (_, i) => {
    const id = `${"abcdefghij"[i % 10]}${"KLMNOPQRST"[(i * 3) % 10]}${i}`;
    return `const ${id} = await page.$${EV}('#panel-${i} > .row[data-k="${i * 7}"]', (e) => e.classList.contains('active') && e.scrollWidth > ${i * 13}).catch(() => false); // ${id.toUpperCase()}!`;
}).join("\n");

test("scanner passes dense ordinary code that uses puppeteer's $eval", () => {
    const counts = new Map();
    for (const c of DENSE) counts.set(c, (counts.get(c) || 0) + 1);
    let bits = 0;
    for (const n of counts.values()) bits -= (n / DENSE.length) * Math.log2(n / DENSE.length);
    assert.ok(bits > 4.8, `fixture entropy ${bits.toFixed(2)} should exceed the per-line limit`);
    withTree({ "package.json": PACKAGE, "scripts/e2e.mjs": DENSE }, {}, (dir) => {
        const { code, out } = scan(dir);
        assert.equal(code, 0, out);
    });
});

test("scanner still fails a packed long line that calls eval", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 48271) % 2147483647);
    const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    const blob = Array.from({ length: 3000 }, () => ABC[rand() % 64]).join("");
    withTree({ "package.json": PACKAGE, "src/app.js": `export default 1;\nconst p = "${blob}"; ${EV}(p);\n` }, {}, (dir) => {
        const { code, out } = scan(dir);
        assert.equal(code, 1, out);
        assert.match(out, /direct eval call/);
        assert.match(out, /High entropy/);
    });
});

test("scanner passes a clean tree", () => {
    withTree({ "package.json": PACKAGE, "src/app.js": "export default 1;\n" }, {}, (dir) => {
        const { code, out } = scan(dir);
        assert.equal(code, 0, out);
    });
});

// ─── check.sh: the hook entry point ──────────────────────────────────────────

const CHECK = path.join(REPO, "scripts/security/check.sh");
const BARE_PATH = "/usr/bin:/bin";
const nodeOnBarePath = ["/usr/bin/node", "/bin/node"].some((p) => spawnSync("test", ["-x", p]).status === 0);

test("check.sh finds node where version managers put it, and runs the scanner", () => {
    withTree({ "package.json": PACKAGE, "src/app.js": "export default 1;\n" }, {}, (dir) => {
        const env = { PATH: BARE_PATH, HOME: dir, SECURITY_NODE_DIRS: path.dirname(process.execPath) };
        const run = spawnSync(CHECK, [dir], { encoding: "utf8", env });
        assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
    });
});

test("check.sh blocks, and says why, when node cannot be found", { skip: nodeOnBarePath && "node is on the bare PATH here" }, () => {
    withTree({ "package.json": PACKAGE, "src/app.js": "export default 1;\n" }, {}, (dir) => {
        const env = { PATH: BARE_PATH, HOME: dir, SECURITY_NODE_DIRS: "" };
        const run = spawnSync(CHECK, [dir], { encoding: "utf8", env });
        assert.equal(run.status, 1);
        assert.match(run.stderr, /BLOCKED - node was not found/);
    });
});
