import { runOfflineDraftPipeline } from "../lib/eform-runner.mjs";
import { maskPii, printJson } from "../lib/errors.mjs";
import { writePrivateLocalFile } from "../lib/fs-safe.mjs";
import { extractCommonOptions, loadCombinedInputs } from "./_input.mjs";

export default async function draftTool(opts = {}) {
  const raw = await loadCombinedInputs(opts);
  const common = extractCommonOptions(opts);
  const res = await runOfflineDraftPipeline(raw, {
    ...common,
    stopAfter: typeof opts["stop-after"] === "string" ? opts["stop-after"] : "",
  });

  if (typeof opts.output === "string" && opts.output) {
    await writePrivateLocalFile(opts.output, `${JSON.stringify(maskPii(res.plan), null, 2)}\n`, { label: "--output" });
  }
  if (typeof opts["cost-output"] === "string" && opts["cost-output"]) {
    await writePrivateLocalFile(
      opts["cost-output"],
      `${JSON.stringify(maskPii(res.plan.costCalcPayload), null, 2)}\n`,
      { label: "--cost-output" },
    );
  }

  if (opts.md) {
    process.stdout.write(
      `# 오프라인 초안 파이프라인 결과\n\n- **action**: \`${res.action}\`\n- **draftTitle**: ${res.plan.draftTitle}\n- **idempotencyKey**: \`${res.plan.idempotencyKey}\`\n- **duplicate**: ${res.duplicate}\n- **resumed**: ${res.resumed}\n- **completedStages**: ${res.completedStages.join(" -> ")}\n- **nextStage**: ${res.nextStage || "(완료)"}\n- **savedToLiveColaw**: false\n`,
    );
  } else {
    printJson(res);
  }
  return res;
}
