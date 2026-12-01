// Detection data for obfuscateScan.mjs: severity model, thresholds, and every
// signature the scanner matches. Kept separate from the engine so that neither
// file needs a self-exclusion — the scanner scans this file like any other.
//
// ─── THE `·` BREAK MARKER ───────────────────────────────────────────────────
// Indicator strings below are written with a `·` (U+00B7) inserted at an
// arbitrary point and stripped by lit() at load time. Without it, a file that
// merely *lists* `webhook·.site` as something to detect matches its own
// signature, which is why this scanner used to skip itself.
//
// The marker is cosmetic: after lit(), the values are exactly the literals
// shown. Add one `·` to every new indicator you add here. Note that indicators
// spelled as regex sources (`wallet\.dat`) need no marker — the backslashes
// already stop them from matching themselves.
//
// The same applies to the human-readable `name` of a signature: it is text in
// a scanned file like any other, so a signature named after the literal it
// hunts for matches itself. Describe the pattern instead of quoting it.
//
// Grep caveat: searching this file for a plain indicator will miss it; search
// for the halves (e.g. `webhook` rather than the full host).

/** Strip the `·` break markers, yielding the real indicator literal. */
const lit = (value) => value.replaceAll("·", "");

export const SEVERITY = { CRITICAL: "critical", HIGH: "high", MEDIUM: "medium" };

// Weight by severity. A single CRITICAL always trips failScore on its own;
// HIGH needs a companion signal; MEDIUM only matters in aggregate.
export const SEVERITY_WEIGHT = {
    [SEVERITY.CRITICAL]: 10,
    [SEVERITY.HIGH]: 4,
    [SEVERITY.MEDIUM]: 1
};

export const THRESHOLDS = {
    hexEscapeRatio: 0.02,
    unicodeEscapeRatio: 0.01,
    avgIdentifierLength: 60,
    // A very long line (or a one-line file) above this is likely packed.
    entropyThreshold: 4.8,
    // A whole file: ordinary hand-written source runs 4.5-5.6 bits (half of it
    // above 4.8), so the line limit flagged every other file and let one HIGH
    // match fail on its own. Packed payloads are caught by the line limit.
    fileEntropyThreshold: 5.6,
    maxLineLength: 2000,
    maxTernaryCount: 100,
    minSuspiciousIds: 10,
    minLongIds: 10,
    minDecoderPatternMatches: 2,
    failScore: 5
};

// A file may waive MEDIUM/HIGH findings with a documented reason. CRITICAL
// findings can never be waived — otherwise the pragma becomes the exploit.
//
// Anchored to a comment marker so a bare mention in prose or data is not a
// waiver, and the token is assembled through lit() so this definition does not
// read as one. Before both fixes, this line waived the whole file it sits in.
export const WAIVER_PRAGMA = new RegExp(
    String.raw`(?:^|\s)(?:\/\/|\/\*|\*)\s*` +
        lit("obfuscation-scan-ignore·-file") +
        String.raw`:\s*(.+)`,
    "m"
);

// ─── REGEX BUILDING BLOCKS ──────────────────────────────────────────────────
// Signature bodies are kept as plain data (string lists) and composed into
// RegExp objects below. Long alternations live in arrays instead of dense
// regex literals: easier to audit, easier to extend, and each generated
// pattern stays well under the regex-complexity budget.

const BACKTICK = "`";
const Q = `["'${BACKTICK}]`; // any JS string delimiter
const WS = String.raw`\s*`;
const COMMA = String.raw`\s*,\s*`;
const IPV4 = String.raw`\d{1,3}(?:\.\d{1,3}){3}`;

