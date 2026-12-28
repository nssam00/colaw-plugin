// Offline [AI초안] draft package builder & idempotent office-isolated ledger recorder.
import { ColawCaseError, output } from "../lib/errors.mjs";
import { recordDraftInLedger } from "../lib/idempotency.mjs";
import { runPreflight } from "../lib/preflight.mjs";
import { readCaseInput, writeSecureJson } from "./_input.mjs";

export default async function draftTool(args) {
  const raw = await readCaseInput(args);
  const draftPrefixOverride = args["no-draft-prefix"] ? false : undefined;
  const pf = runPreflight(raw, {
    draftPrefixOverride,
    expectedOfficeId: args["office-id"] || "",
    expectedCorpKey: args["corp-key"] || "",
    ledgerPath: args.ledger || "",
  });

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
    throw new ColawCaseError(
      code,
      `초안 생성 차단(${pf.errors.length}건): ${pf.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
  }

  const ledgerRes = await recordDraftInLedger(args.ledger || "", pf.normalized, {
    mode: "offline-draft",
  });

  if (args.output) {
    await writeSecureJson(args.output, {
      ...pf.normalized,
      ledgerAction: ledgerRes.action,
      duplicate: ledgerRes.duplicate,
    });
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
      downstreamHandoff: pf.normalized.downstreamHandoff,
      ...(args.output ? { outputFile: args.output } : {}),
    },
    args,
  );
}
