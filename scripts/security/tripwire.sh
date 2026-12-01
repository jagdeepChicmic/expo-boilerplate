#!/bin/sh
# Pre-execution tripwire.
#
#   sh scripts/security/tripwire.sh [repo-dir]
#
# Why this exists alongside obfuscateScan.mjs: the scanner is JavaScript that
# lives in the repository it guards, and attackers have appended their payload
# to the scanner itself, so running the scanner ran the payload. This script
# is plain POSIX shell over grep, awk and perl - it never executes node or any
# code from the tree it inspects - so it can run first, on untrusted code, and
# stop everything before anything in that tree gets a chance to run.
#
# It blocks:
#   1. code hidden after 150+ spaces or tabs, in any JS/TS/Vue/Svelte/HTML file or build file
#   2. lines over 1000 characters in build-time files (packed payloads)
#   3. process spawning or dynamic code in config files and git hooks
#   4. package.json scripts that run on install (preinstall, install,
#      postinstall, prepare, ...), in every package.json of the repository
#
# 3 and 4 have legitimate uses (a config reading `git rev-parse`, a "prepare"
# that runs a code generator). Those are allowed one by one in allowlist.txt
# NEXT TO THIS SCRIPT - on GitHub that is the default branch's copy, so a pull
# request cannot allow itself. 1 and 2 cannot be allowed.

set -eu

for tool in grep awk perl sed sort; do
    command -v "$tool" >/dev/null 2>&1 || { echo "Tripwire: '$tool' not found - cannot check, refusing to pass." >&2; exit 2; }
done

HERE=$(cd "$(dirname "$0")" && pwd)
ALLOW="${SECURITY_ALLOWLIST:-$HERE/allowlist.txt}"
[ -f "$ALLOW" ] || ALLOW=/dev/null

ROOT="${1:-.}"
cd "$ROOT"

FAILED=0
fail() { printf '  [BLOCK] %s\n' "$1"; FAILED=1; }
allowed() { grep -qxF -- "$1" "$ALLOW" 2>/dev/null; }

# Tracked files, so node_modules, build output and local junk are never read.
list_files() {
    if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
        git ls-files
    else
        find . -type f -not -path '*/node_modules/*' -not -path './.git/*' | sed 's|^\./||'
    fi
}

# Prints the listed paths that exist (a file listed but deleted is skipped).
existing() {
    while IFS= read -r f; do
        [ -n "$f" ] && [ -f "$f" ] && printf '%s\n' "$f"
    done
}

ALL_FILES=$(list_files)

# Source files that end up running somewhere - in the browser or in node.
SOURCE_FILES=$(printf '%s\n' "$ALL_FILES" | grep -E '\.(js|jsx|mjs|cjs|ts|tsx|mts|cts|vue|svelte|astro|html)$' || true)

# Config files of the build tools: they run on every dev server start, build,
# test or lint - vite, next, webpack, rollup, babel, postcss, tailwind, eslint,
# prettier, jest, vitest, storybook, gatsby, remix, astro, nuxt, svelte, ...
CONFIG_RE='(^|/)[^/]*\.config\.(js|mjs|cjs|ts|mts|cts)$|(^|/)\.[^/]*rc\.(js|mjs|cjs|ts|mts|cts)$|(^|/)(gatsby-(config|node|browser|ssr)|config-overrides|\.pnpmfile)\.(js|mjs|cjs|ts)$|(^|/)\.storybook/[^/]*\.(js|mjs|cjs|ts|mts|cts)$'
# Everything that runs on a developer's machine or a CI runner during install,
# dev, build or commit.
BUILD_RE="$CONFIG_RE"'|^scripts/|^\.husky/|^\.githooks/|^\.github/workflows/|^\.github/actions/|(^|/)package\.json$|(^|/)\.npmrc$|(^|/)\.yarnrc(\.yml)?$|(^|/)bunfig\.toml$'

BUILD_FILES=$(printf '%s\n' "$ALL_FILES" | grep -E "$BUILD_RE" || true)
CONFIG_FILES=$(printf '%s\n' "$ALL_FILES" | grep -E "$CONFIG_RE"'|^\.husky/|^\.githooks/' || true)
PACKAGE_FILES=$(printf '%s\n' "$ALL_FILES" | grep -E '(^|/)package\.json$' || true)

# 1. Code hidden behind whitespace padding: a normal-looking line, hundreds of
#    spaces, then the payload - off-screen in editors and in diff views.
#    150 blanks between two pieces of code on one line (or a line indented by
#    200+) has no innocent reason to exist. Keep in line with sweep.sh, lib.sh
#    and signatures.mjs.
while IFS= read -r f; do
    if grep -qE '[^[:blank:]][[:blank:]]{150,}[^[:blank:]]|^[[:blank:]]{200,}[^[:blank:]]' "$f" 2>/dev/null; then
        fail "$f: code hidden after a long run of spaces or tabs"
    fi
done <<EOF
$(printf '%s\n' "$SOURCE_FILES" "$BUILD_FILES" | sort -u | existing)
EOF

# 2. Overlong lines in build-time files. Legitimate lines there are a few
#    hundred characters at most; a packed payload is thousands.
while IFS= read -r f; do
    [ -n "$f" ] || continue
    longest=$(awk '{ if (length($0) > m) m = length($0) } END { print m + 0 }' "$f")
    if [ "$longest" -gt 1000 ]; then
        fail "$f: a line is $longest characters long (limit 1000 for build-time files)"
    fi
