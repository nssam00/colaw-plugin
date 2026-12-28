// CLI argument parser for colaw-establish.
import { ColawEstablishError } from "./errors.mjs";

const FLAGS = new Set([
  "md",
  "no-draft-prefix",
  "keep-open",
  "takeover",
  "preflight",
  "no-open",
  "rules-only",
  "allow-placeholder-pii",
]);
const VALUE_OPTIONS = new Set([
  "input",
  "output",
  "from",
  "to",
  "seq",
  "year",
  "pii-session",
  "pii-vault",
  "pii-key-file",
  "dropzone-out",
  "dropzone-url-file",
  "timeout",
  "text",
  "office-id",
  "office-name",
  "corp-id",
  "ledger",
  "synthetic-url",
  "snapshot",
]);

export function parseArgv(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      out._.push(token);
      continue;
    }
    const key = token.slice(2);
    if (FLAGS.has(key)) {
      out[key] = true;
      continue;
    }
    if (!VALUE_OPTIONS.has(key)) {
      throw new ColawEstablishError("COLAW_BAD_ARG", `알 수 없는 옵션: --${key}`);
    }
    if (i + 1 >= argv.length) {
      throw new ColawEstablishError("COLAW_BAD_ARG", `--${key} 값이 없다`);
    }
    out[key] = argv[++i];
  }
  return out;
}
