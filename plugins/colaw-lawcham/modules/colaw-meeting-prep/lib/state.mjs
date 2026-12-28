// Office-isolated idempotency & resumable checkpoint ledger for colaw-meeting-prep.
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColawMeetingPrepError } from "./errors.mjs";
import { guardOfficeIsolation } from "./guard.mjs";
import { normalizeDocumentVersion, normalizeRound } from "./rules.mjs";

export const DEFAULT_STATE_DIR = path.join(os.homedir(), ".local", "state", "orbit", "colaw-meeting-prep");

export const STAGE_ORDER = Object.freeze([
  "intake_compare",
  "agenda_organ_check",
  "notice_resolution_docs",
  "change_preflight",
  "change_draft_link",
]);

export function sanitizeOfficeId(officeId) {
  const safe = String(officeId || "")
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, "_");
  return safe || "default";
}

export function resolveStateLedgerPath(officeId, customPath = "") {
  if (customPath && String(customPath).trim()) {
    return String(customPath).trim();
  }
  return path.join(DEFAULT_STATE_DIR, `ledger-${sanitizeOfficeId(officeId)}.json`);
}

export function computeMeetingPrepKey({
  officeId = "",
  corpKey = "",
  asOfDate = "",
  round = "1",
  documentVersion = "v1",
  agendas = [],
  officers = [],
} = {}) {
  const normVer = normalizeDocumentVersion(documentVersion).canonical;
  const normRound = normalizeRound(round).canonical;
  const officerSig = (officers || [])
    .map((o) => `${String(o.name || "").replace(/\s+/g, "")}:${o.position || ""}:${o.action || ""}:${o.termEndDate || ""}:${o.effectiveDate || ""}`)
    .sort()
    .join("|");
  const agendaSig = (agendas || [])
    .map((a) => `${a.agendaType || ""}:${String(a.title || a.label || "").replace(/\s+/g, "")}:${a.configuredOrgan || a.organ || ""}`)
    .sort()
    .join("|");

  const seed = [
    String(officeId || "").trim().toUpperCase(),
    String(corpKey || "").trim(),
    String(asOfDate || "").trim(),
    normRound,
    normVer,
    officerSig,
    agendaSig,
  ].join("::");
  return `mp-v1-${crypto.createHash("sha256").update(seed).digest("hex").slice(0, 24)}`;
}

export async function loadMeetingLedger(ledgerPath, officeId = "") {
  try {
    const raw = await fsp.readFile(ledgerPath, "utf8");
    const parsed = JSON.parse(raw);
    if (officeId && parsed.officeId) {
      guardOfficeIsolation({
        expectedOfficeId: officeId,
        actualOfficeId: parsed.officeId,
        context: `회의 준비 원장(${path.basename(ledgerPath)})`,
      });
    }
    return {
      schemaVersion: parsed.schemaVersion || "1.0.0",
      officeId: parsed.officeId || String(officeId || "").trim(),
      records: Array.isArray(parsed.records) ? parsed.records : [],
    };
  } catch (e) {
    if (e instanceof ColawMeetingPrepError) throw e;
    if (e?.code === "ENOENT") {
      return {
        schemaVersion: "1.0.0",
        officeId: String(officeId || "").trim(),
        records: [],
      };
    }
    throw new ColawMeetingPrepError("COLAW_BAD_INPUT", `회의 준비 원장 읽기 실패(${ledgerPath}): ${e.message}`);
  }
}

export function loadMeetingLedgerSync(ledgerPath, officeId = "") {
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
    throw new ColawMeetingPrepError("COLAW_BAD_INPUT", `회의 준비 원장 JSON 읽기 실패(${ledgerPath}): ${e.message}`);
  }
  if (officeId && parsed.officeId) {
    guardOfficeIsolation({
      expectedOfficeId: officeId,
      actualOfficeId: parsed.officeId,
      context: `회의 준비 원장(${path.basename(ledgerPath)})`,
    });
  }
  return {
    schemaVersion: parsed.schemaVersion || "1.0.0",
    officeId: parsed.officeId || String(officeId || "").trim(),
    records: Array.isArray(parsed.records) ? parsed.records : [],
  };
}

