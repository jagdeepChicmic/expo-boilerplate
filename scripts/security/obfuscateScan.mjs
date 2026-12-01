#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    LIFECYCLE_HOOKS,
    LIFECYCLE_SIGNATURES,
    SEVERITY,
    SEVERITY_WEIGHT,
    SIGNATURES,
    THRESHOLDS,
    WAIVER_PRAGMA
} from "./signatures.mjs";

const ROOT_DIR = path.resolve(process.cwd());
const JSON_OUTPUT = process.argv.includes("--json");
const QUIET = process.argv.includes("--quiet");

// ─── CONFIG ───────────────────────────────────────────────────────────────

// Dependencies, build output and tool caches of the common React/TS stacks
// (Vite, Next, CRA, Remix, Astro, Nuxt, SvelteKit, Storybook, Expo, ...).
// Not source: generated or installed, and full of minified code.
const IGNORE_DIRS = new Set([
    "node_modules",
    ".git",
    "dist",
    "build",
    "out",
    "coverage",
    ".next",
    ".nuxt",
    ".output",
    ".svelte-kit",
    ".astro",
    ".vercel",
    ".netlify",
    ".turbo",
    ".vite",
    ".cache",
    ".parcel-cache",
    ".docusaurus",
    ".expo",
    ".yarn",
    ".pnpm-store",
    "storybook-static",
    ".claude"
]);
const VALID_EXTENSIONS = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts"]);

