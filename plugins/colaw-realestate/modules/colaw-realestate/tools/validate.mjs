import { printJson } from "../lib/errors.mjs";
import { validateDraftPlan } from "../lib/preflight.mjs";
import { readJsonFile } from "./_input.mjs";

export default async function validateTool(opts = {}) {
  const doc = await readJsonFile(opts.input, "--input");
  const result = validateDraftPlan(doc);
  if (opts.md) {
    const detail = result.regType === "mortgage_setup"
      ? `- **채권최고액**: ${result.maxClaimAmount.toLocaleString("en-US")}원\n- **채무자**: ${result.debtors.join(", ")}\n- **근저당권자**: ${result.creditors.join(", ")}\n- **설정자(소유자)**: ${result.obligors.join(", ")}`
      : `- **targetRanks**: ${result.targetRanks.join(", ")}`;
    process.stdout.write(
      `# 초안 계획 검증 통과\n\n- **schemaVersion**: \`${result.schemaVersion}\`\n- **regType**: \`${result.regType}\`\n- **idempotencyKey**: \`${result.idempotencyKey}\`\n- **draftTitle**: ${result.draftTitle}\n${detail}\n- **colawCalcCode**: \`${result.colawCalcCode}\`\n`,
    );
  } else {
    printJson(result);
  }
  return result;
}
