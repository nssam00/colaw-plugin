// CLI argument parser for colaw-registry.
import { ColawRegistryError } from "./errors.mjs";

const FLAGS = new Set([
  "md",
  "takeover",
  "keep-open",
  "confirm-paid",
  "include-cancelled",
  "raw-text",
  "watch",
]);

const VALUE_OPTIONS = new Set([
  "input",
  "output",
  "before",
  "after",
  "before-text",
  "after-text",
  "before-date",
  "after-date",
  "text",
  "kind",
  "mode",
  "target",
  "query",
  "seq",
  "page",
  "size",
  "as-of",
  "confirm-paid-token",
  "set",
]);

export function parseSetPair(raw) {
  const s = String(raw ?? "");
  const eq = s.indexOf("=");
  if (eq <= 0) {
    throw new ColawRegistryError("COLAW_BAD_ARG", `--set 인자는 key=value 형식이어야 한다: ${s}`);
  }
  return { key: s.slice(0, eq).trim(), value: s.slice(eq + 1).trim() };
}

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
      throw new ColawRegistryError("COLAW_BAD_ARG", `알 수 없는 옵션: --${key}`);
    }
    const val = inlineVal !== undefined ? inlineVal : argv[++i];
    if (val === undefined) {
      throw new ColawRegistryError("COLAW_BAD_ARG", `--${key} 값이 없다`);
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
