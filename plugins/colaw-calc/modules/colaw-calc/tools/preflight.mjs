// Offline preflight pipeline: region/tax/bond assessment, §8.3 bug routing/warnings, and normalized JSON output.
import { ColawCalcError, output } from "../lib/errors.mjs";
import { runPreflight } from "../lib/preflight.mjs";

const fs = await import("node:fs/promises");
const path = await import("node:path");

export default async function preflightTool(args) {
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
  const pf = runPreflight(raw, { draftPrefixOverride });

  if (args.output) {
    const outPayload = {
      code: pf.code,
      draftPrefix: pf.draftPrefix,
      draft: pf.draft,
      ...(pf.mode === "preset" ? { input: pf.normalizedInput } : { fields: pf.normalizedInput }),
    };
    await fs.mkdir(path.dirname(args.output), { recursive: true, mode: 0o700 });
    await fs.writeFile(args.output, JSON.stringify(outPayload, null, 2) + "\n", { mode: 0o600 });
    await fs.chmod(args.output, 0o600).catch(() => {});
  }

  output(
    {
      status: "ok",
      code: pf.code,
      name: pf.name,
      tab: pf.tab,
      category: pf.category,
      mode: pf.mode,
      draftPrefix: pf.draftPrefix,
      draft: pf.draft,
      routedFrom: pf.routedFrom,
      regions: pf.regions,
      oldRegions: pf.oldRegions,
      normalizedInput: pf.normalizedInput,
      colawBugWarnings: pf.colawBugWarnings,
      ...(args.output ? { outputFile: args.output } : {}),
    },
    args,
  );
}
