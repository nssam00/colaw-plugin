// Office-isolated local review ledger with symlink protection, 0600 permissions, and idempotency/conflict checks.
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColawEstablishError } from "./errors.mjs";
import { DRAFT_PREFIX } from "./schema.mjs";

export const REVIEW_LEDGER_SCHEMA_VERSION = "1.0.0";

const SYSTEM_SYMLINK_ALIASES = new Set([
  "/",
  "/tmp",
  "/var",
  "/etc",
  "/private",
  "/private/tmp",
  "/private/var",
  "/private/etc",
]);

export function normalizeOfficeToken(value) {
  return String(value ?? "")
    .replace(/\s+/g, "")
    .toUpperCase()
    .trim();
}

export function normalizeFirmKey(name) {
  let s = String(name ?? "").trim();
  while (s.startsWith(DRAFT_PREFIX)) {
    s = s.slice(DRAFT_PREFIX.length).trim();
  }
  return s
    .replace(/(주식회사|\(주\)|㈜)/g, "")
    .replace(/\s+/g, "")
    .toUpperCase()
    .trim();
}

function sanitizeOfficeIdForPath(officeId) {
  const s = String(officeId ?? "")
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "_");
  if (!s) {
    throw new ColawEstablishError(
      "COLAW_BAD_INPUT",
      "검토 원장 경로 결정을 위해 officeId가 필요하다.",
      { code: "OFFICE_ID_REQUIRED" },
    );
  }
  return s;
}

/**
 * Reject any symlink at targetPath or any non-system existing ancestor directory.
 */
export async function assertNoSymlinkPath(targetPath, { label = "파일" } = {}) {
  const resolved = path.resolve(String(targetPath || ""));
  if (!resolved || resolved.includes("\0")) {
    throw new ColawEstablishError("COLAW_DENIED", `${label} 경로가 유효하지 않다.`, {
      code: "SYMLINK_NOT_ALLOWED",
    });
  }

  const parsed = path.parse(resolved);
  const segments = resolved.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let current = parsed.root;
  for (const seg of segments) {
    current = path.join(current, seg);
    let st;
    try {
      st = await fsp.lstat(current);
    } catch (e) {
      if (e?.code === "ENOENT") break;
      throw e;
    }
    if (st.isSymbolicLink() && !SYSTEM_SYMLINK_ALIASES.has(current)) {
      throw new ColawEstablishError(
        "COLAW_DENIED",
        `${label} 경로에 심볼릭 링크가 포함되어 거부한다: ${current}`,
        { code: "SYMLINK_NOT_ALLOWED" },
      );
    }
  }
}

/**
 * Safely write a local private file (only newly created subdirs get 0700, file gets 0600, O_NOFOLLOW)
 * after verifying no non-system symlinks exist.
 */
