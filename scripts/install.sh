#!/usr/bin/env bash
# One-shot installer for dsh-session-html-export.
#
# Usage:  ./install.sh [profile]      (default profile: web)
#
# The remove+add dance is deliberate: pnpm snapshots file: dependencies and
# skips "already up to date" packages, so a plain re-add would NOT refresh a
# changed local directory. Removing first always reinstalls the current code.
set -euo pipefail

PROFILE="${1:-web}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "error: pnpm not found on PATH — run: corepack enable pnpm" >&2
  exit 1
fi

echo "== installing dsh-session-html-export into profile '$PROFILE' from:"
echo "   $DIR"

# `dsh plugin` is the pnpm forwarder; npx bypasses any personal `dsh` alias.
npx --yes @deepseek-ai/dsh plugin --profile "$PROFILE" remove dsh-session-html-export >/dev/null 2>&1 || true
npx --yes @deepseek-ai/dsh plugin --profile "$PROFILE" add "file:$DIR"

echo
echo "Installed. Restart the harness to take effect:"
echo "  dsh web        # (or: dsh --profile $PROFILE ...)"
