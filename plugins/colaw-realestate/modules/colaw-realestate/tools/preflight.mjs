import { maskPii, printJson } from "../lib/errors.mjs";
import { writePrivateLocalFile } from "../lib/fs-safe.mjs";
import { formatPreflightMarkdown, runRealEstatePreflight } from "../lib/preflight.mjs";
import { extractCommonOptions, loadCombinedInputs } from "./_input.mjs";

export default async function preflightTool(opts = {}) {
  const raw = await loadCombinedInputs(opts);
  const common = extractCommonOptions(opts);
  const plan = await runRealEstatePreflight(raw, common);

  if (typeof opts.output === "string" && opts.output) {
    await writePrivateLocalFile(opts.output, `${JSON.stringify(maskPii(plan), null, 2)}\n`, { label: "--output" });
  }
  if (typeof opts["cost-output"] === "string" && opts["cost-output"]) {
    await writePrivateLocalFile(
      opts["cost-output"],
      `${JSON.stringify(maskPii(plan.costCalcPayload), null, 2)}\n`,
      { label: "--cost-output" },
    );
  }

  if (opts.md) {
    process.stdout.write(formatPreflightMarkdown(plan));
  } else {
    printJson(plan);
  }
  return plan;
}