export async function writePrivateLocalFile(targetPath, content, { label = "파일" } = {}) {
  const resolved = path.resolve(String(targetPath || ""));
  await assertNoSymlinkPath(resolved, { label });

  // Create only missing subdirectories with mode 0700 (never chmod pre-existing dirs like /tmp).
  const missingDirs = [];
  let cursor = path.dirname(resolved);
  while (true) {
    let exists = false;
    try {
      await fsp.lstat(cursor);
      exists = true;
    } catch (e) {
      if (e?.code !== "ENOENT") throw e;
    }
    if (exists) break;
    missingDirs.push(cursor);
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  missingDirs.reverse();
  for (const dir of missingDirs) {
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
    await fsp.chmod(dir, 0o700).catch(() => {});
  }

  await assertNoSymlinkPath(resolved, { label });
  const flags =
    fs.constants.O_WRONLY |
    fs.constants.O_CREAT |
    fs.constants.O_TRUNC |
    (fs.constants.O_NOFOLLOW || 0);
  let fh;
  try {
    fh = await fsp.open(resolved, flags, 0o600);
  } catch (e) {
    if (e?.code === "ELOOP" || e?.code === "EMLINK") {
      throw new ColawEstablishError(
        "COLAW_DENIED",
        `${label} 경로의 심볼릭 링크 따라쓰기를 차단했다: ${resolved}`,
        { code: "SYMLINK_NOT_ALLOWED" },
      );
    }
    throw e;
  }
  try {
    const fdStat = await fh.stat();
    if (!fdStat.isFile()) {
      throw new ColawEstablishError("COLAW_DENIED", `${label} 대상이 일반 파일이 아니다: ${resolved}`, {
        code: "SYMLINK_NOT_ALLOWED",
      });
    }
    await fh.writeFile(content, "utf8");
    await fh.chmod(0o600);
  } finally {
    await fh.close();
  }
  return resolved;
}

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Deterministic idempotency key (`est-v1-<16hex>`) using ONLY non-PII corporate/meeting/share summary fields.
 * Never includes RRN, birthDate, or individual residential addresses.
 */
export function buildEstablishIdempotencyKey({ officeId, caseRef = "", normalized, establishInput }) {
  const src = normalized || establishInput || {};
  const f = src.foundation || {};
  const b = src.baseitem || {};
  const a = src.articles || {};
  const execs = Array.isArray(src.executives) ? src.executives : [];

  const nonPiiMembers = execs
    .map((e) => ({
      sponsorRole: String(e.sponsorRole || "").trim(),
      position: String(e.position || "").trim(),
      name: String(e.name || "").trim(),
      hasRepresentation: Boolean(e.hasRepresentation),
      jointRepresentation: Boolean(e.jointRepresentation),
      shares: e.shares
        ? {
            common: Number(e.shares.common || 0),
            preferred: Number(e.shares.preferred || 0),
            etc: Number(e.shares.etc || 0),
          }
        : { common: 0, preferred: 0, etc: 0 },
    }))
    .sort((x, y) =>
      `${x.sponsorRole}|${x.position}|${x.name}`.localeCompare(`${y.sponsorRole}|${y.position}|${y.name}`),
    );

  const payload = {
    officeId: normalizeOfficeToken(officeId),
    caseRef: String(caseRef || "").trim(),
    normalizedFirmKey: normalizeFirmKey(f.firmName || f.corporationName || ""),
    firmStyle: String(f.firmStyle || "").trim(),
    sido: String(f.sido || "").trim(),
    gugun: String(f.gugun || "").trim(),
    officeAddress: String(b.officeAddress || "").replace(/\s+/g, " ").trim(),
    establishForm: String(f.establishForm || "promoter").trim(),
    parValue: Number(b.parValue || 0),
    capitalTotal: Number(b.capitalTotal ?? (Number(b.parValue || 0) * Number(b.totalIssuedShares || 0))),
    totalIssuedShares: Number(
      b.totalIssuedShares ??
        (Number(b.commonShares || 0) + Number(b.preferredShares || 0) + Number(b.etcShares || 0)),
    ),
    totalAuthorizedShares: Number(b.totalAuthorizedShares || 0),
    settlementMonth: Number(a.settlementMonth || 12),
    paymentCompleteDate: String(a.paymentCompleteDate || "").trim(),
    generalMeetingStartDate: String(a.generalMeeting?.startDate || "").trim(),
    boardMeetingStartDate: String(a.boardMeeting?.startDate || "").trim(),
    members: nonPiiMembers,
  };

  const digest = crypto.createHash("sha256").update(stableStringify(payload)).digest("hex").slice(0, 16);
  return `est-v1-${digest}`;
}

/**
 * Compute a deterministic fingerprint of the 7-document pack excluding volatile timestamps.
 */
export function buildDocumentPackFingerprint(documentPack) {
  if (!documentPack || typeof documentPack !== "object") {
    return "";
  }
  const stripVolatile = (val) => {
    if (Array.isArray(val)) return val.map(stripVolatile);
    if (val && typeof val === "object") {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (k === "generatedAt" || k === "lastVerifiedAt" || k === "createdAt" || k === "updatedAt") continue;
        out[k] = stripVolatile(v);
      }
      return out;
    }
    return val;
  };
  return crypto.createHash("sha256").update(stableStringify(stripVolatile(documentPack))).digest("hex").slice(0, 16);
}

export function resolveReviewLedgerPath(officeId, customPath = "") {
  if (customPath && String(customPath).trim()) {
    return path.resolve(String(customPath).trim());
  }
  const safeOffice = sanitizeOfficeIdForPath(officeId);
  return path.join(os.homedir(), ".local", "state", "orbit", "colaw-establish", `review-ledger-${safeOffice}.json`);
}

