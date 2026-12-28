// Canonical corporate change-registration schema (v1.0.0) with Week 3 (colaw-case) & Week 4 (colaw-officers) adapters.
import crypto from "node:crypto";
import { CHANGE_REASONS, SUBMIT_METHODS, WIZARD_FIELD_SPECS, WIZARD_TABS } from "./catalog.mjs";
import {
  buildCostEstimatePayload,
  buildMinutesAndAttachments,
  calculateRegistrationDeadline,
  deriveRequiredOrgansForOfficer,
  evaluateGovernance,
  isCeoPosition,
  normalizeAction,
  normalizeDateIso,
  normalizePosition,
  normalizePurposeAction,
  OFFICER_CHANGE_EDU_TAX_KRW,
  OFFICER_CHANGE_REG_TAX_KRW,
  parseDateIso,
  REGULATED_PURPOSE_KEYWORDS,
} from "./legal-rules.mjs";
import { assessLocation3, normalizeTransferScope } from "./region-tax.mjs";

export const SCHEMA_VERSION = "1.0.0";
export const DRAFT_PREFIX = "[AI초안]";

/**
 * Strip leading [AI초안] prefix from a title/case name.
 */
export function stripDraftPrefix(name) {
  return String(name ?? "")
    .replace(/^(?:\[AI초안\]\s*)+/i, "")
    .trim();
}

/**
 * Apply or strip [AI초안] prefix based on `enabled` (default true).
 */
export function applyDraftPrefix(title, enabled = true) {
  const clean = stripDraftPrefix(title);
  if (!clean) return "";
  return enabled ? `${DRAFT_PREFIX} ${clean}` : clean;
}

/**
 * Normalize Korean corporate registration number to 6-7 dashed format.
 */
export function normalizeCorpRegNo(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { value: "", valid: true };
  const digits = s.replace(/\D/g, "");
  if (digits.length !== 13) return { value: s, valid: false };
  return { value: `${digits.slice(0, 6)}-${digits.slice(6)}`, valid: true };
}

/**
 * Normalize corporate name for comparison (strip legal entity markers & spaces).
 */
export function normalizeCorpName(name) {
  return String(name ?? "")
    .replace(/주식회사|\(주\)|㈜/g, "")
    .replace(/\s+/g, "")
    .trim()
    .toLowerCase();
}

/**
 * Derive canonical corpKey matching colaw-case and colaw-officers (`corp:<13digits>` / `biz:<10digits>` / `corp-name:<norm>`).
 */
export function deriveCorpKey({ corpKey = "", corpRegNo = "", businessNumber = "", companyName = "" } = {}) {
  const explicit = String(corpKey ?? "").trim();
  const corpDigits = String(corpRegNo ?? "").replace(/\D/g, "");
  const bizDigits = String(businessNumber ?? "").replace(/\D/g, "");

  let derived = "";
  if (corpDigits.length === 13) {
    derived = `corp:${corpDigits}`;
  } else if (bizDigits.length === 10) {
    derived = `biz:${bizDigits}`;
  } else if (companyName) {
    derived = `corp-name:${normalizeCorpName(companyName)}`;
  }

  return {
    corpKey: explicit || derived,
    derivedCorpKey: derived,
    explicitCorpKey: explicit,
  };
}

/**
 * Adapt Week 3 `plugins/colaw-case/` schema v1.0.0 output/input into colaw-change partial input.
 */
export function adaptColawCaseInput(caseInput) {
  if (!caseInput || typeof caseInput !== "object") return null;
  const isCaseShape =
    caseInput.plugin === "colaw-case" ||
    Boolean(caseInput.caseInfo && caseInput.client);
  if (!isCaseShape) return null;

  const ci = caseInput.caseInfo || {};
  const cl = caseInput.client || {};
  const ce = caseInput.corporateEvent || {};
  const ms = ce.meetingSchedule || {};
  const effectiveDefault = ms.shareholderMeetingDate || ms.boardMeetingDate || "";

  return {
    sourceType: "colaw-case",
    officeId: String(caseInput.officeId || "").trim(),
    corpKey: String(caseInput.corpKey || ce.corpKey || "").trim(),
    companyName: String(ce.corpName || cl.name || "").trim(),
    corpRegNo: String(cl.corpRegNumber || cl.corpRegNo || "").trim(),
    businessNumber: String(cl.businessNumber || "").trim(),
    officeAddress: String(cl.address || "").trim(),
    jurisdiction: String(ci.jurisdiction || "").trim(),
    submitMethod: SUBMIT_METHODS.includes(ci.receiptMethod) ? ci.receiptMethod : "전자",
    filingDate: String(ci.filingDate || "").trim(),
    draftTitle: stripDraftPrefix(ci.canonicalCaseName || ci.caseName || ""),
    round: String(ce.round || "").trim(),
    documentVersion: String(ce.documentVersion || "").trim(),
    meetingSchedule: {
      recordDate: String(ms.recordDate || "").trim(),
      noticeDate: String(ms.noticeDate || "").trim(),
      shareholderMeetingDate: String(ms.shareholderMeetingDate || "").trim(),
      boardMeetingDate: String(ms.boardMeetingDate || "").trim(),
    },
    officers: Array.isArray(ce.officers)
      ? ce.officers.map((o) => ({
          name: String(o.name || "").trim(),
          position: normalizePosition(o.role || o.position),
          action: normalizeAction(o.action || "reappointment"),
          termStartDate: String(o.termStartDate || "").trim(),
          termEndDate: String(o.termEndDate || "").trim(),
          effectiveDate: String(o.scheduledDate || o.effectiveDate || effectiveDefault || "").trim(),
          corpKey: o.corpKey ? String(o.corpKey).trim() : "",
          corpName: o.corpName ? String(o.corpName).trim() : "",
        }))
      : [],
    sourceRef: {
      caseIdempotencyKey: caseInput.idempotencyKey || caseInput.downstreamHandoff?.reuseKeys?.idempotencyKey || "",
      caseRef: caseInput.downstreamHandoff?.caseRef || null,
      caseName: ci.caseName || "",
    },
  };
}

