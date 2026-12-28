// CLI tool: reconcile — selective import -> human review -> local-only merge -> draft reconciliation.
import { ColawPeritiaImportError, output } from "../lib/errors.mjs";
import { writeLocalMergedFile } from "../lib/local-merge.mjs";
import { reconcileWithLocalDraft } from "../lib/reconciler.mjs";
import { appendAuditEntry } from "../lib/state.mjs";
import { parseSelection, readLocalJson, readLocalText, writeSafeJsonOutput } from "./_input.mjs";

export default async function reconcileTool(args) {
  if (!args.exchange) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", "--exchange <json> 경로가 필요하다");
  }
  if (!args["local-case"]) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", "--local-case <json> 경로가 필요하다");
  }

  const rawExchange = await readLocalText(args.exchange, "페리티아 교환 JSON");
  const localCase = await readLocalJson(args["local-case"], "로컬 사건 JSON");
  const reviewApproval = args["review-approval"]
    ? await readLocalJson(args["review-approval"], "사람 검토 승인 JSON")
    : null;

  const { report, localMergedDocuments, vaultSecrets } = await reconcileWithLocalDraft({
    rawExchange,
    localCase,
    reviewApproval,
    selection: parseSelection(args),
    options: {
      officeId: args["office-id"] || "",
      expectedCaseRef: args["expected-case-ref"] || "",
      asOfDate: args["as-of"] || "",
    },
  });

  if (args["local-merge-output"] && localMergedDocuments) {
    if (!args["allow-local-merge-write"]) {
      throw new ColawPeritiaImportError(
        "COLAW_BAD_ARG",
        "로컬 병합 파일 저장 시 --allow-local-merge-write 플래그가 필요하다(공개/SEO 경로는 항상 차단)",
      );
    }
    const meta = await writeLocalMergedFile(
      args["local-merge-output"],
      localMergedDocuments,
      report.localMergeSummary?.localBoundary,
    );
    report.localFileWritten = meta.written;
    report.localFileMode = meta.mode;
  }

  if (!args.stateless) {
    await appendAuditEntry(
      args.ledger,
      {
        officeId: report.officeId || "default",
        caseRef: report.caseRef,
        payloadSha256: report.payloadSha256,
        action: "reconcile",
        status: report.status,
        humanReviewStatus: report.humanReview?.status || "",
        approvedDocKinds: report.humanReview?.approvedDocKinds || [],
        approvedOfficerTokens: report.humanReview?.approvedOfficerTokens || [],
        blockedCodes: [
          ...(report.validation?.violations || []).map((v) => v.code),
          ...(report.humanReview?.rejectedItems || []).map((r) => r.code),
        ],
        autoApplied: false,
      },
      vaultSecrets,
    );
  }

  if (args.output) {
    await writeSafeJsonOutput(args.output, report, vaultSecrets);
  }
  output(report, args, { vaultSecrets });

  if (report.status === "blocked_validation") {
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", "검증 실패로 대조 차단", { alreadyPrinted: true });
  }
}
