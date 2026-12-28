// Canonical case schema (v1.0.0) and normalization helpers for colaw-case & downstream NSM-14106 / NSM-15276.
import crypto from "node:crypto";
import { CASE_CATEGORIES, POPUP_FIELD_SPECS } from "./catalog.mjs";
import { parseConsultationMemo } from "./memo-parser.mjs";

export const SCHEMA_VERSION = "1.0.0";
export const DRAFT_PREFIX = "[AI초안]";

export function stripDraftPrefix(name) {
  return String(name ?? "")
    .replace(/^(?:\[AI초안\]\s*)+/i, "")
    .trim();
}

export function applyDraftPrefix(caseName, enabled = true) {
  const clean = stripDraftPrefix(caseName);
  if (!clean) return "";
  return enabled ? `${DRAFT_PREFIX} ${clean}` : clean;
}

export function normalizeCorpName(name) {
  return String(name ?? "")
    .replace(/^(주식회사|\(주\)|㈜)\s*/g, "")
    .replace(/\s*(주식회사|\(주\)|㈜)$/g, "")
    .replace(/\s+/g, "")
    .trim();
}

export function normalizeBusinessNumber(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { value: "", valid: true };
  const digits = s.replace(/\D/g, "");
  if (digits.length !== 10) return { value: s, valid: false };
  return { value: `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`, valid: true };
}

export function normalizeCorpRegNumber(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { value: "", valid: true };
  const digits = s.replace(/\D/g, "");
  if (digits.length !== 13) return { value: s, valid: false };
  return { value: `${digits.slice(0, 6)}-${digits.slice(6)}`, valid: true };
}

