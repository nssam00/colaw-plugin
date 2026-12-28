// Commercial Act governance, officer/transfer/name/purpose rules, minutes/attachment checklists, and colaw-calc cost payload builder.
import { OFFICER_ACTIONS } from "./catalog.mjs";
import {
  calculateTransferRegistrationTax,
  FLAT_CHANGE_EDU_TAX_KRW,
  FLAT_CHANGE_REG_TAX_KRW,
  HEAD_OFFICE_OUTSIDE_BASE_EDU_TAX_KRW,
  HEAD_OFFICE_OUTSIDE_BASE_REG_TAX_KRW,
} from "./region-tax.mjs";

export const CAPITAL_1B_THRESHOLD = 1_000_000_000;
export const REGISTRATION_DEADLINE_DAYS = 14;
export const REAPPOINTMENT_MAX_EARLY_DAYS = 60;
export const OFFICER_CHANGE_REG_TAX_KRW = FLAT_CHANGE_REG_TAX_KRW;
export const OFFICER_CHANGE_EDU_TAX_KRW = FLAT_CHANGE_EDU_TAX_KRW;
export { HEAD_OFFICE_OUTSIDE_BASE_REG_TAX_KRW, HEAD_OFFICE_OUTSIDE_BASE_EDU_TAX_KRW };

export const REGULATED_PURPOSE_KEYWORDS = [
  "금융",
  "보험",
  "은행",
  "증권",
  "투자매매",
  "가상자산",
  "대부",
  "건설",
  "종합건설",
  "전문건설",
  "여행",
  "의료",
  "병원",
  "약국",
  "부동산중개",
  "공인중개",
  "근로자파견",
  "인력파견",
  "경비",
  "화물자동차운송",
  "주류",
];

/**
 * Normalize purpose change operation codes/labels.
 */
export function normalizePurposeAction(raw) {
  const s = String(raw || "").replace(/\s+/g, "").trim().toLowerCase();
  if (!s) return "";
  if (["add", "추가", "신설"].includes(s)) return "add";
  if (["modify", "변경", "수정"].includes(s)) return "modify";
  if (["delete", "삭제", "폐지"].includes(s)) return "delete";
  return s;
}

/**
 * Parse and validate an ISO-compatible Korean/standard date string.
 */
