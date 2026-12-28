// colaw-corp-compare compare — generate full corporation field/officer/shareholder/articles comparison report.
import { compareCorporation } from "../lib/comparator.mjs";
import { output } from "../lib/errors.mjs";
import { buildCompareOptions, loadBundle, writeMaskedJson } from "./_input.mjs";

export default async function runCompare(args) {
  const bundle = await loadBundle(args);
  const opts = buildCompareOptions(args);
  const result = await compareCorporation(bundle, opts);
  if (args.output) await writeMaskedJson(args.output, result);
  output(result, args);
}
