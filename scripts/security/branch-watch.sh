#!/bin/sh
# Watch every branch for rewritten history.
#
#   sh scripts/security/branch-watch.sh check [report.md]   # report, change nothing
#   sh scripts/security/branch-watch.sh save                # remember the current tips
#
# The payload has been put back by force-pushing a branch, or by pushing
# commits that copy an existing commit's message so the change looks familiar.
# A force-pushed branch need not carry any workflow, so nothing on the branch
# itself can be relied on to notice; this runs from the default branch.
#
# Each branch's tip is remembered on origin under refs/security-sweep/tips/
# (hidden refs: not branches, not shown on GitHub). `check` compares:
#
#   - new tip does not contain the old tip   -> the branch was force-pushed:
#     the commits dropped and those that replaced them are listed, replacements
#     that reuse a dropped commit's message are flagged, and the old tip is
#     kept as refs/security-sweep/backup/<branch>/<sha> so it can be restored.
#   - new commits that reuse an existing commit's message and touch build-time
#     files (tool configs, package.json and lockfiles, scripts/, git hooks, workflows) or add code
#     hidden after a long run of blanks -> flagged.
#   - a remembered branch that is gone -> reported, its last tip kept.
#
# `save` runs after the sweep, so the sweep's own fixes are never mistaken for
# a rewrite. The first run only records tips. Exit status of `check`: 0 nothing
# to report, 1 something to report.
#
# Never executes code from the branches it reads.

set -eu

MODE="${1:-check}"
REPORT="${2:-branch-watch-report.md}"
REMOTE="${SWEEP_REMOTE:-origin}"
DRY_RUN="${SWEEP_DRY_RUN:-0}"
TIPS="refs/security-sweep/tips"
BACKUP="refs/security-sweep/backup"
DEFAULT="${SWEEP_DEFAULT_BRANCH:-$(git branch --show-current 2>/dev/null || true)}"

. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

branches() {
    git for-each-ref --format='%(refname:short)' "refs/remotes/$REMOTE" \
        | grep -v "^$REMOTE\$" | grep -v '/HEAD$' | sed "s|^$REMOTE/||" || true
}


