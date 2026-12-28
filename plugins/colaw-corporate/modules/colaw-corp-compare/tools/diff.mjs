// colaw-corp-compare diff — focused before/after comparison table and officer expiry list.
import { compareCorporation } from "../lib/comparator.mjs";
import { output } from "../lib/errors.mjs";
import { buildCompareOptions, loadBundle, writeMaskedJson } from "./_input.mjs";

export default async function runDiff(args) {
  const bundle = await loadBundle(args);
  const opts = buildCompareOptions(args);
  const full = await compareCorporation(bundle, opts);
  const result = {
    schemaVersion: full.schemaVersion,
    plugin: full.plugin,
    officeId: full.officeId,
    corpKey: full.corpKey,
    companyName: full.companyName,
    corpRegNo: full.corpRegNo,
    asOfDate: full.asOfDate,
    round: full.round,
    idempotencyKey: full.idempotencyKey,
    isolation: full.isolation,
    hasProposedChanges: full.summary.hasProposedChanges,
    beforeAfterTable: full.beforeAfterTable,
    suggestedOfficerChanges: full.suggestedOfficerChanges,
    officerExpiryList: full.officerExpiryList,
    organMismatches: full.organMismatches,
    userConfirmations: full.userConfirmations,
    safety: full.safety,
  };
  if (args.output) await writeMaskedJson(args.output, result);
  output(result, args);
}