function escapeLiteral(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** `(?:a|b|c)` from literal strings, regex-escaped. */
function alt(literals) {
    return `(?:${literals.map(escapeLiteral).join("|")})`;
}

/** `(?:a|b|c)` from fragments that are already valid regex source. */
function altRaw(fragments) {
    return `(?:${fragments.join("|")})`;
}

function rx(source, flags) {
    return new RegExp(source, flags);
}

// ─── SIGNATURE VOCABULARY ───────────────────────────────────────────────────

const DECODER_FNS = [
    "atob",
    "Buffer.from",
    "decodeURIComponent",
    "String.fromCharCode",
    "eval"
];
const GLOBAL_OBJECTS = ["window", "global", "globalThis", "self"];
const NETWORK_CALLS = ["fetch", "axios", "http.get", "https.get", "request"];

const CHILD_PROCESS_FNS = [
    "exec",
    "execSync",
    "spawn",
    "spawnSync",
    "execFile",
    "fork"
];
// Longest-first so `/bin/sh` wins over `sh` when both could match.
const SHELL_BINARIES = [
    "/bin/bash",
    "/bin/dash",
    "/bin/zsh",
    "/bin/sh",
    "powershell.exe",
    "powershell",
    "cmd.exe",
    "bash",
    "dash",
    "pwsh",
    "zsh",
    "cmd",
    "sh"
];
const LOLBINS = ["certutil", "bitsadmin", "mshta", "regsvr32"];
const LOLBIN_ARGS = ["http:", "https:", "-urlcache", "-decode"];

const SSH_KEY_FILES = [
    "id_·rsa",
    "id_·dsa",
    "id_·ecdsa",
    "id_·ed25519",
    "authorized_·keys"
].map(lit);
const CREDENTIAL_FILES = [
    ".aws/·credentials",
    ".np·mrc",
    ".git-·credentials",
    ".docker/·config.json",
    ".kube/·config",
    ".net·rc"
].map(lit);
const BROWSER_SECRET_STORES = [
    "Login ·Data",
    "cookies.·sqlite",
    "key4.·db",
    "logins.·json",
    "login.·keychain"
].map(lit);
const SECRET_WORDS = ["seed", "phrase", "privateKey"];
const SECRET_SCANNERS = ["truffle·hog", "git·leaks"].map(lit);

// Out-of-band collaborator infrastructure. Never legitimate in app code.
const EXFIL_HOSTS = [
    "webhook·.site",
    "oastify·.com",
    "burpcollaborator·.net",
    "interact·.sh",
    "dnslog·.cn",
    "requestcatcher·.com",
    "pipedream·.net",
    "beeceptor·.com"
].map(lit);
const PASTE_HOSTS = [
    "pastebin·.com/raw",
    "transfer·.sh",
    "0x0·.st",
    "termbin·.com",
    "file·.io"
].map(lit);
// Tunnels can be legitimate during local development, so these stay MEDIUM.
const TUNNEL_HOSTS = [
    "ngrok·.io",
    "ngrok·.app",
    "ngrok·.dev",
    "ngrok-free·.app",
    "ngrok-free·.dev",
    "trycloudflare·.com",
    "loca·.lt"
].map(lit);
const CI_ENV_VARS = ["CI", "GITHUB_ACTIONS", "JENKINS_URL"];

// Regex fragments only ever used inside another String.raw template's
// interpolation. Named here instead of written inline so no template
// literal is ever nested inside another one.
const EMPTY_ARRAY_LITERAL = String.raw`!!\[\]`;
// A call of eval, bare or as a property of window/globalThis - but not
// puppeteer's and Playwright's $eval / $$eval, DOM helpers that only share the
// name. A $eval made from eval is still caught by "eval aliased to a variable".
const EVAL_CALL = String.raw`(?<![\w$])eval\s*\(`;
const NEW_FUNCTION_CALL = String.raw`new\s+Function\s*\(`;
const CONCAT_OPERATOR = String.raw`\+`;
const TEMPLATE_INTERPOLATION = String.raw`\$\{`;

// ─── SIGNATURES ─────────────────────────────────────────────────────────────
// Grouped by what the code is *doing*, not just how it looks. Each entry is
// { re, name, severity, category }, where `re` is one RegExp or an array of
// them (any match fires the signature). Quantifiers stay bounded so hostile
// input cannot trigger catastrophic backtracking.

export const SIGNATURES = [
    // ── Packers & obfuscator toolchains ──────────────────────────────────────
    {
        category: "packer",
        severity: SEVERITY.CRITICAL,
        name: "p,a,c,k,e,d eval-packer signature",
        re: rx(
            String.raw`eval${WS}\(${WS}function${WS}\(${WS}p${COMMA}a${COMMA}c${COMMA}k${COMMA}e${COMMA}[dr]${WS}\)`
        )
    },
    {
        category: "packer",
        severity: SEVERITY.CRITICAL,
        name: "string-array rotation (obfuscator.io)",
        re: rx(
            String.raw`var\s+_0x[0-9a-f]{1,10}\s*=\s*\[[^\]]{0,4000}\][\s\S]{0,200}\.push\s*\(\s*\.shift\s*\(`
        )
    },
    {
        category: "packer",
        severity: SEVERITY.HIGH,
        name: "hex-indexed decoder call",
        re: /_0x[0-9a-f]{4,6}\s*\(\s*0x[0-9a-f]{1,8}/
    },
    {
        category: "packer",
        severity: SEVERITY.HIGH,
        name: "control-flow-flattening dispatch loop",
        re: rx(
            String.raw`while${WS}\(${WS}${altRaw(["true", EMPTY_ARRAY_LITERAL, "1"])}${WS}\)${WS}\{[\s\S]{0,120}switch${WS}\(`
        )
    },
    {
        category: "packer",
        severity: SEVERITY.MEDIUM,
        name: "hex-escape array literal",
        re: rx(
            String.raw`\[${WS}${Q}\\x[0-9a-fA-F]{2}${Q}(?:${COMMA}${Q}\\x[0-9a-fA-F]{2}${Q}){5,}`
        )
    },
    {
        category: "packer",
        severity: SEVERITY.MEDIUM,
        name: "two-argument IIFE decoder wrapper",
        re: /\(function\s*\([a-z],\s*[a-z]\)/
    },
    {
        category: "packer",
        severity: SEVERITY.MEDIUM,
        name: "split/join char shuffling",
        re: rx(String.raw`\bsplit${WS}\(${WS}${Q}[^"'${BACKTICK}]{0,3}${Q}${WS}\)${WS}\.join`)
    },
    {
        category: "packer",
        severity: SEVERITY.MEDIUM,
        name: "charCodeAt+fromCharCode combo",
        re: /\bcharCodeAt\s*\([\s\S]{0,200}\bfromCharCode\s*\(/
    },
    {
        category: "packer",
        severity: SEVERITY.MEDIUM,
        name: "global-bracket _$_ injection pattern",
        re: /global\s*\[\s*_\$_/
    },

    // ── Hidden / invisible source (Trojan Source, CVE-2021-42574) ────────────
    {
        category: "hidden-source",
        severity: SEVERITY.CRITICAL,
        name: "code hidden behind long trailing whitespace",
        // Real content, 150+ spaces/tabs, then more content on the SAME line (or a
        // line indented 200+): keep in line with tripwire.sh and sweep.sh.
        // pushes the payload off-screen in editors and diffs.
        re: /^.{0,4000}?\S[ \t]{150,}\S|^[ \t]{200,}\S/m
    },
    {
        category: "hidden-source",
        severity: SEVERITY.CRITICAL,
        name: "bidirectional control character (Trojan Source)",
        re: /[\u202A-\u202E\u2066-\u2069]/
    },
    {
        category: "hidden-source",
        severity: SEVERITY.HIGH,
        name: "zero-width character in source",
        re: /[\u200B-\u200D\u2060\uFEFF]/
    },

    // ── Dynamic code execution ───────────────────────────────────────────────
    {
        category: "dynamic-exec",
        severity: SEVERITY.CRITICAL,
        name: "require() of a decoded/computed string",
        re: rx(String.raw`\brequire${WS}\(${WS}${alt(DECODER_FNS)}${WS}\(`)
    },
    {
        category: "dynamic-exec",
        severity: SEVERITY.CRITICAL,
        name: "constructor.constructor sandbox escape",
        re: [
            /\bconstructor\s*\.\s*constructor\s*\(/,
            rx(String.raw`\[${WS}${Q}constructor${Q}${WS}\]${WS}\(`)
        ]
    },
    {
        category: "dynamic-exec",
        severity: SEVERITY.CRITICAL,
        name: "network response piped into eval/Function",
        re: rx(
            String.raw`${alt(NETWORK_CALLS)}${WS}\([\s\S]{0,300}?${altRaw([
                EVAL_CALL,
                NEW_FUNCTION_CALL
            ])}`
        )
    },
    {
        category: "dynamic-exec",
        severity: SEVERITY.HIGH,
        name: "direct eval call",
        re: new RegExp(EVAL_CALL)
    },
    {
        category: "dynamic-exec",
        severity: SEVERITY.HIGH,
        name: "eval aliased to a variable",
        re: rx(String.raw`(?:const|let|var)\s+[A-Za-z_$][\w$]{0,40}\s*=\s*eval\s*[;,)]`)
    },
    {
        category: "dynamic-exec",
        severity: SEVERITY.HIGH,
        name: "eval reached via bracket lookup",
        re: rx(String.raw`${alt(GLOBAL_OBJECTS)}${WS}\[${WS}${Q}eval${Q}${WS}\]`)
    },
    {
        category: "dynamic-exec",
        severity: SEVERITY.HIGH,
        name: "Function constructor over a return-string body",
        re: rx(String.raw`\bFunction${WS}\(${WS}${Q}return`)
    },
    {
        category: "dynamic-exec",
        severity: SEVERITY.HIGH,
        name: "setTimeout/setInterval with string body",
        re: rx(String.raw`\bset${alt(["Timeout", "Interval"])}${WS}\(${WS}${Q}`)
    },
    {
        category: "dynamic-exec",
        severity: SEVERITY.MEDIUM,
        name: "concatenated eval identifier",
        re: rx(String.raw`${Q}ev${Q}${WS}\+${WS}${Q}al${Q}`)
    },

    // ── Process / shell execution ────────────────────────────────────────────
    {
        category: "process-exec",
        severity: SEVERITY.CRITICAL,
        name: "shell download-and-execute (curl/wget piped to shell)",
        re: rx(String.raw`${alt(["curl", "wget"])}\b[^\n]{0,200}\|${WS}${alt(["bash", "sh"])}\b`)
    },
    {
        category: "process-exec",
        severity: SEVERITY.CRITICAL,
        name: "child_process spawning a shell interpreter",
        // Anchored to the call site: a bare "cmd" string elsewhere is not a hit.
        re: rx(String.raw`\b${alt(CHILD_PROCESS_FNS)}${WS}\(${WS}${Q}${alt(SHELL_BINARIES)}${Q}`)
    },
    {
        category: "process-exec",
        severity: SEVERITY.CRITICAL,
        name: "LOLBin abuse (certutil/bitsadmin/mshta)",
        re: rx(String.raw`\b${alt(LOLBINS)}\b[^\n]{0,120}${alt(LOLBIN_ARGS)}`)
    },
    {
        category: "process-exec",
        severity: SEVERITY.CRITICAL,
        name: "reverse shell via /dev/tcp",
        re: rx(`/dev/tcp/${IPV4}`)
    },
    {
        category: "process-exec",
        severity: SEVERITY.HIGH,
        name: "inline node script via the -e flag",
        re: /\bnode\s+(?:-e|--eval)\b/
    },
    {
        category: "process-exec",
        severity: SEVERITY.HIGH,
        name: "base64 decode piped to shell",
        re: rx(String.raw`base64\s+${alt(["-d", "--decode"])}\b[^\n]{0,80}\|`)
    },

    // ── Credential & secret harvesting ───────────────────────────────────────
    {
        category: "credential-theft",
        severity: SEVERITY.CRITICAL,
        name: "SSH private key file access",
        re: rx(String.raw`\.ssh/${alt(SSH_KEY_FILES)}`)
    },
    {
        category: "credential-theft",
        severity: SEVERITY.CRITICAL,
        name: "cloud/registry credential file access",
        re: rx(alt(CREDENTIAL_FILES))
    },
    {
        category: "credential-theft",
        severity: SEVERITY.CRITICAL,
        name: "bulk process.env serialization",
        re: [
            /JSON\.stringify\s*\(\s*process\.env\s*\)/,
            /btoa\s*\(\s*JSON\.stringify\s*\(\s*process\.env/
        ]
    },
    {
        category: "credential-theft",
        severity: SEVERITY.CRITICAL,
        name: "browser credential store access",
        re: rx(alt(BROWSER_SECRET_STORES))
    },
    {
        category: "credential-theft",
        severity: SEVERITY.CRITICAL,
        name: "crypto wallet artifact access",
        re: [
            /wallet\.dat/,
            /UTC--\d{4}-/,
            rx(String.raw`\bmnemonic\b[\s\S]{0,80}\b${alt(SECRET_WORDS)}\b`)
        ]
    },
    {
        category: "credential-theft",
        severity: SEVERITY.HIGH,
        name: "secret-scanner tooling invoked at runtime",
        re: rx(String.raw`\b${alt(SECRET_SCANNERS)}\b`, "i")
    },

    // ── Exfiltration endpoints ───────────────────────────────────────────────
    {
        category: "exfiltration",
        severity: SEVERITY.CRITICAL,
        name: "out-of-band exfil host",
        re: [rx(String.raw`\b${alt(EXFIL_HOSTS)}`), /\brequestbin\.\w{2,10}\b/]
    },
    {
        category: "exfiltration",
        severity: SEVERITY.CRITICAL,
        name: "chat-platform webhook exfil",
        re: [
            /discord(?:app)?\.com\/api\/webhooks/,
            /api\.telegram\.org\/bot/
        ]
    },
    {
        category: "exfiltration",
        severity: SEVERITY.HIGH,
        name: "anonymous paste/file drop host",
        re: rx(String.raw`\b${alt(PASTE_HOSTS)}`)
    },
    {
        category: "exfiltration",
        severity: SEVERITY.MEDIUM,
        name: "ad-hoc tunnel host",
        re: rx(String.raw`\b[\w-]{1,60}\.${alt(TUNNEL_HOSTS)}\b`)
    },
    {
        category: "exfiltration",
        severity: SEVERITY.HIGH,
        name: "DNS-based exfiltration",
        re: rx(
            String.raw`dns${WS}\.${WS}${alt(["resolve", "lookup"])}${WS}\([\s\S]{0,120}${altRaw([
                CONCAT_OPERATOR,
                TEMPLATE_INTERPOLATION
            ])}`
        )
    },
    {
        category: "exfiltration",
        severity: SEVERITY.HIGH,
        name: "hardcoded IP endpoint over HTTP",
        re: rx(String.raw`https?://${IPV4}(?::\d{2,5})?/`)
    },

    // ── Encoded payloads ─────────────────────────────────────────────────────
    {
        category: "encoded-payload",
        severity: SEVERITY.HIGH,
        name: "Buffer.from(base64) payload",
        re: rx(
            String.raw`Buffer\.from${WS}\(${WS}${Q}[A-Za-z0-9+/=]{40,}${Q}${COMMA}${Q}base64${Q}`
        )
    },
    {
        category: "encoded-payload",
        severity: SEVERITY.HIGH,
        name: "Buffer.from(hex) payload",
        re: rx(String.raw`Buffer\.from${WS}\(${WS}${Q}[0-9a-fA-F]{60,}${Q}${COMMA}${Q}hex${Q}`)
    },
    {
        category: "encoded-payload",
        severity: SEVERITY.HIGH,
        name: "runtime decipher of embedded blob",
        re: /crypto\s*\.\s*createDecipher(?:iv)?\s*\(/
    },
    {
        category: "encoded-payload",
        severity: SEVERITY.MEDIUM,
        name: "btoa/atob usage",
        re: /\b(?:btoa|atob)\s*\(/
    },
    {
        category: "encoded-payload",
        severity: SEVERITY.MEDIUM,
        name: "String.fromCharCode decoding",
        re: /String\.fromCharCode\s*\(/
    },

    // ── Anti-analysis ────────────────────────────────────────────────────────
    {
        category: "anti-analysis",
        severity: SEVERITY.HIGH,
        name: "CI/sandbox environment evasion",
        re: rx(String.raw`process\.env\.${alt(CI_ENV_VARS)}[\s\S]{0,60}\breturn\b`)
    },
    {
        category: "anti-analysis",
        severity: SEVERITY.MEDIUM,
        name: "anti-debug timing loop",
        re: /\bdebugger\b[\s\S]{0,80}(?:setInterval|while\s*\()/
    }
].map((signature) => ({
    ...signature,
    // Normalize to an array once, so the hot loop never branches on shape.
    patterns: Array.isArray(signature.re) ? signature.re : [signature.re]
}));

// package.json lifecycle hooks are the primary npm supply-chain vector
// (ua-parser-js, coa, rc, node-ipc all shipped their payload this way).
export const LIFECYCLE_HOOKS = [
    "preinstall",
    "install",
    "postinstall",
    "prepare",
    "prepublish",
    "prepublishOnly",
    "preuninstall",
    "postuninstall"
];

export const LIFECYCLE_SIGNATURES = [
    {
        re: /\b(?:curl|wget)\b/,
        name: "network fetch in lifecycle hook",
        severity: SEVERITY.CRITICAL
    },
    {
        re: /\bnode\s+(?:-e|--eval)\b/,
        name: "inline node eval in lifecycle hook",
        severity: SEVERITY.CRITICAL
    },
    {
        re: /\|\s*(?:ba)?sh\b/,
        name: "pipe-to-shell in lifecycle hook",
        severity: SEVERITY.CRITICAL
    },
    {
        re: /\bbase64\s+(?:-d|--decode)\b/,
        name: "base64 decode in lifecycle hook",
        severity: SEVERITY.CRITICAL
    },
    {
        re: rx(String.raw`\b${alt([...LOLBINS, "powershell"])}\b`, "i"),
        name: "LOLBin in lifecycle hook",
        severity: SEVERITY.CRITICAL
    },
    {
        re: /https?:\/\//,
        name: "remote URL in lifecycle hook",
        severity: SEVERITY.HIGH
    },
    {
        re: /\bchmod\s+\+x\b/,
        name: "chmod +x in lifecycle hook",
        severity: SEVERITY.HIGH
    },
    { re: /\beval\b/, name: "eval in lifecycle hook", severity: SEVERITY.HIGH }
];