done <<EOF
$(printf '%s\n' "$BUILD_FILES" | existing)
EOF

# 3. Process spawning or dynamic code in config files and git hooks. A payload
#    needs these to reach require from ESM, start its download and run its
#    decoded stages.
#
#    Allowed for a whole file ("config <path>") or one line at a time
#    ("config-line <path>: <line>", the line without its leading and trailing
#    blanks), so a new suspicious line in an allowed file is still blocked.
#    Run by a person in a terminal, it shows each such line and asks whether to
#    allow it; in CI, in tests and without a terminal it never asks, it blocks.
DYNAMIC_RE='createRequire|child_process|(^|[^[:alnum:]_$.])Function\(|(^|[^[:alnum:]_$.])eval\(|require\(.?(https?|net|dgram)'
ALLOW_FILE="${SECURITY_ALLOWLIST:-$HERE/allowlist.txt}"

can_ask() {
    [ -z "${CI:-}" ] && [ -z "${SECURITY_NO_PROMPT:-}" ] \
        && { [ -t 1 ] || [ -t 2 ]; } \
        && { : </dev/tty; } 2>/dev/null
}

# Shows one line and asks; returns 0 when the person allows it.
ask_allow() {
    printf '\n  %s line %s starts processes or evaluates code:\n\n      %s\n\n' \
        "$1" "$2" "$(printf '%s' "$3" | cat -v)" >/dev/tty
    printf '  Is this your own, reviewed code? Allow this exact line? [y/N] ' >/dev/tty
    answer=""
    read -r answer </dev/tty || answer=""
    case "$answer" in y|Y|yes|Yes|YES) return 0 ;; *) return 1 ;; esac
}

while IFS= read -r f; do
    [ -n "$f" ] || continue
    allowed "config $f" && continue
    hits=$(grep -nE "$DYNAMIC_RE" "$f" 2>/dev/null) || continue
    lines=""
    entries=""
    while IFS= read -r hit; do
        [ -n "$hit" ] || continue
        n=${hit%%:*}
        line=$(printf '%s' "${hit#*:}" | tr -d '\r' | sed 's/^[[:blank:]]*//; s/[[:blank:]]*$//')
        entry="config-line $f: $line"
        allowed "$entry" && continue
        if can_ask && ask_allow "$f" "$n" "$line"; then
            printf '%s\n' "$entry" >>"$ALLOW_FILE"
            ALLOW="$ALLOW_FILE"
            printf '  Allowed: added to %s (commit it, in a pull request of its own).\n' "$ALLOW_FILE" >/dev/tty
            continue
        fi
        lines="$lines
          line $n: $line"
        entries="$entries
          $entry"
    done <<HITS
$hits
HITS
    [ -n "$lines" ] || continue
    fail "$f: spawns processes or evaluates code (createRequire / child_process / Function / eval)$lines
          if this is your own, reviewed code, allow just these lines by adding to scripts/security/allowlist.txt:$entries
          or the whole file with:
          config $f"
done <<EOF
$(printf '%s\n' "$CONFIG_FILES" | existing)
EOF

# 4. Scripts that npm, pnpm, yarn or bun run by themselves on install: they
#    run before any scanner can look. Read as JSON data by perl, so a
#    reformatted or single-line package.json cannot hide one.
while IFS= read -r f; do
    [ -n "$f" ] || continue
    hooks=$(perl -MJSON::PP -0777 -ne '
        my $p = eval { JSON::PP->new->relaxed->decode($_) };
        if (!$p) { print "\x01invalid\n"; exit 0 }
        my $s = ref $p eq "HASH" && ref $p->{scripts} eq "HASH" ? $p->{scripts} : {};
        for my $h (qw(preinstall install postinstall preprepare prepare postprepare prepublish preuninstall uninstall postuninstall dependencies)) {
            next unless exists $s->{$h};
            my $c = ref $s->{$h} ? "(not a string)" : $s->{$h};
            $c =~ s/[\r\n]+/ /g;
            print "$h\t$c\n";
        }' "$f" 2>/dev/null) || hooks=$(printf '\001invalid\n')
    while IFS= read -r line; do
        [ -n "$line" ] || continue
        if [ "$line" = "$(printf '\001invalid')" ]; then
            fail "$f: not valid JSON - cannot check its install scripts"
            continue
        fi
        hook=$(printf '%s' "$line" | cut -f1)
        cmd=$(printf '%s' "$line" | cut -f2-)
        # The git-hook setup the security kit itself installs.
        if [ "$f" = package.json ] && [ "$hook" = prepare ]; then
            case "$cmd" in husky|"husky install"|"git config core.hooksPath .githooks || exit 0") continue ;; esac
        fi
        allowed "script $f $hook: $cmd" && continue
        fail "$f: \"$hook\" runs on every install: $cmd
          if this is your own, reviewed command, allow it with this line in scripts/security/allowlist.txt:
          script $f $hook: $cmd"
    done <<HOOKS
$hooks
HOOKS
done <<EOF
$(printf '%s\n' "$PACKAGE_FILES" | existing)
EOF

if [ "$FAILED" -ne 0 ]; then
    printf '\nTripwire: blocked. Do not install, build, start or commit this tree until the files above are reviewed.\n' >&2
    exit 1
fi

printf 'Tripwire: clean.\n'
