// Offline preflight pipeline: normalize, verify required fields, isolation, schedule/term conflicts, and idempotency.
import { ColawCaseError, output } from "../lib/errors.mjs";
import { runPreflight } from "../lib/preflight.mjs";
import { readCaseInput, writeSecureJson } from "./_input.mjs";

export default async function preflightTool(args) {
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
        fixes: pf.fixes,
      },
      args,
    );
    throw new ColawCaseError(
      code,
      `preflight 차단(${pf.errors.length}건): ${pf.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
  }

  if (args.output) {
    await writeSecureJson(args.output, pf.normalized);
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
      normalized: pf.normalized,
      ...(args.output ? { outputFile: args.output } : {}),
    },
    args,
  );
}
