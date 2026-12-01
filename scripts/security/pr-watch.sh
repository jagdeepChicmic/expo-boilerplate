#!/bin/sh
# Watch merged pull requests against GitHub's own record of them.
#
#   sh scripts/security/pr-watch.sh [report.md]
#
# An attack seen in practice: after a pull request is merged, its head branch
# is force-pushed with commits that copy the original messages but carry the
# payload - and the same code is put on the base branch too, either by
# rewriting it or by re-creating the commits there. The history still "looks
# like" the merged pull request.
#
# GitHub keeps what a pull request merged: the head commit it merged and the
# merge commit. A push cannot change that record, so it is a trustworthy
# reference even when every branch - and the sweep's own remembered tips - has
# been rewritten. For the most recent merged pull requests (same repository):
#
#   1. head branch rewritten after the merge: it no longer contains the head
#      GitHub merged. Lists the replacement commits, flags those that reuse a
#      message from the pull request, and those that are ALSO ON THE BASE
#      branch (the same commit, or the same change re-created).
#   2. merge dropped from the base branch: the base was rewritten after the
#      merge. Lists base commits that re-create the pull request's commits.
#   3. new commits on the base (since the last run) that re-create a merged
#      pull request's commit - same message, different commit - and change
#      build-time files or add hidden code.
#
# A plain rebase is not reported: when every re-created commit carries exactly
# the change GitHub merged (same patch-id as a commit of the pull request),
# the code is what was reviewed - only the commit ids changed. It is noted in
# the run log and remembered, but opens no issue. Any re-created commit whose
# change differs is reported as before.
# Nor is a rewrite that left the code as merged: a commit on the branch has
# exactly the files of GitHub's merged head (or merge), and nothing after it
# adds hidden code - a history clean-up that changed commit ids only.
#
# Each finding is reported once: refs/security-sweep/pr-ack/<n>/... remember
# what was reported; pushes on top of it stay quiet, a new rewrite is reported
# again. Deleting them only makes findings be reported again.
#
# Needs gh (GH_TOKEN, GH_REPO in Actions) and a clone whose remote-tracking
# branches are current. Never executes code from the branches it reads.
# Exit status: 0 nothing to report, 1 something to report.
#
# SECURITY_PR_LIMIT  how many recent merged pull requests to check (default 100)
# SECURITY_REVERT_LIST  file to list, for revert.sh, the commits on a base
#                    branch that came from a rewritten pull request AND add
#                    hidden code (base<TAB>pull request<TAB>commit)
# SWEEP_DRY_RUN=1    report without saving anything on origin

set -eu

REPORT="${1:-pr-watch-report.md}"
REMOTE="${SWEEP_REMOTE:-origin}"
DRY_RUN="${SWEEP_DRY_RUN:-0}"
LIMIT="${SECURITY_PR_LIMIT:-100}"
ACK="refs/security-sweep/pr-ack"
TIPS="refs/security-sweep/tips"

. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
: > "$WORK/report.md"
: > "$WORK/info.md"
FOUND=0
acks=""

if ! command -v gh >/dev/null 2>&1 \
   || ! gh pr list --state merged --limit "$LIMIT" \
          --json number,title,headRefName,headRefOid,baseRefName,mergeCommit,isCrossRepository \
          --jq '.[] | select(.isCrossRepository | not) | [.number, .headRefName, .headRefOid, .baseRefName, (.mergeCommit.oid // ""), .title] | @tsv' \
          > "$WORK/prs.tsv" 2>"$WORK/gh.err"; then
    { echo "PR watch: skipped - could not list merged pull requests (gh missing or not allowed)."; cat "$WORK/gh.err" 2>/dev/null; } > "$REPORT"
    cat "$REPORT"
    exit 0
fi

