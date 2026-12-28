// Offline preflight pipeline: required fields, office/corp isolation, term/schedule conflicts, and idempotency check.
import { CASE_CATEGORIES, ENTITY_TYPES, PARTY_ROLES, PROGRESS_STATUSES, RECEIPT_METHODS } from "./catalog.mjs";
import { findDuplicateInLedger, loadLedgerSync, resolveLedgerPath } from "./idempotency.mjs";
import { buildCanonicalCaseRecord, normalizeCorpName } from "./schema.mjs";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function addIssue(list, code, field, message) {
  list.push({ code, field, message });
}

function addFix(fixes, field, action, message) {
  fixes.push({ field, action, message });
}

function diffDays(dateA, dateB) {
  if (!dateA || !dateB) return null;
  const a = Date.parse(`${dateA}T00:00:00Z`);
  const b = Date.parse(`${dateB}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((a - b) / MS_PER_DAY);
}

function extractCorpDigits(corpKey) {
  const m = String(corpKey || "").match(/^(?:corp|biz):(\d+)$/);
  return m ? m[1] : "";
}

export function runPreflight(
  rawInput,
  {
    draftPrefixOverride = undefined,
    officeIdOverride = "",
    corpKeyOverride = "",
    expectedOfficeId = "",
    expectedCorpKey = "",
    ledgerPath = "",
  } = {},
) {
  const { record, meta } = buildCanonicalCaseRecord(rawInput, {
    draftPrefixOverride,
    officeIdOverride,
    corpKeyOverride,
  });

  const errors = [];
  const warnings = [];
  const fixes = [];
  let isolationBlocked = false;

  // 1. Required fields & format validation
  if (!record.officeId) {
    addIssue(errors, "MISSING_OFFICE_ID", "officeId", "사무소 격리를 위해 officeId 가 필요하다.");
  }

  if (!record.caseInfo.category) {
    addIssue(errors, "MISSING_REQUIRED_FIELD", "caseInfo.category", "사건 대분류(category)가 필요하다.");
  } else if (!CASE_CATEGORIES[record.caseInfo.category]) {
    addIssue(
      errors,
      "INVALID_CATEGORY",
      "caseInfo.category",
      `허용되지 않은 사건 대분류: ${record.caseInfo.category}`,
    );
  }

  if (!record.caseInfo.canonicalCaseName) {
    addIssue(errors, "MISSING_REQUIRED_FIELD", "caseInfo.caseName", "사건명(caseName)이 필요하다.");
  }

  if (!PROGRESS_STATUSES.includes(record.caseInfo.progressStatus)) {
    addIssue(
      errors,
      "INVALID_PROGRESS_STATUS",
      "caseInfo.progressStatus",
      `허용되지 않은 진행상태: ${record.caseInfo.progressStatus}`,
    );
  }

  if (!RECEIPT_METHODS.includes(record.caseInfo.receiptMethod)) {
    addIssue(
      errors,
      "INVALID_RECEIPT_METHOD",
      "caseInfo.receiptMethod",
      `허용되지 않은 접수방법: ${record.caseInfo.receiptMethod}`,
    );
  }

  if (!record.client.entityType) {
    addIssue(errors, "MISSING_REQUIRED_FIELD", "client.entityType", "의뢰인 법인격구분(entityType)이 필요하다.");
  } else if (!ENTITY_TYPES.includes(record.client.entityType)) {
    addIssue(
      errors,
      "INVALID_ENTITY_TYPE",
      "client.entityType",
      `허용되지 않은 법인격구분: ${record.client.entityType}`,
    );
  }

  if (!record.client.name) {
    addIssue(errors, "MISSING_REQUIRED_FIELD", "client.name", "의뢰인 상호 또는 성명(client.name)이 필요하다.");
  }

  if (record.client.partyRole && !PARTY_ROLES.includes(record.client.partyRole)) {
    addIssue(
      warnings,
      "UNLISTED_PARTY_ROLE",
      "client.partyRole",
      `표준 30종 목록 외 당사자 지위: ${record.client.partyRole}`,
    );
  }

  if (record.client.entityType === "법인/비법인" && !record.client.corpRegNumber && !record.client.businessNumber) {
    addIssue(
      errors,
      "MISSING_CORP_IDENTIFIER",
      "client.corpRegNumber",
      "법인/비법인 의뢰인은 법인등록번호 또는 사업자등록번호 중 하나가 필요하다.",
    );
  }

  if (!record.caseInfo.leadStaff && !record.caseInfo.mandatary) {
    addIssue(
      errors,
      "MISSING_ASSIGNEE",
      "caseInfo.leadStaff",
      "담당(정)(leadStaff) 또는 수임자(mandatary) 중 최소 1명이 필요하다.",
    );
  }

  if (!meta.bizValid) {
    addIssue(
      errors,
      "INVALID_BUSINESS_NUMBER",
      "client.businessNumber",
      `사업자등록번호 형식이 올바르지 않다: ${record.client.businessNumber}`,
    );
  }
  if (!meta.corpRegValid) {
    addIssue(
      errors,
      "INVALID_CORP_REG_NUMBER",
      "client.corpRegNumber",
      `법인등록번호 형식이 올바르지 않다: ${record.client.corpRegNumber}`,
    );
  }

  for (const [k, ok] of Object.entries(meta.dateValidations)) {
    if (!ok) {
      addIssue(errors, "INVALID_DATE", k, `유효하지 않은 날짜 형식(YYYY-MM-DD): ${k}`);
    }
  }
  for (const ov of meta.officerDateValidations) {
    if (!ov.termStartValid) addIssue(errors, "INVALID_DATE", `corporateEvent.officers[${ov.index}].termStartDate`, `${ov.name || "임원"} 임기 시작일 형식 오류`);
    if (!ov.termEndValid) addIssue(errors, "INVALID_DATE", `corporateEvent.officers[${ov.index}].termEndDate`, `${ov.name || "임원"} 임기 만료일 형식 오류`);
    if (!ov.scheduledValid) addIssue(errors, "INVALID_DATE", `corporateEvent.officers[${ov.index}].scheduledDate`, `${ov.name || "임원"} 예정일 형식 오류`);
  }

  // 2. Office & cross-corporation isolation guards
  const targetExpectedOffice = String(expectedOfficeId || meta.expectedOfficeId || "").trim();
  if (targetExpectedOffice && record.officeId && targetExpectedOffice.toUpperCase() !== record.officeId.toUpperCase()) {
    isolationBlocked = true;
    addIssue(
      errors,
      "OFFICE_MISMATCH",
      "officeId",
      `사무소 혼입 차단: 기대 officeId=${targetExpectedOffice}, 입력 officeId=${record.officeId}`,
    );
  }

  const targetExpectedCorp = String(expectedCorpKey || meta.expectedCorpKey || "").trim();
  if (targetExpectedCorp && record.corpKey && targetExpectedCorp !== record.corpKey) {
    isolationBlocked = true;
    addIssue(
      errors,
      "CORP_MISMATCH",
      "corpKey",
      `타 법인 혼입 차단: 기대 corpKey=${targetExpectedCorp}, 실제=${record.corpKey}`,
    );
  }

  if (
    meta.corpKeyInfo.explicitCorpKey &&
    meta.corpKeyInfo.derivedCorpKey &&
    meta.corpKeyInfo.explicitCorpKey !== meta.corpKeyInfo.derivedCorpKey
  ) {
    const expDigits = extractCorpDigits(meta.corpKeyInfo.explicitCorpKey);
    const clientCorpDigits = record.client.corpRegNumber.replace(/\D/g, "");
    const clientBizDigits = record.client.businessNumber.replace(/\D/g, "");
    if (expDigits !== clientCorpDigits && expDigits !== clientBizDigits) {
      isolationBlocked = true;
      addIssue(
        errors,
        "CORP_KEY_MISMATCH",
        "corpKey",
        `명시된 corpKey(${meta.corpKeyInfo.explicitCorpKey})가 의뢰인 식별번호(${meta.corpKeyInfo.derivedCorpKey})와 불일치한다.`,
      );
    }
  }

  const clientCorpNorm = normalizeCorpName(record.client.name);
  if (record.corporateEvent.corpKey && record.corpKey && record.corporateEvent.corpKey !== record.corpKey) {
    isolationBlocked = true;
    addIssue(
      errors,
      "CROSS_CORP_CONTAMINATION",
      "corporateEvent.corpKey",
      `타 법인 혼입 차단: 의뢰인(${record.corpKey})과 등기대상 법인(${record.corporateEvent.corpKey})이 다르다.`,
    );
  }
  if (
    record.client.entityType === "법인/비법인" &&
    clientCorpNorm &&
    record.corporateEvent.corpName &&
    normalizeCorpName(record.corporateEvent.corpName) !== clientCorpNorm
  ) {
    isolationBlocked = true;
    addIssue(
      errors,
      "CROSS_CORP_CONTAMINATION",
      "corporateEvent.corpName",
      `타 법인 혼입 차단: 의뢰인 상호(${record.client.name})와 등기대상 상호(${record.corporateEvent.corpName})가 다르다.`,
    );
  }

  for (let i = 0; i < record.corporateEvent.officers.length; i++) {
    const off = record.corporateEvent.officers[i];
    if (off.corpKey && record.corpKey && off.corpKey !== record.corpKey) {
      isolationBlocked = true;
      addIssue(
        errors,
        "CROSS_CORP_CONTAMINATION",
        `corporateEvent.officers[${i}].corpKey`,
        `타 법인 임원 혼입 차단: ${off.name}(${off.corpKey} != ${record.corpKey})`,
      );
    }
    if (off.corpName && clientCorpNorm && normalizeCorpName(off.corpName) !== clientCorpNorm) {
      isolationBlocked = true;
      addIssue(
        errors,
        "CROSS_CORP_CONTAMINATION",
        `corporateEvent.officers[${i}].corpName`,
        `타 법인 임원 혼입 차단: ${off.name}(${off.corpName} != ${record.client.name})`,
      );
    }
  }

  // Cross-corp identifier check from consultation memo text
  const allowedCorpRegs = new Set(
    [record.client.corpRegNumber, record.counterparty?.corpRegNumber].filter(Boolean),
  );
  const allowedBizNos = new Set(
    [record.client.businessNumber, record.counterparty?.businessNumber].filter(Boolean),
  );
  for (const foundCorp of meta.extractedIdentifiers?.corpRegNumbers || []) {
    if (allowedCorpRegs.size > 0 && !allowedCorpRegs.has(foundCorp)) {
      isolationBlocked = true;
      addIssue(
        errors,
        "CROSS_CORP_IDENTIFIER_IN_MEMO",
        "memo",
        `메모 원문에 타 법인등록번호가 혼입되었다(식별자 불일치).`,
      );
      break;
    }
  }
  for (const foundBiz of meta.extractedIdentifiers?.businessNumbers || []) {
    if (allowedBizNos.size > 0 && !allowedBizNos.has(foundBiz)) {
      isolationBlocked = true;
      addIssue(
        errors,
        "CROSS_CORP_IDENTIFIER_IN_MEMO",
        "memo",
        `메모 원문에 타 사업자등록번호가 혼입되었다(식별자 불일치).`,
      );
      break;
    }
  }

  // 3. Schedule & Officer Term Conflict checks
  const ci = record.caseInfo;
  if (ci.retainerDate && ci.filingDate && ci.filingDate < ci.retainerDate) {
    addIssue(
      errors,
      "SCHEDULE_ORDER_CONFLICT",
      "caseInfo.filingDate",
      `접수예정일(${ci.filingDate})이 수임일(${ci.retainerDate})보다 빠를 수 없다.`,
    );
  }
  if (ci.retainerDate && ci.dueDate && ci.dueDate < ci.retainerDate) {
    addIssue(
      errors,
      "SCHEDULE_ORDER_CONFLICT",
      "caseInfo.dueDate",
      `만료/기일(${ci.dueDate})이 수임일(${ci.retainerDate})보다 빠르다.`,
    );
  }
  if (ci.filingDate && ci.dueDate && ci.filingDate > ci.dueDate && record.corporateEvent.eventType === "general") {
    addIssue(
      errors,
      "FILING_AFTER_DUE_DATE",
      "caseInfo.filingDate",
      `접수예정일(${ci.filingDate})이 처리 기일(${ci.dueDate}) 이후이다.`,
    );
  }

  const ms = record.corporateEvent.meetingSchedule;
  if (ms.noticeDate && ms.shareholderMeetingDate && ms.noticeDate >= ms.shareholderMeetingDate) {
    addIssue(
      errors,
      "MEETING_NOTICE_CONFLICT",
      "corporateEvent.meetingSchedule.noticeDate",
      `주총 소집통지일(${ms.noticeDate})이 주주총회일(${ms.shareholderMeetingDate})보다 같거나 늦다.`,
    );
  }
  if (ms.boardMeetingDate && ms.shareholderMeetingDate && ms.boardMeetingDate < ms.shareholderMeetingDate) {
    addIssue(
      errors,
      "MEETING_ORDER_CONFLICT",
      "corporateEvent.meetingSchedule.boardMeetingDate",
      `이사회결의일(${ms.boardMeetingDate})이 주주총회일(${ms.shareholderMeetingDate})보다 이전이다(선임 후 대표선정 순서 확인 필요).`,
    );
  }
  if (ms.recordDate && ms.shareholderMeetingDate && ms.recordDate >= ms.shareholderMeetingDate) {
    addIssue(
      errors,
      "RECORD_DATE_CONFLICT",
      "corporateEvent.meetingSchedule.recordDate",
      `주주확정 기준일(${ms.recordDate})이 주주총회일(${ms.shareholderMeetingDate})보다 같거나 늦다.`,
    );
  }

  // Officer checks
  const seenActionMap = new Map();
  for (let i = 0; i < record.corporateEvent.officers.length; i++) {
    const off = record.corporateEvent.officers[i];
    if (off.termStartDate && off.termEndDate && off.termEndDate < off.termStartDate) {
      addIssue(
        errors,
        "TERM_DATE_ORDER_CONFLICT",
        `corporateEvent.officers[${i}].termEndDate`,
        `${off.name} 임기만료일(${off.termEndDate})이 취임/시작일(${off.termStartDate})보다 빠르다.`,
      );
    }

    const personKey = `${off.name}::${off.role}`;
    const prev = seenActionMap.get(personKey);
    if (prev && prev.action !== off.action) {
      addIssue(
        errors,
        "DUPLICATE_OFFICER_ACTION_CONFLICT",
        `corporateEvent.officers[${i}]`,
        `동일 임원(${off.name}, ${off.role})에 상충되는 등기 행위(${prev.action} vs ${off.action})가 중복 입력되었다.`,
      );
    } else {
      seenActionMap.set(personKey, off);
    }

    const effectiveDate = off.scheduledDate || ms.shareholderMeetingDate || "";
    if (off.action === "reappointment" && off.termEndDate && effectiveDate) {
      const daysAfterExpiry = diffDays(effectiveDate, off.termEndDate);
      if (daysAfterExpiry !== null) {
        if (daysAfterExpiry < -180) {
          addIssue(
            errors,
            "TERM_SCHEDULE_CONFLICT",
            `corporateEvent.officers[${i}].scheduledDate`,
            `${off.name} 중임 예정일(${effectiveDate})이 임기만료일(${off.termEndDate})보다 ${Math.abs(daysAfterExpiry)}일 앞서 있어 조기 중임 충돌이다.`,
          );
        } else if (daysAfterExpiry > 14) {
          addIssue(
            errors,
            "TERM_SCHEDULE_CONFLICT",
            `corporateEvent.officers[${i}].scheduledDate`,
            `${off.name} 중임일(${effectiveDate})이 임기만료일(${off.termEndDate}) 경과 후 ${daysAfterExpiry}일로 중임 시기를 도과했다.`,
          );
        }
      }
    }

    if (effectiveDate && ci.filingDate) {
      const filingDelay = diffDays(ci.filingDate, effectiveDate);
      if (filingDelay !== null) {
        if (filingDelay < 0) {
          addIssue(
            errors,
            "FILING_BEFORE_EFFECTIVE_DATE",
            "caseInfo.filingDate",
            `등기접수예정일(${ci.filingDate})이 효력발생/중임일(${effectiveDate})보다 이전이다.`,
          );
        } else if (filingDelay > 14) {
          addIssue(
            errors,
            "REGISTRATION_DEADLINE_EXCEEDED",
            "caseInfo.filingDate",
            `등기접수예정일(${ci.filingDate})이 효력발생일(${effectiveDate})로부터 ${filingDelay}일 경과하여 상법 2주 등기기한(과태료 위험)을 초과했다.`,
          );
        }
      }
    }
  }

  // 4. Draft prefix fix note
  if (record.draftPrefix) {
    addFix(fixes, "caseInfo.caseName", "prefix", `사건명에 '${record.caseInfo.caseName}' ([AI초안] 접두사) 적용됨`);
  }

  // 5. Idempotency ledger check (isolated per office)
  let idempotency = {
    key: record.idempotencyKey,
    ledgerPath: "",
    duplicate: false,
    existingRecord: null,
  };
  if (record.officeId) {
    const resolvedPath = resolveLedgerPath(record.officeId, ledgerPath);
    idempotency.ledgerPath = resolvedPath;
    try {
      const ledger = loadLedgerSync(resolvedPath, record.officeId);
      const dup = findDuplicateInLedger(ledger, record.idempotencyKey);
      if (dup.duplicate) {
        idempotency.duplicate = true;
        idempotency.existingRecord = dup.existingRecord;
        addIssue(
          warnings,
          "DUPLICATE_IDEMPOTENCY_KEY",
          "idempotencyKey",
          `동일 사건 초안이 이미 원장에 존재한다(${record.idempotencyKey}). 재실행 시 중복 생성하지 않고 기존 초안을 재사용한다.`,
        );
      }
    } catch (e) {
      if (e.code === "COLAW_DENIED") {
        isolationBlocked = true;
        addIssue(errors, "OFFICE_LEDGER_ISOLATION", "ledger", e.message);
      } else {
        addIssue(errors, "LEDGER_READ_ERROR", "ledger", e.message);
      }
    }
  }

  const ok = errors.length === 0;
  return {
    ok,
    schemaVersion: record.schemaVersion,
    isolationBlocked,
    summary: {
      officeId: record.officeId,
      corpKey: record.corpKey,
      idempotencyKey: record.idempotencyKey,
      category: record.caseInfo.category,
      subCategory: record.caseInfo.subCategory,
      caseName: record.caseInfo.caseName,
      clientName: record.client.name,
      entityType: record.client.entityType,
      eventType: record.corporateEvent.eventType,
      officerCount: record.corporateEvent.officers.length,
      draftPrefix: record.draftPrefix,
      duplicateDetected: idempotency.duplicate,
    },
    errors,
    warnings,
    fixes,
    idempotency,
    normalized: record,
  };
}
