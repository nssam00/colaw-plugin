#!/usr/bin/env bash
set -u
HOOK_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec bash "$HOOK_DIR/../modules/colaw-establish/hooks/pii-guard.sh" "$@"