/**
 * Adapt Week 4 `plugins/colaw-officers/` full report or `downstream.week7_officerChange_NSM14106` payload.
 */
export function adaptColawOfficersInput(officersInput) {
  if (!officersInput || typeof officersInput !== "object") return null;
  const payload = officersInput.downstream?.week7_officerChange_NSM14106
    ? officersInput.downstream.week7_officerChange_NSM14106
    : officersInput.week7_officerChange_NSM14106
      ? officersInput.week7_officerChange_NSM14106
      : Array.isArray(officersInput.targets) && officersInput.scenario
        ? officersInput
        : null;
  if (!payload) return null;

  const asOfDate = String(payload.asOfDate || officersInput.asOfDate || "").trim();
  return {
    sourceType: "colaw-officers",
    officeId: String(payload.officeId || officersInput.officeId || "").trim(),
    corpKey: String(payload.corpKey || officersInput.corpKey || "").trim(),
    companyName: String(payload.companyName || officersInput.companyName || "").trim(),
    corpRegNo: String(payload.corpRegNo || officersInput.corpRegNo || "").trim(),
    asOfDate,
    capital: payload.capital ?? null,
    hasBoardOfDirectors: typeof payload.hasBoardOfDirectors === "boolean" ? payload.hasBoardOfDirectors : undefined,
    officers: Array.isArray(payload.targets)
      ? payload.targets.map((t) => {
          const candidates = Array.isArray(t.changeTypeCandidates) ? t.changeTypeCandidates : [];
          const primaryAction = normalizeAction(candidates[0] || "reappointment");
          const expiry = String(t.effectiveExpiryDate || "").trim();
          const defaultEff =
            primaryAction === "reappointment" && expiry && (!asOfDate || expiry >= asOfDate)
              ? expiry
              : "";
          return {
            name: String(t.name || "").trim(),
            position: normalizePosition(t.position),
            action: primaryAction,
            termStartDate: String(t.reappointedDate || t.appointedDate || "").trim(),
            termEndDate: expiry,
            effectiveDate: defaultEff,
            registrationDeadline: String(t.registrationDeadline || "").trim(),
            requiredResolutionOrgan: String(t.requiredResolutionOrgan || "").trim(),
            expiryBucket: t.expiryBucket || "",
            fineRiskLevel: t.fineRiskLevel || "",
            manualReviewRequired: Boolean(t.manualReviewRequired),
          };
        })
      : [],
    sourceRef: {
      officersIdempotencyKey: payload.idempotencyKey || officersInput.idempotencyKey || "",
      officersAsOfDate: asOfDate,
      scenario: payload.scenario || "officer_reappointment",
    },
  };
}

