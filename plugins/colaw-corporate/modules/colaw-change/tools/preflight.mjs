// Offline preflight pipeline: normalize, verify required fields, governance/organ/term/2-week rules, and idempotency.
import { ColawChangeError, output } from "../lib/errors.mjs";
import { executePreflightFromArgs, readChangeInputs, writeSecureJson } from "./_input.mjs";

export default async function preflightTool(args) {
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
        fixes: pf.fixes,
      },
      args,
    );
    throw new ColawChangeError(
      code,
      `preflight 차단(${pf.errors.length}건): ${pf.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
  }

  if (args.output) {
    await writeSecureJson(args.output, pf.normalized);
  }
  if (args["cost-output"]) {
    await writeSecureJson(args["cost-output"], pf.normalized.costEstimatePayload);
  }

  output(
    {
      status: "ok",
      ok: true,
      schemaVersion: pf.schemaVersion,
      summary: pf.summary,
      warnings: pf.warnings,
      fixes: pf.fixes,
      idempotency: pf.idempotency,
      checklists: pf.normalized.checklists,
      costEstimatePayload: pf.normalized.costEstimatePayload,
      downstreamHandoff: pf.normalized.downstreamHandoff,
      normalized: pf.normalized,
      ...(args.output ? { outputFile: args.output } : {}),
      ...(args["cost-output"] ? { costOutputFile: args["cost-output"] } : {}),
    },
    args,
  );
}
