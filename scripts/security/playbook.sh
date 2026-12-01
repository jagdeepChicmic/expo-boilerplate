#!/bin/sh
# Turn the sweep's findings into a plain step-by-step section for the issue:
# what the security kit already did on its own, and what a person must do now.
#
#   sh scripts/security/playbook.sh <report.md>      prints Markdown
#
# It only reads the report the other scripts wrote (branch-watch, pr-watch,
# revert, sweep) and picks out the cases in it, so each issue carries the
# steps for exactly what happened. Never touches the repository.

set -eu
R="${1:?usage: playbook.sh <report.md>}"
[ -s "$R" ] || exit 0

has() { grep -q -- "$1" "$R"; }
# Values in back-quotes after a phrase: has_vals 'phrase' -> one per line.
pick() { sed -n "$1" "$R" | sort -u; }

merged=$(pick 's/.*\*\*`\([^`]*\)`, the head of merged pull request #\([0-9]*\).*/#\2 (branch `\1`)/p')
onbase=$(pick 's/.*Code from the rewritten branch is on `\([^`]*\)` too.*/\1/p')
revert_pr=$(pick 's/.*`\([^`]*\)`: \*\*revert pull request opened: \([^ ]*\)\*\*.*/`\1`: \2/p')
revert_direct=$(pick 's/.*`\([^`]*\)`:.*pushed directly onto `[^`]*`\*\* (commit `\([0-9a-f]*\)`).*/`\1` (commit `\2`)/p
s/.*`\([^`]*\)`: \*\*reverted directly on `[^`]*`\*\* (commit `\([0-9a-f]*\)`).*/`\1` (commit `\2`)/p')
revert_branch=$(pick 's/.*the revert is pushed as `\([^`]*\)`.*/\1/p')
revert_hand=$(has 'could not prepare the revert\|the revert is ready but the push was refused' && echo 1 || true)
base_rewritten=$(pick 's/.*Merged pull request #\([0-9]*\).* is no longer in `\([^`]*\)`.*/`\2` (pull request #\1)/p')
forced=$(pick 's/.*\*\*`\([^`]*\)` was force-pushed\*\*.*/\1/p')
deleted=$(pick 's/.*\*\*`\([^`]*\)` was deleted\*\*.*/\1/p')
removed=$(pick 's/^- `\([^`]*\)`: removed the payload from.*/\1/p')
manual=$(has '### Needs a person' && echo 1 || true)
kit=$(has 'changes the security kit itself' && echo 1 || true)

bullets() { printf '%s\n' "$1" | sed '/^$/d; s/^/  - /'; }

echo "## What happened, what was done, what you need to do"
echo
echo "### Done automatically by the security kit"
echo
[ -n "$removed" ] && { echo "- **Cut the hidden code out** of these branches with a normal commit \`security: remove injected payload\` (no force-push):"; bullets "$(printf '%s\n' "$removed" | sed 's/.*/`&`/')"; }
[ -n "$merged" ] && { echo "- **Compared the merged pull requests with GitHub's own record** and found these rewritten after they were merged:"; bullets "$merged"; }
[ -n "$revert_pr" ] && { echo "- **Opened a revert pull request** that removes the attacker's whole commits (not only the hidden code) in one commit:"; bullets "$revert_pr"; }
[ -n "$revert_direct" ] && { echo "- **Reverted the attacker's whole commits directly on the branch** (GitHub does not let Actions open pull requests here), in one normal commit:"; bullets "$revert_direct"; }
[ -n "$revert_branch" ] && { echo "- **Prepared the revert** on a branch, but could not open the pull request or push it onto the base:"; bullets "$(printf '%s\n' "$revert_branch" | sed 's/.*/`&`/')"; }
[ -n "$forced$deleted$base_rewritten" ] && echo "- **Kept a backup** of every rewritten or deleted branch's old tip under \`refs/security-sweep/backup/...\` - nothing is lost."
echo "- **Assigned this issue** (GitHub emails the assignee) and turned the sweep run red."
echo "- Did **not** force-push, delete a branch, or merge anything for you."
echo

n=0
step() { n=$((n + 1)); printf '%s. %s\n' "$n" "$*"; }
echo "### What you need to do, in order"
echo
step "**Do not install, build or start** any branch named in this issue until the steps below are done (\`npm install\`, \`npm run dev\`, a build) - that is how the payload runs."
if [ -n "$revert_pr" ]; then
    step "**Review and merge the revert pull request(s)** above. Check its *Files changed*: it should only remove what the attacker added. The Security gate does not run on it automatically - push an empty commit to it to start the gate if you want the check."
fi
if [ -n "$revert_direct" ]; then
    step "**Check the direct revert commit(s)** above: open the commit on GitHub; it should only remove what the attacker added. If it removed something genuine: \`git revert <commit>\` and push."
fi
if [ -n "$revert_branch" ]; then
    step "**Open the pull request yourself** from the \`security/revert-...\` branch above into its base, review it, and merge it. (To let the kit do this next time: Settings > Actions > General > *Allow GitHub Actions to create and approve pull requests*.)"
fi
if [ -n "$revert_hand" ]; then
    step "**Revert by hand** with the \`git revert ...\` command given in the report below; resolve the conflicts, keep the genuine changes, push, open a pull request."
fi
if [ -n "$onbase" ] && [ -z "$revert_pr$revert_direct$revert_branch$revert_hand" ]; then
    step "**Revert the marked commits** on $(printf '%s' "$onbase" | sed 's/.*/`&`/' | tr '\n' ' ')by hand: \`git revert <commit>\` for each commit marked in the report below, then push and open a pull request."
fi
if [ -n "$merged" ]; then
    step "**Delete the rewritten head branch(es)** of the merged pull request(s) - they are merged, so not needed: \`git push origin --delete <branch>\` (the command is in the report below)."
fi
if [ -n "$base_rewritten" ]; then
    step "**Restore the rewritten base branch(es)** from their backup with the restore command in the report below, then re-apply any genuine commits pushed since:"
    bullets "$base_rewritten"
    step "**Tell everyone** who works on those branches: save your own work, then \`git fetch && git reset --hard origin/<branch>\`."
fi
if [ -n "$forced" ]; then
    step "**Force-pushed branch(es)** below: if a teammate rebased it on purpose, nothing to do. If nobody did, run the restore command given for it in the report below."
    bullets "$(printf '%s\n' "$forced" | sed 's/.*/`&`/')"
fi
if [ -n "$deleted" ]; then
    step "**Deleted branch(es)** below: if nobody meant to delete it, restore it with the command in the report below; otherwise nothing to do."
    bullets "$(printf '%s\n' "$deleted" | sed 's/.*/`&`/')"
fi
if [ -n "$manual" ]; then
    step "**Remove by hand** what the report lists under *Needs a person* (code the kit would not cut automatically), commit, push."
fi
if [ -n "$kit" ]; then
    step "**A commit changed the security kit itself**: if it was your own kit upgrade, nothing to do; otherwise revert that commit."
fi
if [ -n "$removed$revert_pr$revert_direct" ]; then
    step "**Everyone pulls** the cleaned branches (\`git pull\`) before working on them. Never push from an old clone or an old branch copy - old history can bring the code back."
fi
step "**Find who pushed it:** open https://github.com/${GH_REPO:-<org>/<repo>}/activity - it lists every push and force-push with the account that made it. Compare with the branches and commits in the report below."
step "**Lock that account out:** remove its access to the repository or organisation, revoke its tokens, and check that person's computer for malware."
step "**Rotate secrets** (GitHub tokens, npm tokens, cloud keys, passwords) on any computer that installed, built or started an infected branch."
step "**Close this issue** when all of the above is done."
echo
echo "---"
echo
echo "## Details found by the sweep"
echo