have() { git cat-file -e "$1^{commit}" 2>/dev/null; }
# The first check in a repository also finds old rewrites (an earlier history
# clean-up, a branch reset on purpose): the report says so.
FIRST=0
git rev-parse -q --verify "$ACK/checked" >/dev/null 2>&1 || FIRST=1
# The sweep's own fix commits are not suspicious.
sweep_fix() { [ "$(git log -1 --format='%an|%s' "$1")" = "github-actions[bot]|security: remove injected payload" ]; }
# Already reported? True when what was reported is the current tip, or an
# ancestor of it: the branch only moved forward since (the sweep's own fix, or
# ordinary work). Those new commits are checked by branch-watch.sh; the ack is
# moved along silently, so only a new rewrite is reported again.
ack_is() { # ref tip
    a=$(git rev-parse -q --verify "$1" 2>/dev/null || true)
    [ -n "$a" ] || return 1
    [ "$a" = "$2" ] && return 0
    git merge-base --is-ancestor "$a" "$2" 2>/dev/null || return 1
    ack_set "$1" "$2"
}
ack_set() { [ "$DRY_RUN" = "1" ] && return 0; git update-ref "$1" "$2"; acks="$acks +$1:$1"; }
TAB=$(printf '\t')
REVERTS="${SECURITY_REVERT_LIST:-}"
# A commit on a base branch worth reverting automatically: only one that adds
# hidden code. Others (a clean-up, ordinary work) are listed for a person.
want_revert() { # base pr commit
    [ -n "$REVERTS" ] || return 0
    rewritten_since_last_run "$1" && return 0     # restore it instead (see below)
    [ "$(risky "$3")" = "adds code hidden after a long run of blanks" ] || return 0
    printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$REVERTS"
}
# Was <branch> rewritten since the last run (its remembered tip is no longer
# in it)? Then nothing on it is reverted: re-created commits there carry
# genuine changes too, and the branch is restored from its backup instead.
rewritten_since_last_run() { # branch
    t=$(git rev-parse -q --verify "$TIPS/$1" 2>/dev/null) || return 1
    ! git merge-base --is-ancestor "$t" "refs/remotes/$REMOTE/$1" 2>/dev/null
}
pid_of() { git show "$1" | git patch-id --stable | cut -d' ' -f1; }
HIDDEN="adds code hidden after a long run of blanks"
# The commit on <ref> with exactly the files of <commit>, if nothing on <ref>
# after it adds hidden code: the code GitHub merged is still there as it was.
same_files_on() { # ref commit
    t=$(git rev-parse -q --verify "$2^{tree}" 2>/dev/null) || return 1
    m=$(git log --format='%H %T' -3000 "$1" | awk -v t="$t" '$2 == t { print $1; exit }')
    [ -n "$m" ] || return 1
    for c in $(git rev-list --no-merges -300 "$1" --not "$m"); do
        [ "$(risky "$c")" = "$HIDDEN" ] && return 1
    done
    echo "$m"
}
# The commit on <ref> with the same change as <commit>, if any.
same_change_on() { # ref commit
    pid=$(git show "$2" | git patch-id --stable | cut -d' ' -f1)
    for bc in $(git rev-list --no-merges -300 "$1"); do
        [ "$(git show "$bc" | git patch-id --stable | cut -d' ' -f1)" = "$pid" ] && { echo "$bc"; return 0; }
    done
    return 1
}