export function parseDateIso(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return { value: "", valid: true };
  const m = s.match(/^(\d{4})\s*[.\-/년\s]\s*(\d{1,2})\s*[.\-/월\s]\s*(\d{1,2})일?$/);
  if (!m) return { value: s, valid: false };
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return { value: s, valid: false };
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return { value: s, valid: false };
  }
  return {
    value: `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    valid: true,
  };
}

/**
 * Normalize a date string to YYYY-MM-DD or null.
 */
export function normalizeDateIso(raw) {
  const parsed = parseDateIso(raw);
  return parsed.valid && parsed.value ? parsed.value : null;
}

/**
 * Add days to an ISO date string.
 */
export function addDaysIso(isoDate, days) {
  const norm = normalizeDateIso(isoDate);
  if (!norm) return null;
  const ms = Date.parse(`${norm}T00:00:00Z`) + Number(days) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Difference in days (toIso - fromIso).
 */
export function diffDaysIso(fromIso, toIso) {
  const aNorm = normalizeDateIso(fromIso);
  const bNorm = normalizeDateIso(toIso);
  if (!aNorm || !bNorm) return null;
  const a = Date.parse(`${aNorm}T00:00:00Z`);
  const b = Date.parse(`${bNorm}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

/**
 * Calculate Commercial Act 2-week registration deadline from effective date.
 */
export function calculateRegistrationDeadline(effectiveDate) {
  return addDaysIso(effectiveDate, REGISTRATION_DEADLINE_DAYS);
}

/**
 * Normalize officer position labels to canonical Korean titles.
 */
export function normalizePosition(raw) {
  const s = String(raw || "").replace(/\s+/g, "").trim();
  if (!s) return "";
  if (/공동대표/.test(s)) return "공동대표이사";
  if (/대표이사|대표/.test(s)) return "대표이사";
  if (/사내이사/.test(s)) return "사내이사";
  if (/사외이사/.test(s)) return "사외이사";
  if (/기타비상무/.test(s)) return "기타비상무이사";
  if (/감사/.test(s) && !/감사위원/.test(s)) return "감사";
  if (/이사/.test(s)) return "이사";
  return s;
}

/**
 * Normalize officer change action codes/labels to canonical action codes.
 */
export function normalizeAction(raw) {
  const s = String(raw || "").replace(/\s+/g, "").trim().toLowerCase();
  if (!s) return "";
  if (["reappointment", "중임", "연임"].includes(s)) return "reappointment";
  if (["appointment", "취임", "선임", "신규선임"].includes(s)) return "appointment";
  if (["resignation", "퇴임", "사임", "해임", "임기만료퇴임"].includes(s)) return "resignation";
  if (["representative_change", "대표권변경", "대표이사변경", "대표선정"].includes(s)) return "representative_change";
  return s;
}

export function isCeoPosition(position) {
  const pos = normalizePosition(position);
  return pos === "대표이사" || pos === "공동대표이사";
}

export function isAuditorPosition(position) {
  const pos = normalizePosition(position);
  return pos === "감사";
}

export function isDirectorPosition(position) {
  const pos = normalizePosition(position);
  return ["대표이사", "공동대표이사", "사내이사", "사외이사", "기타비상무이사", "이사"].includes(pos);
}

/**
 * Evaluate Commercial Act corporate scale & board/auditor governance regime.
 */
export function evaluateGovernance({
  capital = null,
  activeDirectorCount = null,
  activeAuditorCount = null,
  hasBoardOfDirectors = undefined,
  auditSystem = "",
} = {}) {
  const capNum =
    capital === null || capital === undefined || capital === ""
      ? null
      : Number(String(capital).replace(/,/g, "").trim());
  const capitalKnown = capNum !== null && Number.isFinite(capNum) && capNum >= 0;
  const isOverOrEqual1B = capitalKnown ? capNum >= CAPITAL_1B_THRESHOLD : false;
  const isUnder1B = capitalKnown ? capNum < CAPITAL_1B_THRESHOLD : false;

  const dirCount =
    activeDirectorCount === null || activeDirectorCount === undefined || activeDirectorCount === ""
      ? null
      : Number(activeDirectorCount);
  const audCount =
    activeAuditorCount === null || activeAuditorCount === undefined || activeAuditorCount === ""
      ? null
      : Number(activeAuditorCount);

  const explicitBoard = typeof hasBoardOfDirectors === "boolean" ? hasBoardOfDirectors : null;
  const inferredBoard = isOverOrEqual1B ? true : dirCount !== null ? dirCount >= 3 : true;
  const effectiveBoard = explicitBoard !== null ? explicitBoard : inferredBoard;
  const smallCorpException = isUnder1B && !effectiveBoard;

  const normalizedAuditSystem = auditSystem
    ? String(auditSystem).trim()
    : isOverOrEqual1B
      ? "auditor"
      : audCount === 0
        ? "none"
        : "auditor";

  const capitalScale = isOverOrEqual1B
    ? "over10eok_min3"
    : effectiveBoard
      ? "under10eok_min3"
      : "under10eok_max2";

  return {
    capital: capitalKnown ? capNum : null,
    capitalKnown,
    isOverOrEqual1B,
    isUnder1B,
    activeDirectorCount: dirCount,
    activeAuditorCount: audCount,
    explicitHasBoard: explicitBoard,
    hasBoardOfDirectors: effectiveBoard,
    smallCorpException,
    boardRequiredByCapital: isOverOrEqual1B,
    auditorRequiredByCapital: isOverOrEqual1B,
    auditSystem: normalizedAuditSystem,
    capitalScale,
  };
}

/**
 * Derive required and forbidden resolution organs for an officer change entry.
 */
export function deriveRequiredOrgansForOfficer({
  position,
  action,
  subReason = "",
  hasBoardOfDirectors = true,
  smallCorpException = false,
} = {}) {
  const pos = normalizePosition(position);
  const act = normalizeAction(action);

  if (act === "resignation") {
    if (subReason === "해임") {
      return {
        requiredOrgans: ["주주총회"],
        forbiddenOrgans: ["이사회"],
        summaryLabel: "주주총회(해임 특별결의)",
      };
    }
    return {
      requiredOrgans: [],
      forbiddenOrgans: [],
      summaryLabel: "결의 불요(사임·임기만료퇴임 확인, 결원 시 후임 선임 필요)",
    };
  }

  if (isAuditorPosition(pos)) {
    return {
      requiredOrgans: ["주주총회"],
      forbiddenOrgans: ["이사회"],
      summaryLabel: smallCorpException
        ? "주주총회(또는 주주전원서면결의서, 감사 선임)"
        : "주주총회(감사 선임)",
    };
  }

  if (isCeoPosition(pos)) {
    if (act === "representative_change") {
      if (hasBoardOfDirectors) {
        return {
          requiredOrgans: ["이사회"],
          forbiddenOrgans: [],
          summaryLabel: "이사회(대표이사 선정·대표권 변경)",
        };
      }
      return {
        requiredOrgans: ["주주총회"],
        forbiddenOrgans: ["이사회"],
        summaryLabel: "주주총회(이사회 미설치 소규모 법인 정관·주총 대표 선정)",
      };
    }
    if (hasBoardOfDirectors) {
      return {
        requiredOrgans: ["주주총회", "이사회"],
        forbiddenOrgans: [],
        summaryLabel: "주주총회(이사 선임) 및 이사회(대표이사 선정)",
      };
    }
    return {
      requiredOrgans: ["주주총회"],
      forbiddenOrgans: ["이사회"],
      summaryLabel: "주주총회(이사회 미설치 소규모 법인, 주총 또는 정관 기준 대표 선정)",
    };
  }

  return {
    requiredOrgans: ["주주총회"],
    forbiddenOrgans: ["이사회"],
    summaryLabel: smallCorpException
      ? "주주총회(또는 주주전원서면결의서, 이사 선임)"
      : "주주총회(이사 선임)",
  };
}

/**
 * Validate whether a reappointment effectiveDate falls within the allowed statutory window.
 */
export function checkReappointmentWindow({ termEndDate, effectiveDate }) {
  const end = normalizeDateIso(termEndDate);
  const eff = normalizeDateIso(effectiveDate);
  if (!end || !eff) {
    return { ok: true, daysAfterExpiry: null, reason: "" };
  }
  const daysAfterExpiry = diffDaysIso(end, eff);
  if (daysAfterExpiry > 0) {
    return {
      ok: false,
      code: "REAPPOINTMENT_AFTER_EXPIRY_VIOLATION",
      daysAfterExpiry,
      reason: `중임 예정일(${eff})이 임기만료일(${end})을 ${daysAfterExpiry}일 경과하여 중임 등기가 불가하다(임기만료 퇴임 후 신규 취임 등기 필요).`,
    };
  }
  if (daysAfterExpiry < -REAPPOINTMENT_MAX_EARLY_DAYS) {
    return {
      ok: false,
      code: "REAPPOINTMENT_TOO_EARLY_VIOLATION",
      daysAfterExpiry,
      reason: `중임 예정일(${eff})이 임기만료일(${end})보다 ${Math.abs(daysAfterExpiry)}일 앞서 있어(${REAPPOINTMENT_MAX_EARLY_DAYS}일 초과) 조기 중임 충돌이다.`,
    };
  }
  return { ok: true, daysAfterExpiry, reason: "" };
}

/**
 * Derive aggregate required organs, decision-doc requirement, and special-resolution flag across all active change reasons.
 */
export function deriveRequiredOrgansForChangeReasons(record) {
  const reasons = record.changeReasons || ["officer_change"];
  const gov = record.scale?.governance || {};
  const officers = record.registration?.officers || [];
  const transfer = record.registration?.headOfficeTransfer || null;

  const requiredOrgans = new Set();
  const forbiddenOrgans = new Set();
  let requiresDecisionDoc = false;
  let requiresSpecialResolution = false;

  if (reasons.includes("officer_change")) {
    for (const o of officers) {
      const org = deriveRequiredOrgansForOfficer({
        position: o.position,
        action: o.action,
        subReason: o.subReason,
        hasBoardOfDirectors: Boolean(gov.hasBoardOfDirectors),
        smallCorpException: Boolean(gov.smallCorpException),
      });
      for (const r of org.requiredOrgans) requiredOrgans.add(r);
    }
  }

  if (reasons.includes("head_office_transfer") && transfer) {
    if (transfer.requiresArticlesAmendment) {
      requiredOrgans.add("주주총회");
      requiresSpecialResolution = true;
    }
    if (gov.hasBoardOfDirectors) {
      requiredOrgans.add("이사회");
    } else {
      requiresDecisionDoc = true;
      forbiddenOrgans.add("이사회");
    }
  }

  if (reasons.includes("firm_name_change")) {
    requiredOrgans.add("주주총회");
    requiresSpecialResolution = true;
  }

  if (reasons.includes("purpose_change")) {
    requiredOrgans.add("주주총회");
    requiresSpecialResolution = true;
  }

  if (!gov.hasBoardOfDirectors) {
    forbiddenOrgans.add("이사회");
  }

  return {
    requiredOrgans: [...requiredOrgans],
    forbiddenOrgans: [...forbiddenOrgans],
    requiresDecisionDoc,
    requiresSpecialResolution,
  };
}

/**
 * Build required minutes & attachment document checklists tailored to officers, head-office transfer, firm-name, purpose, and governance.
 */
export function buildMinutesAndAttachments(record) {
  const reasons = record.changeReasons || ["officer_change"];
  const hasOfficerChange = reasons.includes("officer_change");
  const hasTransfer = reasons.includes("head_office_transfer") && Boolean(record.registration?.headOfficeTransfer);
  const transfer = record.registration?.headOfficeTransfer || null;
  const isOutsideTransfer = hasTransfer && transfer.transferScope === "outside_jurisdiction";
  const hasFirmNameChange = reasons.includes("firm_name_change") && Boolean(record.registration?.firmNameChange);
  const firmNameChange = record.registration?.firmNameChange || null;
  const hasPurposeChange = reasons.includes("purpose_change") && Boolean(record.registration?.purposeChange);
  const purposeChange = record.registration?.purposeChange || null;

  const officers = record.registration?.officers || [];
  const gov = record.scale?.governance || {};
  const minutesCfg = record.minutes || {};
  const taxCfg = record.tax || {};
  const submitMethod = record.foundation?.submitMethod || "전자";
  const providedDocs = new Set(
    (taxCfg.providedDocuments || []).map((d) => String(d).trim()),
  );

  const organPlan = deriveRequiredOrgansForChangeReasons(record);
  const requiredOrgans = new Set(organPlan.requiredOrgans);
  const { requiresDecisionDoc, requiresSpecialResolution } = organPlan;

  const hasReappointOrAppoint = hasOfficerChange && officers.some((o) =>
    ["reappointment", "appointment"].includes(o.action),
  );
  const hasCeoChange = hasOfficerChange && officers.some(
    (o) => isCeoPosition(o.position) && ["reappointment", "appointment", "representative_change"].includes(o.action),
  );
  const hasResignation = hasOfficerChange && officers.some((o) => o.action === "resignation");
  const hasVoluntaryResignation = hasOfficerChange && officers.some(
    (o) => o.action === "resignation" && o.subReason !== "임기만료퇴임",
  );
  const hasNewAppointmentOrCeo = hasOfficerChange && officers.some(
    (o) => o.action === "appointment" || (isCeoPosition(o.position) && o.action === "representative_change"),
  );

  const isWrittenConsent = minutesCfg.shareholderMeetingType === "주주전원서면결의서";
  const notaryRequired =
    (requiredOrgans.has("주주총회") || requiredOrgans.has("이사회")) &&
    !(gov.smallCorpException && isWrittenConsent);

  const minutesChecklist = [];
  if (requiredOrgans.has("주주총회")) {
    const ready = Boolean(minutesCfg.shareholderMeetingDate) || providedDocs.has("주주총회의사록");
    const reasonText = requiresSpecialResolution
      ? isWrittenConsent
        ? "자본금 10억 미만 소규모 법인 상법 제363조 제4항 서면결의 특례(정관 변경 특별결의 사항 포함)"
        : "상법 제434조 특별결의(정관 변경: 본점이전·상호·목적) 및 임원 의결 확인"
      : isWrittenConsent
        ? "자본금 10억 미만 소규모 법인 상법 제363조 제4항 서면결의 특례"
        : "이사·감사 선임/중임/해임 의결 확인";
    minutesChecklist.push({
      code: isWrittenConsent ? "WRITTEN_SHAREHOLDER_CONSENT" : "SHAREHOLDER_MINUTES",
      name: isWrittenConsent ? "주주 전원 서면결의서" : requiresSpecialResolution ? "주주총회 의사록(특별결의)" : "주주총회 의사록",
      required: true,
      notaryRequired,
      status: ready ? "ready" : "missing",
      reason: reasonText,
    });
  }
  if (requiredOrgans.has("이사회")) {
    const ready = Boolean(minutesCfg.boardMeetingDate) || providedDocs.has("이사회의사록");
    const boardReasons = [];
    if (hasOfficerChange) boardReasons.push("대표이사 선정·대표권 변경");
    if (hasTransfer) boardReasons.push("본점이전 구체적 장소·이전일 결정");
    minutesChecklist.push({
      code: "BOARD_MINUTES",
      name: "이사회 의사록",
      required: true,
      notaryRequired: true,
      status: ready ? "ready" : "missing",
      reason: `이사회 설치 법인의 ${boardReasons.join(" 및 ") || "이사회 결의"}`,
    });
  }
  if (requiresDecisionDoc) {
    const ready =
      Boolean(minutesCfg.decisionDate) ||
      Boolean(minutesCfg.shareholderMeetingDate) ||
      providedDocs.has("이사결정서") ||
      providedDocs.has("대표이사결정서");
    minutesChecklist.push({
      code: "DIRECTOR_DECISION_DOC",
      name: "이사(또는 대표이사) 본점이전 결정서",
      required: true,
      notaryRequired: false,
      status: ready ? "ready" : "missing",
      reason: "이사회 미설치 소규모 법인의 구체적 본점이전 장소 결정(개인 인감날인 필요 여부 확인)",
    });
  }
  if (requiredOrgans.has("주주총회")) {
    const hasRegistry =
      Boolean(minutesCfg.shareholderListCount > 0 || minutesCfg.totalIssuedShares > 0) ||
      providedDocs.has("주주명부");
    minutesChecklist.push({
      code: "SHAREHOLDER_LIST",
      name: "주주명부(정족수 확인용)",
      required: true,
      notaryRequired: false,
      status: hasRegistry ? "ready" : "missing",
      reason: requiresSpecialResolution
        ? "주주총회 특별결의(발행주식총수 1/3 이상 출석 및 출석의결권 2/3 이상 찬성) 정족수 확인"
        : "주주총회 의결권 및 보통·특별결의 정족수 충족 확인",
    });
  }

  const docStatus = (code, fallbackReady = false) =>
    providedDocs.has(code) ? "ready" : fallbackReady ? "ready" : "missing";

  const previewTax = record.costEstimatePayload?.taxEstimateReference || calculateTransferRegistrationTax({
    capital: record.scale?.capital,
    transferScope: hasTransfer ? transfer.transferScope : "in_jurisdiction",
    oldLocation: transfer?.oldLocation || "",
    newLocation: transfer?.newLocation || "",
    taxReduction: Boolean(transfer?.taxReduction),
    submitMethod,
  });
  const regTaxKrw = hasTransfer ? previewTax.registrationTaxKrw : OFFICER_CHANGE_REG_TAX_KRW;
  const eduTaxKrw = hasTransfer ? previewTax.localEducationTaxKrw : OFFICER_CHANGE_EDU_TAX_KRW;
  const taxReason = hasTransfer
    ? isOutsideTransfer
      ? `관외 본점이전 등록면허세 ${regTaxKrw.toLocaleString("en-US")}원 + 지방교육세 ${eduTaxKrw.toLocaleString("en-US")}원${previewTax.overcrowdedHeavyTaxApplies ? " (과밀억제권역 3배 중과)" : " (일반과세)"} 납부 확인`
      : `관내 본점이전 정액 등록면허세 ${regTaxKrw.toLocaleString("en-US")}원 + 지방교육세 ${eduTaxKrw.toLocaleString("en-US")}원 납부 확인`
    : `정액 등록면허세 ${regTaxKrw.toLocaleString("en-US")}원 + 지방교육세 ${eduTaxKrw.toLocaleString("en-US")}원 납부 확인`;

  const attachmentChecklist = [
    {
      code: "REG_TAX_RECEIPT",
      name: "등록면허세 영수필확인서",
      required: true,
      status: docStatus("등록면허세영수필확인서", false),
      reason: taxReason,
    },
    {
      code: "ARTICLES_COPY",
      name: "정관 사본",
      required: true,
      status: docStatus("정관사본", false),
      reason: requiresSpecialResolution
        ? "정관 변경(본점이전·상호·목적) 신·구 조항 대조 및 효력 확인"
        : "임원 임기, 이사회 구성 및 대표이사 선정 방법 확인",
    },
  ];

  if (hasTransfer) {
    attachmentChecklist.push({
      code: "LEASE_OR_ADDRESS_PROOF",
      name: "신본점 주소 확인서류(임대차계약서 등)",
      required: true,
      status: docStatus("임대차계약서", providedDocs.has("주소확인서류")),
      reason: "이전할 본점 도로명주소 및 실제 사무실 확보 확인(등기신청 후 세무서 사업자등록 정정 연계 참고)",
    });
  }

  if (isOutsideTransfer) {
    attachmentChecklist.push({
      code: "CORP_SEAL_REPORT",
      name: "법인인감신고서(신본점 제출용 인감대지 포함)",
      required: true,
      status: docStatus("법인인감신고서", providedDocs.has("인감대지")),
      reason: "관외 본점이전 시 신본점 관할 등기소에 법인인감 신규 신고·비치 필수",
    });
    attachmentChecklist.push({
      code: "SAME_NAME_VERIFICATION",
      name: "신본점 관할 동일상호 확인",
      required: true,
      status: docStatus("동일상호확인", Boolean(transfer.sameNameCheckDone)),
      reason: "상법 제22조: 신본점 관할(특별시·광역시·시·군) 내 동종 영업 동일상호 선등기 여부 사전 확인 필수",
    });
    attachmentChecklist.push({
      code: "OUTSIDE_TRANSFER_FILING_NOTE",
      name: "구본점 등기소 일괄 접수 안내",
      required: true,
      status: "ready",
      reason: "상업등기법상 관외 본점이전 등기신청은 구본점 관할 등기소에 일괄 접수(구·신본점 동시 신청)한다.",
    });
  }

  if (hasFirmNameChange) {
    if (!isOutsideTransfer) {
      attachmentChecklist.push({
        code: "SAME_NAME_VERIFICATION",
        name: "관할 내 동일상호 확인",
        required: true,
        status: docStatus("동일상호확인", Boolean(firmNameChange.sameJurisdictionNameCheckDone)),
        reason: "상법 제22조: 동일 관할(특별시·광역시·시·군) 내 동종 영업 동일상호 여부 사전 확인",
      });
    }
    const sealPlanned = firmNameChange.sealChangePlanned !== false;
    attachmentChecklist.push({
      code: "CORP_SEAL_REPORT",
      name: "법인인감신고서(상호 변경 개임)",
      required: sealPlanned,
      status: docStatus("법인인감신고서", false),
      reason: "상호 변경 시 변경 상호가 각인된 법인인감 개임신고서 준비 확인",
    });
  }

  if (hasPurposeChange && (purposeChange.regulatedKeywordsDetected || []).length > 0) {
    attachmentChecklist.push({
      code: "REGULATED_PURPOSE_LICENSE_NOTE",
      name: "인허가 업종 관계 법령 요건 확인",
      required: false,
      status: docStatus("인허가확인서", false),
      reason: `감지된 인허가 키워드(${purposeChange.regulatedKeywordsDetected.join(", ")}): 등기 자체 가능 여부와 별개로 주무관청 인허가·등록·최저자본금 요건 사전 확인 필요`,
    });
  }

  if (hasReappointOrAppoint || hasCeoChange) {
    attachmentChecklist.push({
      code: "ACCEPTANCE_LETTER",
      name: "취임승낙서",
      required: true,
      status: docStatus("취임승낙서", false),
      reason: "중임·취임 임원의 승낙 의사 확인(개인 인감날인 또는 전자서명)",
    });
    attachmentChecklist.push({
      code: "RESIDENT_ABSTRACT",
      name: "주민등록표초본(또는 등본)",
      required: hasNewAppointmentOrCeo || hasCeoChange,
      status: docStatus("주민등록표초본", false),
      reason: "대표이사 성명·주민번호·주소 및 취임 임원 본인 확인",
    });
    attachmentChecklist.push({
      code: "SEAL_CERTIFICATE",
      name: submitMethod === "전자" ? "인감증명서(전자등기 시 공동인증서 전자서명 대체 가능)" : "인감증명서(개인)",
      required: hasCeoChange || submitMethod !== "전자",
      status: docStatus("인감증명서", false),
      reason: "취임승낙서·사임서 등 날인 진정성 확인",
    });
  }

  if (hasResignation) {
    attachmentChecklist.push({
      code: "RESIGNATION_LETTER",
      name: hasVoluntaryResignation ? "사임서 및 개인 인감증명서" : "임기만료 확인(주총의사록 또는 정관)",
      required: hasVoluntaryResignation,
      status: docStatus(hasVoluntaryResignation ? "사임서" : "정관사본", !hasVoluntaryResignation),
      reason: hasVoluntaryResignation
        ? "자진 사임 시 사임서 및 개인 인감증명서 필수"
        : "임기만료 퇴임은 별도 사임서 불요(정관·등기부로 만료 확인)",
    });
  }

  if (hasCeoChange && !attachmentChecklist.some((a) => a.code === "CORP_SEAL_REPORT")) {
    attachmentChecklist.push({
      code: "CORP_SEAL_REPORT",
      name: "법인인감신고서(신규 대표이사 또는 변경 시)",
      required: officers.some((o) => isCeoPosition(o.position) && o.action === "appointment"),
      status: docStatus("법인인감신고서", false),
      reason: "대표이사 취임 시 법인인감 등록·개임 여부 확인",
    });
  }

  attachmentChecklist.push({
    code: "POWER_OF_ATTORNEY",
    name: "위임장(법무사 대리 신청 시)",
    required: true,
    status: docStatus("위임장", Boolean(record.baseitem?.agentName)),
    reason: "대리인 등기 신청 위임 확인",
  });

  return {
    requiredOrgans: [...requiredOrgans],
    requiresDecisionDoc,
    requiresSpecialResolution,
    notaryRequired,
    minutesChecklist,
    attachmentChecklist,
  };
}

/**
 * Build Week 1 colaw-calc compatible cost estimation payload (G3001/G2001/G2002/G3003/G3004/G5001).
 */
export function buildCostEstimatePayload(record) {
  const reasons = record.changeReasons || ["officer_change"];
  const hasOfficer = reasons.includes("officer_change");
  const hasTransfer = reasons.includes("head_office_transfer") && Boolean(record.registration?.headOfficeTransfer);
  const transfer = record.registration?.headOfficeTransfer || null;
  const isOutsideTransfer = hasTransfer && transfer.transferScope === "outside_jurisdiction";
  const isInJurisdictionTransfer = hasTransfer && transfer.transferScope === "in_jurisdiction";
  const hasFirmName = reasons.includes("firm_name_change");
  const hasPurpose = reasons.includes("purpose_change");

  const officers = record.registration?.officers || [];
  const submitMethod = record.foundation?.submitMethod || "전자";
  const courtFeeKrw = submitMethod === "전자" ? 2000 : submitMethod === "이폼" ? 4000 : 6000;
  const certCount = Number(record.tax?.certCount ?? 3);
  const internetCert = record.tax?.internetCert !== false;
  const sealCertCount = Number(record.tax?.sealCertCount ?? 3);
  const unmannedSeal = record.tax?.unmannedSeal !== false;

  // Officer-only default path: preserve byte-for-byte existing G3001 payload contract.
  if (hasOfficer && reasons.length === 1) {
    const uniquePeople = new Set(officers.map((o) => `${o.name}::${o.position}`));
    const officerCount = Math.max(1, uniquePeople.size || officers.length || 1);
    const includeCeo = officers.some((o) => isCeoPosition(o.position));
    return {
      schemaVersion: "1.0.0",
      sourcePlugin: "colaw-change",
      targetPlugin: "colaw-calc",
      presetCode: "G3001",
      presetName: "임원변경",
      input: {
        officerCount,
        includeCeo,
        certCount,
        internetCert,
        sealCertCount,
        unmannedSeal,
        submitMethod,
      },
      taxEstimateReference: {
        registrationTaxKrw: OFFICER_CHANGE_REG_TAX_KRW,
        localEducationTaxKrw: OFFICER_CHANGE_EDU_TAX_KRW,
        totalStatutoryTaxKrw: OFFICER_CHANGE_REG_TAX_KRW + OFFICER_CHANGE_EDU_TAX_KRW,
        courtFeeKrw,
        overcrowdedHeavyTaxApplies: false,
        heavyTaxNote:
          "임원변경 등기는 지방세법상 정액 등록면허세(40,200원) 대상이므로 수도권 과밀억제권역 3배 중과가 적용되지 않는다.",
      },
      cliCommand: `colaw-calc calc --code G3001 --md`,
    };
  }

  // Outside-jurisdiction head-office transfer (primary G2002, matching PRESETS.G2002.normalize 1:1).
  if (isOutsideTransfer) {
    const capital = Number(record.scale?.capital ?? 0);
    const oldLocation = transfer.oldLocation || "3";
    const newLocation = transfer.newLocation || "1";
    const taxReduction = Boolean(transfer.taxReduction);
    const gov = record.scale?.governance || {};
    const isWrittenConsent = record.minutes?.shareholderMeetingType === "주주전원서면결의서";
    const shareholdersNotary = !(gov.smallCorpException && isWrittenConsent);
    const boardNotary = Boolean(gov.hasBoardOfDirectors);

    const taxEstimateReference = calculateTransferRegistrationTax({
      capital,
      transferScope: "outside_jurisdiction",
      oldLocation,
      newLocation,
      taxReduction,
      submitMethod,
    });

    const additionalPresetCodes = [];
    if (hasOfficer) additionalPresetCodes.push("G3001");
    if (hasFirmName) additionalPresetCodes.push("G3003");
    if (hasPurpose) additionalPresetCodes.push("G3004");

    const payload = {
      schemaVersion: "1.0.0",
      sourcePlugin: "colaw-change",
      targetPlugin: "colaw-calc",
      presetCode: "G2002",
      presetName: "본점이전(타관)",
      input: {
        capital,
        oldLocation,
        newLocation,
        taxReduction,
        shareholdersNotary,
        boardNotary,
        certCount,
        internetCert,
        sealCertCount,
        unmannedSeal,
        submitMethod,
        outsideJurisdictionExtra: false,
      },
      taxEstimateReference,
      cliCommand: `colaw-calc calc --code G2002 --md`,
    };
    if (additionalPresetCodes.length) {
      payload.additionalPresetCodes = additionalPresetCodes;
    }
    return payload;
  }

  // Single in-jurisdiction head-office transfer -> G2001.
  if (isInJurisdictionTransfer && reasons.length === 1) {
    return {
      schemaVersion: "1.0.0",
      sourcePlugin: "colaw-change",
      targetPlugin: "colaw-calc",
      presetCode: "G2001",
      presetName: "본점이전(관내)",
      input: {
        certCount,
        internetCert,
        sealCertCount,
        unmannedSeal,
        submitMethod,
      },
      taxEstimateReference: calculateTransferRegistrationTax({
        capital: record.scale?.capital,
        transferScope: "in_jurisdiction",
        submitMethod,
      }),
      cliCommand: `colaw-calc calc --code G2001 --md`,
    };
  }

  // Single firm-name change -> G3003.
  if (hasFirmName && reasons.length === 1) {
    return {
      schemaVersion: "1.0.0",
      sourcePlugin: "colaw-change",
      targetPlugin: "colaw-calc",
      presetCode: "G3003",
      presetName: "상호변경",
      input: {
        certCount,
        internetCert,
        sealCertCount,
        unmannedSeal,
        submitMethod,
      },
      taxEstimateReference: {
        registrationTaxKrw: FLAT_CHANGE_REG_TAX_KRW,
        localEducationTaxKrw: FLAT_CHANGE_EDU_TAX_KRW,
        totalStatutoryTaxKrw: FLAT_CHANGE_REG_TAX_KRW + FLAT_CHANGE_EDU_TAX_KRW,
        courtFeeKrw,
        overcrowdedHeavyTaxApplies: false,
        heavyTaxNote:
          "상호변경 등기는 지방세법상 정액 등록면허세(40,200원 + 지방교육세 8,040원) 대상이다.",
      },
      cliCommand: `colaw-calc calc --code G3003 --md`,
    };
  }

  // Single purpose change -> G3004.
  if (hasPurpose && reasons.length === 1) {
    return {
      schemaVersion: "1.0.0",
      sourcePlugin: "colaw-change",
      targetPlugin: "colaw-calc",
      presetCode: "G3004",
      presetName: "목적변경",
      input: {
        certCount,
        internetCert,
        sealCertCount,
        unmannedSeal,
        submitMethod,
      },
      taxEstimateReference: {
        registrationTaxKrw: FLAT_CHANGE_REG_TAX_KRW,
        localEducationTaxKrw: FLAT_CHANGE_EDU_TAX_KRW,
        totalStatutoryTaxKrw: FLAT_CHANGE_REG_TAX_KRW + FLAT_CHANGE_EDU_TAX_KRW,
        courtFeeKrw,
        overcrowdedHeavyTaxApplies: false,
        heavyTaxNote:
          "목적변경 등기는 지방세법상 정액 등록면허세(40,200원 + 지방교육세 8,040원) 대상이다.",
      },
      cliCommand: `colaw-calc calc --code G3004 --md`,
    };
  }

  // Combined non-outside-transfer changes -> G5001 (상호,목적,임원,본점(관내)).
  const additionalPresetCodes = [];
  if (hasOfficer) additionalPresetCodes.push("G3001");
  if (isInJurisdictionTransfer) additionalPresetCodes.push("G2001");
  if (hasFirmName) additionalPresetCodes.push("G3003");
  if (hasPurpose) additionalPresetCodes.push("G3004");

  return {
    schemaVersion: "1.0.0",
    sourcePlugin: "colaw-change",
    targetPlugin: "colaw-calc",
    presetCode: "G5001",
    presetName: "상호,목적,임원,본점(관내)",
    additionalPresetCodes,
    input: {
      certCount,
      internetCert,
      sealCertCount,
      unmannedSeal,
      submitMethod,
    },
    taxEstimateReference: {
      registrationTaxKrw: FLAT_CHANGE_REG_TAX_KRW,
      localEducationTaxKrw: FLAT_CHANGE_EDU_TAX_KRW,
      totalStatutoryTaxKrw: FLAT_CHANGE_REG_TAX_KRW + FLAT_CHANGE_EDU_TAX_KRW,
      courtFeeKrw,
      overcrowdedHeavyTaxApplies: false,
      heavyTaxNote:
        "관외 본점이전이 없는 복합 변경(상호·목적·임원·관내 본점이전) 일괄 신청 시 정액 등록면허세(40,200원 + 지방교육세 8,040원) 대상이다.",
    },
    cliCommand: `colaw-calc calc --code G5001 --md`,
  };
}

export function getActionMeta(action) {
  return OFFICER_ACTIONS[normalizeAction(action)] || null;
}
