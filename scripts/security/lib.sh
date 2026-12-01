# Shared by branch-watch.sh and pr-watch.sh (sourced, not run).

# Build-time paths: where a payload is placed to run on every build or install.
SENSITIVE_RE='(^|/)[^/]*\.config\.(js|mjs|cjs|ts|mts|cts)$|(^|/)\.[^/]*rc\.(js|mjs|cjs|ts|mts|cts)$|(^|/)(gatsby-(config|node|browser|ssr)|config-overrides|\.pnpmfile)\.(js|mjs|cjs|ts)$|(^|/)\.storybook/|^scripts/|^\.husky/|^\.githooks/|^\.github/(workflows|actions)/|(^|/)package(-lock)?\.json$|(^|/)(pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$|(^|/)\.npmrc$|(^|/)\.yarnrc(\.yml)?$|(^|/)bunfig\.toml$'
HIDDEN_ADD_RE='^\+.*[^[:blank:]][[:blank:]]{150,}[^[:blank:]]'
# The security kit itself: changing or deleting it switches the protection off.
KIT_RE='^scripts/security/|^\.github/workflows/security-(gate|sweep)\.yml$|^\.husky/|^\.githooks/'

# Branches whose commits are written by a dependency bot: their manifest and
# lockfile changes are expected (the pull request gate still checks them).
bot_branch() { case "$1" in dependabot/*|renovate/*) return 0 ;; esac; return 1; }

short() { git rev-parse --short "$1"; }
subject() { git log -1 --format=%s "$1"; }

# Does a commit add hidden code, change the security kit, or touch build-time
# files? Prints the reason, or nothing. On a dependency bot's branch, changes
# to manifests and lockfiles alone are not a reason.
risky() { # commit [branch]
    paths=$(git diff-tree --no-commit-id --name-only -r --root "$1")
    kit=$(printf '%s\n' "$paths" | grep -E "$KIT_RE" | head -5 | tr '\n' ' ' || true)
    files=$(printf '%s\n' "$paths" | grep -E "$SENSITIVE_RE" | head -5 | tr '\n' ' ' || true)
    if git show --format= --unified=0 "$1" | grep -qE "$HIDDEN_ADD_RE"; then
        printf 'adds code hidden after a long run of blanks'
    elif [ -n "$kit" ]; then
        printf '**changes the security kit itself**: %s' "$kit"
    elif [ -n "$files" ] && ! { [ -n "${2:-}" ] && bot_branch "$2"; }; then
        printf 'changes build-time files: %s' "$files"
    fi
}

# Does a commit change the security kit? Prints the files, or nothing.
kit_change() { git diff-tree --no-commit-id --name-only -r --root "$1" | grep -E "$KIT_RE" | head -5 | tr '\n' ' ' || true; }

# One commit, for the report.
describe() { # commit
    printf '`%s` %s (%s, %s)' "$(short "$1")" "$(subject "$1")" \
        "$(git log -1 --format='%an' "$1")" "$(git log -1 --format='%cd' --date=format:'%Y-%m-%d %H:%M' "$1")"
}