export function findMeetingRecord(ledger, meetingPrepKey) {
  const existing = (ledger?.records || []).find((r) => r.meetingPrepKey === meetingPrepKey);
  return existing
    ? { duplicate: true, existingRecord: existing }
    : { duplicate: false, existingRecord: null };
}

async function writeLedgerAtomic(targetPath, ledger) {
  await fsp.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
  await fsp.chmod(path.dirname(targetPath), 0o700).catch(() => {});
  await fsp.writeFile(targetPath, JSON.stringify(ledger, null, 2) + "\n", { mode: 0o600 });
  await fsp.chmod(targetPath, 0o600).catch(() => {});
}

/**
 * Create, reuse (if completed), or update checkpoint (if in_progress) in the office-isolated meeting-prep ledger.
 */
export async function saveMeetingCheckpoint(
  ledgerPath,
  {
    meetingPrepKey,
    officeId,
    corpKey,
    companyName = "",
    asOfDate = "",
    round = "1",
    documentVersion = "v1",
    changeIdempotencyKey = "",
    draftTitle = "",
    completedStages = [],
    nextStage = "",
    wizardCheckpoint = null,
    status = "",
    nowFn = () => new Date().toISOString(),
  },
) {
  const targetPath = resolveStateLedgerPath(officeId, ledgerPath);
  const ledger = await loadMeetingLedger(targetPath, officeId);
  const found = findMeetingRecord(ledger, meetingPrepKey);
  const nowIso = nowFn();

  if (found.duplicate) {
    const idx = ledger.records.findIndex((r) => r.meetingPrepKey === meetingPrepKey);
    const prev = ledger.records[idx];
    const isAlreadyDone = prev.status === "completed" && !nextStage && !wizardCheckpoint;
    if (isAlreadyDone) {
      return {
        created: false,
        duplicate: true,
        action: "reused_existing",
        ledgerPath: targetPath,
        record: prev,
      };
    }

    const mergedStages = [...new Set([...(prev.completedStages || []), ...completedStages])];
    const resolvedNext = nextStage !== undefined ? nextStage : prev.nextStage || "";
    const resolvedStatus = status || (resolvedNext ? "in_progress" : "completed");
    const updated = {
      ...prev,
      changeIdempotencyKey: changeIdempotencyKey || prev.changeIdempotencyKey || "",
      draftTitle: draftTitle || prev.draftTitle || "",
      completedStages: mergedStages,
      nextStage: resolvedNext,
      status: resolvedStatus,
      wizardCheckpoint: wizardCheckpoint || prev.wizardCheckpoint || null,
      updatedAt: nowIso,
    };

    // If it was already completed and we only got an identical wizard completion, reuse without churn.
    if (prev.status === "completed" && resolvedStatus === "completed" && !wizardCheckpoint) {
      return {
        created: false,
        duplicate: true,
        action: "reused_existing",
        ledgerPath: targetPath,
        record: prev,
      };
    }

    ledger.records[idx] = updated;
    await writeLedgerAtomic(targetPath, ledger);
    return {
      created: false,
      duplicate: true,
      action: resolvedStatus === "completed" ? "completed_after_resume" : "resumed_checkpoint",
      ledgerPath: targetPath,
      record: updated,
    };
  }

  const resolvedStatus = status || (nextStage ? "in_progress" : "completed");
  const entry = {
    meetingPrepKey,
    officeId,
    corpKey,
    companyName,
    asOfDate,
    round: normalizeRound(round).canonical,
    documentVersion: normalizeDocumentVersion(documentVersion).canonical,
    changeIdempotencyKey,
    draftTitle,
    completedStages: [...new Set(completedStages)],
    nextStage,
    status: resolvedStatus,
    wizardCheckpoint: wizardCheckpoint || null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  ledger.officeId = ledger.officeId || officeId;
  ledger.records.push(entry);
  await writeLedgerAtomic(targetPath, ledger);

  return {
    created: true,
    duplicate: false,
    action: resolvedStatus === "in_progress" ? "checkpoint_created" : "created",
    ledgerPath: targetPath,
    record: entry,
  };
}