export async function loadReviewLedger(ledgerPath, expectedOfficeId) {
  const expectedNorm = normalizeOfficeToken(expectedOfficeId);
  if (!expectedNorm) {
    throw new ColawEstablishError(
      "COLAW_BAD_INPUT",
      "검토 원장 로드 시 expectedOfficeId가 필요하다.",
      { code: "OFFICE_ID_REQUIRED" },
    );
  }
  const resolved = path.resolve(String(ledgerPath || ""));
  await assertNoSymlinkPath(resolved, { label: "검토 원장" });

  let raw;
  try {
    raw = await fsp.readFile(resolved, "utf8");
  } catch (e) {
    if (e?.code === "ENOENT") {
      return {
        schemaVersion: REVIEW_LEDGER_SCHEMA_VERSION,
        officeId: String(expectedOfficeId).trim(),
        records: [],
      };
    }
    throw e;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ColawEstablishError("COLAW_BAD_INPUT", `검토 원장 JSON 파싱 실패: ${resolved}`);
  }

  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.records)) {
    throw new ColawEstablishError("COLAW_BAD_INPUT", `검토 원장 스키마 오류: ${resolved}`);
  }

  if (normalizeOfficeToken(parsed.officeId) !== expectedNorm) {
    throw new ColawEstablishError(
      "COLAW_DENIED",
      `사무소 격리 위반(원장 헤더): 기대=${expectedOfficeId}, 실제=${parsed.officeId || "(없음)"}`,
      { code: "OFFICE_ISOLATION_VIOLATION" },
    );
  }

  for (let i = 0; i < parsed.records.length; i++) {
    const rec = parsed.records[i];
    if (normalizeOfficeToken(rec?.officeId) !== expectedNorm) {
      throw new ColawEstablishError(
        "COLAW_DENIED",
        `사무소 격리 위반(원장 레코드[${i}]): 기대=${expectedOfficeId}, 실제=${rec?.officeId || "(없음)"}`,
        { code: "OFFICE_ISOLATION_VIOLATION" },
      );
    }
  }

  return parsed;
}

function collectRecordConflicts(existing, entry) {
  const fields = [
    ["officeId", normalizeOfficeToken(existing.officeId), normalizeOfficeToken(entry.officeId)],
    ["caseRef", String(existing.caseRef || "").trim(), String(entry.caseRef || "").trim()],
    ["normalizedFirmKey", String(existing.normalizedFirmKey || ""), String(entry.normalizedFirmKey || "")],
    ["packFingerprint", String(existing.packFingerprint || ""), String(entry.packFingerprint || "")],
    ["capitalTotal", String(existing.capitalTotal ?? ""), String(entry.capitalTotal ?? "")],
    ["totalIssuedShares", String(existing.totalIssuedShares ?? ""), String(entry.totalIssuedShares ?? "")],
    ["paymentCompleteDate", String(existing.paymentCompleteDate || ""), String(entry.paymentCompleteDate || "")],
    ["generalMeetingDate", String(existing.generalMeetingDate || ""), String(entry.generalMeetingDate || "")],
    ["boardMeetingDate", String(existing.boardMeetingDate || ""), String(entry.boardMeetingDate || "")],
  ];
  return fields.filter(([, a, b]) => a !== b).map(([k, a, b]) => `${k}(기존=${a || "-"} vs 요청=${b || "-"})`);
}

/**
 * Record or reuse a masked review run in the office-isolated local ledger.
 * Detects duplicate reruns (reused_existing) and blocks conflicting payloads (LEDGER_CONFLICT).
 */