// "skip <path>" lines of allowlist.txt NEXT TO THIS SCRIPT (on GitHub: the
// default branch's copy, so a pull request cannot add its own): vendored,
// minified files the project ships on purpose. The tripwire still reads them.
const SKIP = await (async () => {
    const file = process.env.SECURITY_ALLOWLIST
        || path.join(path.dirname(fileURLToPath(import.meta.url)), "allowlist.txt");
    try {
        return (await fs.readFile(file, "utf8"))
            .split(/\r?\n/)
            .map((l) => /^skip\s+(.+?)\s*$/.exec(l)?.[1])
            .filter(Boolean)
            .map((p) => p.replace(/^\.\//, ""));
    } catch {
        return [];
    }
})();
const skipped = (rel) => SKIP.some((p) => (p.endsWith("/") ? rel.startsWith(p) : rel === p));
const MANIFEST_NAME = "package.json";
const CONCURRENCY = 32;


// ─── HEURISTIC HELPERS ──────────────────────────────────────────────────────

function finding(severity, category, message) {
    return { severity, category, weight: SEVERITY_WEIGHT[severity], message };
}

function shannonEntropy(str) {
    const freq = new Map();
    for (const ch of str) freq.set(ch, (freq.get(ch) ?? 0) + 1);
    const len = str.length;
    let entropy = 0;
    for (const count of freq.values()) {
        const p = count / len;
        entropy -= p * Math.log2(p);
    }
    return entropy;
}

function checkSignatures(code) {
    const findings = [];
    for (const sig of SIGNATURES) {
        if (sig.patterns.some((pattern) => pattern.test(code))) {
            findings.push(finding(sig.severity, sig.category, sig.name));
        }
    }
    return findings;
}

function checkEscapeSequences(code, len) {
    const findings = [];
    const hexEscapes = (code.match(/\\x[0-9a-fA-F]{2}/g) || []).length;
    if (hexEscapes / len > THRESHOLDS.hexEscapeRatio) {
        findings.push(
            finding(
                SEVERITY.HIGH,
                "obfuscation",
                `High hex escape density (${hexEscapes} occurrences, ratio ${(hexEscapes / len).toFixed(4)})`
            )
        );
    }
    const unicodeEscapes = (code.match(/\\u[0-9a-fA-F]{4}/g) || []).length;
    if (unicodeEscapes / len > THRESHOLDS.unicodeEscapeRatio) {
        findings.push(
            finding(
                SEVERITY.HIGH,
                "obfuscation",
                `High unicode escape density (${unicodeEscapes} occurrences)`
            )
        );
    }
    return findings;
}

function checkStringLiterals(code) {
    const findings = [];
    const base64Matches = code.match(/["'`][A-Za-z0-9+/]{40,}={0,2}["'`]/g) || [];
    if (base64Matches.length > 0) {
        findings.push(
            finding(
                SEVERITY.MEDIUM,
                "encoded-payload",
                `${base64Matches.length} base64-like string literal(s) detected`
            )
        );
    }
    if (/var\s+_0x[0-9a-f]{1,10}\s*=\s*\[/.test(code)) {
        findings.push(
            finding(
                SEVERITY.HIGH,
                "packer",
                "Array-based string obfuscation (_0x... variable) detected"
            )
        );
    }
    return findings;
}

function checkIdentifiers(code) {
    const findings = [];
    const identifiers = code.match(/\b[a-zA-Z_$][a-zA-Z0-9_$]*\b/g) || [];
    let suspiciousCount = 0;
    let longCount = 0;
    const suspiciousExamples = new Set();

    for (const id of identifiers) {
        if (/^_\$_[a-f0-9]+$/i.test(id) || /^_0x[0-9a-f]+$/i.test(id)) {
            suspiciousCount += 1;
            if (suspiciousExamples.size < 3) suspiciousExamples.add(id);
        }
        if (id.length > THRESHOLDS.avgIdentifierLength) longCount += 1;
    }

    if (suspiciousCount > THRESHOLDS.minSuspiciousIds) {
        findings.push(
            finding(
                SEVERITY.HIGH,
                "packer",
                `${suspiciousCount} mangled identifier(s) (e.g. ${[...suspiciousExamples].join(", ")})`
            )
        );
    }
    if (longCount > THRESHOLDS.minLongIds) {
        findings.push(
            finding(SEVERITY.MEDIUM, "obfuscation", `${longCount} unusually long identifier(s)`)
        );
    }
    return findings;
}

function checkLinesAndEntropy(code) {
    const findings = [];
    const lines = code.split("\n");
    const longLines = lines.filter(
        (line) => line.length > THRESHOLDS.maxLineLength && !/\bd=["'][Mm]/.test(line)
    );
    if (longLines.length > 0) {
        findings.push(
            finding(
                SEVERITY.MEDIUM,
                "obfuscation",
                `${longLines.length} very long line(s) (>${THRESHOLDS.maxLineLength} chars)`
            )
        );
    }

    // A packed line, judged on its own; and the whole file, which catches
    // payloads spread thin across many short lines, against a higher limit
    // (ordinary source mixes many characters too).
    const samples = lines.length === 1
        ? [[code, THRESHOLDS.entropyThreshold]]
        : [
            ...longLines.map((line) => [line, THRESHOLDS.entropyThreshold]),
            [code, THRESHOLDS.fileEntropyThreshold]
        ];
    let worst = null;
    for (const [sample, limit] of samples) {
        if (sample.length < 80) continue;
        const entropy = shannonEntropy(sample);
        if (entropy > limit && (!worst || entropy - limit > worst.over)) {
            worst = { entropy, over: entropy - limit };
        }
    }
    if (worst) {
        findings.push(
            finding(
                SEVERITY.MEDIUM,
                "obfuscation",
                `High entropy (${worst.entropy.toFixed(2)} bits) - possible packed payload`
            )
        );
    }
    return findings;
}

function checkTernaryDensity(code) {
    let ternaryCount = 0;
    let pendingQuestions = 0;
    for (const ch of code) {
        if (ch === "?") {
            pendingQuestions += 1;
        } else if (ch === ":" && pendingQuestions > 0) {
            ternaryCount += 1;
            pendingQuestions -= 1;
        }
    }
    if (ternaryCount > THRESHOLDS.maxTernaryCount) {
        return [
            finding(
                SEVERITY.MEDIUM,
                "obfuscation",
                `Excessive ternary expressions (${ternaryCount}) - possible control-flow obfuscation`
            )
        ];
    }
    return [];
}

// ─── DETECTORS ──────────────────────────────────────────────────────────────

function detectInCode(code) {
    if (code.length === 0) return [];
    return [
        ...checkSignatures(code),
        ...checkEscapeSequences(code, code.length),
        ...checkStringLiterals(code),
        ...checkIdentifiers(code),
        ...checkLinesAndEntropy(code),
        ...checkTernaryDensity(code)
    ];
}

function detectInManifest(raw) {
    let manifest;
    try {
        manifest = JSON.parse(raw);
    } catch {
        return [];
    }

    const scripts = manifest.scripts;
    if (!scripts || typeof scripts !== "object") return [];

    const findings = [];
    for (const hook of LIFECYCLE_HOOKS) {
        const command = scripts[hook];
        if (typeof command !== "string") continue;

        for (const sig of LIFECYCLE_SIGNATURES) {
            if (sig.re.test(command)) {
                findings.push(
                    finding(sig.severity, "lifecycle-hook", `${sig.name} — "${hook}": ${command}`)
                );
            }
        }
    }
    return findings;
}

// ─── WAIVERS ────────────────────────────────────────────────────────────────

function applyWaiver(content, findings) {
    const match = WAIVER_PRAGMA.exec(content);
    if (!match) return { findings, waived: 0 };

    const reason = match[1].trim();
    if (!reason) return { findings, waived: 0 };

    // CRITICAL findings are never waivable.
    const kept = findings.filter((f) => f.severity === SEVERITY.CRITICAL);
    return { findings: kept, waived: findings.length - kept.length, reason };
}

// ─── FILE WALKER ────────────────────────────────────────────────────────────

async function* walk(dir) {
    let entries;
    try {
        entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
        return;
    }
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        const rel = path.relative(ROOT_DIR, fullPath).split(path.sep).join("/");
        if (skipped(entry.isDirectory() ? `${rel}/` : rel)) continue;
        if (entry.isDirectory()) {
            if (IGNORE_DIRS.has(entry.name)) continue;
            yield* walk(fullPath);
            continue;
        }
        if (entry.name === MANIFEST_NAME || VALID_EXTENSIONS.has(path.extname(entry.name))) {
            yield fullPath;
        }
    }
}

async function scanFile(filePath) {
    try {
        const content = await fs.readFile(filePath, "utf8");
        const isManifest = path.basename(filePath) === MANIFEST_NAME;
        const raw = isManifest ? detectInManifest(content) : detectInCode(content);
        const { findings, waived, reason } = applyWaiver(content, raw);
        const score = findings.reduce((sum, f) => sum + f.weight, 0);
        return { filePath, findings, score, waived, waiverReason: reason };
    } catch (err) {
        return { filePath, findings: [], score: 0, error: err.message };
    }
}

async function runPool(paths, limit, worker) {
    const results = [];
    let cursor = 0;
    async function next() {
        while (cursor < paths.length) {
            const index = cursor++;
            results[index] = await worker(paths[index]);
        }
    }
    await Promise.all(Array.from({ length: Math.min(limit, paths.length) }, next));
    return results;
}

// ─── REPORTER ───────────────────────────────────────────────────────────────

const SEVERITY_ORDER = [SEVERITY.CRITICAL, SEVERITY.HIGH, SEVERITY.MEDIUM];
const SEVERITY_LABEL = {
    [SEVERITY.CRITICAL]: "CRITICAL",
    [SEVERITY.HIGH]: "HIGH",
    [SEVERITY.MEDIUM]: "MEDIUM"
};

function reportHuman(suspicious, errors) {
    for (const result of suspicious) {
        console.log(`\n⚠️  ${result.filePath}  (score ${result.score})`);
        const ordered = [...result.findings].sort(
            (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
        );
        for (const f of ordered) {
            console.log(`   • [${SEVERITY_LABEL[f.severity]}] ${f.category}: ${f.message}`);
        }
    }
    for (const e of errors) {
        console.error("\n📂 Error reading file:", e.filePath, "-", e.error);
    }
}

// ─── ENTRY POINT ────────────────────────────────────────────────────────────

const files = [];
for await (const file of walk(ROOT_DIR)) files.push(file);

if (!QUIET && !JSON_OUTPUT) {
    console.log(`🔍 Scanning ${files.length} file(s) for obfuscated or malicious code...\n`);
}

const results = await runPool(files, CONCURRENCY, scanFile);
const suspicious = results.filter((r) => r.score >= THRESHOLDS.failScore);
const errors = results.filter((r) => r.error);
const criticalCount = suspicious.filter((r) =>
    r.findings.some((f) => f.severity === SEVERITY.CRITICAL)
).length;

if (JSON_OUTPUT) {
    console.log(
        JSON.stringify({ scanned: files.length, criticalCount, suspicious, errors }, null, 2)
    );
} else {
    reportHuman(suspicious, errors);
}

if (suspicious.length > 0) {
    if (!JSON_OUTPUT) {
        console.error(
            `\n❌ Scan failed: ${suspicious.length} suspicious file(s), ${criticalCount} with CRITICAL findings.`
        );
    }
    process.exitCode = 1;
} else if (!QUIET && !JSON_OUTPUT) {
    console.log("\n✅ Scan complete. No obfuscated or malicious patterns found.");
}

