// Offline preflight pipeline: required fields, office/corp isolation, governance/organ conflicts, reappointment/2-week deadline checks, and idempotency.
import { CHANGE_REASONS, OFFICER_ACTIONS, OFFICER_POSITIONS, PURPOSE_ACTIONS, RESOLUTION_ORGANS, SUBMIT_METHODS, TRANSFER_SCOPES } from "./catalog.mjs";
import { findDuplicateInLedger, loadLedgerSync, resolveLedgerPath } from "./idempotency.mjs";
import {
  checkReappointmentWindow,
  diffDaysIso,
  isAuditorPosition,
  isCeoPosition,
  isDirectorPosition,
  REGISTRATION_DEADLINE_DAYS,
} from "./legal-rules.mjs";
import { buildCanonicalChangeRecord, normalizeCorpName } from "./schema.mjs";

function addIssue(list, code, field, message) {
  list.push({ code, field, message });
}

function addFix(fixes, field, action, message) {
  fixes.push({ field, action, message });
}

function extractCorpDigits(corpKey) {
  const m = String(corpKey || "").match(/^(?:corp|biz):(\d+)$/);
  return m ? m[1] : "";
}

/**
 * Run complete offline validation and preflight checks before browser automation.
 */
export function runPreflight(
  rawInput,
  {
    caseInput = null,
    officersInput = null,
    draftPrefixOverride = undefined,
    officeIdOverride = "",
    corpKeyOverride = "",
    expectedOfficeId = "",
    expectedCorpKey = "",
    ledgerPath = "",
    asOfDate = "",
  } = {},
) {
  const { record, meta } = buildCanonicalChangeRecord(rawInput, {
    caseInput,
    officersInput,
    draftPrefixOverride,
    officeIdOverride,
    corpKeyOverride,
    asOfDateOverride: asOfDate,
  });

  const errors = [];
  const warnings = [];
  const fixes = [];
  const organMismatches = [];
  let isolationBlocked = false;

  // 1. Required fields & format validation
  if (!record.officeId) {
    addIssue(errors, "MISSING_OFFICE_ID", "officeId", "사무소 격리를 위해 officeId 가 필요하다.");
  }
  if (!record.foundation.companyName) {
    addIssue(errors, "MISSING_REQUIRED_FIELD", "foundation.companyName", "법인 상호(companyName)가 필요하다.");
  }
  if (!record.foundation.corpRegNo) {
    addIssue(errors, "MISSING_REQUIRED_FIELD", "foundation.corpRegNo", "법인등록번호(corpRegNo)가 필요하다.");
  } else if (!meta.corpRegValid) {
    addIssue(errors, "INVALID_CORP_REG_NUMBER", "foundation.corpRegNo", `법인등록번호 형식이 올바르지 않다: ${record.foundation.corpRegNo}`);
  }

  for (const reason of record.changeReasons) {
    const rMeta = CHANGE_REASONS[reason];
    if (!rMeta) {
      addIssue(errors, "UNKNOWN_CHANGE_REASON", "changeReasons", `알 수 없는 등기사유: ${reason}`);
    } else if (!rMeta.supported) {
      addIssue(
        errors,
        "UNSUPPORTED_CHANGE_REASON",
        "changeReasons",
        `등기사유 '${rMeta.label}'(${reason})은 향후(${rMeta.plannedIssue || "확장 슬롯"}) 지원 예정이며 현재는 임원변경(officer_change)만 지원한다.`,
      );
    }
  }

  if (!SUBMIT_METHODS.includes(record.foundation.submitMethod)) {
    addIssue(errors, "INVALID_SUBMIT_METHOD", "foundation.submitMethod", `허용되지 않은 제출형태: ${record.foundation.submitMethod}`);
  }

  if (!record.baseitem.officeAddress) {
    addIssue(errors, "MISSING_REQUIRED_FIELD", "baseitem.officeAddress", "본점 주소(officeAddress)가 필요하다.");
  }

  if (record.scale.capital === null) {
    addIssue(errors, "MISSING_REQUIRED_FIELD", "scale.capital", "자본금(scale.capital)이 필요하다(10억 기준 이사회·감사 체제 판별 필수).");
  }

  const hasOfficerReason = record.changeReasons.includes("officer_change");
  const hasTransferReason = record.changeReasons.includes("head_office_transfer");
  const hasFirmNameReason = record.changeReasons.includes("firm_name_change");
  const hasPurposeReason = record.changeReasons.includes("purpose_change");

  if (hasOfficerReason && !record.registration.officers.length) {
    addIssue(errors, "MISSING_OFFICERS", "registration.officers", "변경등기 대상 임원(officers) 1명 이상이 필요하다.");
  }

  for (const [k, ok] of Object.entries(meta.dateValidations)) {
    if (!ok) addIssue(errors, "INVALID_DATE", k, `날짜 형식 오류(YYYY-MM-DD): ${k}`);
  }
  for (const ov of meta.officerDateValidations) {
    if (!ov.termStartValid) addIssue(errors, "INVALID_DATE", `registration.officers[${ov.index}].termStartDate`, `${ov.name || "임원"} 취임/시작일 형식 오류`);
    if (!ov.termEndValid) addIssue(errors, "INVALID_DATE", `registration.officers[${ov.index}].termEndDate`, `${ov.name || "임원"} 임기만료일 형식 오류`);
    if (!ov.effectiveValid) addIssue(errors, "INVALID_DATE", `registration.officers[${ov.index}].effectiveDate`, `${ov.name || "임원"} 변경/효력일 형식 오류`);
  }

  // 2. Office & cross-corporation isolation checks (fail-closed)
  for (const uc of meta.upstreamConflicts) {
    isolationBlocked = true;
    addIssue(
      errors,
      uc.type === "office" ? "UPSTREAM_OFFICE_MISMATCH" : "CROSS_CORP_CONTAMINATION",
      "sourceRefs",
      uc.message,
    );
  }

  const targetExpectedOffice = String(expectedOfficeId || meta.expectedOfficeId || "").trim();
  if (targetExpectedOffice && record.officeId && targetExpectedOffice.toUpperCase() !== record.officeId.toUpperCase()) {
    isolationBlocked = true;
    addIssue(errors, "OFFICE_MISMATCH", "officeId", `사무소 혼입 차단: 기대 officeId=${targetExpectedOffice}, 입력 officeId=${record.officeId}`);
  }

  const targetExpectedCorp = String(expectedCorpKey || meta.expectedCorpKey || "").trim();
  if (targetExpectedCorp && record.corpKey && targetExpectedCorp !== record.corpKey) {
    isolationBlocked = true;
    addIssue(errors, "CORP_MISMATCH", "corpKey", `타 법인 혼입 차단: 기대 corpKey=${targetExpectedCorp}, 실제=${record.corpKey}`);
  }

  if (
    meta.corpKeyInfo.explicitCorpKey &&
    meta.corpKeyInfo.derivedCorpKey &&
    meta.corpKeyInfo.explicitCorpKey !== meta.corpKeyInfo.derivedCorpKey
  ) {
    const expDigits = extractCorpDigits(meta.corpKeyInfo.explicitCorpKey);
    const regDigits = record.foundation.corpRegNo.replace(/\D/g, "");
    if (expDigits !== regDigits) {
      isolationBlocked = true;
      addIssue(
        errors,
        "CORP_KEY_MISMATCH",
        "corpKey",
        `명시된 corpKey(${meta.corpKeyInfo.explicitCorpKey})가 법인등록번호(${meta.corpKeyInfo.derivedCorpKey})와 불일치한다.`,
      );
    }
  }

  const targetCorpNorm = normalizeCorpName(record.foundation.companyName);
  for (let i = 0; i < record.registration.officers.length; i++) {
    const off = record.registration.officers[i];
    if (off.corpKey && record.corpKey && off.corpKey !== record.corpKey) {
      isolationBlocked = true;
      addIssue(
        errors,
        "CROSS_CORP_OFFICER_CONTAMINATION",
        `registration.officers[${i}].corpKey`,
        `타 법인 임원 혼입 차단: ${off.name}(${off.corpKey} != ${record.corpKey})`,
      );
    }
    if (off.corpName && targetCorpNorm && normalizeCorpName(off.corpName) !== targetCorpNorm) {
      isolationBlocked = true;
      addIssue(
        errors,
        "CROSS_CORP_OFFICER_CONTAMINATION",
        `registration.officers[${i}].corpName`,
        `타 법인 임원 혼입 차단: ${off.name}(${off.corpName} != ${record.foundation.companyName})`,
      );
    }
  }

  // 3. Governance regime checks (1B KRW board & auditor requirements)
  const gov = record.scale.governance;
  if (gov.isOverOrEqual1B) {
    if (gov.explicitHasBoard === false) {
      addIssue(
        errors,
        "CAPITAL_1B_BOARD_REQUIRED",
        "scale.hasBoardOfDirectors",
        `자본금 10억 원 이상(${gov.capital.toLocaleString("en-US")}원) 법인은 이사회 설치가 필수다(소규모 이사회 미설치 불가).`,
      );
    }
    if (gov.activeDirectorCount !== null && gov.activeDirectorCount < 3) {
      addIssue(
        errors,
        "CAPITAL_1B_GOVERNANCE_VIOLATION",
        "scale.activeDirectorCount",
        `자본금 10억 원 이상 법인은 이사 3인 이상이 필수다(현재 ${gov.activeDirectorCount}명).`,
      );
    }
    if (gov.activeAuditorCount !== null && gov.activeAuditorCount < 1) {
      addIssue(
        errors,
        "CAPITAL_1B_GOVERNANCE_VIOLATION",
        "scale.activeAuditorCount",
        `자본금 10억 원 이상 법인은 감사 1인 이상 선임이 필수다(현재 ${gov.activeAuditorCount}명).`,
      );
    }
  }

  // 4. Per-officer validation, term conflict, CEO/director consistency & 2-week deadline
  const seenActionMap = new Map();
  const byName = new Map();
  for (let i = 0; i < record.registration.officers.length; i++) {
    const off = record.registration.officers[i];
    if (!off.name) {
      addIssue(errors, "MISSING_OFFICER_FIELD", `registration.officers[${i}].name`, "임원 성명(name)이 필요하다.");
    }
    if (!off.position || !OFFICER_POSITIONS.includes(off.position)) {
      addIssue(errors, "INVALID_OFFICER_POSITION", `registration.officers[${i}].position`, `직책 누락 또는 미지원(${off.position || "없음"})`);
    }
    if (!off.action || !OFFICER_ACTIONS[off.action]) {
      addIssue(errors, "INVALID_OFFICER_ACTION", `registration.officers[${i}].action`, `변경유형 누락 또는 미지원(${off.action || "없음"})`);
    }
    if (!off.effectiveDate) {
      addIssue(errors, "MISSING_OFFICER_EFFECTIVE_DATE", `registration.officers[${i}].effectiveDate`, `${off.name || "임원"} 변경/효력발생일(effectiveDate)이 필요하다.`);
    }
    if ((off.action === "appointment" || (isCeoPosition(off.position) && off.action === "representative_change")) && !off.address) {
      addIssue(errors, "MISSING_OFFICER_ADDRESS", `registration.officers[${i}].address`, `${off.position} ${off.name} 신규 취임·대표권 변경에는 등기용 주소가 필요하다.`);
    }
    if (off.termStartDate && off.termEndDate && off.termEndDate < off.termStartDate) {
      addIssue(
        errors,
        "TERM_DATE_ORDER_CONFLICT",
        `registration.officers[${i}].termEndDate`,
        `${off.name} 임기만료일(${off.termEndDate})이 취임/시작일(${off.termStartDate})보다 빠르다.`,
      );
    }

    // Duplicate conflicting action on same person + position
    const personPosKey = `${off.name}::${off.position}`;
    const prev = seenActionMap.get(personPosKey);
    if (prev) {
      if (prev.action !== off.action) {
        addIssue(
          errors,
          "DUPLICATE_OFFICER_ACTION_CONFLICT",
          `registration.officers[${i}]`,
          `동일 임원(${off.name}, ${off.position})에 상충되는 등기 행위(${prev.action} vs ${off.action})가 중복 입력되었다.`,
        );
      } else {
        addIssue(
          warnings,
          "DUPLICATE_OFFICER_ROW",
          `registration.officers[${i}]`,
          `동일 임원(${off.name}, ${off.position}) 동일 행위가 중복 기재되었다.`,
        );
      }
    } else {
      seenActionMap.set(personPosKey, off);
    }

    // Reappointment statutory window check
    if (off.action === "reappointment") {
      if (!off.termEndDate) {
        addIssue(
          errors,
          "MISSING_TERM_END_DATE",
          `registration.officers[${i}].termEndDate`,
          `${off.name} 중임 등기에는 기존 임기만료일(termEndDate)이 필요하다.`,
        );
      } else if (off.effectiveDate) {
        const win = checkReappointmentWindow({ termEndDate: off.termEndDate, effectiveDate: off.effectiveDate });
        if (!win.ok) {
          addIssue(errors, win.code, `registration.officers[${i}].effectiveDate`, win.reason);
        }
      }
    }

    // 2-week registration deadline check against filingDate
    if (off.effectiveDate && record.baseitem.filingDate) {
      const filingDelay = diffDaysIso(off.effectiveDate, record.baseitem.filingDate);
      if (filingDelay !== null) {
        if (filingDelay < 0) {
          addIssue(
            errors,
            "FILING_BEFORE_EFFECTIVE_DATE",
            "baseitem.filingDate",
            `등기접수예정일(${record.baseitem.filingDate})이 ${off.name} 효력발생일(${off.effectiveDate})보다 이전이다.`,
          );
        } else if (filingDelay > REGISTRATION_DEADLINE_DAYS) {
          addIssue(
            errors,
            "REGISTRATION_DEADLINE_EXCEEDED",
            "baseitem.filingDate",
            `${off.name} 효력발생일(${off.effectiveDate}) 대비 접수예정일(${record.baseitem.filingDate})이 ${filingDelay}일 경과하여 상법 제317조 2주 등기기한을 초과했다(과태료 위험).`,
          );
        }
      }
    }

    // Organ override check on officer row
    if (off.resolutionOrgan && RESOLUTION_ORGANS.includes(off.resolutionOrgan)) {
      if (off.forbiddenOrgans.includes(off.resolutionOrgan)) {
        const msg = `${off.position} ${off.name} 안건에 허용되지 않은 의결기관(${off.resolutionOrgan})이 지정되었다(필수: ${off.recommendedResolutionOrgan}).`;
        organMismatches.push({ officer: `${off.position} ${off.name}`, configured: off.resolutionOrgan, required: off.requiredOrgans });
        addIssue(
          errors,
          !gov.hasBoardOfDirectors && off.resolutionOrgan === "이사회"
            ? "NONEXISTENT_BOARD_ORGAN_CONFLICT"
            : "INVALID_RESOLUTION_ORGAN",
          `registration.officers[${i}].resolutionOrgan`,
          msg,
        );
      }
    }

    if (off.name) {
      if (!byName.has(off.name)) byName.set(off.name, []);
      byName.get(off.name).push(off);
    }
  }

  // CEO vs Director term & action consistency for same natural person
  for (const [name, group] of byName.entries()) {
    const ceos = group.filter((o) => isCeoPosition(o.position));
    const dirs = group.filter((o) => isDirectorPosition(o.position) && !isCeoPosition(o.position));
    if (!ceos.length || !dirs.length) continue;

    for (const ceo of ceos) {
      for (const dir of dirs) {
        if (ceo.termEndDate && dir.termEndDate && ceo.termEndDate > dir.termEndDate) {
          addIssue(
            errors,
            "CEO_DIRECTOR_TERM_CONFLICT",
            "registration.officers",
            `${name}의 대표이사 임기만료일(${ceo.termEndDate})이 사내이사 임기만료일(${dir.termEndDate})보다 늦어 이사 임기 만료와 충돌한다.`,
          );
        }
        if (ceo.action !== "resignation" && dir.action === "resignation") {
          addIssue(
            errors,
            "CEO_WITHOUT_DIRECTOR_CONFLICT",
            "registration.officers",
            `${name}의 사내이사 직위가 퇴임인데 대표이사가 유지/중임/취임으로 설정되어 대표이사 자격 충돌이 발생한다.`,
          );
        }
      }
    }
  }

  // 4b. Week 9 validations: head_office_transfer, firm_name_change, purpose_change
  const checkTwoWeekFiling = (effDate, fieldPath, label) => {
    if (!effDate || !record.baseitem.filingDate) return;
    const delay = diffDaysIso(effDate, record.baseitem.filingDate);
    if (delay === null) return;
    if (delay < 0) {
      addIssue(
        errors,
        "FILING_BEFORE_EFFECTIVE_DATE",
        "baseitem.filingDate",
        `등기접수예정일(${record.baseitem.filingDate})이 ${label} 효력발생일(${effDate})보다 이전이다.`,
      );
    } else if (delay > REGISTRATION_DEADLINE_DAYS) {
      addIssue(
        errors,
        "REGISTRATION_DEADLINE_EXCEEDED",
        "baseitem.filingDate",
        `${label} 효력발생일(${effDate}) 대비 접수예정일(${record.baseitem.filingDate})이 ${delay}일 경과하여 상법 제317조 2주 등기기한을 초과했다(과태료 위험).`,
      );
    }
  };

  if (hasTransferReason) {
    const t = record.registration.headOfficeTransfer;
    if (!t || !t.transferScope || !TRANSFER_SCOPES[t.transferScope]) {
      addIssue(
        errors,
        "MISSING_TRANSFER_SCOPE",
        "registration.headOfficeTransfer.transferScope",
        "본점이전 구분(in_jurisdiction 관내 / outside_jurisdiction 관외)이 필요하다.",
      );
    }
    if (!t?.newAddress) {
      addIssue(
        errors,
        "MISSING_NEW_HEAD_OFFICE_ADDRESS",
        "registration.headOfficeTransfer.newAddress",
        "이전할 신본점 주소(newAddress)가 필요하다.",
      );
    }
    if (t?.oldAddress && t?.newAddress) {
      const normAddr = (s) => String(s).replace(/\s+/g, "").toLowerCase();
      if (normAddr(t.oldAddress) === normAddr(t.newAddress)) {
        addIssue(
          errors,
          "SAME_HEAD_OFFICE_ADDRESS",
          "registration.headOfficeTransfer.newAddress",
          `구본점과 신본점 주소가 동일하다(${t.newAddress}).`,
        );
      }
    }
    if (t?.transferScope === "outside_jurisdiction") {
      if (!t.newJurisdiction) {
        addIssue(
          errors,
          "MISSING_NEW_JURISDICTION",
          "registration.headOfficeTransfer.newJurisdiction",
          "관외 본점이전에는 신본점 관할등기소(newJurisdiction)가 필요하다.",
        );
      } else if (t.oldJurisdiction && t.oldJurisdiction.replace(/\s+/g, "") === t.newJurisdiction.replace(/\s+/g, "")) {
        addIssue(
          errors,
          "OUTSIDE_TRANSFER_SAME_JURISDICTION",
          "registration.headOfficeTransfer.newJurisdiction",
          `관외 본점이전이나 구본점·신본점 관할등기소가 동일하다(${t.newJurisdiction}). 관내 본점이전(in_jurisdiction)으로 변경해야 한다.`,
        );
      }
      if (!t.sameNameCheckDone) {
        addIssue(
          warnings,
          "OUTSIDE_TRANSFER_SAME_NAME_CHECK_REQUIRED",
          "registration.headOfficeTransfer.sameNameCheckDone",
          "관외 본점이전 전 신본점 관할 내 동종 영업 동일상호 선등기 여부 확인(상법 제22조)을 권장한다.",
        );
      }
    }
    if (
      t?.transferScope === "in_jurisdiction" &&
      t.oldJurisdiction &&
      t.newJurisdiction &&
      t.oldJurisdiction.replace(/\s+/g, "") !== t.newJurisdiction.replace(/\s+/g, "")
    ) {
      addIssue(
        errors,
        "IN_JURISDICTION_DIFFERENT_OFFICE",
        "registration.headOfficeTransfer.newJurisdiction",
        `관내 본점이전이나 구본점(${t.oldJurisdiction})과 신본점(${t.newJurisdiction}) 관할등기소가 다르다. 관외 본점이전(outside_jurisdiction)으로 변경해야 한다.`,
      );
    }
    if (!t?.effectiveDate) {
      addIssue(
        errors,
        "MISSING_TRANSFER_EFFECTIVE_DATE",
        "registration.headOfficeTransfer.effectiveDate",
        "본점이전 효력발생일(effectiveDate)이 필요하다.",
      );
    } else {
      checkTwoWeekFiling(t.effectiveDate, "registration.headOfficeTransfer.effectiveDate", "본점이전");
    }
    if (t?.resolutionOrgan && t.resolutionOrgan === "이사회" && !record.scale.governance.hasBoardOfDirectors) {
      organMismatches.push({ scope: "headOfficeTransfer", configured: "이사회", required: ["이사결정서"] });
      addIssue(
        errors,
        "NONEXISTENT_BOARD_ORGAN_CONFLICT",
        "registration.headOfficeTransfer.resolutionOrgan",
        "자본금 10억 미만 이사회 미설치 소규모 법인 본점이전에 이사회 결의가 지정되었다(이사 결정서 필요).",
      );
    }
    if (record.costEstimatePayload?.taxEstimateReference?.overcrowdedHeavyTaxApplies) {
      addIssue(
        warnings,
        "OVERCROWDED_HEAVY_TAX_3X",
        "tax.registrationTax",
        record.costEstimatePayload.taxEstimateReference.heavyTaxNote,
      );
    }
    if (record.costEstimatePayload?.taxEstimateReference?.heavyTaxExemptReview) {
      addIssue(
        warnings,
        "HEAVY_TAX_EXEMPTION_REVIEW",
        "registration.headOfficeTransfer.taxReduction",
        "비과밀→과밀 전입 중과제외·감면이 적용되었다. 지방세법상 감면 요건 증빙을 반드시 확인하라.",
      );
    }
    if (t?.transferScope === "outside_jurisdiction" && (t.oldRegion?.overcrowded?.needsConfirmation || t.newRegion?.overcrowded?.needsConfirmation)) {
      addIssue(
        warnings,
        "REGION_OVERCROWDED_CONFIRMATION_REQUIRED",
        "registration.headOfficeTransfer",
        `과밀억제권역 경계/미확인 지역이 포함되어 있다: 구본점(${t.oldRegion?.overcrowded?.reason || "-"}) / 신본점(${t.newRegion?.overcrowded?.reason || "-"})`,
      );
    }
  }

  if (hasFirmNameReason) {
    const f = record.registration.firmNameChange;
    if (!f?.newCompanyName) {
      addIssue(
        errors,
        "MISSING_NEW_COMPANY_NAME",
        "registration.firmNameChange.newCompanyName",
        "변경할 신상호(newCompanyName)가 필요하다.",
      );
    } else {
      if (!/(주식회사|\(주\)|㈜)/.test(f.newCompanyName)) {
        addIssue(
          errors,
          "MISSING_CORP_TYPE_IN_FIRM_NAME",
          "registration.firmNameChange.newCompanyName",
          `신상호(${f.newCompanyName})에 법인 종류 표기('주식회사', '(주)', '㈜')가 누락되었다(상법 제19조).`,
        );
      }
      if (f.oldCompanyName && normalizeCorpName(f.oldCompanyName) === normalizeCorpName(f.newCompanyName)) {
        addIssue(
          errors,
          "SAME_COMPANY_NAME",
          "registration.firmNameChange.newCompanyName",
          `변경 전·후 상호가 동일하다(${f.newCompanyName}).`,
        );
      }
    }
    if (!f?.effectiveDate) {
      addIssue(
        errors,
        "MISSING_FIRM_NAME_EFFECTIVE_DATE",
        "registration.firmNameChange.effectiveDate",
        "상호변경 효력발생일(effectiveDate)이 필요하다.",
      );
    } else {
      checkTwoWeekFiling(f.effectiveDate, "registration.firmNameChange.effectiveDate", "상호변경");
    }
    if (f?.resolutionOrgan === "이사회") {
      organMismatches.push({ scope: "firmNameChange", configured: "이사회", required: ["주주총회"] });
      addIssue(
        errors,
        "INVALID_RESOLUTION_ORGAN",
        "registration.firmNameChange.resolutionOrgan",
        "상호변경(정관 변경)은 이사회에서 결의할 수 없다(주주총회 특별결의 필수).",
      );
    }
    if (f && !f.sameJurisdictionNameCheckDone) {
      addIssue(
        warnings,
        "SAME_NAME_CHECK_RECOMMENDED",
        "registration.firmNameChange.sameJurisdictionNameCheckDone",
        "상법 제22조에 따라 동일 관할 내 동종 영업 동일상호 선등기 여부를 사전 확인하라.",
      );
    }
  }

  if (hasPurposeReason) {
    const p = record.registration.purposeChange;
    if (!p || !Array.isArray(p.operations) || p.operations.length === 0) {
      addIssue(
        errors,
        "MISSING_PURPOSE_CHANGES",
        "registration.purposeChange.operations",
        "목적변경 항목(operations) 1건 이상이 필요하다.",
      );
    } else {
      const seenTexts = new Set();
      for (let i = 0; i < p.operations.length; i++) {
        const op = p.operations[i];
        if (!op.action || !PURPOSE_ACTIONS[op.action]) {
          addIssue(
            errors,
            "INVALID_PURPOSE_ITEM",
            `registration.purposeChange.operations[${i}].action`,
            `지원되지 않는 목적변경 유형(${op.action || "없음"}): add/modify/delete 중 하나여야 한다.`,
          );
          continue;
        }
        if (op.action === "modify" && !op.oldText) {
          addIssue(
            errors,
            "MISSING_PURPOSE_OLD_TEXT",
            `registration.purposeChange.operations[${i}].oldText`,
            "목적 변경(modify)에는 기존 목적 문구(oldText)가 필요하다.",
          );
        }
        const primaryText = op.action === "delete" ? op.text || op.oldText : op.text;
        if (!primaryText) {
          addIssue(
            errors,
            "INVALID_PURPOSE_ITEM",
            `registration.purposeChange.operations[${i}].text`,
            `목적변경(${op.action}) 문구(text)가 비어 있다.`,
          );
        } else {
          const normKey = `${op.action}::${primaryText.replace(/\s+/g, "").toLowerCase()}`;
          if (seenTexts.has(normKey)) {
            addIssue(
              warnings,
              "DUPLICATE_PURPOSE_ITEM",
              `registration.purposeChange.operations[${i}]`,
              `동일 목적변경 항목이 중복 기재되었다: ${primaryText}`,
            );
          } else {
            seenTexts.add(normKey);
          }
        }
      }
      if ((p.regulatedKeywordsDetected || []).length > 0) {
        addIssue(
          warnings,
          "REGULATED_PURPOSE_LICENSE_CHECK",
          "registration.purposeChange.operations",
          `인허가 업종 키워드 감지(${p.regulatedKeywordsDetected.join(", ")}): 관계 법령상 인허가·등록·최저자본금 요건을 확인하라.`,
        );
      }
    }
    if (!p?.effectiveDate) {
      addIssue(
        errors,
        "MISSING_PURPOSE_EFFECTIVE_DATE",
        "registration.purposeChange.effectiveDate",
        "목적변경 효력발생일(effectiveDate)이 필요하다.",
      );
    } else {
      checkTwoWeekFiling(p.effectiveDate, "registration.purposeChange.effectiveDate", "목적변경");
    }
    if (p?.resolutionOrgan === "이사회") {
      organMismatches.push({ scope: "purposeChange", configured: "이사회", required: ["주주총회"] });
      addIssue(
        errors,
        "INVALID_RESOLUTION_ORGAN",
        "registration.purposeChange.resolutionOrgan",
        "목적변경(정관 변경)은 이사회에서 결의할 수 없다(주주총회 특별결의 필수).",
      );
    }
  }

  // 5. Minutes, resolution organs & meeting schedule checks
  const m = record.minutes;
  const reqOrgans = new Set(record.checklists.requiredOrgans);

  if (m.noticeDate && m.shareholderMeetingDate && m.noticeDate >= m.shareholderMeetingDate) {
    addIssue(
      errors,
      "MEETING_NOTICE_CONFLICT",
      "minutes.noticeDate",
      `주총 소집통지일(${m.noticeDate})이 주주총회일(${m.shareholderMeetingDate})보다 같거나 늦다.`,
    );
  }
  if (m.recordDate && m.shareholderMeetingDate && m.recordDate >= m.shareholderMeetingDate) {
    addIssue(
      errors,
      "RECORD_DATE_CONFLICT",
      "minutes.recordDate",
      `주주확정 기준일(${m.recordDate})이 주주총회일(${m.shareholderMeetingDate})보다 같거나 늦다.`,
    );
  }
  if (m.boardMeetingDate && m.shareholderMeetingDate && m.boardMeetingDate < m.shareholderMeetingDate) {
    addIssue(
      errors,
      "MEETING_ORDER_CONFLICT",
      "minutes.boardMeetingDate",
      `이사회결의일(${m.boardMeetingDate})이 주주총회일(${m.shareholderMeetingDate})보다 이전이다(선임 후 대표 선정 순서 확인 필요).`,
    );
  }

  // Non-existent board organ used in minutes/agendas when board is absent
  const boardMentionedInAgendas = m.agendas.some((a) => a.organ === "이사회");
  if (!gov.hasBoardOfDirectors && (m.boardMeetingDate || boardMentionedInAgendas)) {
    organMismatches.push({
      scope: "minutes",
      configured: "이사회",
      required: [...reqOrgans],
    });
    addIssue(
      errors,
      "NONEXISTENT_BOARD_ORGAN_CONFLICT",
      "minutes.boardMeetingDate",
      "자본금 10억 미만 이사회 미설치 법인(소규모 특례)에 이사회 의결기관·이사회결의일이 지정되었다.",
    );
  }

  // Invalid organ on configured agendas
  for (let i = 0; i < m.agendas.length; i++) {
    const ag = m.agendas[i];
    if (isAuditorPosition(ag.position) && ag.organ === "이사회") {
      organMismatches.push({ scope: `agenda[${i}]`, officer: ag.officerName, configured: ag.organ, required: ["주주총회"] });
      addIssue(
        errors,
        "INVALID_RESOLUTION_ORGAN",
        `minutes.agendas[${i}].organ`,
        `감사 선임/중임 안건(${ag.title})은 이사회에서 결의할 수 없다(주주총회 필수).`,
      );
    }
    if ((ag.changeReason === "firm_name_change" || ag.changeReason === "purpose_change") && ag.organ === "이사회") {
      organMismatches.push({ scope: `agenda[${i}]`, configured: ag.organ, required: ["주주총회"] });
      addIssue(
        errors,
        "INVALID_RESOLUTION_ORGAN",
        `minutes.agendas[${i}].organ`,
        `정관 변경 안건(${ag.title})은 이사회에서 결의할 수 없다(주주총회 특별결의 필수).`,
      );
    }
  }

  if (reqOrgans.has("주주총회") && !m.shareholderMeetingDate) {
    addIssue(
      errors,
      "SHAREHOLDER_RESOLUTION_REQUIRED",
      "minutes.shareholderMeetingDate",
      record.checklists.requiresSpecialResolution
        ? "정관 변경(본점이전·상호·목적) 또는 임원 선임 등기를 위한 주주총회일(또는 서면결의일)이 누락되었다."
        : "이사·감사 선임/중임 등기를 위한 주주총회일(또는 서면결의일)이 누락되었다.",
    );
  }
  if (reqOrgans.has("이사회") && gov.hasBoardOfDirectors && !m.boardMeetingDate) {
    addIssue(
      errors,
      "BOARD_RESOLUTION_REQUIRED",
      "minutes.boardMeetingDate",
      hasTransferReason
        ? "이사회 설치 법인의 본점이전·대표이사 선정 등기를 위한 이사회결의일(boardMeetingDate)이 누락되었다."
        : "이사회 설치 법인의 대표이사 선정/중임 등기를 위한 이사회결의일(boardMeetingDate)이 누락되었다.",
    );
  }
  if (record.checklists.requiresDecisionDoc && !m.decisionDate && !m.shareholderMeetingDate) {
    addIssue(
      errors,
      "DIRECTOR_DECISION_REQUIRED",
      "minutes.decisionDate",
      "이사회 미설치 소규모 법인의 본점이전 결정일(decisionDate 또는 shareholderMeetingDate)이 누락되었다.",
    );
  }

  if (m.writtenConsent && !gov.smallCorpException) {
    addIssue(
      errors,
      "WRITTEN_CONSENT_NOT_ALLOWED",
      "minutes.shareholderMeetingType",
      "자본금 10억 원 이상 또는 이사회 설치 일반 법인은 주주 전원 서면결의서 특례(상법 제363조 제4항) 대상이 아니다.",
    );
  }

  if (m.totalIssuedShares && m.presentShares !== null && m.presentShares !== undefined) {
    const ratio = Number(m.presentShares) / Number(m.totalIssuedShares);
    if (Number.isFinite(ratio)) {
      if (record.checklists.requiresSpecialResolution && ratio < 1 / 3) {
        addIssue(
          errors,
          "SPECIAL_RESOLUTION_QUORUM_NOT_MET",
          "minutes.presentShares",
          `출석 주식수(${m.presentShares}/${m.totalIssuedShares})가 상법 제434조 정관 변경 특별결의 최소 의사정족수(발행주식총수의 1/3)에 미달한다.`,
        );
      } else if (!record.checklists.requiresSpecialResolution && ratio < 0.25) {
        addIssue(
          errors,
          "QUORUM_NOT_MET",
          "minutes.presentShares",
          `출석 주식수(${m.presentShares}/${m.totalIssuedShares})가 상법상 보통결의 최소 의사정족수(발행주식총수의 1/4)에 미달한다.`,
        );
      }
    }
  }

  // Update downstreamHandoff organMismatches
  record.downstreamHandoff.week_meetingPrep_NSM15276.organMismatches = organMismatches;

  // 6. Draft prefix fix note
  if (record.draftPrefix) {
    addFix(fixes, "foundation.draftTitle", "prefix", `초안 건명에 '${record.foundation.draftTitle}' ([AI초안] 접두사) 적용됨`);
  }

  // 7. Office-isolated idempotency check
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
          `동일 임원 변경등기 초안이 이미 원장에 존재한다(${record.idempotencyKey}). 재실행 시 중복 생성하지 않고 기존 초안을 재사용한다.`,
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
      companyName: record.foundation.companyName,
      draftTitle: record.foundation.draftTitle,
      changeReasons: record.changeReasons,
      round: record.round,
      documentVersion: record.documentVersion,
      hasBoardOfDirectors: gov.hasBoardOfDirectors,
      smallCorpException: gov.smallCorpException,
      officerCount: record.registration.officers.length,
      requiredOrgans: record.checklists.requiredOrgans,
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
