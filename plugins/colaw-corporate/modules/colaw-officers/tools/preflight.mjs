// Offline preflight validation for colaw-officers inputs.
import { ColawOfficersError, output } from "../lib/errors.mjs";
import { reconcileOfficers } from "../lib/reconciler.mjs";
import { validateReconcileSchema } from "../lib/schema.mjs";
import { buildReconcileOptions, loadInputSources, writeMaskedJson } from "./_io.mjs";

export default async function preflight(args) {
  if (args["fiscal-month"] !== undefined) {
    const fm = Number(args["fiscal-month"]);
    if (!Number.isInteger(fm) || fm < 1 || fm > 12) {
      throw new ColawOfficersError("COLAW_BAD_ARG", `--fiscal-month 는 1~12 정수여야 한다: ${args["fiscal-month"]}`);
    }
  }
  if (args["term-years"] !== undefined) {
    const ty = Number(args["term-years"]);
    if (!Number.isInteger(ty) || ty < 1 || ty > 3) {
      throw new ColawOfficersError("COLAW_BAD_ARG", `--term-years 는 1~3 정수여야 한다: ${args["term-years"]}`);
    }
  }

  const { bundle, colaw, registry } = await loadInputSources(args);
  const preview = await reconcileOfficers(
    bundle,
    buildReconcileOptions(args, {
      ...(colaw !== undefined ? { colaw } : {}),
      ...(registry !== undefined ? { registry } : {}),
      stateless: true,
    }),
  );
  const schemaCheck = validateReconcileSchema(preview);

  const result = {
    status: "ready",
    preflight: true,
    schemaCheck,
    officeId: preview.officeId,
    corpKey: preview.corpKey,
    companyName: preview.companyName,
    corpRegNo: preview.corpRegNo,
    asOfDate: preview.asOfDate,
    targetMonth: preview.targetMonth,
    summary: preview.summary,
    warnings: preview.warnings,
    safety: preview.safety,
  };

  if (args.output) {
    await writeMaskedJson(args.output, preview);
    result.outputFile = args.output;
  }

  output(result, args);
}
