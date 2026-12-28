// Offline [AI초안] draft builder & office-isolated idempotent ledger recorder.
import { ColawChangeError, output } from "../lib/errors.mjs";
import { recordDraftInLedger } from "../lib/idempotency.mjs";
import { executePreflightFromArgs, readChangeInputs, writeSecureJson } from "./_input.mjs";

export default async function draftTool(args) {
  const inputs = await readChangeInputs(args);
  const pf = executePreflightFromArgs(inputs, args);

  if (!pf.ok) {
    const code = pf.isolationBlocked ? "COLAW_DENIED" : "COLAW_BAD_INPUT";
    output(
      {
        status: "blocked",
        ok: false,
        error: code,
        isolationBlocked: pf.isolationBlocked,
        summary: pf.summary,
        errors: pf.errors,
        warnings: pf.warnings,
      },
      args,
    );
    throw new ColawChangeError(
      code,
      `초안 생성 차단(${pf.errors.length}건): ${pf.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
  }

  const ledgerRes = await recordDraftInLedger(args.ledger || "", pf.normalized, {
    mode: "offline-draft",
    nextStep: "",
  });

  if (args.output) {
    await writeSecureJson(args.output, {
      ...pf.normalized,
      ledgerAction: ledgerRes.action,
      duplicate: ledgerRes.duplicate,
    });
  }
  if (args["cost-output"]) {
    await writeSecureJson(args["cost-output"], pf.normalized.costEstimatePayload);
  }

  output(
    {
      status: "ok",
      schemaVersion: pf.schemaVersion,
      action: ledgerRes.action,
      created: ledgerRes.created,
      duplicate: ledgerRes.duplicate,
      ledgerPath: ledgerRes.ledgerPath,
      summary: pf.summary,
      record: ledgerRes.record,
      checklists: pf.normalized.checklists,
      costEstimatePayload: pf.normalized.costEstimatePayload,
      downstreamHandoff: pf.normalized.downstreamHandoff,
      ...(args.output ? { outputFile: args.output } : {}),
    },
    args,
  );
}