while IFS="$TAB" read -r n head hsha base msha title; do
    [ -n "$n" ] || continue
    baseref="refs/remotes/$REMOTE/$base"
    headref="refs/remotes/$REMOTE/$head"
    git show-ref -q --verify "$baseref" || continue     # base gone: branch-watch reports it

    # GitHub's record, fetched if this clone does not have it.
    have "$hsha" || git fetch -q --no-tags "$REMOTE" "refs/pull/$n/head" 2>/dev/null || true
    if [ -n "$msha" ]; then have "$msha" || git fetch -q --no-tags "$REMOTE" "$msha" 2>/dev/null || true; fi

    # The pull request's own commits and their messages.
    : > "$WORK/pr-commits"
    if [ -n "$msha" ] && have "$msha" && have "$hsha"; then
        { git rev-list --no-merges "$msha^1..$hsha" 2>/dev/null; echo "$msha"; } > "$WORK/pr-commits"
    elif have "$hsha"; then
        echo "$hsha" > "$WORK/pr-commits"
    fi
    while read -r c; do subject "$c"; done < "$WORK/pr-commits" | sort -u > "$WORK/pr-subjects"
    reuses() { grep -qxF -- "$(subject "$1")" "$WORK/pr-subjects"; }
    while read -r c; do pid_of "$c"; done < "$WORK/pr-commits" | sed '/^$/d' | sort -u > "$WORK/pr-pids"
    # Carries exactly a change GitHub merged in this pull request.
    same_as_pr() { p=$(pid_of "$1"); [ -n "$p" ] && grep -qxF -- "$p" "$WORK/pr-pids"; }
    is_pr_commit() { grep -qx -- "$(git rev-parse "$1")" "$WORK/pr-commits"; }
    # GitHub's record itself carries hidden code (an attack before the merge,
    # cleaned from the branches later): never restore from it.
    dirty_record=""
    # (Its commits on no branch any more - ancestors too: a restore brings them all back.)
    if have "$hsha"; then
        for c in $(git rev-list --no-merges -300 "$hsha" --not --remotes="$REMOTE" 2>/dev/null); do
            [ "$(risky "$c")" = "$HIDDEN" ] && { dirty_record=1; break; }
        done
    fi
    record_note() { [ -n "$dirty_record" ] && printf ' GitHub'"'"'s record of #%s (`refs/pull/%s/head`) still holds hidden code - never restore from it; GitHub Support can remove it.' "$n" "$n"; return 0; }

    # 1. The head branch, rewritten after the merge.
    if [ "$head" != "$base" ] && git show-ref -q --verify "$headref" && have "$hsha"; then
        tip=$(git rev-parse "$headref")
        if [ "$tip" != "$hsha" ] && ! git merge-base --is-ancestor "$hsha" "$tip" && ! ack_is "$ACK/$n/head" "$tip"; then
          rebased=1
          # Only what GitHub merged (and the history before it) is trusted.
          for c in $(git rev-list --no-merges "$tip" --not "$hsha" ${msha:+"$msha"}); do
              sweep_fix "$c" || same_as_pr "$c" || { rebased=0; break; }
          done
          if [ "$rebased" -eq 1 ]; then
            ack_set "$ACK/$n/head" "$tip"
            printf -- '- `%s` (head of merged pull request #%s) was rebased after the merge: same changes, new commit ids - not reported.\n' "$head" "$n" >> "$WORK/info.md"
          elif same=$(same_files_on "$headref" "$hsha"); then
            ack_set "$ACK/$n/head" "$tip"
            printf -- '- `%s` (head of merged pull request #%s) was rewritten after the merge, but `%s` has exactly the files GitHub merged and nothing after it adds hidden code - not reported.%s\n' "$head" "$n" "$(printf '%s' "$same" | cut -c1-8)" "$(record_note)" >> "$WORK/info.md"
          else
            FOUND=1
            ack_set "$ACK/$n/head" "$tip"
            # Replacement commits whose change is already on the base ("-" lines).
            git cherry "$baseref" "$tip" "$hsha" 2>/dev/null | sed -n 's/^- //p' > "$WORK/equivalent" || : > "$WORK/equivalent"
            onbase=0
            {
                printf -- '- **`%s`, the head of merged pull request #%s (%s), was rewritten after the merge.**\n' "$head" "$n" "$title"
                printf '  GitHub merged %s; the branch no longer contains it. Its commits now:\n' "$(describe "$hsha")"
                for c in $(git rev-list --no-merges "$tip" --not "$hsha" | head -20); do
                    if sweep_fix "$c"; then printf '  - %s (the sweep'"'"'s own fix)\n' "$(describe "$c")"; continue; fi
                    notes=""
                    reuses "$c" && notes="$notes; **reuses a message from the pull request**"
                    why=$(risky "$c"); [ -n "$why" ] && notes="$notes; $why"
                    if git merge-base --is-ancestor "$c" "$baseref"; then
                        notes="$notes; **this commit is also on \`$base\`**"; onbase=1
                        want_revert "$base" "$n" "$c"
                    elif grep -qx -- "$c" "$WORK/equivalent"; then
                        notes="$notes; **the same change is also on \`$base\`**"; onbase=1
                        bc=$(same_change_on "$baseref" "$c" || true)
                        [ -n "$bc" ] && want_revert "$base" "$n" "$bc"
                    fi
                    printf '  - %s%s\n' "$(describe "$c")" "$notes"
                done
                if [ "$onbase" -eq 1 ]; then
                    printf '  **Code from the rewritten branch is on `%s` too** (marked above). The sweep removes the known payload; anything else needs a person: revert those commits on `%s`.\n' "$base" "$base"
                fi
                printf '  The pull request is merged, so the branch is not needed - delete it: `git push origin --delete %s`.\n' "$head"
                if [ -n "$dirty_record" ]; then
                    printf '  **Do not restore it from GitHub'"'"'s record** (`refs/pull/%s/head`): that record itself holds hidden code.\n' "$n"
                else
                    printf '  Or put back exactly what was merged: `git fetch origin refs/pull/%s/head && git push --force origin FETCH_HEAD:refs/heads/%s`\n' "$n" "$head"
                fi
            } >> "$WORK/report.md"
          fi
        fi
    fi

    btip=$(git rev-parse "$baseref")
    # 2. The merge, dropped from the base: the base was rewritten after it.
    if [ -n "$msha" ] && ! { have "$msha" && git merge-base --is-ancestor "$msha" "$btip"; }; then
        if ! ack_is "$ACK/$n/base" "$btip"; then
          ack_set "$ACK/$n/base" "$btip"
          recreated=0 rebased=1
          for c in $(git rev-list --no-merges -300 "$btip"); do
              if reuses "$c" && ! is_pr_commit "$c"; then
                  recreated=1
                  same_as_pr "$c" || { rebased=0; break; }
              fi
          done
          if [ "$recreated" -eq 1 ] && [ "$rebased" -eq 1 ]; then
            printf -- '- `%s` was rebased after merged pull request #%s: its commits are on `%s` with the same changes, new commit ids - not reported.\n' "$base" "$n" "$base" >> "$WORK/info.md"
          elif have "$msha" && same=$(same_files_on "$baseref" "$msha"); then
            printf -- '- `%s` was rewritten after merged pull request #%s, but `%s` has exactly the files of the merge and nothing after it adds hidden code - not reported.%s\n' "$base" "$n" "$(printf '%s' "$same" | cut -c1-8)" "$(record_note)" >> "$WORK/info.md"
          else
            FOUND=1
            {
                printf -- '- **Merged pull request #%s (%s) is no longer in `%s`**: its merge `%s` was dropped, so `%s` was rewritten after the merge.\n' \
                    "$n" "$title" "$base" "$(printf '%s' "$msha" | cut -c1-7)" "$base"
                for c in $(git rev-list --no-merges -300 "$btip"); do
                    if reuses "$c" && ! is_pr_commit "$c"; then
                        why=$(risky "$c")
                        # No revert here: on a rewritten base a re-created
                        # commit also carries the pull request's genuine
                        # changes. The base is restored from its backup.
                        printf '  - `%s` re-creates a commit of the pull request: %s%s\n' "$base" "$(describe "$c")" "${why:+ - $why}"
                    fi
                done
                printf '  **Restore `%s` from its backup** (the branch watch'"'"'s restore command for `%s` above), then re-apply any genuine commits pushed since. Do not just revert: the re-created commits also carry the pull request'"'"'s genuine changes.\n' "$base" "$base"
            } >> "$WORK/report.md"
          fi
        fi
    # 3. New commits on the base that re-create a commit of the pull request.
    elif prev=$(git rev-parse -q --verify "$TIPS/$base" 2>/dev/null) && [ "$prev" != "$btip" ]; then
        for c in $(git rev-list --no-merges "$prev..$btip" 2>/dev/null); do
            if reuses "$c" && ! is_pr_commit "$c"; then
                why=$(risky "$c")
                [ -n "$why" ] || continue
                FOUND=1
                want_revert "$base" "$n" "$c"
                printf -- '- `%s`: new commit %s re-creates a commit of merged pull request #%s (same message) and %s\n' \
                    "$base" "$(describe "$c")" "$n" "$why" >> "$WORK/report.md"
            fi
        done
    fi
