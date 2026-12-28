// CLI tool: review — builds the explicit human review queue and optionally verifies a human approval file.
import { collectVaultSecrets, ColawPeritiaImportError, output } from "../lib/errors.mjs";
import { buildSafetyMeta } from "../lib/guard.mjs";
import { assertMutualCaseConsistency } from "../lib/local-merge.mjs";
import { buildHumanReviewQueue, verifyHumanReviewApproval } from "../lib/reconciler.mjs";
import { validateExchangeJson } from "../lib/validator.mjs";
import { parseSelection, readLocalJson, readLocalText, writeSafeJsonOutput } from "./_input.mjs";

export default async function reviewTool(args) {
  if (!args.exchange) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", "--exchange <json> 경로가 필요하다");
  }
  const rawExchange = await readLocalText(args.exchange, "페리티아 교환 JSON");
  let localCase = null;
  let localVault = null;
  let knownSecrets = [];

  if (args["local-case"]) {
    localCase = await readLocalJson(args["local-case"], "로컬 사건 JSON");
    localVault = localCase.localVault || null;
    knownSecrets = collectVaultSecrets(localVault);
  }
  if (args.vault) {
    localVault = await readLocalJson(args.vault, "로컬 볼트 JSON");
    knownSecrets = collectVaultSecrets(localVault);
  }

  const reviewApproval = args["review-approval"]
    ? await readLocalJson(args["review-approval"], "사람 검토 승인 JSON")
    : null;

  let rawExchangeCaseRef = "";
  try {
    const parsedRaw = JSON.parse(rawExchange);
    if (parsedRaw && typeof parsedRaw === "object" && typeof parsedRaw.case_ref === "string") {
      rawExchangeCaseRef = parsedRaw.case_ref;
    }
  } catch {
    // Reported by validateExchangeJson
  }

  const mutual = assertMutualCaseConsistency({
    optionsCaseRef: args["expected-case-ref"] || "",
    localCase,
    localVault,
    exchangeCaseRef: rawExchangeCaseRef,
    approvalCaseRef: reviewApproval?.caseRef || "",
    context: "review",
  });
  const expectedCaseRef = mutual.caseRef;

  const validationReport = validateExchangeJson(rawExchange, { knownSecrets, expectedCaseRef });
  const reviewQueue = buildHumanReviewQueue({ validationReport, selection: parseSelection(args) });
  const humanReview = validationReport.valid
    ? verifyHumanReviewApproval({ validationReport, reviewQueue, reviewApproval })
    : { approved: false, status: "blocked_validation", rejectedItems: [] };

  const result = {
    plugin: "colaw-peritia-import",
    schemaVersion: "1.0.0",
    command: "review",
    caseRef: validationReport.caseRef,
    payloadSha256: validationReport.actualSha256,
    valid: validationReport.valid,
    humanReview,
    reviewQueue,
    safety: buildSafetyMeta(),
  };

  if (args.output) {
    await writeSafeJsonOutput(args.output, result, knownSecrets);
  }
  output(result, args, { vaultSecrets: knownSecrets });
  if (!validationReport.valid) {
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", "검증 실패로 검토 큐 생성 차단", { alreadyPrinted: true });
  }
}
