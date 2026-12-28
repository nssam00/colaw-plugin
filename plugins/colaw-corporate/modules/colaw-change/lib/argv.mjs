// CLI argument parser for colaw-change.
import { ColawChangeError } from "./errors.mjs";

const FLAGS = new Set([
  "md",
  "save",
  "no-draft-prefix",
  "takeover",
  "keep-open",
  "strict",
]);

const VALUE_OPTIONS = new Set([
  "input",
  "case-input",
  "officers-input",
  "output",
  "cost-output",
  "office-id",
  "corp-key",
  "ledger",
  "reason",
  "query",
  "tab",
  "from-step",
  "to-step",
  "as-of",
  "set",
]);

/**
 * Parse a `key=value` CLI override pair.
 */
export function parseSetPair(raw) {
  const s = String(raw ?? "");
  const eq = s.indexOf("=");
  if (eq <= 0) {
    throw new ColawChangeError("COLAW_BAD_ARG", `--set 인자는 key=value 형식이어야 한다: ${s}`);
  }
  return { key: s.slice(0, eq).trim(), value: s.slice(eq + 1).trim() };
}

/**
 * Parse CLI argv tokens into flags, options, and positional args.
 */
export function parseArgv(argv) {
  const out = { _: [], set: {} };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      out._.push(token);
      continue;
    }
    const eqIdx = token.indexOf("=");
    const key = eqIdx !== -1 ? token.slice(2, eqIdx) : token.slice(2);
    const inlineVal = eqIdx !== -1 ? token.slice(eqIdx + 1) : undefined;

    if (FLAGS.has(key) && inlineVal === undefined) {
      out[key] = true;
      continue;
    }
    if (!VALUE_OPTIONS.has(key)) {
      throw new ColawChangeError("COLAW_BAD_ARG", `알 수 없는 옵션: --${key}`);
    }
    const val = inlineVal !== undefined ? inlineVal : argv[++i];
    if (val === undefined) {
      throw new ColawChangeError("COLAW_BAD_ARG", `--${key} 값이 없다`);
    }
    if (key === "set") {
      const pair = parseSetPair(val);
      out.set[pair.key] = pair.value;
    } else {
      out[key] = val;
    }
  }
  return out;
}
