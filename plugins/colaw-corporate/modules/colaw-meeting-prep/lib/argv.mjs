// CLI argument parser for colaw-meeting-prep (blocks --no-draft-prefix and --save bypass flags).
import { ColawMeetingPrepError } from "./errors.mjs";

const FLAGS = new Set([
  "md",
  "resume",
  "stateless",
  "takeover",
  "keep-open",
  "include-non-officer",
]);

const VALUE_OPTIONS = new Set([
  "input",
  "compare-input",
  "case-input",
  "officers-input",
  "output",
  "change-output",
  "cost-output",
  "office-id",
  "corp-key",
  "state-ledger",
  "change-ledger",
  "stop-after",
  "from-step",
  "to-step",
  "as-of",
  "tab",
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

    if (key === "no-draft-prefix") {
      throw new ColawMeetingPrepError(
        "COLAW_DENIED",
        "[AI초안] 가드 우회 옵션(--no-draft-prefix)은 금지된다",
        { code: "AI_DRAFT_GUARD_VIOLATION" },
      );
    }
    if (key === "save") {
      throw new ColawMeetingPrepError(
        "COLAW_DENIED",
        "실제 코로 저장 옵션(--save)은 이번 범위에서 금지된다(LIVE_COLAW_SAVE_BLOCKED)",
        { code: "LIVE_COLAW_SAVE_BLOCKED" },
      );
    }

    if (FLAGS.has(key) && inlineVal === undefined) {
      out[key] = true;
      continue;
    }
    if (!VALUE_OPTIONS.has(key)) {
      throw new ColawMeetingPrepError("COLAW_BAD_ARG", `알 수 없는 옵션: --${key}`);
    }
    const val = inlineVal !== undefined ? inlineVal : argv[++i];
    if (val === undefined) {
      throw new ColawMeetingPrepError("COLAW_BAD_ARG", `--${key} 값이 없다`);
    }
    out[key] = val;
  }
  return out;
}
