// CLI argument parser for colaw-officers.
import { ColawOfficersError } from "./errors.mjs";

const FLAGS = new Set([
  "md",
  "takeover",
  "keep-open",
  "include-normal",
  "stateless",
  "audit-only",
]);

const VALUE_OPTIONS = new Set([
  "input",
  "colaw",
  "registry",
  "output",
  "as-of",
  "office-id",
  "corp-key",
  "corp-reg-no",
  "company-name",
  "month",
  "window-days",
  "fiscal-month",
  "term-years",
  "agm-date",
  "query",
  "page",
  "size",
  "state-dir",
  "format",
  "office-name",
  "contact-note",
]);

export function parseArgv(argv) {
  const out = { _: [] };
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
      throw new ColawOfficersError("COLAW_BAD_ARG", `알 수 없는 옵션: --${key}`);
    }
    const val = inlineVal !== undefined ? inlineVal : argv[++i];
    if (val === undefined) {
      throw new ColawOfficersError("COLAW_BAD_ARG", `--${key} 값이 없다`);
    }
    out[key] = val;
  }
  return out;
}