done < "$WORK/prs.tsv"

if [ "$DRY_RUN" != "1" ] && [ "$FIRST" -eq 1 ]; then
    git update-ref "$ACK/checked" "$(git rev-parse HEAD)" && acks="$acks +$ACK/checked:$ACK/checked"
fi
if [ -n "$acks" ] && [ "$DRY_RUN" != "1" ]; then
    # shellcheck disable=SC2086
    git push -q "$REMOTE" $acks 2>/dev/null \
        || printf -- '- (Could not save what was reported on origin: push refused. It will be reported again next run.)\n' >> "$WORK/report.md"
fi

if [ "$FOUND" -eq 0 ]; then
    {
        echo "PR watch: $(wc -l < "$WORK/prs.tsv" | tr -d ' ') merged pull request(s) checked against GitHub's record - nothing rewritten."
        [ -s "$WORK/info.md" ] && { echo; cat "$WORK/info.md"; }
    } > "$REPORT"
else
    {
        printf '### Merged pull requests rewritten after the merge\n\n'
        if [ "$FIRST" -eq 1 ]; then
            printf '_First check of the merged pull requests in this repository: some of these may be old - an earlier history clean-up, or a branch reset on purpose. Each is reported once._\n\n'
        fi
        cat "$WORK/report.md"
        [ -s "$WORK/info.md" ] && { printf '\nNot reported (plain rebases):\n'; cat "$WORK/info.md"; }
    } > "$REPORT"
fi
cat "$REPORT"
[ "$FOUND" -eq 0 ]
