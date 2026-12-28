// Generate Week 1 colaw-calc G3001 (임원변경) compatible cost estimation payload offline.
import { ColawChangeError, output } from "../lib/errors.mjs";
import { executePreflightFromArgs, readChangeInputs, writeSecureJson } from "./_input.mjs";

export default async function costPayloadTool(args) {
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
      },
      args,
    );
    throw new ColawChangeError(
      code,
      `비용 연계 페이로드 생성 차단(${pf.errors.length}건): ${pf.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
  }

  const payload = pf.normalized.costEstimatePayload;
  const outPath = args["cost-output"] || args.output;
  if (outPath) {
    await writeSecureJson(outPath, payload);
  }

  output(
    {
      status: "ok",
      officeId: pf.normalized.officeId,
      corpKey: pf.normalized.corpKey,
      idempotencyKey: pf.normalized.idempotencyKey,
      ...payload,
      ...(outPath ? { outputFile: outPath } : {}),
    },
    args,
  );
}
