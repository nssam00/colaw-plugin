// Office-isolated de-identified audit ledger for colaw-peritia-import (NEVER stores raw PII).
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColawPeritiaImportError } from "./errors.mjs";
import { assertNoSymlinkPath, writePrivateLocalFile } from "./fs-safe.mjs";
import { guardNoLogPiiLeak, guardNoSeoIndexing, guardOfficeAndCaseIsolation } from "./guard.mjs";

export const DEFAULT_STATE_DIR = path.join(os.homedir(), ".local", "state", "orbit", "colaw-peritia-import");

export function sanitizeOfficeId(officeId) {
  return String(officeId || "").trim().replace(/[^A-Za-z0-9._-]/g, "_") || "default";
}

export function resolveAuditLedgerPath(officeId, customPath = "") {
  const target = customPath && String(customPath).trim()
    ? String(customPath).trim()
    : path.join(DEFAULT_STATE_DIR, `ledger-${sanitizeOfficeId(officeId)}.json`);
  guardNoSeoIndexing({ targetPath: target });
  return target;
}

export async function loadAuditLedger(ledgerPath, officeId = "") {
  try {
    const raw = await fsp.readFile(ledgerPath, "utf8");
    const parsed = JSON.parse(raw);
    if (officeId && parsed.officeId) {
      guardOfficeAndCaseIsolation({
        expectedOfficeId: officeId,
        actualOfficeId: parsed.officeId,
        context: `가져오기 감사 원장(${path.basename(ledgerPath)})`,
      });
    }
    return {
      schemaVersion: parsed.schemaVersion || "1.0.0",
      officeId: parsed.officeId || String(officeId || "").trim(),
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
    };
  } catch (e) {
    if (e instanceof ColawPeritiaImportError) throw e;
    if (e?.code === "ENOENT") {
      return {
        schemaVersion: "1.0.0",
        officeId: String(officeId || "").trim(),
        entries: [],
      };
    }
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", `감사 원장 읽기 실패(${ledgerPath}): ${e.message}`);
  }
}

export async function appendAuditEntry(
  ledgerPath,
  {
    officeId,
    caseRef = "",
    payloadSha256 = "",
    action = "",
    status = "",
    humanReviewStatus = "",
    approvedDocKinds = [],
    approvedOfficerTokens = [],
    blockedCodes = [],
    autoApplied = false,
    nowFn = () => new Date().toISOString(),
  },
  vaultSecrets = [],
) {
  const targetPath = resolveAuditLedgerPath(officeId, ledgerPath);
  await assertNoSymlinkPath(targetPath, { label: "감사 원장 파일" });
  const ledger = await loadAuditLedger(targetPath, officeId);

  // De-identified audit entry only — NEVER includes names, RRNs, addresses, phones, emails, or merged text
  const entry = {
    timestamp: nowFn(),
    officeId: String(officeId || "").trim(),
    caseRef: String(caseRef || "").trim(),
    payloadSha256: String(payloadSha256 || "").trim(),
    action: String(action || "").trim(),
    status: String(status || "").trim(),
    humanReviewStatus: String(humanReviewStatus || "").trim(),
    approvedDocKinds: [...approvedDocKinds],
    approvedOfficerTokens: [...approvedOfficerTokens],
    blockedCodes: [...new Set(blockedCodes)],
    autoApplied: Boolean(autoApplied),
  };

  guardNoLogPiiLeak(entry, vaultSecrets, "감사 원장 기록");

  ledger.officeId = ledger.officeId || entry.officeId;
  ledger.entries.push(entry);

  await writePrivateLocalFile(targetPath, JSON.stringify(ledger, null, 2) + "\n", {
    label: "감사 원장 파일",
  });
  return { ledgerPath: targetPath, entry };
}
