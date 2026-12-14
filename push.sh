#!/usr/bin/env bash
# Push current branch using MANSOOR_PAT from .env. Token never stored in git config.
set -euo pipefail
cd "$(dirname "$0")"

PAT=$(grep -E '^MANSOOR_PAT=' .env | cut -d= -f2- | tr -d "\"' \r")
[ -n "$PAT" ] || { echo "MANSOOR_PAT missing in .env" >&2; exit 1; }

# base64 | tr -d '\n' is the portable equivalent of GNU's base64 -w0 (macOS BSD base64 has no -w).
AUTH=$(printf 'x-access-token:%s' "$PAT" | base64 | tr -d '\n')
# Passed through git's environment config (git 2.31+), not `-c` on the command
# line, where any process listing would show the token.
GIT_CONFIG_COUNT=2 \
GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
GIT_CONFIG_KEY_1=http.extraHeader GIT_CONFIG_VALUE_1="Authorization: Basic $AUTH" \
  git push origin "$(git branch --show-current)" "$@"
