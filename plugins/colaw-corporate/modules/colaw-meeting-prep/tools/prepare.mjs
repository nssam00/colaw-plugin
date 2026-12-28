// Resumable idempotent 5-stage meeting-prep pipeline & optional NSM-14106 ledger link.
import { output } from "../lib/errors.mjs";
import { guardLiveColawSaveBlocked, guardNoDraftPrefixBypass } from "../lib/guard.mjs";
import { runMeetingPrepPipeline } from "../lib/wizard-bridge.mjs";
import { readMeetingInputs, writeSecureJson } from "./_input.mjs";

export default async function prepareTool(args) {
  guardLiveColawSaveBlocked({ save: Boolean(args.save) });
  guardNoDraftPrefixBypass(args);
  const inputs = await readMeetingInputs(args);
  const res = await runMeetingPrepPipeline(inputs, {
    expectedOfficeId: args["office-id"] || "",
    expectedCorpKey: args["corp-key"] || "",
    asOfDate: args["as-of"] || "",
    stateLedgerPath: args["state-ledger"] || "",
    changeLedgerPath: args["change-ledger"] || "",
    stopAfter: args["stop-after"] || "",
    resume: Boolean(args.resume),
    stateless: Boolean(args.stateless),
  });

  if (args.output) {
    await writeSecureJson(args.output, res.plan);
  }
  if (args["change-output"]) {
    await writeSecureJson(args["change-output"], res.plan.changeHandoff.changeDraftInput);
  }
  if (args["cost-output"]) {
    await writeSecureJson(args["cost-output"], res.plan.changeHandoff.costEstimatePayload);
  }

  output(args.md ? res.plan : res, args);
}
