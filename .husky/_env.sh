# Sourced by every hook so they also work from GUI Git clients (VS Code,
# Fork, ...) that don't load your shell profile and therefore can't find
# node/yarn when installed through nvm, Volta or Homebrew.
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
[ -d "$HOME/.volta/bin" ] && export PATH="$HOME/.volta/bin:$PATH"
[ -d /opt/homebrew/bin ] && export PATH="/opt/homebrew/bin:$PATH"
