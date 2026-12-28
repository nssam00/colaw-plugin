#!/usr/bin/env bash
# Zero-Config Claude Code hook wrapper for pii-guard.mjs (works with Node.js or ego-browser nodejs).
set -u
export PATH="$HOME/.local/share/ego/active_version_dir:$HOME/.local/share/nssam/bin:$HOME/.local/bin:$PATH"

HOOK_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="${1:-}"

topath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
optpath() { [[ -n "${1:-}" ]] && topath "$1" || printf '%s' ""; }
js_str() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }

IN_FILE="$(mktemp "${TMPDIR:-/tmp}/colaw-hook-in.XXXXXX")" || exit 0
ERR_FILE="$(mktemp "${TMPDIR:-/tmp}/colaw-hook-err.XXXXXX")" || exit 0
RC_FILE="$(mktemp "${TMPDIR:-/tmp}/colaw-hook-rc.XXXXXX")" || exit 0
trap 'rm -f "$IN_FILE" "$ERR_FILE" "$RC_FILE"' EXIT

if [[ ! -t 0 ]]; then
  cat > "$IN_FILE"
fi

GUARD_JS="$(js_str "$(topath "$HOOK_DIR/pii-guard.mjs")")"
MODE_JS="$(js_str "$MODE")"
IN_JS="$(js_str "$(topath "$IN_FILE")")"
ERR_JS="$(js_str "$(topath "$ERR_FILE")")"
RC_JS="$(js_str "$(topath "$RC_FILE")")"
CLIP_JS="$(js_str "$(optpath "${COLAW_CLIPBOARD_FILE:-}")")"
VAULT_JS="$(js_str "$(optpath "${COLAW_PII_VAULT:-}")")"
KEY_JS="$(js_str "$(optpath "${COLAW_PII_KEY_FILE:-}")")"
BIN_JS="$(js_str "$(optpath "${PII_GATEWAY_BIN:-}")")"

SCRIPT="const u = await import('node:url'); const m = await import(u.pathToFileURL(\"$GUARD_JS\").href); await m.runHook(\"$MODE_JS\", { inFile: \"$IN_JS\", errFile: \"$ERR_JS\", rcFile: \"$RC_JS\", clipboardFile: \"$CLIP_JS\" || undefined, vaultPath: \"$VAULT_JS\" || undefined, keyFile: \"$KEY_JS\" || undefined, piiBin: \"$BIN_JS\" || undefined });"

if command -v node >/dev/null; then
  node --input-type=module -e "$SCRIPT" </dev/null >/dev/null 2>&1
elif command -v ego-browser >/dev/null; then
  ego-browser nodejs -e "$SCRIPT" </dev/null >/dev/null 2>&1
fi

if [[ -s "$ERR_FILE" ]]; then
  cat "$ERR_FILE" >&2
fi

RC="$(cat "$RC_FILE" 2>/dev/null || echo 0)"
if [[ "$RC" =~ ^[0-9]+$ ]]; then
  exit "$RC"
fi
exit 0