export async function recordReviewRun(ledgerPath, entry, { expectedOfficeId } = {}) {
  const targetOfficeId = String(expectedOfficeId || entry?.officeId || "").trim();
  const targetOfficeNorm = normalizeOfficeToken(targetOfficeId);
  if (!targetOfficeNorm) {
    throw new ColawEstablishError(
      "COLAW_BAD_INPUT",
      "검토 원장 기록 시 officeId가 필요하다.",
      { code: "OFFICE_ID_REQUIRED" },
    );
  }
  if (normalizeOfficeToken(entry?.officeId) !== targetOfficeNorm) {
    throw new ColawEstablishError(
      "COLAW_DENIED",
      `사무소 격리 위반(원장 기록): 기대=${targetOfficeId}, 실제=${entry?.officeId || "(없음)"}`,
      { code: "OFFICE_ISOLATION_VIOLATION" },
    );
  }

  const resolvedPath = resolveReviewLedgerPath(targetOfficeId, ledgerPath);
  const ledger = await loadReviewLedger(resolvedPath, targetOfficeId);
  const now = new Date().toISOString();

  const existingByKey = ledger.records.find((r) => r.idempotencyKey === entry.idempotencyKey) || null;
  if (existingByKey) {
    const diffs = collectRecordConflicts(existingByKey, entry);
    if (diffs.length > 0) {
      throw new ColawEstablishError(
        "COLAW_DENIED",
        `검토 원장 충돌(동일 idempotencyKey=${entry.idempotencyKey}): ${diffs.join(", ")}`,
        { code: "LEDGER_CONFLICT" },
      );
    }
    const updated = {
      ...existingByKey,
      runCount: Number(existingByKey.runCount || 1) + 1,
      lastVerifiedAt: now,
    };
    const idx = ledger.records.findIndex((r) => r.idempotencyKey === entry.idempotencyKey);
    ledger.records[idx] = updated;
    ledger.schemaVersion = REVIEW_LEDGER_SCHEMA_VERSION;
    ledger.officeId = targetOfficeId;
    await writePrivateLocalFile(resolvedPath, `${JSON.stringify(ledger, null, 2)}\n`, { label: "검토 원장" });
    return {
      action: "reused_existing",
      duplicate: true,
      ledgerPath: resolvedPath,
      recordCount: ledger.records.length,
      record: updated,
    };
  }

  // Check for conflicting records under a different idempotencyKey with the same caseRef or normalizedFirmKey.
  const entryCaseRef = String(entry.caseRef || "").trim();
  const entryFirmKey = String(entry.normalizedFirmKey || "").trim();
  for (const rec of ledger.records) {
    if (rec.idempotencyKey === entry.idempotencyKey) continue;
    if (normalizeOfficeToken(rec.officeId) !== targetOfficeNorm) continue;
    const sameCase = Boolean(entryCaseRef && String(rec.caseRef || "").trim() === entryCaseRef);
    const sameFirm = Boolean(entryFirmKey && String(rec.normalizedFirmKey || "").trim() === entryFirmKey);
    if (sameCase || sameFirm) {
      const diffs = collectRecordConflicts(rec, entry);
      if (diffs.length > 0) {
        throw new ColawEstablishError(
          "COLAW_DENIED",
          `검토 원장 충돌(${sameCase ? "동일 caseRef" : "동일 상호"} · 기존 key=${rec.idempotencyKey} vs 요청 key=${entry.idempotencyKey}): ${diffs.join(", ")}`,
          { code: "LEDGER_CONFLICT" },
        );
      }
    }
  }

  const newRecord = {
    idempotencyKey: entry.idempotencyKey,
    officeId: targetOfficeId,
    officeName: String(entry.officeName || "").trim(),
    corpId: String(entry.corpId || "").trim(),
    caseRef: entryCaseRef,
    normalizedFirmKey: entryFirmKey,
    corporationName: String(entry.corporationName || "").trim(),
    packFingerprint: String(entry.packFingerprint || ""),
    capitalTotal: Number(entry.capitalTotal ?? 0),
    totalIssuedShares: Number(entry.totalIssuedShares ?? 0),
    totalTax: Number(entry.totalTax ?? 0),
    heavyTax: Boolean(entry.heavyTax),
    paymentCompleteDate: String(entry.paymentCompleteDate || ""),
    generalMeetingDate: String(entry.generalMeetingDate || ""),
    boardMeetingDate: String(entry.boardMeetingDate || ""),
    documentCount: Number(entry.documentCount ?? 7),
    stopPoint: "STOP_BEFORE_SAVE",
    savedToLiveColaw: false,
    runCount: 1,
    createdAt: now,
    lastVerifiedAt: now,
  };

  ledger.records.push(newRecord);
  ledger.schemaVersion = REVIEW_LEDGER_SCHEMA_VERSION;
  ledger.officeId = targetOfficeId;
  await writePrivateLocalFile(resolvedPath, `${JSON.stringify(ledger, null, 2)}\n`, { label: "검토 원장" });
  return {
    action: "created",
    duplicate: false,
    ledgerPath: resolvedPath,
    recordCount: ledger.records.length,
    record: newRecord,
  };
}