function getByPath(obj, dotPath) {
  return dotPath.split(".").reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

/**
 * Compute deterministic idempotency key for change-registration draft records.
 */
export function computeCanonicalIdempotencyKey(record) {
  const officersSig = (record.registration?.officers || [])
    .map((o) => `${o.name}:${o.position}:${o.action}:${o.subReason || ""}:${o.termEndDate || ""}:${o.effectiveDate || ""}`)
    .sort()
    .join("|");
  const reasons = record.changeReasons || [];
  const reasonsSig = [...reasons].sort().join(",");
  const isOfficerOnly = reasons.length === 1 && reasons[0] === "officer_change";
  const parts = [
    String(record.officeId || "").trim().toUpperCase(),
    String(record.corpKey || "").trim(),
    reasonsSig,
    String(record.round || "1").trim(),
    String(record.registration?.effectiveDate || record.minutes?.shareholderMeetingDate || "").trim(),
    officersSig,
  ];
  if (!isOfficerOnly) {
    const t = record.registration?.headOfficeTransfer;
    const f = record.registration?.firmNameChange;
    const p = record.registration?.purposeChange;
    if (t) {
      parts.push(`HOT:${t.transferScope}:${t.oldAddress}:${t.newAddress}:${t.newJurisdiction}:${t.effectiveDate}`);
    }
    if (f) {
      parts.push(`FNC:${f.oldCompanyName}:${f.newCompanyName}:${f.effectiveDate}`);
    }
    if (p) {
      const pSig = (p.operations || [])
        .map((op) => `${op.action}:${op.oldText || ""}:${op.text || ""}`)
        .sort()
        .join("|");
      parts.push(`PC:${p.effectiveDate}:${pSig}`);
    }
  }
  const seed = parts.join("::");
  return `chg-v1-${crypto.createHash("sha256").update(seed).digest("hex").slice(0, 24)}`;
}

function buildWizardStepPayloads(record) {
  return WIZARD_TABS.map((tabMeta) => {
    const fields = WIZARD_FIELD_SPECS.filter((s) => s.tab === tabMeta.tab)
      .map((spec) => {
        const val = getByPath(record, spec.key);
        return {
          key: spec.key,
          tab: spec.tab,
          controlType: spec.controlType,
          candidateSelectors: spec.candidateSelectors,
          labels: spec.labels,
          selectorStatus: spec.selectorStatus,
          value: val == null ? "" : String(val),
        };
      })
      .filter((item) => item.value !== "");
    return {
      index: tabMeta.index,
      tab: tabMeta.tab,
      label: tabMeta.label,
      path: tabMeta.path,
      savePaths: tabMeta.savePaths,
      saveMode: tabMeta.saveMode,
      selectorVerification: "candidate_unverified_offline",
      fields,
    };
  });
}

function mergeAdaptedInputs(rawInput, { caseInput = null, officersInput = null } = {}) {
  const raw = rawInput && typeof rawInput === "object" ? rawInput : {};
  const directCase = adaptColawCaseInput(raw);
  const directOfficers = adaptColawOfficersInput(raw);

  const attachedCase = caseInput ? adaptColawCaseInput(caseInput) : raw.caseRecord ? adaptColawCaseInput(raw.caseRecord) : null;
  const attachedOfficers = officersInput
    ? adaptColawOfficersInput(officersInput)
    : raw.officersReport
      ? adaptColawOfficersInput(raw.officersReport)
      : null;

  const caseAdapted = attachedCase || (directCase && !raw.foundation && !raw.registration ? directCase : null);
  const officersAdapted = attachedOfficers || (directOfficers && !raw.foundation && !raw.registration ? directOfficers : null);

  return { raw, caseAdapted, officersAdapted };
}

/**
 * Normalize raw/adapted inputs into the canonical colaw-change v1.0.0 draft record.
 */
export function buildCanonicalChangeRecord(
  rawInput,
  {
    caseInput = null,
    officersInput = null,
    draftPrefixOverride = undefined,
    officeIdOverride = "",
    corpKeyOverride = "",
    asOfDateOverride = "",
  } = {},
) {
  const { raw, caseAdapted, officersAdapted } = mergeAdaptedInputs(rawInput, { caseInput, officersInput });

  const draftPrefixEnabled =
    draftPrefixOverride !== undefined
      ? Boolean(draftPrefixOverride)
      : raw.draftPrefix !== undefined
        ? Boolean(raw.draftPrefix)
        : true;

  const fRaw = raw.foundation || {};
  const sRaw = raw.scale || {};
  const bRaw = raw.baseitem || {};
  const rRaw = raw.registration || {};
  const mRaw = raw.minutes || {};
  const tRaw = raw.tax || {};

  const officeId = String(
    officeIdOverride || raw.officeId || caseAdapted?.officeId || officersAdapted?.officeId || "",
  ).trim();

  const companyName = String(
    fRaw.companyName || raw.companyName || caseAdapted?.companyName || officersAdapted?.companyName || "",
  ).trim();
  const rawCorpReg = String(
    fRaw.corpRegNo || fRaw.corpRegNumber || raw.corpRegNo || raw.corpRegNumber || caseAdapted?.corpRegNo || officersAdapted?.corpRegNo || "",
  ).trim();
  const corpRegNorm = normalizeCorpRegNo(rawCorpReg);

  const rawBiz = String(fRaw.businessNumber || raw.businessNumber || caseAdapted?.businessNumber || "").trim();
  const corpKeyInfo = deriveCorpKey({
    corpKey: corpKeyOverride || raw.corpKey || caseAdapted?.corpKey || officersAdapted?.corpKey || "",
    corpRegNo: corpRegNorm.value,
    businessNumber: rawBiz,
    companyName,
  });

  const asOfDate =
    normalizeDateIso(asOfDateOverride || raw.asOfDate || officersAdapted?.asOfDate) ||
    "2026-12-15";

  const hasRawTransfer = Boolean(rRaw.headOfficeTransfer || raw.headOfficeTransfer);
  const hasRawFirmName = Boolean(rRaw.firmNameChange || raw.firmNameChange);
  const hasRawPurpose = Boolean(rRaw.purposeChange || raw.purposeChange);
  const hasRawOfficers =
    (Array.isArray(rRaw.officers) && rRaw.officers.length > 0) ||
    (Array.isArray(raw.officers) && raw.officers.length > 0) ||
    Boolean(caseAdapted?.officers?.length) ||
    Boolean(officersAdapted?.officers?.length);

  let inferredReasons = [];
  if (hasRawTransfer) inferredReasons.push("head_office_transfer");
  if (hasRawFirmName) inferredReasons.push("firm_name_change");
  if (hasRawPurpose) inferredReasons.push("purpose_change");
  if (hasRawOfficers) inferredReasons.push("officer_change");

  const changeReasons = Array.isArray(raw.changeReasons) && raw.changeReasons.length
    ? raw.changeReasons.map((x) => String(x).trim()).filter(Boolean)
    : raw.reason
      ? [String(raw.reason).trim()]
      : inferredReasons.length
        ? inferredReasons
        : ["officer_change"];
  const primaryReason = changeReasons[0] || "officer_change";
  const primaryReasonMeta = CHANGE_REASONS[primaryReason] || null;
  const hasOfficerReason = changeReasons.includes("officer_change");
  const hasTransferReason = changeReasons.includes("head_office_transfer");
  const hasFirmNameReason = changeReasons.includes("firm_name_change");
  const hasPurposeReason = changeReasons.includes("purpose_change");

  const submitMethod = String(
    fRaw.submitMethod || raw.submitMethod || caseAdapted?.submitMethod || "전자",
  ).trim();

  const msRaw = mRaw.meetingSchedule || raw.meetingSchedule || caseAdapted?.meetingSchedule || {};
  const recordDateP = parseDateIso(mRaw.recordDate ?? msRaw.recordDate);
  const noticeDateP = parseDateIso(mRaw.noticeDate ?? msRaw.noticeDate);
  const shareholderDateP = parseDateIso(mRaw.shareholderMeetingDate ?? msRaw.shareholderMeetingDate);
  const boardDateP = parseDateIso(mRaw.boardMeetingDate ?? msRaw.boardMeetingDate);
  const decisionDateP = parseDateIso(mRaw.decisionDate ?? msRaw.decisionDate);
  const filingDateP = parseDateIso(bRaw.filingDate ?? raw.filingDate ?? caseAdapted?.filingDate);

  const officeAddress = String(bRaw.officeAddress || raw.officeAddress || caseAdapted?.officeAddress || "").trim();
  const jurisdiction = String(fRaw.jurisdiction || raw.jurisdiction || caseAdapted?.jurisdiction || "").trim();

  // Normalize head-office transfer (관내·관외)
  const rawTransfer = rRaw.headOfficeTransfer || raw.headOfficeTransfer || null;
  let headOfficeTransfer = null;
  const week9DateValidations = {};
  if (hasTransferReason || rawTransfer) {
    const tIn = rawTransfer && typeof rawTransfer === "object" ? rawTransfer : {};
    const transferScope = normalizeTransferScope(tIn.transferScope || tIn.scope || "");
    const oldAddress = String(tIn.oldAddress || officeAddress).trim();
    const newAddress = String(tIn.newAddress || "").trim();
    const oldJurisdiction = String(tIn.oldJurisdiction || jurisdiction).trim();
    const newJurisdiction = String(
      tIn.newJurisdiction || (transferScope === "in_jurisdiction" ? oldJurisdiction : ""),
    ).trim();
    const effRaw = tIn.effectiveDate ?? rRaw.effectiveDate ?? boardDateP.value ?? decisionDateP.value ?? shareholderDateP.value ?? "";
    const tEffP = parseDateIso(effRaw);
    week9DateValidations.headOfficeTransferEffectiveDate = tEffP.valid;

    const oldRegion = assessLocation3({ address: oldAddress, explicitLocation: tIn.oldLocation || "" });
    const newRegion = assessLocation3({ address: newAddress, explicitLocation: tIn.newLocation || "" });
    const requiresArticlesAmendment =
      tIn.requiresArticlesAmendment !== undefined
        ? Boolean(tIn.requiresArticlesAmendment)
        : transferScope === "outside_jurisdiction";

    headOfficeTransfer = {
      transferScope,
      transferScopeLabel:
        transferScope === "outside_jurisdiction"
          ? "관외 본점이전"
          : transferScope === "in_jurisdiction"
            ? "관내 본점이전"
            : transferScope,
      oldAddress,
      newAddress,
      oldJurisdiction,
      newJurisdiction,
      requiresArticlesAmendment,
      effectiveDate: tEffP.value,
      registrationDeadline: tEffP.value ? calculateRegistrationDeadline(tEffP.value) : "",
      oldRegion,
      newRegion,
      oldLocation: oldRegion.locationCode,
      newLocation: newRegion.locationCode,
      taxReduction: Boolean(tIn.taxReduction),
      sameNameCheckDone: Boolean(tIn.sameNameCheckDone),
      articlesCurrentLocationClause: String(tIn.articlesCurrentLocationClause || "").trim(),
      articlesNewLocationClause: String(tIn.articlesNewLocationClause || "").trim(),
      resolutionOrgan: String(tIn.resolutionOrgan || "").trim(),
    };
  }

  // Normalize firm-name change (상호변경)
  const rawFirmName = rRaw.firmNameChange || raw.firmNameChange || null;
  let firmNameChange = null;
  if (hasFirmNameReason || rawFirmName) {
    const fIn = rawFirmName && typeof rawFirmName === "object" ? rawFirmName : {};
    const effRaw = fIn.effectiveDate ?? rRaw.effectiveDate ?? shareholderDateP.value ?? "";
    const fEffP = parseDateIso(effRaw);
    week9DateValidations.firmNameChangeEffectiveDate = fEffP.valid;
    firmNameChange = {
      oldCompanyName: String(fIn.oldCompanyName || companyName).trim(),
      newCompanyName: String(fIn.newCompanyName || "").trim(),
      newEnglishName: String(fIn.newEnglishName || "").trim(),
      effectiveDate: fEffP.value,
      registrationDeadline: fEffP.value ? calculateRegistrationDeadline(fEffP.value) : "",
      sameJurisdictionNameCheckDone: Boolean(fIn.sameJurisdictionNameCheckDone),
      sealChangePlanned: fIn.sealChangePlanned !== undefined ? Boolean(fIn.sealChangePlanned) : true,
      resolutionOrgan: String(fIn.resolutionOrgan || "").trim(),
    };
  }

  // Normalize purpose change (목적변경)
  const rawPurpose = rRaw.purposeChange || raw.purposeChange || null;
  let purposeChange = null;
  if (hasPurposeReason || rawPurpose) {
    const pIn = rawPurpose && typeof rawPurpose === "object" ? rawPurpose : {};
    const effRaw = pIn.effectiveDate ?? rRaw.effectiveDate ?? shareholderDateP.value ?? "";
    const pEffP = parseDateIso(effRaw);
    week9DateValidations.purposeChangeEffectiveDate = pEffP.valid;
    const rawOps = Array.isArray(pIn.operations)
      ? pIn.operations
      : Array.isArray(pIn.items)
        ? pIn.items
        : [];
    const operations = rawOps.map((op) => ({
      action: normalizePurposeAction(op?.action || ""),
      oldText: String(op?.oldText || "").trim(),
      text: String(op?.text || op?.content || "").trim(),
      ksCode: String(op?.ksCode || "").trim(),
    }));
    const activeTexts = operations
      .filter((op) => op.action !== "delete")
      .map((op) => op.text)
      .filter(Boolean)
      .join(" ");
    const regulatedKeywordsDetected = [
      ...new Set(REGULATED_PURPOSE_KEYWORDS.filter((kw) => activeTexts.includes(kw))),
    ];
    const purposeSummaryText = operations
      .map((op) => {
        const label = op.action === "add" ? "추가" : op.action === "modify" ? "변경" : op.action === "delete" ? "삭제" : op.action;
        if (op.action === "modify") return `[${label}] ${op.oldText} → ${op.text}`;
        return `[${label}] ${op.text || op.oldText}`;
      })
      .join("\n");
    purposeChange = {
      operations,
      regulatedKeywordsDetected,
      effectiveDate: pEffP.value,
      registrationDeadline: pEffP.value ? calculateRegistrationDeadline(pEffP.value) : "",
      purposeSummaryText,
      resolutionOrgan: String(pIn.resolutionOrgan || "").trim(),
    };
  }

  const rawOfficers = Array.isArray(rRaw.officers)
    ? rRaw.officers
    : Array.isArray(raw.officers)
      ? raw.officers
      : caseAdapted?.officers?.length
        ? caseAdapted.officers
        : officersAdapted?.officers || [];

  const officerDateValidations = [];
  const officers = rawOfficers.map((o, idx) => {
    const startP = parseDateIso(o.termStartDate ?? o.appointedDate ?? o.reappointedDate);
    const endP = parseDateIso(o.termEndDate ?? o.effectiveExpiryDate ?? o.expiryDate);
    const effP = parseDateIso(
      o.effectiveDate ?? o.scheduledDate ?? shareholderDateP.value ?? boardDateP.value ?? "",
    );
    officerDateValidations.push({
      index: idx,
      name: String(o.name || "").trim(),
      termStartValid: startP.valid,
      termEndValid: endP.valid,
      effectiveValid: effP.valid,
    });
    const position = normalizePosition(o.position || o.role);
    const action = normalizeAction(o.action || "reappointment");
    return {
      name: String(o.name || "").trim(),
      position,
      action,
      subReason: String(o.subReason || (action === "resignation" ? "사임" : "")).trim(),
      termStartDate: startP.value,
      termEndDate: endP.value,
      effectiveDate: effP.value,
      registrationDeadline: effP.value ? calculateRegistrationDeadline(effP.value) : "",
      address: String(o.address || "").trim(),
      residentNumber: String(o.residentNumber || "").trim(),
      resolutionOrgan: String(o.resolutionOrgan || o.requiredResolutionOrgan || "").trim(),
      corpKey: String(o.corpKey || "").trim(),
      corpName: String(o.corpName || "").trim(),
    };
  });

  const capital = sRaw.capital ?? raw.capital ?? officersAdapted?.capital ?? null;
  const activeDirectorCount =
    sRaw.activeDirectorCount ??
    raw.activeDirectorCount ??
    (officers.filter((o) => /이사/.test(o.position) && !/감사/.test(o.position) && o.action !== "resignation").length || null);
  const activeAuditorCount =
    sRaw.activeAuditorCount ??
    raw.activeAuditorCount ??
    (officers.filter((o) => o.position === "감사" && o.action !== "resignation").length || null);
  const rawHasBoard =
    typeof sRaw.hasBoardOfDirectors === "boolean"
      ? sRaw.hasBoardOfDirectors
      : typeof raw.hasBoardOfDirectors === "boolean"
        ? raw.hasBoardOfDirectors
        : officersAdapted?.hasBoardOfDirectors;

  const governance = evaluateGovernance({
    capital,
    activeDirectorCount,
    activeAuditorCount,
    hasBoardOfDirectors: rawHasBoard,
    auditSystem: sRaw.auditSystem || raw.auditSystem || "",
  });

  const officersWithOrgans = officers.map((o) => {
    const derived = deriveRequiredOrgansForOfficer({
      position: o.position,
      action: o.action,
      subReason: o.subReason,
      hasBoardOfDirectors: governance.hasBoardOfDirectors,
      smallCorpException: governance.smallCorpException,
    });
    return {
      ...o,
      requiredOrgans: derived.requiredOrgans,
      forbiddenOrgans: derived.forbiddenOrgans,
      recommendedResolutionOrgan: derived.summaryLabel,
    };
  });

  const round = String(raw.round || caseAdapted?.round || "1").trim();
  const documentVersion = String(raw.documentVersion || caseAdapted?.documentVersion || "v1").trim();

  const isOfficerOnly = changeReasons.length === 1 && changeReasons[0] === "officer_change";
  const defaultReasonLabel = isOfficerOnly
    ? "임원 변경등기"
    : changeReasons.map((r) => CHANGE_REASONS[r]?.label || r).join("·") + " 변경등기";
  const defaultTitle =
    stripDraftPrefix(fRaw.draftTitle || raw.draftTitle || caseAdapted?.draftTitle || "") ||
    `${companyName || "주식회사"} 제${round}기 ${defaultReasonLabel}`;
  const canonicalTitle = stripDraftPrefix(defaultTitle);
  const displayDraftTitle = applyDraftPrefix(canonicalTitle, draftPrefixEnabled);

  const primaryEffectiveDate =
    normalizeDateIso(rRaw.effectiveDate) ||
    headOfficeTransfer?.effectiveDate ||
    firmNameChange?.effectiveDate ||
    purposeChange?.effectiveDate ||
    officersWithOrgans.find((o) => o.effectiveDate)?.effectiveDate ||
    shareholderDateP.value ||
    boardDateP.value ||
    decisionDateP.value ||
    "";

  const officerSummaryText = officersWithOrgans
    .map((o) => {
      const actLabel =
        o.action === "reappointment"
          ? "중임"
          : o.action === "appointment"
            ? "취임"
            : o.action === "representative_change"
              ? "대표권변경"
              : o.subReason || "퇴임";
      return `${o.position} ${o.name} (${o.effectiveDate || "일자미정"} ${actLabel})`;
    })
    .join("\n");

  const combinedParts = [];
  if (headOfficeTransfer) {
    combinedParts.push(
      `[본점이전·${headOfficeTransfer.transferScopeLabel}] ${headOfficeTransfer.oldAddress || "-"} → ${headOfficeTransfer.newAddress || "-"} (${headOfficeTransfer.effectiveDate || "일자미정"})`,
    );
  }
  if (firmNameChange) {
    combinedParts.push(
      `[상호변경] ${firmNameChange.oldCompanyName || "-"} → ${firmNameChange.newCompanyName || "-"} (${firmNameChange.effectiveDate || "일자미정"})`,
    );
  }
  if (purposeChange && purposeChange.purposeSummaryText) {
    combinedParts.push(`[목적변경 (${purposeChange.effectiveDate || "일자미정"})]\n${purposeChange.purposeSummaryText}`);
  }
  if (hasOfficerReason && officerSummaryText) {
    combinedParts.push(`[임원변경]\n${officerSummaryText}`);
  }
  const combinedRegistrationSummaryText = isOfficerOnly ? "" : combinedParts.join("\n");

  const autoAgendas = [];
  if (hasOfficerReason) {
    for (const o of officersWithOrgans.filter((item) => item.requiredOrgans.length > 0)) {
      for (const organ of o.requiredOrgans) {
        autoAgendas.push({
          title: `${o.position} ${o.name} ${o.action === "reappointment" ? "중임" : o.action === "appointment" ? "취임" : o.action === "representative_change" ? "대표권변경" : "해임"}의 건`,
          organ,
          officerName: o.name,
          position: o.position,
          action: o.action,
        });
      }
    }
  }
  if (hasTransferReason && headOfficeTransfer) {
    if (headOfficeTransfer.requiresArticlesAmendment) {
      autoAgendas.push({
        title: `정관 변경(본점 소재지: ${headOfficeTransfer.articlesNewLocationClause || headOfficeTransfer.newRegion.parsed.sigungu || headOfficeTransfer.newAddress})의 건`,
        organ: "주주총회",
        changeReason: "head_office_transfer",
      });
    }
    autoAgendas.push({
      title: `본점이전 구체적 장소 및 이전일자 결정의 건(${headOfficeTransfer.newAddress || "주소미정"})`,
      organ: governance.hasBoardOfDirectors ? "이사회" : "이사결정서",
      changeReason: "head_office_transfer",
    });
  }
  if (hasFirmNameReason && firmNameChange) {
    autoAgendas.push({
      title: `정관 변경(상호 변경: ${firmNameChange.oldCompanyName} → ${firmNameChange.newCompanyName})의 건`,
      organ: "주주총회",
      changeReason: "firm_name_change",
    });
  }
  if (hasPurposeReason && purposeChange) {
    autoAgendas.push({
      title: `정관 변경(사업목적 ${purposeChange.operations.length}건 변경)의 건`,
      organ: "주주총회",
      changeReason: "purpose_change",
    });
  }

  const configuredAgendas = Array.isArray(mRaw.agendas) && mRaw.agendas.length
    ? mRaw.agendas.map((a) => ({
        title: String(a.title || a.agendaType || "").trim(),
        organ: String(a.organ || a.resolutionOrgan || "").trim(),
        officerName: String(a.officerName || "").trim(),
        position: a.position ? normalizePosition(a.position) : "",
        action: a.action ? normalizeAction(a.action) : "",
        changeReason: a.changeReason ? String(a.changeReason).trim() : "",
      }))
    : autoAgendas;

  const shareholderMeetingType = String(
    mRaw.shareholderMeetingType ||
      (governance.smallCorpException && mRaw.writtenConsent ? "주주전원서면결의서" : "정기주주총회"),
  ).trim();

  const courtFee = submitMethod === "전자" ? 2000 : submitMethod === "이폼" ? 4000 : 6000;

  const record = {
    schemaVersion: SCHEMA_VERSION,
    plugin: "colaw-change",
    officeId,
    corpKey: corpKeyInfo.corpKey,
    idempotencyKey: "",
    draftPrefix: draftPrefixEnabled,
    asOfDate,
    round,
    documentVersion,
    changeReasons,
    sourceRefs: {
      caseIdempotencyKey: caseAdapted?.sourceRef?.caseIdempotencyKey || raw.sourceRefs?.caseIdempotencyKey || "",
      caseRef: caseAdapted?.sourceRef?.caseRef || raw.sourceRefs?.caseRef || null,
      officersIdempotencyKey: officersAdapted?.sourceRef?.officersIdempotencyKey || raw.sourceRefs?.officersIdempotencyKey || "",
      officersAsOfDate: officersAdapted?.sourceRef?.officersAsOfDate || raw.sourceRefs?.officersAsOfDate || "",
    },
    foundation: {
      draftTitle: displayDraftTitle,
      canonicalDraftTitle: canonicalTitle,
      companyName,
      corpRegNo: corpRegNorm.value,
      primaryReason,
      primaryReasonLabel: primaryReasonMeta?.label || primaryReason,
      jurisdiction,
      newJurisdiction: headOfficeTransfer?.transferScope === "outside_jurisdiction" ? headOfficeTransfer.newJurisdiction : "",
      submitMethod,
    },
    scale: {
      capital: governance.capital,
      capitalScale: governance.capitalScale,
      hasBoardOfDirectors: governance.hasBoardOfDirectors,
      explicitHasBoard: governance.explicitHasBoard,
      smallCorpException: governance.smallCorpException,
      auditSystem: governance.auditSystem,
      totalIssuedShares: mRaw.totalIssuedShares ?? sRaw.totalIssuedShares ?? null,
      governance,
    },
    baseitem: {
      officeAddress,
      fiscalMonth: Number(bRaw.fiscalMonth ?? raw.fiscalMonth ?? 12),
      directorTermYears: Number(bRaw.directorTermYears ?? raw.directorTermYears ?? 3),
      filingDate: filingDateP.value,
      agentName: String(bRaw.agentName || raw.agentName || "").trim(),
    },
    registration: {
      effectiveDate: primaryEffectiveDate,
      registrationDeadline: primaryEffectiveDate ? calculateRegistrationDeadline(primaryEffectiveDate) : "",
      officers: officersWithOrgans,
      officerSummaryText,
      ...(headOfficeTransfer
        ? {
            headOfficeTransfer,
            transferScopeLabel: headOfficeTransfer.transferScopeLabel,
            newOfficeAddress: headOfficeTransfer.newAddress,
          }
        : {}),
      ...(firmNameChange
        ? {
            firmNameChange,
            newCompanyName: firmNameChange.newCompanyName,
          }
        : {}),
      ...(purposeChange
        ? {
            purposeChange,
            purposeSummaryText: purposeChange.purposeSummaryText,
          }
        : {}),
      ...(combinedRegistrationSummaryText ? { combinedRegistrationSummaryText } : {}),
    },
    minutes: {
      shareholderMeetingType,
      recordDate: recordDateP.value,
      noticeDate: noticeDateP.value,
      shareholderMeetingDate: shareholderDateP.value,
      boardMeetingDate: boardDateP.value,
      decisionDate: decisionDateP.value,
      totalIssuedShares: mRaw.totalIssuedShares ?? sRaw.totalIssuedShares ?? null,
      presentShares: mRaw.presentShares ?? null,
      shareholderListCount: mRaw.shareholderListCount ?? null,
      writtenConsent: Boolean(mRaw.writtenConsent || shareholderMeetingType === "주주전원서면결의서"),
      agendas: configuredAgendas,
      agendaSummaryText: configuredAgendas.map((a) => `[${a.organ || "미정"}] ${a.title}`).join("\n"),
    },
    tax: {
      registrationTax: Number(tRaw.registrationTax ?? OFFICER_CHANGE_REG_TAX_KRW),
      localEducationTax: Number(tRaw.localEducationTax ?? OFFICER_CHANGE_EDU_TAX_KRW),
      courtFee: Number(tRaw.courtFee ?? courtFee),
      overcrowdedHeavyTaxApplies: false,
      certCount: Number(tRaw.certCount ?? 3),
      internetCert: tRaw.internetCert !== undefined ? Boolean(tRaw.internetCert) : true,
      sealCertCount: Number(tRaw.sealCertCount ?? 3),
      unmannedSeal: tRaw.unmannedSeal !== undefined ? Boolean(tRaw.unmannedSeal) : true,
      providedDocuments: Array.isArray(tRaw.providedDocuments) ? tRaw.providedDocuments : [],
      attachmentSummaryText: "",
    },
    checklists: null,
    costEstimatePayload: null,
    wizardSteps: [],
    downstreamHandoff: null,
  };

  record.costEstimatePayload = buildCostEstimatePayload(record);
  const taxRef = record.costEstimatePayload.taxEstimateReference;
  if (tRaw.registrationTax === undefined) record.tax.registrationTax = Number(taxRef.registrationTaxKrw);
  if (tRaw.localEducationTax === undefined) record.tax.localEducationTax = Number(taxRef.localEducationTaxKrw);
  if (tRaw.courtFee === undefined) record.tax.courtFee = Number(taxRef.courtFeeKrw);
  record.tax.overcrowdedHeavyTaxApplies = Boolean(taxRef.overcrowdedHeavyTaxApplies);

  const checklists = buildMinutesAndAttachments(record);
  record.checklists = checklists;
  record.tax.attachmentSummaryText = checklists.attachmentChecklist
    .filter((a) => a.required)
    .map((a) => `${a.name} [${a.status}]`)
    .join("\n");

  record.idempotencyKey = computeCanonicalIdempotencyKey(record);
  record.wizardSteps = buildWizardStepPayloads(record);

  const configuredOrgans = [...new Set(configuredAgendas.map((a) => a.organ).filter(Boolean))];
  const missingInputs = [
    ...checklists.minutesChecklist.filter((m) => m.status === "missing").map((m) => ({ type: "minutes", code: m.code, name: m.name })),
    ...checklists.attachmentChecklist.filter((a) => a.required && a.status === "missing").map((a) => ({ type: "attachment", code: a.code, name: a.name })),
  ];

  record.downstreamHandoff = {
    targets: ["NSM-15276"],
    week_meetingPrep_NSM15276: {
      schemaVersion: SCHEMA_VERSION,
      officeId: record.officeId,
      corpKey: record.corpKey,
      idempotencyKey: record.idempotencyKey,
      round: record.round,
      documentVersion: record.documentVersion,
      asOfDate: record.asOfDate,
      companyName: record.foundation.companyName,
      corpRegNo: record.foundation.corpRegNo,
      changeReasons: record.changeReasons,
      agendas: configuredAgendas,
      requiredOrgans: checklists.requiredOrgans,
      configuredOrgans,
      organMismatches: [],
      officers: officersWithOrgans.map((o) => ({
        name: o.name,
        position: o.position,
        action: o.action,
        subReason: o.subReason,
        termStartDate: o.termStartDate,
        termEndDate: o.termEndDate,
        effectiveDate: o.effectiveDate,
        registrationDeadline: o.registrationDeadline,
        requiredOrgans: o.requiredOrgans,
      })),
      meetingSchedule: {
        recordDate: record.minutes.recordDate,
        noticeDate: record.minutes.noticeDate,
        shareholderMeetingDate: record.minutes.shareholderMeetingDate,
        boardMeetingDate: record.minutes.boardMeetingDate,
        decisionDate: record.minutes.decisionDate,
      },
      requiresSpecialResolution: Boolean(checklists.requiresSpecialResolution),
      ...(headOfficeTransfer ? { headOfficeTransfer } : {}),
      ...(firmNameChange ? { firmNameChange } : {}),
      ...(purposeChange ? { purposeChange } : {}),
      checklists,
      missingInputs,
      costEstimateRef: {
        presetCode: record.costEstimatePayload.presetCode,
        totalStatutoryTaxKrw: record.costEstimatePayload.taxEstimateReference.totalStatutoryTaxKrw,
        courtFeeKrw: record.costEstimatePayload.taxEstimateReference.courtFeeKrw,
        overcrowdedHeavyTaxApplies: Boolean(record.costEstimatePayload.taxEstimateReference.overcrowdedHeavyTaxApplies),
      },
      resumeCheckpoint: {
        completedSteps: [],
        nextStep: "foundation",
        draftRef: null,
      },
      sourceRefs: record.sourceRefs,
    },
  };

  const upstreamConflicts = [];
  if (caseAdapted && officersAdapted) {
    if (caseAdapted.officeId && officersAdapted.officeId && caseAdapted.officeId.toUpperCase() !== officersAdapted.officeId.toUpperCase()) {
      upstreamConflicts.push({
        type: "office",
        message: `colaw-case(${caseAdapted.officeId})와 colaw-officers(${officersAdapted.officeId})의 officeId가 불일치한다.`,
      });
    }
    const cKey = caseAdapted.corpKey || deriveCorpKey({ corpRegNo: caseAdapted.corpRegNo, companyName: caseAdapted.companyName }).corpKey;
    const oKey = officersAdapted.corpKey || deriveCorpKey({ corpRegNo: officersAdapted.corpRegNo, companyName: officersAdapted.companyName }).corpKey;
    if (cKey && oKey && cKey !== oKey) {
      upstreamConflicts.push({
        type: "corp",
        message: `colaw-case(${cKey})와 colaw-officers(${oKey})의 대상 법인(corpKey)이 불일치한다.`,
      });
    }
  }
  const explicitRawOffice = String(raw.officeId || "").trim();
  for (const src of [caseAdapted, officersAdapted].filter(Boolean)) {
    if (explicitRawOffice && src.officeId && explicitRawOffice.toUpperCase() !== src.officeId.toUpperCase()) {
      upstreamConflicts.push({
        type: "office",
        message: `입력 officeId(${explicitRawOffice})와 ${src.sourceType} officeId(${src.officeId})가 불일치한다.`,
      });
    }
    const srcCorpKey = src.corpKey || deriveCorpKey({ corpRegNo: src.corpRegNo, companyName: src.companyName }).corpKey;
    if (corpKeyInfo.corpKey && srcCorpKey && corpKeyInfo.corpKey !== srcCorpKey) {
      upstreamConflicts.push({
        type: "corp",
        message: `대상 법인(${corpKeyInfo.corpKey})과 ${src.sourceType}(${srcCorpKey})의 법인이 불일치한다.`,
      });
    }
  }

  const meta = {
    expectedOfficeId: String(raw.expectedOfficeId || "").trim(),
    expectedCorpKey: String(raw.expectedCorpKey || "").trim(),
    corpKeyInfo,
    corpRegValid: corpRegNorm.valid,
    dateValidations: {
      recordDate: recordDateP.valid,
      noticeDate: noticeDateP.valid,
      shareholderMeetingDate: shareholderDateP.valid,
      boardMeetingDate: boardDateP.valid,
      decisionDate: decisionDateP.valid,
      filingDate: filingDateP.valid,
      ...week9DateValidations,
    },
    officerDateValidations,
    upstreamConflicts,
    hasCaseAdapter: Boolean(caseAdapted),
    hasOfficersAdapter: Boolean(officersAdapted),
  };

  return { record, meta };
}
