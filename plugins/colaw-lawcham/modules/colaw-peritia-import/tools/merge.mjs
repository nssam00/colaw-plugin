// CLI tool: merge — case-scoped local-only placeholder merge (requires human approval; stdout NEVER contains raw PII).
import { collectVaultSecrets, ColawPeritiaImportError, output } from "../lib/errors.mjs";
import { buildSafetyMeta } from "../lib/guard.mjs";
import { assertMutualCaseConsistency, mergeDocumentPlaceholdersLocal, writeLocalMergedFile } from "../lib/local-merge.mjs";
import { buildHumanReviewQueue, verifyHumanReviewApproval } from "../lib/reconciler.mjs";
import { appendAuditEntry } from "../lib/state.mjs";
import { validateExchangeJson } from "../lib/validator.mjs";
import { parseSelection, readLocalJson, readLocalText, writeSafeJsonOutput } from "./_input.mjs";

export default async function mergeTool(args) {
  if (!args.exchange) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", "--exchange <json> 경로가 필요하다");
  }
  if (!args.vault && !args["local-case"]) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", "--vault 또는 --local-case 경로가 필요하다");
  }
  if (!args["review-approval"]) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", "로컬 병합에는 사람 검토 승인(--review-approval <json>)이 필수다");
  }

  const rawExchange = await readLocalText(args.exchange, "페리티아 교환 JSON");
  const localCase = args["local-case"] ? await readLocalJson(args["local-case"], "로컬 사건 JSON") : null;
  const localVault = args.vault ? await readLocalJson(args.vault, "로컬 볼트 JSON") : localCase.localVault;
  const reviewApproval = await readLocalJson(args["review-approval"], "사람 검토 승인 JSON");
  const vaultSecrets = collectVaultSecrets(localVault);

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
    optionsOfficeId: args["office-id"] || "",
    optionsCaseRef: args["expected-case-ref"] || "",
    localCase,
    localVault,
    exchangeCaseRef: rawExchangeCaseRef,
    approvalCaseRef: reviewApproval?.caseRef || "",
    context: "merge",
  });
  const expectedOfficeId = mutual.officeId;
  const expectedCorpKey = mutual.corpKey;
  const expectedCaseRef = mutual.caseRef;

  const validationReport = validateExchangeJson(rawExchange, { knownSecrets: vaultSecrets, expectedCaseRef });
  if (!validationReport.valid) {
    output(
      { plugin: "colaw-peritia-import", command: "merge", status: "blocked_validation", violations: validationReport.violations, safety: buildSafetyMeta() },
      args,
      { vaultSecrets },
    );
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", "검증 실패로 병합 차단", { alreadyPrinted: true });
  }

  const reviewQueue = buildHumanReviewQueue({ validationReport, selection: parseSelection(args) });
  const humanReview = verifyHumanReviewApproval({ validationReport, reviewQueue, reviewApproval });
  if (!humanReview.approved) {
    output(
      { plugin: "colaw-peritia-import", command: "merge", status: humanReview.status, humanReview, safety: buildSafetyMeta() },
      args,
      { vaultSecrets },
    );
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", "사람 검토 미승인/보류 패키지로 병합 차단", { alreadyPrinted: true });
  }

  const mergeOut = mergeDocumentPlaceholdersLocal({
    exchangePkg: validationReport.package,
    localVault,
    localCase,
    approvedDocKinds: humanReview.approvedDocKinds,
    approvedOfficerTokens: humanReview.approvedOfficerTokens,
    expectedOfficeId,
    expectedCorpKey,
    expectedCaseRef,
    approvalCaseRef: reviewApproval?.caseRef || "",
  });

  let localFileMeta = null;
  if (args["local-merge-output"]) {
    if (!args["allow-local-merge-write"]) {
      throw new ColawPeritiaImportError(
        "COLAW_BAD_ARG",
        "로컬 병합 파일 저장 시 --allow-local-merge-write 플래그가 필요하다(공개/SEO 경로는 항상 차단)",
      );
    }
    localFileMeta = await writeLocalMergedFile(
      args["local-merge-output"],
      mergeOut.localMergedDocuments,
      mergeOut.safeSummary.localBoundary,
    );
  }

  if (!args.stateless) {
    await appendAuditEntry(
      args.ledger,
      {
        officeId: expectedOfficeId || "default",
        caseRef: validationReport.caseRef,
        payloadSha256: validationReport.actualSha256,
        action: "merge",
        status: "merged_local_only",
        humanReviewStatus: humanReview.status,
        approvedDocKinds: humanReview.approvedDocKinds,
        approvedOfficerTokens: humanReview.approvedOfficerTokens,
        blockedCodes: humanReview.rejectedItems.map((r) => r.code),
        autoApplied: false,
      },
      vaultSecrets,
    );
  }

  const result = {
    plugin: "colaw-peritia-import",
    schemaVersion: "1.0.0",
    command: "merge",
    status: "merged_local_only",
    localMergeSummary: mergeOut.safeSummary,
    localFileWritten: Boolean(localFileMeta),
    localFileMode: localFileMeta?.mode || null,
    humanReview,
    safety: buildSafetyMeta(),
  };
  if (args.output) {
    await writeSafeJsonOutput(args.output, result, vaultSecrets);
  }
  output(result, args, { vaultSecrets });
}