export function normalizeDate(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { value: "", valid: true };
  const m = s.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})$/);
  if (!m) return { value: s, valid: false };
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return { value: s, valid: false };
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const ok = dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  if (!ok) return { value: s, valid: false };
  return {
    value: `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    valid: true,
  };
}

export function deriveCorpKey(client = {}, explicitCorpKey = "") {
  const explicit = String(explicitCorpKey ?? "").trim();
  const corpDigits = String(client.corpRegNumber ?? "").replace(/\D/g, "");
  const bizDigits = String(client.businessNumber ?? "").replace(/\D/g, "");

  let derived = "";
  if (corpDigits.length === 13) {
    derived = `corp:${corpDigits}`;
  } else if (bizDigits.length === 10) {
    derived = `biz:${bizDigits}`;
  } else if (client.name) {
    const seed = `${client.entityType || ""}|${normalizeCorpName(client.name)}|${String(client.address || "").replace(/\s+/g, "")}`;
    derived = `entity:${crypto.createHash("sha256").update(seed).digest("hex").slice(0, 16)}`;
  }

  return {
    corpKey: explicit || derived,
    derivedCorpKey: derived,
    explicitCorpKey: explicit,
  };
}

function getByPath(obj, dotPath) {
  return dotPath.split(".").reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

export function computeCanonicalIdempotencyKey(record) {
  const officersSig = (record.corporateEvent?.officers || [])
    .map((o) => `${o.name || ""}:${o.role || ""}:${o.action || ""}:${o.termEndDate || ""}:${o.scheduledDate || ""}`)
    .sort()
    .join("|");
  const primaryDate =
    record.caseInfo?.filingDate ||
    record.corporateEvent?.meetingSchedule?.shareholderMeetingDate ||
    record.caseInfo?.dueDate ||
    record.caseInfo?.retainerDate ||
    "";
  const seed = [
    String(record.officeId || "").trim().toUpperCase(),
    String(record.corpKey || "").trim(),
    String(record.caseInfo?.category || "").trim(),
    String(record.caseInfo?.subCategory || "").trim(),
    stripDraftPrefix(record.caseInfo?.canonicalCaseName || record.caseInfo?.caseName || "").replace(/\s+/g, " "),
    String(record.corporateEvent?.eventType || "general").trim(),
    String(record.corporateEvent?.round || "1").trim(),
    primaryDate,
    officersSig,
  ].join("::");
  return `case-v1-${crypto.createHash("sha256").update(seed).digest("hex").slice(0, 24)}`;
}

export function buildPopupFieldMap(record) {
  return POPUP_FIELD_SPECS.map((spec) => {
    const val = getByPath(record, spec.key);
    return {
      key: spec.key,
      section: spec.section,
      controlType: spec.controlType,
      candidateSelectors: spec.candidateSelectors,
      labels: spec.labels,
      selectorStatus: spec.selectorStatus,
      value: val == null ? "" : String(val),
    };
  }).filter((item) => item.value !== "");
}

export function buildCanonicalCaseRecord(
  rawInput,
  { draftPrefixOverride = undefined, officeIdOverride = "", corpKeyOverride = "" } = {},
) {
  let baseObj;
  let parsedFromMemo = null;

  if (typeof rawInput === "string") {
    parsedFromMemo = parseConsultationMemo(rawInput, { officeId: officeIdOverride });
    baseObj = parsedFromMemo;
  } else if (rawInput && typeof rawInput === "object") {
    if (typeof rawInput.memo === "string" && rawInput.memo.trim()) {
      parsedFromMemo = parseConsultationMemo(rawInput.memo, { officeId: officeIdOverride || rawInput.officeId || "" });
      baseObj = {
        ...parsedFromMemo,
        ...rawInput,
        caseInfo: { ...(parsedFromMemo.caseInfo || {}), ...(rawInput.caseInfo || {}) },
        client: { ...(parsedFromMemo.client || {}), ...(rawInput.client || {}) },
        contactPerson: { ...(parsedFromMemo.contactPerson || {}), ...(rawInput.contactPerson || {}) },
        counterparty: rawInput.counterparty !== undefined ? rawInput.counterparty : parsedFromMemo.counterparty,
        corporateEvent: {
          ...(parsedFromMemo.corporateEvent || {}),
          ...(rawInput.corporateEvent || {}),
          officers: rawInput.corporateEvent?.officers || parsedFromMemo.corporateEvent?.officers || [],
          meetingSchedule: {
            ...(parsedFromMemo.corporateEvent?.meetingSchedule || {}),
            ...(rawInput.corporateEvent?.meetingSchedule || {}),
          },
        },
      };
    } else {
      baseObj = rawInput;
    }
  } else {
    baseObj = {};
  }

  const draftPrefixEnabled =
    draftPrefixOverride !== undefined
      ? Boolean(draftPrefixOverride)
      : baseObj.draftPrefix !== undefined
        ? Boolean(baseObj.draftPrefix)
        : true;

  const ci = baseObj.caseInfo || {};
  const cl = baseObj.client || {};
  const cp = baseObj.contactPerson || {};
  const ctp = baseObj.counterparty || null;
  const ce = baseObj.corporateEvent || {};

  const category = String(ci.category || "").trim();
  const catMeta = CASE_CATEGORIES[category] || null;
  const subCategory = String(ci.subCategory || (catMeta ? catMeta.subCategories[0] : "")).trim();
  const rawCaseName = String(ci.caseName || "").trim();
  const canonicalCaseName = stripDraftPrefix(rawCaseName);
  const displayCaseName = applyDraftPrefix(canonicalCaseName, draftPrefixEnabled);

  const bizNorm = normalizeBusinessNumber(cl.businessNumber);
  const corpRegNorm = normalizeCorpRegNumber(cl.corpRegNumber);
  const retainerNorm = normalizeDate(ci.retainerDate);
  const filingNorm = normalizeDate(ci.filingDate);
  const dueNorm = normalizeDate(ci.dueDate);

  const officeId = String(officeIdOverride || baseObj.officeId || "").trim();

  const normalizedClient = {
    entityType: String(cl.entityType || "").trim(),
    name: String(cl.name || "").trim(),
    partyRole: String(cl.partyRole || (catMeta ? catMeta.defaultPartyRole : "")).trim(),
    representative: String(cl.representative || "").trim(),
    businessNumber: bizNorm.value,
    corpRegNumber: corpRegNorm.value,
    address: String(cl.address || "").trim(),
    phone: String(cl.phone || "").trim(),
    email: String(cl.email || "").trim(),
    identityVerification: cl.identityVerification
      ? {
          division: String(cl.identityVerification.division || "").trim(),
          method: String(cl.identityVerification.method || "").trim(),
        }
      : { division: "", method: "" },
  };

  const corpKeyInfo = deriveCorpKey(normalizedClient, corpKeyOverride || baseObj.corpKey);

  const officerDateValidations = [];
  const officers = Array.isArray(ce.officers)
    ? ce.officers.map((o, idx) => {
        const ts = normalizeDate(o.termStartDate);
        const te = normalizeDate(o.termEndDate);
        const sd = normalizeDate(o.scheduledDate);
        officerDateValidations.push({
          index: idx,
          name: String(o.name || "").trim(),
          termStartValid: ts.valid,
          termEndValid: te.valid,
          scheduledValid: sd.valid,
        });
        return {
          name: String(o.name || "").trim(),
          role: String(o.role || "").trim(),
          action: String(o.action || "reappointment").trim(),
          termStartDate: ts.value,
          termEndDate: te.value,
          scheduledDate: sd.value,
          ...(o.corpKey ? { corpKey: String(o.corpKey).trim() } : {}),
          ...(o.corpName ? { corpName: String(o.corpName).trim() } : {}),
        };
      })
    : [];

  const ms = ce.meetingSchedule || {};
  const noticeNorm = normalizeDate(ms.noticeDate);
  const shareholderNorm = normalizeDate(ms.shareholderMeetingDate);
  const boardNorm = normalizeDate(ms.boardMeetingDate);
  const recordNorm = normalizeDate(ms.recordDate);

  const record = {
    schemaVersion: SCHEMA_VERSION,
    plugin: "colaw-case",
    officeId,
    corpKey: corpKeyInfo.corpKey,
    idempotencyKey: "",
    draftPrefix: draftPrefixEnabled,
    caseInfo: {
      category,
      subCategory,
      managementDivision: String(ci.managementDivision || (catMeta ? catMeta.managementDivision : "기타")).trim(),
      progressStatus: String(ci.progressStatus || "수임/미착수").trim(),
      caseName: displayCaseName,
      canonicalCaseName,
      electronicFiling: ci.electronicFiling !== undefined ? Boolean(ci.electronicFiling) : true,
      receiptMethod: String(ci.receiptMethod || "전자").trim(),
      retainerDate: retainerNorm.value,
      filingDate: filingNorm.value,
      dueDate: dueNorm.value,
      leadStaff: String(ci.leadStaff || "").trim(),
      subStaff: String(ci.subStaff || "").trim(),
      progressStaff: String(ci.progressStaff || "").trim(),
      mandatary: String(ci.mandatary || "").trim(),
      jurisdiction: String(ci.jurisdiction || "").trim(),
      subjectMatter: String(ci.subjectMatter || "").trim(),
      requestContent: String(ci.requestContent || "").trim(),
      remarks: String(ci.remarks || "").trim(),
    },
    client: normalizedClient,
    contactPerson: {
      name: String(cp.name || "").trim(),
      title: String(cp.title || "").trim(),
      phone: String(cp.phone || "").trim(),
      email: String(cp.email || "").trim(),
    },
    counterparty: ctp && (ctp.name || ctp.partyRole)
      ? {
          name: String(ctp.name || "").trim(),
          partyRole: String(ctp.partyRole || "").trim(),
          businessNumber: normalizeBusinessNumber(ctp.businessNumber).value,
          corpRegNumber: normalizeCorpRegNumber(ctp.corpRegNumber).value,
        }
      : null,
    corporateEvent: {
      eventType: String(ce.eventType || "general").trim(),
      corpName: String(ce.corpName || (normalizedClient.entityType === "법인/비법인" ? normalizedClient.name : "")).trim(),
      corpKey: String(ce.corpKey || corpKeyInfo.corpKey).trim(),
      round: String(ce.round || "").trim(),
      documentVersion: String(ce.documentVersion || "").trim(),
      officers,
      meetingSchedule: {
        noticeDate: noticeNorm.value,
        shareholderMeetingDate: shareholderNorm.value,
        boardMeetingDate: boardNorm.value,
        recordDate: recordNorm.value,
      },
    },
    downstreamHandoff: {
      targets: ["NSM-14106", "NSM-15276"],
      reuseKeys: {
        schemaVersion: SCHEMA_VERSION,
        officeId,
        corpKey: corpKeyInfo.corpKey,
        idempotencyKey: "",
      },
      caseRef: {
        casebasicsseq: "",
        diaryyear: "",
        caseName: displayCaseName,
        draftStatus: "draft",
      },
    },
    popupFieldMap: [],
  };

  record.idempotencyKey = computeCanonicalIdempotencyKey(record);
  record.downstreamHandoff.reuseKeys.idempotencyKey = record.idempotencyKey;
  record.popupFieldMap = buildPopupFieldMap(record);

  const meta = {
    expectedOfficeId: String(baseObj.expectedOfficeId || "").trim(),
    expectedCorpKey: String(baseObj.expectedCorpKey || "").trim(),
    corpKeyInfo,
    bizValid: bizNorm.valid,
    corpRegValid: corpRegNorm.valid,
    dateValidations: {
      retainerDate: retainerNorm.valid,
      filingDate: filingNorm.valid,
      dueDate: dueNorm.valid,
      noticeDate: noticeNorm.valid,
      shareholderMeetingDate: shareholderNorm.valid,
      boardMeetingDate: boardNorm.valid,
      recordDate: recordNorm.valid,
    },
    officerDateValidations,
    extractedIdentifiers:
      parsedFromMemo?.extractedIdentifiers ||
      baseObj.extractedIdentifiers ||
      (typeof baseObj.memo === "string" ? parseConsultationMemo(baseObj.memo).extractedIdentifiers : { corpRegNumbers: [], businessNumbers: [] }),
  };

  return { record, meta };
}
