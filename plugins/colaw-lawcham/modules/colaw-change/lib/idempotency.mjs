// Deterministic idempotency ledger and step-level resume checkpoints (isolated per officeId).
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColawChangeError } from "./errors.mjs";
import { guardOfficeIsolation } from "./guard.mjs";
import { computeCanonicalIdempotencyKey } from "./schema.mjs";

export const DEFAULT_LEDGER_DIR = path.join(os.homedir(), ".local", "state", "orbit", "colaw-change");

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
    throw new ColawChangeError("COLAW_BAD_INPUT", `원장 JSON 읽기 실패(${ledgerPath}): ${e.message}`);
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
    if (e instanceof ColawChangeError) throw e;
    if (e?.code === "ENOENT") {
      return {
        schemaVersion: "1.0.0",
        officeId: String(officeId || "").trim(),
        records: [],
      };
    }
    throw new ColawChangeError("COLAW_BAD_INPUT", `원장 파일 읽기 실패(${ledgerPath}): ${e.message}`);
  }
}

export function findDuplicateInLedger(ledger, idempotencyKey) {
  const existing = (ledger?.records || []).find((r) => r.idempotencyKey === idempotencyKey);
  return existing
    ? { duplicate: true, existingRecord: existing }
    : { duplicate: false, existingRecord: null };
}

/**
 * Record or reuse a change-registration draft in the office-isolated ledger, preserving step resume checkpoints.
 */
export async function recordDraftInLedger(
  ledgerPath,
  record,
  {
    mode = "offline-draft",
    draftRef = null,
    completedSteps = null,
    nextStep = null,
    updateCheckpoint = false,
    nowFn = () => new Date().toISOString(),
  } = {},
) {
  const targetPath = resolveLedgerPath(record.officeId, ledgerPath);
  const ledger = await loadLedger(targetPath, record.officeId);
  const dup = findDuplicateInLedger(ledger, record.idempotencyKey);

  if (dup.duplicate) {
    if (updateCheckpoint) {
      const idx = ledger.records.findIndex((r) => r.idempotencyKey === record.idempotencyKey);
      const prev = ledger.records[idx];
      const mergedSteps = completedSteps || prev.resumeCheckpoint?.completedSteps || [];
      const resolvedNext = nextStep !== null ? nextStep : prev.resumeCheckpoint?.nextStep ?? "foundation";
      const updated = {
        ...prev,
        mode,
        status: resolvedNext ? "in_progress" : "draft",
        updatedAt: nowFn(),
        draftRef: draftRef || prev.draftRef || null,
        resumeCheckpoint: {
          completedSteps: [...new Set(mergedSteps)],
          nextStep: resolvedNext,
          draftRef: draftRef || prev.draftRef || null,
        },
      };
      ledger.records[idx] = updated;
      await fsp.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
      await fsp.chmod(path.dirname(targetPath), 0o700).catch(() => {});
      await fsp.writeFile(targetPath, JSON.stringify(ledger, null, 2) + "\n", { mode: 0o600 });
      await fsp.chmod(targetPath, 0o600).catch(() => {});
      return {
        created: false,
        duplicate: true,
        action: "resumed_checkpoint",
        ledgerPath: targetPath,
        record: updated,
      };
    }

    return {
      created: false,
      duplicate: true,
      action: "reused_existing",
      ledgerPath: targetPath,
      record: dup.existingRecord,
    };
  }

  const nowIso = nowFn();
  const entry = {
    idempotencyKey: record.idempotencyKey,
    officeId: record.officeId,
    corpKey: record.corpKey,
    companyName: record.foundation?.companyName || "",
    draftTitle: record.foundation?.draftTitle || "",
    canonicalDraftTitle: record.foundation?.canonicalDraftTitle || "",
    changeReasons: record.changeReasons || ["officer_change"],
    round: record.round || "1",
    documentVersion: record.documentVersion || "v1",
    officerCount: record.registration?.officers?.length || 0,
    mode,
    status: nextStep ? "in_progress" : "draft",
    createdAt: nowIso,
    updatedAt: nowIso,
    draftRef: draftRef || {
      casebasicsseq: "",
      changeregistseq: "",
      diaryyear: "",
      draftTitle: record.foundation?.draftTitle || "",
      draftStatus: record.draftPrefix ? "ai_draft" : "confirmed",
    },
    resumeCheckpoint: {
      completedSteps: completedSteps ? [...new Set(completedSteps)] : [],
      nextStep: nextStep !== null ? nextStep : "foundation",
      draftRef: draftRef || null,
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
