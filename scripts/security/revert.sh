#!/bin/sh
# Prepare a pull request that reverts the code a rewritten pull request put on
# its base branch.
#
#   sh scripts/security/revert.sh <list.tsv> [report.md]
#
# <list.tsv> comes from pr-watch.sh (SECURITY_REVERT_LIST): one line per
# commit on a base branch that came from a rewritten merged pull request and
# adds hidden code - base<TAB>pull request<TAB>commit.
#
# For each base branch: the listed commits, and the sweep's own fix commits
# made after them on the same files, are reverted in ONE commit on a new
# branch security/revert-<base>-<commit>, which is pushed, and a pull request
# into the base is opened for a person to review and merge.
#
# If GitHub does not let Actions open pull requests (the repository setting
# "Allow GitHub Actions to create and approve pull requests" is off, and only
# an admin can turn it on), the same revert commit is pushed straight onto
# the base instead - an ordinary fast-forward push, the way the sweep pushes
# its own fixes - and the revert branch is deleted. SECURITY_REVERT_MODE:
#   auto    (default) pull request; if it cannot be opened, push directly
#   pr      pull request only; if it cannot be opened, leave the branch
#   direct  push directly; if that is refused (branch protection), pull request
# Nothing is ever force-pushed. If a revert does not apply cleanly (the
# files changed since), no branch is made and the report says how to do it by
# hand. Run after the sweep, from a clone with current branches.
#
# Never executes code from the branches it reads. SWEEP_DRY_RUN=1: report only.

set -eu

LIST="${1:?usage: revert.sh <list.tsv> [report.md]}"
REPORT="${2:-revert-report.md}"
REMOTE="${SWEEP_REMOTE:-origin}"
DRY_RUN="${SWEEP_DRY_RUN:-0}"
MODE="${SECURITY_REVERT_MODE:-auto}"
case "$MODE" in auto|pr|direct) ;; *) echo "SECURITY_REVERT_MODE must be auto, pr or direct (got: $MODE)" >&2; exit 2 ;; esac

. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

: > "$REPORT"
[ -s "$LIST" ] || exit 0

WORK=$(mktemp -d)
trap 'git worktree remove --force "$WORK/wt" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
TAB=$(printf '\t')
note() { printf '%s\n' "$*" >> "$REPORT"; }

note "### Revert pull requests"
note ""

for base in $(cut -f1 "$LIST" | sort -u); do
    git fetch -q --no-tags "$REMOTE" "+refs/heads/$base:refs/remotes/$REMOTE/$base" 2>/dev/null || true
    tip="refs/remotes/$REMOTE/$base"
    git show-ref -q --verify "$tip" || { note "- \`$base\`: the branch is gone - nothing to revert."; continue; }
    # Rewritten since the last run: restore it from its backup, do not revert.
    if last=$(git rev-parse -q --verify "refs/security-sweep/tips/$base" 2>/dev/null) \
       && ! git merge-base --is-ancestor "$last" "$tip" 2>/dev/null; then
        note "- \`$base\` was rewritten: **restore it from its backup** (the branch watch's restore command above) instead of reverting - its re-created commits carry genuine changes too."
        continue
    fi

    # The listed commits still on the base, and the pull requests they came from.
    : > "$WORK/flagged"
    prs=""
    while IFS="$TAB" read -r b pr c; do
        [ "$b" = "$base" ] || continue
        git merge-base --is-ancestor "$c" "$tip" 2>/dev/null || continue
        grep -qx -- "$c" "$WORK/flagged" || echo "$c" >> "$WORK/flagged"
        case " $prs " in *" #$pr "*) ;; *) prs="$prs #$pr" ;; esac
    done < "$LIST"
    [ -s "$WORK/flagged" ] || { note "- \`$base\`: the flagged commits are no longer on it - nothing to revert."; continue; }

    # Their files, and the sweep's fixes made on those files after them.
    files=$(while read -r c; do git diff-tree --no-commit-id --name-only -r --root "$c"; done < "$WORK/flagged" | sort -u)
    : > "$WORK/all"
    cat "$WORK/flagged" >> "$WORK/all"
    oldest=$(git rev-list --no-merges --topo-order "$tip" | grep -xF -f "$WORK/flagged" | tail -1)
    # shellcheck disable=SC2086
    for f in $(git rev-list --no-merges "$oldest..$tip" -- $files); do
        [ "$(git log -1 --format=%s "$f")" = "security: remove injected payload" ] && echo "$f" >> "$WORK/all"
    done
    # Newest first, as git revert needs.
    order=$(git rev-list --no-merges --topo-order "$tip" | grep -xF -f "$WORK/all")
    newest=$(printf '%s\n' "$order" | head -1)
    branch="security/revert-$(printf '%s' "$base" | tr '/' '-')-$(short "$newest")"
    by_hand="git switch -c $branch origin/$base && git revert $(printf '%s ' $order)"

    if git ls-remote --exit-code --heads "$REMOTE" "$branch" >/dev/null 2>&1; then
        note "- \`$base\`: \`$branch\` already exists - see its pull request."
        continue
    fi

    git worktree add -q --detach "$WORK/wt" "$tip"
    # One commit with the net result: reverting commit by commit would leave
    # an intermediate commit that puts the payload back (reverting the
    # sweep's fix first), which the sweep would then report.
    ok=1
    for c in $order; do
        if ! git -C "$WORK/wt" revert --no-commit "$c" >/dev/null 2>&1; then
            git -C "$WORK/wt" revert --abort >/dev/null 2>&1 || true
            ok=0
            break
        fi
    done
    # Already undone (e.g. reverted by hand): nothing left to do.
    if [ "$ok" -eq 1 ] && git -C "$WORK/wt" diff --cached --quiet; then
        git -C "$WORK/wt" reset -q --hard
        git worktree remove --force "$WORK/wt"
        note "- \`$base\`: already reverted - nothing to do."
        continue
    fi
    if [ "$ok" -eq 1 ]; then
        git -C "$WORK/wt" commit -q -m "security: revert code from rewritten pull request(s)$prs" \
            -m "Reverts, in one commit:
$(for c in $order; do printf -- '- %s %s\n' "$(short "$c")" "$(subject "$c")"; done)" >/dev/null 2>&1 || ok=0
    fi
    # The result must carry no hidden code in those files.
    if [ "$ok" -eq 1 ]; then
        for f in $files; do
            if [ -f "$WORK/wt/$f" ] && grep -qE '[^[:blank:]][[:blank:]]{150,}[^[:blank:]]' "$WORK/wt/$f"; then ok=0; fi
        done
    fi
    head=$(git -C "$WORK/wt" rev-parse HEAD)
    git worktree remove --force "$WORK/wt"

    if [ "$ok" -eq 0 ]; then
        note "- \`$base\`: **could not prepare the revert automatically** (the files changed since, or hidden code would remain). Revert by hand, resolving the conflicts:"
        note "  \`$by_hand\`"
        continue
    fi
    commits=$(for c in $order; do printf -- '- %s\n' "$(describe "$c")"; done)
    if [ "$DRY_RUN" = "1" ]; then
        note "- \`$base\`: would revert (mode $MODE, from$prs):"
        note "$commits"
        continue
    fi

    # Straight onto the base: a plain push, refused if the base moved or is protected.
    direct() {
        git push -q "$REMOTE" "$head:refs/heads/$base" 2>"$WORK/direct.err"
    }
    if [ "$MODE" = "direct" ] && direct; then
        note "- \`$base\`: **reverted directly on \`$base\`** (commit \`$(short "$head")\`) - pull it; check the commit, and undo it with \`git revert $(short "$head")\` if it removed something genuine."
        note "$commits"
        continue
    fi

    if ! git push -q "$REMOTE" "$head:refs/heads/$branch" 2>"$WORK/push.err"; then
        note "- \`$base\`: the revert is ready but the push was refused ($(head -1 "$WORK/push.err")). By hand:"
        note "  \`$by_hand\`"
        continue
    fi
    body="The security sweep found code from rewritten pull request(s)$prs on \`$base\`. This reverts it:

$commits

The sweep's own fix commits on the same files are reverted with them, so the files return to their state before the attack. **Review the changes, then merge.** Nothing was merged automatically.

(Opened by the Security sweep, so the Security gate does not run on it: check the files by hand, or push an empty commit to start it.)"
    if url=$(gh pr create --base "$base" --head "$branch" --title "Security: revert code from rewritten pull request(s)$prs on $base" --body "$body" 2>"$WORK/pr.err"); then
        note "- \`$base\`: **revert pull request opened: $url** - review and merge it."
    elif [ "$MODE" = "auto" ] && direct; then
        git push -q "$REMOTE" ":refs/heads/$branch" 2>/dev/null || true
        note "- \`$base\`: GitHub does not let Actions open pull requests here, so the revert was **pushed directly onto \`$base\`** (commit \`$(short "$head")\`) - pull it; check the commit, and undo it with \`git revert $(short "$head")\` if it removed something genuine."
    else
        why=$(head -1 "$WORK/pr.err")
        [ "$MODE" = "auto" ] && why="$why; pushing onto \`$base\` was refused too: $(head -1 "$WORK/direct.err")"
        note "- \`$base\`: the revert is pushed as \`$branch\`, but the pull request could not be opened ($why). Open it from \`$branch\` into \`$base\`. If Actions may not open pull requests here: Settings > Actions > General > **Allow GitHub Actions to create and approve pull requests**."
    fi
    note "$commits"
done
cat "$REPORT"
