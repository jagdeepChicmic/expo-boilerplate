#!/bin/sh
# Scan staged changes for secrets. gitleaks is a Go binary (not an npm
# package), so a missing install only warns locally - CI still enforces it.
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks git --pre-commit --staged --redact --no-banner
else
  echo "⚠ gitleaks is not installed - skipping the local secret scan."
  echo "  Install it with: brew install gitleaks  (CI will still scan.)"
fi
