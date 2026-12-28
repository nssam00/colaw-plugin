// Deterministic idempotency key computation and office-isolated local ledger for colaw-case.
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColawCaseError } from "./errors.mjs";
import { guardOfficeIsolation } from "./guard.mjs";
import { computeCanonicalIdempotencyKey } from "./schema.mjs";

export const DEFAULT_LEDGER_DIR = path.join(os.homedir(), ".local", "state", "orbit", "colaw-case");

export function computeIdempotencyKey(record) {
  return computeCanonicalIdempotencyKey(record);
}

export function sanitizeOfficeId(officeId) {
  const safe = String(officeId || "")
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, "_");
  return safe || "default";
}

export function resolveLedgerPath(officeId, customPath = "") {
  if (customPath && String(customPath).trim()) {
    return String(customPath).trim();
  }
  return path.join(DEFAULT_LEDGER_DIR, `ledger-${sanitizeOfficeId(officeId)}.json`);
}

export function loadLedgerSync(ledgerPath, officeId = "") {
  if (!ledgerPath || !fs.existsSync(ledgerPath)) {
    return {
      schemaVersion: "1.0.0",
      officeId: String(officeId || "").trim(),
      records: [],
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
  } catch (e) {
    throw new ColawCaseError("COLAW_BAD_INPUT", `원장 JSON 읽기 실패(${ledgerPath}): ${e.message}`);
  }
  if (officeId && parsed.officeId) {
    guardOfficeIsolation({
      expectedOfficeId: officeId,
      actualOfficeId: parsed.officeId,
      context: `로컬 원장(${path.basename(ledgerPath)})`,
    });
  }
  return {
    schemaVersion: parsed.schemaVersion || "1.0.0",
    officeId: parsed.officeId || String(officeId || "").trim(),
    records: Array.isArray(parsed.records) ? parsed.records : [],
  };
}

export async function loadLedger(ledgerPath, officeId = "") {
  try {
    const raw = await fsp.readFile(ledgerPath, "utf8");
    const parsed = JSON.parse(raw);
    if (officeId && parsed.officeId) {
      guardOfficeIsolation({
        expectedOfficeId: officeId,
        actualOfficeId: parsed.officeId,
        context: `로컬 원장(${path.basename(ledgerPath)})`,
      });
    }
    return {
      schemaVersion: parsed.schemaVersion || "1.0.0",
      officeId: parsed.officeId || String(officeId || "").trim(),
      records: Array.isArray(parsed.records) ? parsed.records : [],
    };
  } catch (e) {
    if (e instanceof ColawCaseError) throw e;
    if (e?.code === "ENOENT") {
      return {
        schemaVersion: "1.0.0",
        officeId: String(officeId || "").trim(),
        records: [],
      };
    }
    throw new ColawCaseError("COLAW_BAD_INPUT", `원장 파일 읽기 실패(${ledgerPath}): ${e.message}`);
  }
}

export function findDuplicateInLedger(ledger, idempotencyKey) {
  const existing = (ledger?.records || []).find((r) => r.idempotencyKey === idempotencyKey);
  return existing
    ? { duplicate: true, existingRecord: existing }
    : { duplicate: false, existingRecord: null };
}

export async function recordDraftInLedger(
  ledgerPath,
  record,
  { mode = "offline-draft", caseRef = null, nowFn = () => new Date().toISOString() } = {},
) {
  const targetPath = resolveLedgerPath(record.officeId, ledgerPath);
  const ledger = await loadLedger(targetPath, record.officeId);
  const dup = findDuplicateInLedger(ledger, record.idempotencyKey);
  if (dup.duplicate) {
    return {
      created: false,
      duplicate: true,
      action: "reused_existing",
      ledgerPath: targetPath,
      record: dup.existingRecord,
    };
  }

  const entry = {
    idempotencyKey: record.idempotencyKey,
    officeId: record.officeId,
    corpKey: record.corpKey,
    caseName: record.caseInfo?.caseName || "",
    canonicalCaseName: record.caseInfo?.canonicalCaseName || "",
    category: record.caseInfo?.category || "",
    subCategory: record.caseInfo?.subCategory || "",
    eventType: record.corporateEvent?.eventType || "general",
    round: record.corporateEvent?.round || "",
    documentVersion: record.corporateEvent?.documentVersion || "",
    clientName: record.client?.name || "",
    mode,
    status: "draft",
    createdAt: nowFn(),
    caseRef: caseRef || record.downstreamHandoff?.caseRef || {
      casebasicsseq: "",
      diaryyear: "",
      caseName: record.caseInfo?.caseName || "",
      draftStatus: "draft",
    },
  };

  ledger.officeId = ledger.officeId || record.officeId;
  ledger.records.push(entry);

  await fsp.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
  await fsp.chmod(path.dirname(targetPath), 0o700).catch(() => {});
  await fsp.writeFile(targetPath, JSON.stringify(ledger, null, 2) + "\n", { mode: 0o600 });
  await fsp.chmod(targetPath, 0o600).catch(() => {});

  return {
    created: true,
    duplicate: false,
    action: "created",
    ledgerPath: targetPath,
    record: entry,
  };
}
