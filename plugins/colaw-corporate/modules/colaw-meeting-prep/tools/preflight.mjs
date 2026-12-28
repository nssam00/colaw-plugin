// Offline preflight: validate inputs, isolation, reused keys, agenda/organ mismatches, and NSM-14106 readiness.
import { output } from "../lib/errors.mjs";
import { guardNoDraftPrefixBypass } from "../lib/guard.mjs";
import { buildMeetingPrepPlan } from "../lib/planner.mjs";
import { readMeetingInputs, writeSecureJson } from "./_input.mjs";

export default async function preflightTool(args) {
  guardNoDraftPrefixBypass(args);
  const inputs = await readMeetingInputs(args);
  const plan = await buildMeetingPrepPlan(inputs, {
    expectedOfficeId: args["office-id"] || "",
    expectedCorpKey: args["corp-key"] || "",
    asOfDate: args["as-of"] || "",
    changeLedgerPath: args["change-ledger"] || "",
  });

  if (args.output) {
    await writeSecureJson(args.output, plan);
  }
  if (args["change-output"]) {
    await writeSecureJson(args["change-output"], plan.changeHandoff.changeDraftInput);
  }
  if (args["cost-output"]) {
    await writeSecureJson(args["cost-output"], plan.changeHandoff.costEstimatePayload);
  }

  output(plan, args);
}
