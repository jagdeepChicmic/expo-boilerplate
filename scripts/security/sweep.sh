#!/bin/sh
# Sweep every branch for the injected payload, strip it, report.
#
#   sh scripts/security/sweep.sh [report.md]
#
# Run from a clone whose remote-tracking branches are current
# (git fetch --prune origin). For each origin branch:
#
#   - The known payload - code appended after a long run of spaces, carrying
#     the payload's markers - is cut off the line it was appended to, and the
#     result is committed and pushed to that branch (never forced: a branch
#     that moved meanwhile is left for the next run).
#   - Code hidden after 150+ blanks that does not carry those markers, and any
#     payload marker not in that appended form, are reported, not changed.
#
# Never executes code from the branches it inspects: they are read with
# git grep and cut with perl, as data. Exit status: 0 nothing found, 1 found.
#
# SWEEP_DRY_RUN=1 reports without committing or pushing.

set -eu

REPORT="${1:-sweep-report.md}"
REMOTE="${SWEEP_REMOTE:-origin}"
DRY_RUN="${SWEEP_DRY_RUN:-0}"

# The payload's markers. Written as regex sources so this file does not match
# itself (the backslashes stand between the halves).
PAYLOAD_RE='global\.o[[:space:]]*=|_\$_[a-z0-9]{4}=\(function'
HIDDEN_RE='[^[:blank:]][[:blank:]]{150,}[^[:blank:]]'
# Paths may contain spaces: lists below are one path per line.
NL='
'

WORK=$(mktemp -d)
trap 'git worktree prune >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT

FOUND=0
FIXED=0
: > "$WORK/fixed.md"
: > "$WORK/manual.md"
: > "$WORK/failed.md"

# branch<TAB>file list from git grep over one ref, paths only.
grep_ref() { # regex ref
    git grep -l -I -E -e "$1" "$2" -- '*.js' '*.jsx' '*.mjs' '*.cjs' '*.ts' '*.tsx' '*.mts' '*.cts' '*.json' \
        '*.vue' '*.svelte' '*.astro' '*.html' '*.sh' '*.yml' '*.yaml' '.npmrc' '.yarnrc*' \
        '.husky/*' '.githooks/*' 'scripts/*' \
        2>/dev/null | sed "s|^$2:||" || true
}

# Cut the payload off every line where it follows a long run of blanks.
# Prints nothing; the file is rewritten in place.
strip_file() { # path
    perl -i -ne '
        if (/^(.*?)([ \t]{150,})(.*?)(\r?\n?)$/s) {
            my ($head, $pad, $tail, $eol) = ($1, $2, $3, $4);
            if ($tail =~ /global\.o\s*=|_\$_[a-z0-9]{4}=\(function/) {
                $head =~ s/[ \t]+$//;
                print $head eq "" ? "" : "$head$eol";
                next;
            }
        }
        print;
    ' "$1"
}

BRANCHES=$(git for-each-ref --format='%(refname:short)' "refs/remotes/$REMOTE" | grep -v "^$REMOTE\$" | grep -v '/HEAD$' || true)
COUNT=0

for ref in $BRANCHES; do
    COUNT=$((COUNT + 1))
    branch=${ref#"$REMOTE"/}
    payload=$(grep_ref "$PAYLOAD_RE" "$ref")
    hidden=$(grep_ref "$HIDDEN_RE" "$ref")

    # Hidden code without the payload's markers: report only.
    IFS=$NL
    for f in $hidden; do
        if ! printf '%s\n' "$payload" | grep -qxF "$f"; then
            FOUND=1
            printf -- '- `%s`: `%s` has code hidden after a long run of blanks (not the known payload - not changed)\n' "$branch" "$f" >> "$WORK/manual.md"
        fi
    done

    [ -z "$payload" ] && continue
    FOUND=1

    tree="$WORK/$COUNT"
    git worktree add -q --detach "$tree" "$ref"
    changed=""
    IFS=$NL
    for f in $payload; do
        strip_file "$tree/$f"
        if grep -qE "$PAYLOAD_RE" "$tree/$f"; then
            # Not in the appended form, or more than one copy: leave it whole.
            git -C "$tree" checkout -q -- "$f"
            printf -- '- `%s`: `%s` carries the payload markers but not in the appended form - **not changed, remove by hand**\n' "$branch" "$f" >> "$WORK/manual.md"
        else
            changed="$changed$NL$f"
        fi
    done

    if [ -n "$changed" ]; then
        changed=${changed#"$NL"}
        names=$(printf '%s\n' "$changed" | sed 's/.*/ `&`/' | tr -d '\n')
        if [ "$DRY_RUN" = "1" ]; then
            printf -- '- `%s`: would remove the payload from%s\n' "$branch" "$names" >> "$WORK/fixed.md"
        else
            printf '%s\n' "$changed" | while IFS= read -r f; do git -C "$tree" add -- "$f"; done
            git -C "$tree" commit -q -m "security: remove injected payload" -m "Removed by the security sweep: code appended after a long run of
spaces, carrying the payload's markers, in:
$(printf '%s\n' "$changed" | sed 's/^/  /')
Only the appended code is cut; the rest of each line is kept."
            sha=$(git -C "$tree" rev-parse --short HEAD)
            if git -C "$tree" push -q "$REMOTE" "HEAD:refs/heads/$branch" 2>"$WORK/push.err"; then
                FIXED=$((FIXED + 1))
                printf -- '- `%s`: removed the payload from%s - commit %s\n' "$branch" "$names" "$sha" >> "$WORK/fixed.md"
            else
                printf -- '- `%s`: cleaned%s but the push was refused (%s) - the next sweep retries\n' "$branch" "$names" "$(tr '\n' ' ' < "$WORK/push.err" | cut -c1-200)" >> "$WORK/failed.md"
            fi
        fi
    fi
    git worktree remove --force "$tree"
    unset IFS
done

{
    if [ "$FOUND" -eq 0 ]; then
        printf 'Security sweep: %s branches checked, nothing found.\n' "$COUNT"
    else
        printf '## Security sweep: injected code found\n\n'
        printf '%s branches checked.\n' "$COUNT"
        if [ -s "$WORK/fixed.md" ]; then printf '\n### Removed automatically\n\n'; cat "$WORK/fixed.md"; fi
        if [ -s "$WORK/failed.md" ]; then printf '\n### Cleaned but not pushed\n\n'; cat "$WORK/failed.md"; fi
        if [ -s "$WORK/manual.md" ]; then printf '\n### Needs a person\n\n'; cat "$WORK/manual.md"; fi
        printf '\n### What to do next\n\n'
        printf -- '- Pull the cleaned branches before working on them; do not merge or push from an old clone.\n'
        printf -- '- The payload is still in older commits; a clone with that history can push it back. Find who pushed it from the branch history and check that machine.\n'
        printf -- '- If any of it ran (npm start or a build on an infected branch), rotate tokens and passwords on that machine.\n'
    fi
} > "$REPORT"

cat "$REPORT"
[ "$FOUND" -eq 0 ]
