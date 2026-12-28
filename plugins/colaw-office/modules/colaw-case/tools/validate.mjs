// Offline validation tool for colaw-case.
import { ColawCaseError, output } from "../lib/errors.mjs";
import { runPreflight } from "../lib/preflight.mjs";
import { readCaseInput } from "./_input.mjs";

export default async function validateTool(args) {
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
      `사전 검증 실패(${pf.errors.length}건): ${pf.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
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
    },
    args,
  );
}
