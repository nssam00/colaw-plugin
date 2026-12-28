// Offline JSON input validation tool.
import { ColawCalcError, output } from "../lib/errors.mjs";
import { validateInput } from "../lib/preflight.mjs";

const fs = await import("node:fs/promises");

export default async function validateTool(args) {
  if (!args.input) {
    throw new ColawCalcError("COLAW_BAD_ARG", "--input <JSON 경로> 가 필요하다");
  }
  let raw;
  try {
    raw = JSON.parse(await fs.readFile(args.input, "utf8"));
  } catch (e) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `입력 JSON 읽기 실패(${args.input}): ${e.message}`);
  }
  const draftPrefixOverride = args["no-draft-prefix"] ? false : undefined;
  const res = validateInput(raw, { draftPrefixOverride });
  output(
    {
      status: "ok",
      code: res.code,
      name: res.name,
      mode: res.mode,
      draftPrefix: res.draftPrefix,
      routedFrom: res.routedFrom,
      colawBugWarnings: res.colawBugWarnings,
      fieldOpsCount: res.fieldOps.length,
    },
    args,
  );
}
