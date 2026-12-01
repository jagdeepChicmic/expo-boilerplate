#!/bin/sh
# Run the security checks on a working tree: the tripwire first (shell only,
# never runs code from the tree), then the obfuscation scanner.
#
#   sh scripts/security/check.sh [repo-dir]
#
# Used by the git hooks (Husky, .githooks/, lefthook or simple-git-hooks) and
# by `security:check` in package.json. Works with any package manager: it
# needs only sh, grep, awk, perl and node.

set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT="${1:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"

# Git clients with a window (GitHub Desktop, SourceTree, the VS Code Git panel)
# run hooks without your shell profile, so node installed by a version
# manager is not on PATH. Look where they put it.
find_node() {
    command -v node >/dev/null 2>&1 && return 0
    dirs="${SECURITY_NODE_DIRS-$HOME/.volta/bin
$HOME/.local/share/fnm/aliases/default/bin
$HOME/.fnm/aliases/default/bin
$HOME/.asdf/shims
$HOME/.local/share/mise/shims
$HOME/.nodenv/shims
/opt/homebrew/bin
/usr/local/bin}"
    nvm="${NVM_DIR:-$HOME/.nvm}/versions/node"
    if [ -d "$nvm" ]; then
        alias=$(cat "${NVM_DIR:-$HOME/.nvm}/alias/default" 2>/dev/null || true)
        dirs="$dirs
$(ls -d "$nvm/v${alias#v}"*/bin 2>/dev/null | tail -1)
$(ls -d "$nvm"/v*/bin 2>/dev/null | tail -1)"
    fi
    while IFS= read -r d; do
        if [ -n "$d" ] && [ -x "$d/node" ]; then
            PATH="$d:$PATH"; export PATH
            return 0
        fi
    done <<EOF
$dirs
EOF
    return 1
}

sh "$HERE/tripwire.sh" "$ROOT"

if ! find_node; then
    cat >&2 <<'EOF'

security check: BLOCKED - node was not found, so the obfuscation scanner could not run.
  Git clients with a window do not load your shell profile. Either commit from a
  terminal, or make node visible to git hooks:
    Husky:  put  export PATH="<folder with node>:$PATH"  in ~/.config/husky/init.sh
    other:  install node where it is always found (e.g. Homebrew, or the nodejs.org installer)
  Find the folder with:  dirname "$(command -v node)"   (in a terminal)
EOF
    exit 1
fi
(cd "$ROOT" && node "$HERE/obfuscateScan.mjs" --quiet)
