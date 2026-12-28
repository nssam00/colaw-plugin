// CLI tool: validate — validates a manually selected RAG-15274 exchange JSON package.
import { collectVaultSecrets, ColawPeritiaImportError, output } from "../lib/errors.mjs";
import { buildSafetyMeta } from "../lib/guard.mjs";
import { assertMutualCaseConsistency } from "../lib/local-merge.mjs";
import { appendAuditEntry } from "../lib/state.mjs";
import { validateExchangeJson } from "../lib/validator.mjs";
import { readLocalJson, readLocalText, writeSafeJsonOutput } from "./_input.mjs";

export default async function validateTool(args) {
  if (!args.exchange) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", "--exchange <json> 경로가 필요하다");
  }
  const rawExchange = await readLocalText(args.exchange, "페리티아 교환 JSON");
  let localCase = null;
  let localVault = null;
  let knownSecrets = [];

  if (args.vault) {
    localVault = await readLocalJson(args.vault, "로컬 볼트 JSON");
    knownSecrets = collectVaultSecrets(localVault);
  }
  if (args["local-case"]) {
    localCase = await readLocalJson(args["local-case"], "로컬 사건 JSON");
    if (!localVault && localCase.localVault) {
      localVault = localCase.localVault;
      knownSecrets = collectVaultSecrets(localVault);
    }
  }

  let rawExchangeCaseRef = "";
  try {
    const parsedRaw = JSON.parse(rawExchange);
    if (parsedRaw && typeof parsedRaw === "object" && typeof parsedRaw.case_ref === "string") {
      rawExchangeCaseRef = parsedRaw.case_ref;
    }
  } catch {
    // Reported by validateExchangeJson
  }

  const hasLocalContext = Boolean(localCase || localVault || args["expected-case-ref"]);
  let expectedCaseRef = String(args["expected-case-ref"] || "").trim();
  let officeId = String(args["office-id"] || "default").trim();
  if (hasLocalContext) {
    const mutual = assertMutualCaseConsistency({
      optionsOfficeId: args["office-id"] || "",
      optionsCaseRef: args["expected-case-ref"] || "",
      localCase,
      localVault,
      exchangeCaseRef: rawExchangeCaseRef,
      context: "validate",
    });
    expectedCaseRef = mutual.caseRef;
    if (!args["office-id"] && mutual.officeId) officeId = mutual.officeId;
  }

  const report = validateExchangeJson(rawExchange, { knownSecrets, expectedCaseRef });
  const safeResult = {
    plugin: "colaw-peritia-import",
    schemaVersion: "1.0.0",
    command: "validate",
    valid: report.valid,
    importable: report.importable,
    autoApplyBlocked: true,
    autoApplyReason: report.autoApplyReason,
    checksumValid: report.checksumValid,
    expectedSha256: report.expectedSha256,
    actualSha256: report.actualSha256,
    schema: report.schema,
    exchangeSchemaVersion: report.schemaVersion,
    minCompatibleVersion: report.minCompatibleVersion,
    caseRef: report.caseRef,
    overallStatus: report.overallStatus,
    readyForDrafting: report.readyForDrafting,
    basisHoldCount: report.basisHoldCount,
    violations: report.violations,
    warnings: report.warnings,
    blockedItems: report.blockedItems,
    safety: buildSafetyMeta(),
  };

  if (!args.stateless) {
    await appendAuditEntry(
      args.ledger,
      {
        officeId,
        caseRef: report.caseRef,
        payloadSha256: report.actualSha256,
        action: "validate",
        status: report.valid ? "valid" : "blocked_validation",
        humanReviewStatus: "not_started",
        blockedCodes: report.violations.map((v) => v.code),
        autoApplied: false,
      },
      knownSecrets,
    );
  }

  if (args.output) {
    await writeSafeJsonOutput(args.output, safeResult, knownSecrets);
  }

  output(safeResult, args, { vaultSecrets: knownSecrets });
  if (!report.valid) {
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", "검증 실패", { alreadyPrinted: true });
  }
}
