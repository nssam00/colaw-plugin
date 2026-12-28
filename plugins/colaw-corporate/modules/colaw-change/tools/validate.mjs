// Offline validation tool for colaw-change.
import { ColawChangeError, output } from "../lib/errors.mjs";
import { executePreflightFromArgs, readChangeInputs } from "./_input.mjs";

export default async function validateTool(args) {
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