if [ "$MODE" = "save" ]; then
    [ "$DRY_RUN" = "1" ] && { echo "Branch watch: dry run, tips not saved."; exit 0; }
    refspecs=""
    for b in $(branches); do
        git update-ref "$TIPS/$b" "refs/remotes/$REMOTE/$b"
        refspecs="$refspecs +$TIPS/$b:$TIPS/$b"
    done
    # Forget branches that were deleted (their backups stay).
    for ref in $(git for-each-ref --format='%(refname)' "$TIPS"); do
        b=${ref#"$TIPS"/}
        if ! git show-ref -q --verify "refs/remotes/$REMOTE/$b"; then
            git update-ref -d "$ref"
            refspecs="$refspecs :$ref"
        fi
    done
    # shellcheck disable=SC2086
    [ -n "$refspecs" ] && git push -q "$REMOTE" $refspecs
    echo "Branch watch: tips saved."
    exit 0
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
: > "$WORK/report.md"
: > "$WORK/quiet.md"
FOUND=0
backups=""

if [ -z "$(git for-each-ref "$TIPS")" ]; then
    echo "Branch watch: first run - recording the branches, nothing to compare yet." > "$REPORT"
    cat "$REPORT"
    exit 0
fi

for b in $(branches); do
    cur=$(git rev-parse "refs/remotes/$REMOTE/$b")
    prev=$(git rev-parse -q --verify "$TIPS/$b" || true)
    [ -z "$prev" ] && continue                 # a new branch: the sweep reads it
    [ "$prev" = "$cur" ] && continue

    if git merge-base --is-ancestor "$prev" "$cur"; then
        # An ordinary push. Flag new commits that copy an older commit's
        # message, and new commits that change the security kit (on another
        # branch, unless they are already on the default branch).
        for c in $(git rev-list --no-merges "$prev..$cur"); do
            s=$(subject "$c")
            why=$(risky "$c" "$b")
            if [ -n "$why" ] && git log --format=%s "$prev" | grep -qxF -- "$s"; then
                FOUND=1
                printf -- '- `%s`: new commit %s reuses an earlier commit message and %s\n' \
                    "$b" "$(describe "$c")" "$why" >> "$WORK/report.md"
            elif [ -n "$(kit_change "$c")" ]; then
                if [ "$b" != "$DEFAULT" ] && [ -n "$DEFAULT" ] \
                   && git merge-base --is-ancestor "$c" "refs/remotes/$REMOTE/$DEFAULT" 2>/dev/null; then
                    continue
                fi
                FOUND=1
                printf -- '- `%s`: new commit %s **changes the security kit itself**: %s- if this is a kit upgrade you made, close this.\n' \
                    "$b" "$(describe "$c")" "$(kit_change "$c")" >> "$WORK/report.md"
            fi
        done
        continue
    fi

    # Rewritten history. A rebase re-applies the same changes: report only a
    # rewrite that brings in a change the old history did not have (by
    # content, not by commit) and that adds hidden code, changes the kit or
    # touches build-time files.
    base=$(git merge-base "$prev" "$cur" || true)
    if [ -n "$base" ]; then
        newc=$(git cherry "$prev" "$cur" "$base" | sed -n 's/^+ //p')
    else
        newc=$(git rev-list --no-merges "$prev..$cur")
    fi
    interesting=0
    for c in $newc; do [ -n "$(risky "$c" "$b")" ] && { interesting=1; break; }; done
    if [ "$interesting" -eq 0 ]; then
        printf -- '- `%s` was rewritten (%s commit(s) dropped, %s added) with no new change to build-time files, the kit or hidden code - a rebase, not reported\n' \
            "$b" "$(git rev-list --count "$cur..$prev")" "$(git rev-list --count "$prev..$cur")" >> "$WORK/quiet.md"
        continue
    fi
    FOUND=1
    dropped=$(git rev-list --count "$cur..$prev")
    added=$(git rev-list --count "$prev..$cur")
    keep="$BACKUP/$b/$(short "$prev")"
    git update-ref "$keep" "$prev"
    backups="$backups $keep:$keep"
    {
        printf -- '- **`%s` was force-pushed**: its old tip %s is no longer on it.\n' "$b" "$(describe "$prev")"
        printf '  %s commit(s) dropped, %s added%s.\n' "$dropped" "$added" \
            "$([ -n "$base" ] && printf ' since %s' "\`$(short "$base")\`" || printf ', no shared history')"
        for c in $(git rev-list --no-merges "$prev..$cur" | head -20); do
            s=$(subject "$c")
            why=$(risky "$c" "$b")
            if git log --format=%s "$cur..$prev" | grep -qxF -- "$s"; then
                printf '  - replacement %s **reuses the message of a dropped commit**%s\n' "$(describe "$c")" "${why:+ and $why}"
            elif [ -n "$why" ]; then
                printf '  - new %s %s\n' "$(describe "$c")" "$why"
            fi
        done
        printf '  The old tip is kept as `%s`. If this was not you, restore the branch with:\n' "$keep"
        printf '  `git fetch origin %s && git push --force origin %s:refs/heads/%s`\n' "$keep:$keep" "$keep" "$b"
    } >> "$WORK/report.md"
done

# Remembered branches that are gone.
for ref in $(git for-each-ref --format='%(refname)' "$TIPS"); do
    b=${ref#"$TIPS"/}
    if ! git show-ref -q --verify "refs/remotes/$REMOTE/$b"; then
        prev=$(git rev-parse "$ref")
        # Deleted after its work landed elsewhere (e.g. merged): nothing lost.
        if [ -n "$(git for-each-ref --contains "$prev" --format=x "refs/remotes/$REMOTE" | head -1)" ]; then
            printf -- '- `%s` was deleted; its commits are on another branch - not reported\n' "$b" >> "$WORK/quiet.md"
            continue
        fi
        FOUND=1
        keep="$BACKUP/$b/$(short "$prev")"
        git update-ref "$keep" "$prev"
        backups="$backups $keep:$keep"
        printf -- '- **`%s` was deleted** with commits that are on no other branch; its last tip %s is kept as `%s`.\n' "$b" "$(describe "$prev")" "$keep" >> "$WORK/report.md"
    fi
done

if [ -n "$backups" ] && [ "$DRY_RUN" != "1" ]; then
    # shellcheck disable=SC2086
    git push -q "$REMOTE" $backups 2>/dev/null \
        || printf -- '- The old tips could not be saved on origin (push refused); they are only in this run.\n' >> "$WORK/report.md"
fi

if [ "$FOUND" -eq 0 ]; then
    echo "Branch watch: nothing suspicious." > "$REPORT"
else
    { printf '### Rewritten or suspicious history\n\n'; cat "$WORK/report.md"; } > "$REPORT"
fi
# Ordinary rewrites and deletions: in the run summary when nothing else is
# reported; otherwise only in the log, so the issue holds just the findings.
if [ -s "$WORK/quiet.md" ]; then
    if [ "$FOUND" -eq 0 ]; then
        { printf '\nNot reported (ordinary):\n\n'; cat "$WORK/quiet.md"; } >> "$REPORT"
    else
        printf '\nNot reported (ordinary):\n\n'; cat "$WORK/quiet.md"
    fi
fi
cat "$REPORT"
[ "$FOUND" -eq 0 ]
