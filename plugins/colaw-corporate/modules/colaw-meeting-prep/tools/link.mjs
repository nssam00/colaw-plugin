// Link a ready meeting-prep plan into the colaw-change (NSM-14106) office-isolated ledger.
import { output } from "../lib/errors.mjs";
import { guardLiveColawSaveBlocked, guardNoDraftPrefixBypass } from "../lib/guard.mjs";
import { runMeetingPrepPipeline } from "../lib/wizard-bridge.mjs";
import { readMeetingInputs, writeSecureJson } from "./_input.mjs";

export default async function linkTool(args) {
  guardLiveColawSaveBlocked({ save: Boolean(args.save) });
  guardNoDraftPrefixBypass(args);
  const inputs = await readMeetingInputs(args);
  const res = await runMeetingPrepPipeline(inputs, {
    expectedOfficeId: args["office-id"] || "",
    expectedCorpKey: args["corp-key"] || "",
    asOfDate: args["as-of"] || "",
    stateLedgerPath: args["state-ledger"] || "",
    changeLedgerPath: args["change-ledger"] || "",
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

  output(
    {
      status: res.status,
      action: res.action,
      duplicate: res.duplicate,
      created: res.created,
      resumed: res.resumed,
      meetingPrepKey: res.plan.meetingPrepKey,
      changeIdempotencyKey: res.plan.changeHandoff.idempotencyKey,
      draftTitle: res.plan.changeHandoff.draftTitle,
      changeLinkResult: res.changeLinkResult,
      stateLedgerPath: res.stateLedgerPath,
      safety: res.safety,
    },
    args,
  );
}
