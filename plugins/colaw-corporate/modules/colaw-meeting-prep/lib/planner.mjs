// Meeting-prep planner connecting colaw-corp-compare (NSM-15275) & optional colaw-case (NSM-14123)
// into NSM-14106 (colaw-change) preflight and draft handoff.
import { compareCorporation } from "../../colaw-corp-compare/lib/comparator.mjs";
import {
  makeCorpKey,
  normalizeCompanyName,
  normalizeCorpRegNo,
  normalizeDateIso,
  normalizePosition,
  normalizeAction,
  officerMatchKey,
} from "../../colaw-corp-compare/lib/legal-rules.mjs";
import { runPreflight as runChangePreflight } from "../../colaw-change/lib/preflight.mjs";
import { applyDraftPrefix, stripDraftPrefix } from "../../colaw-change/lib/schema.mjs";
import { ColawMeetingPrepError } from "./errors.mjs";
import {
  assertAiDraftGuard,
  buildSafetyMeta,
  guardLiveColawSaveBlocked,
  guardMeetingPrepAction,
  guardNoDraftPrefixBypass,
  guardOfficeIsolation,
} from "./guard.mjs";
import {
  buildAgendaReadinessMatrix,
  classifyAgendaType,
  evaluateAgendaOrganCompatibility,
  evaluateNoticeAndResolution,
  normalizeDocumentVersion,
  normalizeRound,
} from "./rules.mjs";
import { computeMeetingPrepKey } from "./state.mjs";

export const SCHEMA_VERSION = "1.0.0";
export const PLUGIN_NAME = "colaw-meeting-prep";

function extractExplicitCorpName(record = {}) {
  const val = record.companyName ?? record.corpName ?? record.sangho ?? record["상호"] ?? record["의뢰인"] ?? "";
  return val ? String(val).trim() : "";
}

function assertSameCorp({ target, candidate, sourceLabel }) {
  if (!candidate || typeof candidate !== "object") return;
  const cReg = normalizeCorpRegNo(
    candidate.corpRegNo ||
      candidate.corpRegNumber ||
      candidate.corporateRegistrationNumber ||
      candidate["법인등록번호"],
  );
  const cBiz = String(candidate.businessNumber || candidate.bizNo || candidate["사업자등록번호"] || "")
    .replace(/\D/g, "");
  const tBiz = String(target.businessNumber || "").replace(/\D/g, "");
  const cName = extractExplicitCorpName(candidate);
  const cKey = candidate.corpKey ? String(candidate.corpKey).trim() : "";

  if (target.corpRegNo && cReg && target.corpRegNo !== cReg) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      `타 법인 혼입 차단(${sourceLabel}): 기대 법인등록번호=${target.corpRegNo}, 발견=${cReg}`,
      { code: "CROSS_CORP_CONTAMINATION", source: sourceLabel },
    );
  }
  if (tBiz.length === 10 && cBiz.length === 10 && tBiz !== cBiz) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      `타 법인 혼입 차단(${sourceLabel}): 기대 사업자등록번호=${target.businessNumber}, 발견=${candidate.businessNumber || candidate.bizNo}`,
      { code: "CROSS_CORP_CONTAMINATION", source: sourceLabel },
    );
  }
  if (target.corpKey && cKey && target.corpKey !== cKey) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      `타 법인 혼입 차단(${sourceLabel}): 기대 corpKey=${target.corpKey}, 발견=${cKey}`,
      { code: "CROSS_CORP_CONTAMINATION", source: sourceLabel },
    );
  }
  if (target.companyName && cName && normalizeCompanyName(target.companyName) !== normalizeCompanyName(cName)) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      `타 법인 혼입 차단(${sourceLabel}): 기대 상호=${target.companyName}, 발견=${cName}`,
      { code: "CROSS_CORP_CONTAMINATION", source: sourceLabel },
    );
  }
}

function assertOfficeMatch(expectedOfficeId, actualOfficeId, context) {
  if (!actualOfficeId) return;
  guardOfficeIsolation({ expectedOfficeId, actualOfficeId, context });
}

function assertRecordIsolation({ targetOfficeId, targetCorp, record, sourceLabel }) {
  if (!record || typeof record !== "object") return;
  if (record.officeId) assertOfficeMatch(targetOfficeId, record.officeId, sourceLabel);
  if (record.targetOfficeId) assertOfficeMatch(targetOfficeId, record.targetOfficeId, sourceLabel);
  assertSameCorp({ target: targetCorp, candidate: record, sourceLabel });
}

function assertArrayRecordsIsolation({ targetOfficeId, targetCorp, list, sourceLabel }) {
  if (!Array.isArray(list)) return;
  for (let i = 0; i < list.length; i++) {
    assertRecordIsolation({ targetOfficeId, targetCorp, record: list[i], sourceLabel: `${sourceLabel}[${i}]` });
  }
}

function inferOfficerAction(item = {}) {
  if (item.action) return normalizeAction(item.action);
  const label = String(item.label || item.title || "");
  if (/해임/.test(label)) return "dismissal";
  if (/사임|퇴임/.test(label)) return "resignation";
  if (/취임|선임/.test(label)) return "appointment";
  if (/대표권/.test(label)) return "representative_change";
  return "reappointment";
}

function mapActionForColawChange(act) {
  if (act === "retirement" || act === "dismissal" || act === "resignation") return "resignation";
  if (act === "appointment") return "appointment";
  if (act === "representative_change") return "representative_change";
  return "reappointment";
}

function inferSubReason(act) {
  if (act === "dismissal") return "해임";
  if (act === "retirement") return "임기만료퇴임";
  if (act === "resignation") return "사임";
  return "";
}

function inferPositionFromText(text = "") {
  const s = String(text || "");
  if (/공동대표/.test(s)) return "공동대표이사";
  if (/대표이사/.test(s)) return "대표이사";
  if (/사내이사/.test(s)) return "사내이사";
  if (/사외이사/.test(s)) return "사외이사";
  if (/기타비상무/.test(s)) return "기타비상무이사";
  if (/감사/.test(s) && !/감사위원/.test(s)) return "감사";
  if (/이사/.test(s)) return "이사";
  return "";
}

function inferNameFromText(text = "", pos = "") {
  const clean = String(text || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/(중임|취임|선임|사임|퇴임|해임|대표권변경|의\s*건)/g, " ")
    .replace(pos ? new RegExp(pos, "g") : /$^/, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.split(" ")[0] || "";
}

function extractCapitalFromCompare(compareReport) {
  const wk7 = compareReport.downstream?.week7_officerChange_NSM14106;
  if (wk7?.capital !== undefined && wk7?.capital !== null) return Number(wk7.capital);
  const capRow = (compareReport.fieldMatrix || []).find((f) => f.fieldKey === "company.capital" || f.fieldKey === "capital");
  if (capRow?.currentValue != null && capRow.currentValue !== "") {
    const digits = String(capRow.currentValue).replace(/[^\d]/g, "");
    if (digits) return Number(digits);
  }
  return null;
}

function extractFieldFromCompare(compareReport, keys = []) {
  for (const k of keys) {
    const row = (compareReport.fieldMatrix || []).find((f) => f.fieldKey === k);
    if (row && row.currentValue !== null && row.currentValue !== undefined && row.currentValue !== "") {
      return row.currentValue;
    }
  }
  return "";
}

function extractHasBoardFromCompare(compareReport) {
  const wk7 = compareReport.downstream?.week7_officerChange_NSM14106;
  if (typeof wk7?.hasBoardOfDirectors === "boolean") return wk7.hasBoardOfDirectors;
  const artRow = (compareReport.fieldMatrix || []).find((f) => f.fieldKey === "articles.hasBoardOfDirectors");
  if (artRow?.currentValue) {
    if (/미설치|소규모/.test(String(artRow.currentValue))) return false;
    if (/설치/.test(String(artRow.currentValue))) return true;
  }
  return undefined;
}

function extractArticleClausesFromCompare(compareReport) {
  const fm = compareReport.fieldMatrix || [];
  const out = {};
  const noticeRow = fm.find((f) => f.fieldKey === "articles.noticeDaysGeneral");
  if (noticeRow?.currentValue) {
    const m = String(noticeRow.currentValue).match(/(\d+)/);
    if (m) out.noticeDaysGeneral = Number(m[1]);
  }
  const writtenRow = fm.find((f) => f.fieldKey === "articles.writtenResolutionAllowed");
  if (writtenRow?.currentValue) {
    if (/허용/.test(String(writtenRow.currentValue))) out.writtenResolutionAllowed = true;
    if (/불허/.test(String(writtenRow.currentValue))) out.writtenResolutionAllowed = false;
  }
  const fiscalRow = fm.find((f) => f.fieldKey === "articles.fiscalMonth");
  if (fiscalRow?.currentValue) {
    const m = String(fiscalRow.currentValue).match(/(\d+)/);
    if (m) out.fiscalMonth = Number(m[1]);
  }
  const termRow = fm.find((f) => f.fieldKey === "articles.directorTermYears");
  if (termRow?.currentValue) {
    const m = String(termRow.currentValue).match(/(\d+)/);
    if (m) out.directorTermYears = Number(m[1]);
  }
  return out;
}

/**
 * Resolve input bundle forms:
 * 1) { compareReport, caseInput?, meetingPrep? }
 * 2) separate compareInput + caseInput + supplement
 * 3) raw colaw-corp-compare input bundle (auto-runs compareCorporations in stateless mode)
 */
export async function normalizeMeetingPrepInputs({ input = {}, compareInput = null, caseInput = null, officersInput = null } = {}) {
  let compareReport = compareInput || input.compareReport || null;
  const resolvedCase = caseInput || input.caseInput || input.caseRecord || null;
  const resolvedOfficers = officersInput || input.officersInput || input.officersReport || null;
  const supplement =
    input.meetingPrep && typeof input.meetingPrep === "object"
      ? input.meetingPrep
      : compareInput || input.compareReport
        ? { ...input, compareReport: undefined, caseInput: undefined, caseRecord: undefined, officersInput: undefined, officersReport: undefined }
        : {};

  if (!compareReport && (input.colaw || input.registry || input.corporations)) {
    compareReport = await compareCorporation(input, { stateless: true });
  }

  if (!compareReport || typeof compareReport !== "object") {
    throw new ColawMeetingPrepError(
      "COLAW_BAD_INPUT",
      "법인 대조표 결과(compareReport 또는 --compare-input)가 필요하다.",
    );
  }
  if (compareReport.plugin !== "colaw-corp-compare" || !compareReport.downstream?.week_meetingPrep_NSM15276) {
    throw new ColawMeetingPrepError(
      "COLAW_BAD_INPUT",
      "유효한 colaw-corp-compare v1.0.0 출력 JSON이 아니다(plugin 또는 downstream.week_meetingPrep_NSM15276 누락).",
    );
  }

  return { compareReport, caseInput: resolvedCase, officersInput: resolvedOfficers, supplement };
}

/**
 * Build full meeting-prep plan: isolation checks, reusedKeys & drift checks, agenda/organ checks,
 * notice/resolution/attachment readiness, and live colaw-change runPreflight integration.
 */
export async function buildMeetingPrepPlan(rawInputs, options = {}) {
  // Enforce hard policy guards BEFORE any conversion or planning
  guardLiveColawSaveBlocked({ allowSave: Boolean(options.allowSave), save: Boolean(options.save) });
  guardNoDraftPrefixBypass(options, rawInputs);
  if (rawInputs?.input) {
    guardMeetingPrepAction({ params: rawInputs.input, allowSave: false });
  }

  const { compareReport, caseInput, officersInput, supplement } = await normalizeMeetingPrepInputs(rawInputs);
  const handoff = compareReport.downstream.week_meetingPrep_NSM15276;
  const wk7 = compareReport.downstream.week7_officerChange_NSM14106 || {};

  // 1. Target identity & fail-closed office/corp isolation (including ALL nested rows before conversion)
  const officeId = String(options.expectedOfficeId || compareReport.officeId || "").trim();
  if (!officeId) {
    throw new ColawMeetingPrepError("COLAW_DENIED", "사무소 식별자(officeId)가 없어 격리 검증을 수행할 수 없다.", {
      code: "MISSING_OFFICE_ID",
    });
  }
  assertOfficeMatch(officeId, compareReport.officeId, "compareReport");
  assertOfficeMatch(officeId, compareReport.isolation?.targetOfficeId, "compareReport.isolation");
  assertOfficeMatch(officeId, handoff.officeId, "compareReport.downstream.week_meetingPrep_NSM15276");
  assertOfficeMatch(officeId, wk7.officeId, "compareReport.downstream.week7_officerChange_NSM14106");
  assertOfficeMatch(officeId, supplement.officeId, "meetingPrep");
  assertOfficeMatch(officeId, caseInput?.officeId, "caseInput");
  assertOfficeMatch(officeId, officersInput?.officeId, "officersInput");

  const corpRegNo = normalizeCorpRegNo(compareReport.corpRegNo || handoff.corpRegNo || wk7.corpRegNo);
  const businessNumber = String(compareReport.businessNumber || "").trim();
  const companyName = String(compareReport.companyName || handoff.companyName || wk7.companyName || "").trim();
  const corpKey = String(
    compareReport.corpKey ||
      handoff.corpKey ||
      makeCorpKey({ corpRegNo, businessNumber, companyName }) ||
      "",
  ).trim();

  if (options.expectedCorpKey && corpKey && options.expectedCorpKey !== corpKey) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      `타 법인 혼입 차단: 기대 corpKey=${options.expectedCorpKey}, 대조표 corpKey=${corpKey}`,
      { code: "CROSS_CORP_CONTAMINATION" },
    );
  }

  const targetCorp = { corpKey, corpRegNo, businessNumber, companyName };

  // Check compareReport top-level nested blocks & every array row used by the planner
  assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: compareReport.isolation, sourceLabel: "compareReport.isolation" });
  if (compareReport.sourceRegistry && typeof compareReport.sourceRegistry === "object") {
    for (const [srcKey, srcMeta] of Object.entries(compareReport.sourceRegistry)) {
      assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: srcMeta, sourceLabel: `compareReport.sourceRegistry.${srcKey}` });
    }
  }
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: compareReport.fieldMatrix, sourceLabel: "compareReport.fieldMatrix" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: compareReport.officerExpiryList, sourceLabel: "compareReport.officerExpiryList" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: compareReport.beforeAfterTable, sourceLabel: "compareReport.beforeAfterTable" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: compareReport.organMismatches, sourceLabel: "compareReport.organMismatches" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: compareReport.userConfirmations, sourceLabel: "compareReport.userConfirmations" });

  // Downstream handoff sections & nested rows
  assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: handoff, sourceLabel: "compareReport.downstream.week_meetingPrep_NSM15276" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: handoff.agendas, sourceLabel: "compareReport.downstream.week_meetingPrep_NSM15276.agendas" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: handoff.organMismatches, sourceLabel: "compareReport.downstream.week_meetingPrep_NSM15276.organMismatches" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: handoff.missingInputs, sourceLabel: "compareReport.downstream.week_meetingPrep_NSM15276.missingInputs" });

  assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: wk7, sourceLabel: "compareReport.downstream.week7_officerChange_NSM14106" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: wk7.targets, sourceLabel: "compareReport.downstream.week7_officerChange_NSM14106.targets" });

  // Optional caseInput nested checks
  if (caseInput && typeof caseInput === "object") {
    assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: caseInput, sourceLabel: "caseInput" });
    assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: caseInput.caseInfo, sourceLabel: "caseInput.caseInfo" });
    assertRecordIsolation({
      targetOfficeId: officeId,
      targetCorp,
      record: caseInput.client
        ? {
            officeId: caseInput.client.officeId,
            corpKey: caseInput.client.corpKey,
            corpRegNo: caseInput.client.corpRegNumber || caseInput.client.corpRegNo,
            businessNumber: caseInput.client.businessNumber,
            companyName: caseInput.client.companyName || caseInput.client.corpName || caseInput.client.name,
          }
        : null,
      sourceLabel: "caseInput.client",
    });
    assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: caseInput.corporateEvent, sourceLabel: "caseInput.corporateEvent" });
    assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: caseInput.corporateEvent?.officers, sourceLabel: "caseInput.corporateEvent.officers" });
    assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: caseInput.downstreamHandoff?.reuseKeys, sourceLabel: "caseInput.downstreamHandoff.reuseKeys" });
  }

  // Optional officersInput (colaw-officers v1.0.0) nested checks
  if (officersInput && typeof officersInput === "object") {
    assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: officersInput, sourceLabel: "officersInput" });
    assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: officersInput.isolation, sourceLabel: "officersInput.isolation" });
    assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: officersInput.officers, sourceLabel: "officersInput.officers" });
    assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: officersInput.records, sourceLabel: "officersInput.records" });
    const offWk7 = officersInput.downstream?.week7_officerChange_NSM14106;
    if (offWk7) {
      assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: offWk7, sourceLabel: "officersInput.downstream.week7_officerChange_NSM14106" });
      assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: offWk7.targets, sourceLabel: "officersInput.downstream.week7_officerChange_NSM14106.targets" });
    }
  }

  // Supplement nested objects & rows
  assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: supplement, sourceLabel: "meetingPrep" });
  for (const secKey of ["foundation", "scale", "baseitem", "registration", "minutes", "tax", "articles"]) {
    assertRecordIsolation({ targetOfficeId: officeId, targetCorp, record: supplement[secKey], sourceLabel: `meetingPrep.${secKey}` });
  }
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: supplement.officers, sourceLabel: "meetingPrep.officers" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: supplement.registration?.officers, sourceLabel: "meetingPrep.registration.officers" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: supplement.agendas, sourceLabel: "meetingPrep.agendas" });
  assertArrayRecordsIsolation({ targetOfficeId: officeId, targetCorp, list: supplement.minutes?.agendas, sourceLabel: "meetingPrep.minutes.agendas" });

  // 2. Reuse asOfDate / round / documentVersion & detect drift
  const blockingIssues = [];
  const warnings = [];
  const pushBlock = (code, section, message, extra = {}) => {
    blockingIssues.push({ code, section, message, ...extra });
  };

  const baseAsOf = normalizeDateIso(compareReport.asOfDate || handoff.asOfDate) || "";
  const optAsOf = normalizeDateIso(options.asOfDate);
  const suppAsOf = normalizeDateIso(supplement.asOfDate);
  const effectiveAsOf = optAsOf || baseAsOf || suppAsOf || "";

  if (suppAsOf && baseAsOf && suppAsOf !== baseAsOf) {
    pushBlock("AS_OF_DATE_DRIFT", "reuse", `보충 입력 기준일(${suppAsOf})이 법인 대조표 기준일(${baseAsOf})과 불일치한다.`);
  }

  const baseRound = normalizeRound(handoff.round ?? compareReport.round);
  const suppRound = supplement.round !== undefined && supplement.round !== null && supplement.round !== "" ? normalizeRound(supplement.round) : null;
  const caseRound = caseInput?.corporateEvent?.round ? normalizeRound(caseInput.corporateEvent.round) : null;
  const effectiveRound = baseRound.explicit ? baseRound.canonical : (caseRound?.canonical || suppRound?.canonical || "1");

  if (suppRound && baseRound.explicit && suppRound.canonical !== baseRound.canonical) {
    pushBlock("ROUND_MISMATCH", "reuse", `보충 입력 회차(${suppRound.canonical})가 법인 대조표 회차(${baseRound.canonical})와 불일치한다.`);
  }
  if (caseRound && baseRound.explicit && caseRound.canonical !== baseRound.canonical) {
    pushBlock("ROUND_MISMATCH", "reuse", `사건 입력 회차(${caseRound.canonical})가 법인 대조표 회차(${baseRound.canonical})와 불일치한다.`);
  }

  const baseDocVerRaw = handoff.documentVersion ?? compareReport.deduplication?.documentVersion;
  const baseDocVer = normalizeDocumentVersion(baseDocVerRaw);
  const suppDocVer = supplement.documentVersion !== undefined && supplement.documentVersion !== null && supplement.documentVersion !== ""
    ? normalizeDocumentVersion(supplement.documentVersion)
    : null;
  const caseDocVer = caseInput?.corporateEvent?.documentVersion
    ? normalizeDocumentVersion(caseInput.corporateEvent.documentVersion)
    : null;
  const effectiveDocVer = baseDocVer.explicit ? baseDocVer.canonical : (caseDocVer?.canonical || suppDocVer?.canonical || "v1");

  if (suppDocVer && baseDocVer.explicit && suppDocVer.canonical !== baseDocVer.canonical) {
    pushBlock("DOCUMENT_VERSION_MISMATCH", "reuse", `보충 입력 문서버전(${suppDocVer.raw} → ${suppDocVer.canonical})이 법인 대조표 문서버전(${baseDocVer.raw} → ${baseDocVer.canonical})과 불일치한다.`);
  }
  if (caseDocVer && baseDocVer.explicit && caseDocVer.canonical !== baseDocVer.canonical) {
    pushBlock("DOCUMENT_VERSION_MISMATCH", "reuse", `사건 입력 문서버전(${caseDocVer.canonical})이 법인 대조표 문서버전(${baseDocVer.canonical})과 불일치한다.`);
  }

  // 3. Inherit compareReport unresolved confirmations, field mismatches, officer conflicts
  const shareholdersVerified = compareReport.sourceRegistry?.shareholders?.verifiedOriginal === true;
  const articlesVerified = compareReport.sourceRegistry?.articles?.verifiedOriginal === true;
  const unresolvedConfirmations = [];

  for (const uc of compareReport.userConfirmations || []) {
    unresolvedConfirmations.push({
      source: "colaw-corp-compare",
      id: uc.id || uc.code,
      section: uc.section || "compare",
      code: uc.code,
      label: uc.label || uc.code,
      prompt: uc.prompt || "",
    });
  }
  if (!shareholdersVerified && !unresolvedConfirmations.some((u) => u.code === "SHAREHOLDERS_ORIGINAL_MISSING")) {
    unresolvedConfirmations.push({
      source: "colaw-corp-compare",
      id: "SHAREHOLDERS_ORIGINAL_MISSING",
      section: "shareholders",
      code: "SHAREHOLDERS_ORIGINAL_MISSING",
      label: "주주명부 원본",
      prompt: "주주명부 원본이 미확인 상태여서 정족수·소집통지 대상 확정을 보류한다.",
    });
  }
  if (!articlesVerified && !unresolvedConfirmations.some((u) => u.code === "ARTICLES_ORIGINAL_MISSING")) {
    unresolvedConfirmations.push({
      source: "colaw-corp-compare",
      id: "ARTICLES_ORIGINAL_MISSING",
      section: "articles",
      code: "ARTICLES_ORIGINAL_MISSING",
      label: "정관 원본",
      prompt: "정관 원본이 미확인 상태여서 임기·소집통지기간·이사회 설치 여부 추측을 금지한다.",
    });
  }

  for (const fm of compareReport.fieldMatrix || []) {
    if (fm.status === "mismatch") {
      pushBlock("COMPARE_FIELD_MISMATCH", fm.section || "compare", `대조표 필드 불일치(${fm.label || fm.fieldKey}): ${fm.detail || "출처 간 값 상이"}`);
    }
  }
  for (const row of compareReport.beforeAfterTable || []) {
    if (row.diffStatus === "conflict_with_before") {
      pushBlock("BEFORE_AFTER_CONFLICT", row.section || "compare", `변경 전후 대조 충돌(${row.label}): 기존 등기부·임원 정보와 상충`);
    }
    if (row.diffStatus === "unverified_before_requires_user_confirmation") {
      pushBlock("UNVERIFIED_BEFORE_STATE", row.section || "compare", `변경 전 원본 미확인(${row.label}): 사용자 확인 필요`);
    }
  }

  // 4. Resolve officers reusing compareReport expiry list + proposed changes
  const expiryList = compareReport.officerExpiryList || [];
  const expiryByKey = new Map();
  for (const o of expiryList) {
    expiryByKey.set(officerMatchKey(o.name, o.position), o);
  }

  const rawAgendas = Array.isArray(supplement.agendas) && supplement.agendas.length
    ? supplement.agendas
    : Array.isArray(handoff.agendas)
      ? handoff.agendas
      : [];

  const nonOfficerAgendas = rawAgendas.filter((a) => classifyAgendaType(a) !== "officer_change");
  const officerAgendas = rawAgendas.filter((a) => classifyAgendaType(a) === "officer_change");

  // Reconcile officer list: supplement.officers > beforeAfterTable(officers) > wk7.targets
  let rawOfficers = [];
  if (Array.isArray(supplement.officers) && supplement.officers.length) {
    rawOfficers = supplement.officers;
  } else {
    const baOfficers = (compareReport.beforeAfterTable || []).filter((b) => b.section === "officers");
    if (baOfficers.length) {
      rawOfficers = baOfficers.map((b) => {
        const pos = inferPositionFromText(b.label);
        const name = inferNameFromText(b.label, pos);
        const key = officerMatchKey(name, pos);
        const exp = expiryByKey.get(key) || null;
        return {
          name,
          position: pos,
          action: inferOfficerAction(b),
          termStartDate: exp?.reappointedDate || exp?.appointedDate || "",
          termEndDate: exp?.effectiveExpiryDate || "",
          effectiveDate: b.effectiveDate || exp?.effectiveExpiryDate || "",
          resolutionOrgan: b.configuredOrgan || "",
        };
      });
    } else if (Array.isArray(wk7.targets) && wk7.targets.length) {
      rawOfficers = wk7.targets.map((t) => ({
        name: t.name,
        position: t.position,
        action: inferOfficerAction(t),
        termStartDate: t.reappointedDate || t.appointedDate || "",
        termEndDate: t.effectiveExpiryDate || "",
        effectiveDate: supplement.minutes?.shareholderMeetingDate || t.effectiveExpiryDate || "",
        resolutionOrgan: t.requiredResolutionOrgan || "",
      }));
    }
  }

  // Enrich each officer from compareReport.officerExpiryList & check cancelled/mismatch conflicts
  const reusedOfficers = rawOfficers.map((o) => {
    const position = normalizePosition(o.position || o.role);
    const name = String(o.name || "").trim();
    const rawAct = inferOfficerAction(o);
    const key = officerMatchKey(name, position);
    const exp = expiryByKey.get(key) || null;

    if (exp?.cancelledReintroduced) {
      pushBlock("CANCELLED_OFFICER_REINTRODUCED", "officers", `${position} ${name}: 등기부상 말소·퇴임 임원이 재유입되어 중임 진행을 차단한다.`);
    }
    if (o.termEndDate && exp?.effectiveExpiryDate && normalizeDateIso(o.termEndDate) !== normalizeDateIso(exp.effectiveExpiryDate)) {
      pushBlock("OFFICER_EXPIRY_MISMATCH", "officers", `${position} ${name}: 입력 만료일(${o.termEndDate})과 대조표 유효 만료일(${exp.effectiveExpiryDate})이 불일치한다.`);
    }
    if (exp?.conflicts?.some((c) => ["COLAW_REGISTRY_EXPIRY_MISMATCH", "CEO_DIRECTOR_TERM_CONFLICT", "CONFLICTING_DUPLICATE_OFFICER_ROW"].includes(c.code))) {
      pushBlock("OFFICER_COMPARE_CONFLICT", "officers", `${position} ${name}: 대조표상 심각한 임기·직위 충돌(${exp.conflicts.map((c) => c.code).join(", ")})이 해소되지 않았다.`);
    }

    const changeAction = mapActionForColawChange(rawAct);
    return {
      name,
      position,
      action: changeAction,
      subReason: o.subReason || inferSubReason(rawAct),
      termStartDate: normalizeDateIso(o.termStartDate || exp?.reappointedDate || exp?.appointedDate) || "",
      termEndDate: normalizeDateIso(o.termEndDate || exp?.effectiveExpiryDate) || "",
      effectiveDate: normalizeDateIso(o.effectiveDate || o.scheduledDate || supplement.minutes?.shareholderMeetingDate || exp?.effectiveExpiryDate) || "",
      address: String(o.address || "").trim(),
      resolutionOrgan: String(o.resolutionOrgan || "").trim(),
      sourceMatched: Boolean(exp),
      expiryBucket: exp?.expiryBucket || "",
    };
  });

  // 5. Governance & article clauses
  const compareArticles = extractArticleClausesFromCompare(compareReport);
  const capital = supplement.scale?.capital ?? extractCapitalFromCompare(compareReport);
  const compareHasBoard = extractHasBoardFromCompare(compareReport);
  const hasBoardOfDirectors = typeof supplement.scale?.hasBoardOfDirectors === "boolean"
    ? supplement.scale.hasBoardOfDirectors
    : compareHasBoard !== undefined
      ? compareHasBoard
      : capital !== null && capital >= 1_000_000_000;

  const governance = {
    capital,
    hasBoardOfDirectors,
    activeDirectorCount: supplement.scale?.activeDirectorCount ?? null,
    activeAuditorCount: supplement.scale?.activeAuditorCount ?? null,
    auditSystem: supplement.scale?.auditSystem || "",
  };

  const articles = {
    ...compareArticles,
    ...(supplement.articles || {}),
  };

  const minutesInput = {
    ...(caseInput?.corporateEvent?.meetingSchedule || {}),
    ...(supplement.minutes || {}),
  };
  const providedList = [
    ...(supplement.tax?.providedDocuments || []),
    ...(supplement.providedDocuments || []),
  ];
  const providedSet = new Set(providedList.map((x) => String(x || "").trim()).filter(Boolean));

  // 6. Agenda & organ mismatch checks (including upstream handoff organMismatches)
  const organMismatches = evaluateAgendaOrganCompatibility({
    agendas: rawAgendas,
    officers: reusedOfficers,
    governance,
    articles,
    minutes: minutesInput,
  });

  for (const upstreamMm of compareReport.organMismatches || []) {
    const label = upstreamMm.officer || upstreamMm.articleClause || "안건";
    if (!organMismatches.some((m) => m.target.includes(label) && m.configuredOrgan === upstreamMm.configuredOrgan)) {
      organMismatches.push({
        code: "UPSTREAM_ORGAN_MISMATCH",
        target: label,
        requiredOrgan: upstreamMm.requiredOrgan,
        configuredOrgan: upstreamMm.configuredOrgan,
        message: upstreamMm.message,
      });
    }
  }

  for (const mm of organMismatches) {
    pushBlock(mm.code, "agenda_organ", mm.message, { target: mm.target, requiredOrgan: mm.requiredOrgan, configuredOrgan: mm.configuredOrgan });
  }

  // 7. Notice, resolution, quorum & attachment readiness
  const requiresShareholderMeeting =
    rawAgendas.some((a) => !/이사회/.test(String(a.requiredOrgan || "")) || /주주총회|주총|서면결의|특별결의/.test(String(a.requiredOrgan || ""))) ||
    reusedOfficers.some((o) => o.action !== "resignation" && o.position !== "대표이사") ||
    reusedOfficers.some((o) => o.position === "대표이사" && !hasBoardOfDirectors) ||
    (reusedOfficers.some((o) => o.position === "대표이사" && o.action === "reappointment") && Boolean(normalizeDateIso(minutesInput.shareholderMeetingDate)));

  const requiresBoardMeeting =
    hasBoardOfDirectors &&
    (reusedOfficers.some((o) => (o.position === "대표이사" || o.position === "공동대표이사") && o.action !== "resignation") ||
      rawAgendas.some((a) => String(a.configuredOrgan || a.organ || "").trim() === "이사회"));

  const requiresSpecialResolution = rawAgendas.some(
    (a) => classifyAgendaType(a) === "articles_amendment" || /특별결의/.test(String(a.requiredOrgan || "")),
  );

  const noticeAndRes = evaluateNoticeAndResolution({
    governance,
    articles,
    minutes: minutesInput,
    requiresShareholderMeeting,
    requiresBoardMeeting,
    requiresSpecialResolution,
    providedDocuments: providedSet,
  });

  for (const sc of noticeAndRes.scheduleConflicts) {
    pushBlock(sc.code, sc.section, sc.message);
  }

  // Cross-check optional colaw-officers input conflicts
  if (officersInput && typeof officersInput === "object") {
    const offList = Array.isArray(officersInput.officers)
      ? officersInput.officers
      : Array.isArray(officersInput.records)
        ? officersInput.records
        : [];
    for (const ro of offList) {
      if (ro.cancelledReintroduced) {
        pushBlock(
          "CANCELLED_OFFICER_REINTRODUCED",
          "officers",
          `${normalizePosition(ro.position)} ${String(ro.name || "").trim()}: colaw-officers 결과상 말소·퇴임 임원 재유입으로 차단한다.`,
        );
      }
      if (ro.conflicts?.some((c) => ["COLAW_REGISTRY_EXPIRY_MISMATCH", "CEO_DIRECTOR_TERM_CONFLICT", "CONFLICTING_DUPLICATE_OFFICER_ROW"].includes(c.code))) {
        pushBlock(
          "OFFICER_COMPARE_CONFLICT",
          "officers",
          `${normalizePosition(ro.position)} ${String(ro.name || "").trim()}: colaw-officers 임기·직위 충돌이 해소되지 않았다.`,
        );
      }
    }
  }

  // 8. Build NSM-14106 (colaw-change) input & execute live preflight (always [AI초안] ON)
  const draftPrefixEnabled = true;
  const officeAddress = String(
    supplement.baseitem?.officeAddress ||
      caseInput?.client?.address ||
      extractFieldFromCompare(compareReport, ["company.headOffice", "colaw.headOffice", "registry.headOffice"]) ||
      "",
  ).trim();
  const jurisdiction = String(
    supplement.foundation?.jurisdiction ||
      caseInput?.caseInfo?.jurisdiction ||
      extractFieldFromCompare(compareReport, ["company.jurisdiction", "registry.jurisdiction"]) ||
      "",
  ).trim();

  const rawTitle =
    stripDraftPrefix(supplement.foundation?.draftTitle || caseInput?.caseInfo?.caseName || "") ||
    `${companyName || "주식회사"} 제${effectiveRound}기 임원 변경등기`;

  const changeDraftInput = {
    officeId,
    corpKey,
    draftPrefix: draftPrefixEnabled,
    round: effectiveRound,
    documentVersion: effectiveDocVer,
    asOfDate: effectiveAsOf || "2026-12-28",
    changeReasons: ["officer_change"],
    sourceRefs: {
      caseIdempotencyKey: caseInput?.idempotencyKey || "",
      caseRef: caseInput?.downstreamHandoff?.caseRef || null,
      compareIdempotencyKey: compareReport.idempotencyKey || "",
    },
    foundation: {
      draftTitle: applyDraftPrefix(rawTitle, draftPrefixEnabled),
      companyName,
      corpRegNo,
      jurisdiction,
      submitMethod: supplement.foundation?.submitMethod || caseInput?.caseInfo?.receiptMethod || "전자",
    },
    scale: {
      capital,
      hasBoardOfDirectors,
      activeDirectorCount: supplement.scale?.activeDirectorCount ?? undefined,
      activeAuditorCount: supplement.scale?.activeAuditorCount ?? undefined,
      auditSystem: supplement.scale?.auditSystem || "",
      totalIssuedShares: minutesInput.totalIssuedShares ?? supplement.scale?.totalIssuedShares ?? undefined,
    },
    baseitem: {
      officeAddress,
      fiscalMonth: articles.fiscalMonth ?? supplement.baseitem?.fiscalMonth ?? 12,
      directorTermYears: articles.directorTermYears ?? supplement.baseitem?.directorTermYears ?? 3,
      filingDate: supplement.baseitem?.filingDate || caseInput?.caseInfo?.filingDate || "",
      agentName: supplement.baseitem?.agentName || "",
    },
    registration: {
      effectiveDate:
        supplement.registration?.effectiveDate ||
        reusedOfficers.find((o) => o.effectiveDate)?.effectiveDate ||
        normalizeDateIso(minutesInput.shareholderMeetingDate) ||
        "",
      officers: reusedOfficers.map((o) => ({
        name: o.name,
        position: o.position,
        action: o.action,
        subReason: o.subReason,
        termStartDate: o.termStartDate,
        termEndDate: o.termEndDate,
        effectiveDate: o.effectiveDate,
        address: o.address,
        resolutionOrgan: o.resolutionOrgan,
      })),
    },
    minutes: {
      shareholderMeetingType: minutesInput.shareholderMeetingType || (hasBoardOfDirectors ? "정기주주총회" : "정기주주총회"),
      recordDate: normalizeDateIso(minutesInput.recordDate) || "",
      noticeDate: normalizeDateIso(minutesInput.noticeDate) || "",
      shareholderMeetingDate: normalizeDateIso(minutesInput.shareholderMeetingDate) || "",
      boardMeetingDate: normalizeDateIso(minutesInput.boardMeetingDate) || "",
      totalIssuedShares: minutesInput.totalIssuedShares ?? null,
      presentShares: minutesInput.presentShares ?? null,
      shareholderListCount: minutesInput.shareholderListCount ?? null,
      writtenConsent: Boolean(minutesInput.writtenConsent),
      agendas: officerAgendas.map((a) => ({
        title: String(a.title || a.label || "").trim(),
        organ: String(a.configuredOrgan || a.organ || a.requiredOrgan || "").trim(),
        officerName: String(a.officerName || a.name || "").trim(),
        position: a.position || "",
        action: a.action || "",
      })),
    },
    tax: {
      certCount: supplement.tax?.certCount ?? 3,
      internetCert: supplement.tax?.internetCert !== false,
      sealCertCount: supplement.tax?.sealCertCount ?? 3,
      unmannedSeal: supplement.tax?.unmannedSeal !== false,
      providedDocuments: [...providedSet],
    },
  };

  // Run actual colaw-change (NSM-14106) preflight with [AI초안] forced ON!
  const changePf = runChangePreflight(changeDraftInput, {
    draftPrefixOverride: true,
    expectedOfficeId: officeId,
    expectedCorpKey: corpKey,
    ledgerPath: options.changeLedgerPath || "",
    asOfDate: effectiveAsOf,
  });

  if (changePf.isolationBlocked) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      `colaw-change 격리 검증 차단: ${(changePf.errors || []).map((e) => e.message).join("; ")}`,
      { code: "CHANGE_ISOLATION_BLOCKED" },
    );
  }

  for (const err of changePf.errors || []) {
    if (!blockingIssues.some((b) => b.code === err.code && b.message === err.message)) {
      pushBlock(err.code, "colaw_change_preflight", err.message, { field: err.field });
    }
  }
  for (const w of changePf.warnings || []) {
    warnings.push({ code: w.code, section: "colaw_change_preflight", message: w.message });
  }

  // Unconditionally enforce [AI초안] guard on the produced change record
  const aiDraftGuard = assertAiDraftGuard(changePf.normalized);

  // Attachment items come from live colaw-change checklist
  const attachmentItems = (changePf.normalized.checklists?.attachmentChecklist || []).map((a) => ({
    code: a.code,
    label: a.name,
    name: a.name,
    required: Boolean(a.required),
    status: a.status === "ready" ? "ready" : "missing",
    reason: a.reason || "",
  }));

  const noticeReadiness = {
    status: noticeAndRes.noticeStatus,
    items: noticeAndRes.noticeItems,
    dispatchPolicy: "manual_only_blocked",
  };
  const resolutionReadiness = {
    status: noticeAndRes.resolutionStatus,
    items: noticeAndRes.resolutionItems,
    signingPolicy: "manual_only_blocked",
  };
  const attachmentReadiness = {
    status: attachmentItems.some((a) => a.required && a.status !== "ready") ? "incomplete" : "ready",
    items: attachmentItems,
    filingPolicy: "manual_only_blocked",
    paymentPolicy: "manual_only_blocked",
  };

  // Per-agenda readiness matrix
  const agendaReadiness = buildAgendaReadinessMatrix({
    agendas: rawAgendas,
    officers: reusedOfficers,
    organMismatches,
    noticeReadiness,
    resolutionReadiness,
    attachmentItems,
    shareholdersVerified,
    articlesVerified,
  });

  // Aggregate missingInputs
  const missingInputs = [
    ...unresolvedConfirmations.map((u) => ({ section: u.section, code: u.code, label: u.label, reason: u.prompt })),
    ...noticeReadiness.items
      .filter((i) => i.status === "missing")
      .map((i) => ({ section: "notice", code: i.code, label: i.label, reason: i.reason })),
    ...resolutionReadiness.items
      .filter((i) => i.status === "missing")
      .map((i) => ({ section: "resolution", code: i.code, label: i.label, reason: i.reason })),
    ...attachmentReadiness.items
      .filter((i) => i.required && i.status !== "ready")
      .map((i) => ({ section: "attachment", code: i.code, label: i.label, reason: i.reason })),
  ];

  // Unresolved confirmations block automatic change-draft linking (fail-closed)
  if (unresolvedConfirmations.length > 0) {
    pushBlock(
      "UNRESOLVED_USER_CONFIRMATIONS",
      "compare",
      `법인 대조표에 원본 미확인·사용자 확인 필요 항목이 ${unresolvedConfirmations.length}건 남아 있어 초안 자동 연결을 보류한다.`,
    );
  }
  if (missingInputs.some((m) => m.section === "notice" || m.section === "resolution" || m.section === "attachment")) {
    pushBlock(
      "MISSING_MEETING_DOCUMENTS",
      "documents",
      "통지·결의·필수 첨부서류 중 누락 항목이 있어 변경등기 초안 연결을 보류한다.",
    );
  }

  // Non-officer agendas warning (separated cleanly so Week 9 items never silently mix into officer_change)
  if (nonOfficerAgendas.length > 0) {
    warnings.push({
      code: "NON_OFFICER_AGENDAS_SEPARATED",
      section: "agenda",
      message: `비임원 안건 ${nonOfficerAgendas.length}건은 임원 변경등기(officer_change) 초안에서 분리 표시된다(9주차 NSM-14126 범위).`,
    });
  }

  const meetingPrepKey = computeMeetingPrepKey({
    officeId,
    corpKey,
    asOfDate: effectiveAsOf,
    round: effectiveRound,
    documentVersion: effectiveDocVer,
    agendas: rawAgendas,
    officers: reusedOfficers,
  });

  const readyForChangeDraft =
    blockingIssues.length === 0 &&
    organMismatches.length === 0 &&
    missingInputs.length === 0 &&
    changePf.ok === true;

  return {
    schemaVersion: SCHEMA_VERSION,
    plugin: PLUGIN_NAME,
    officeId,
    corpKey,
    companyName,
    corpRegNo,
    asOfDate: effectiveAsOf,
    round: effectiveRound,
    documentVersion: effectiveDocVer,
    meetingPrepKey,
    reusedKeys: {
      officers: reusedOfficers.map((o) => ({
        name: o.name,
        position: o.position,
        action: o.action,
        termEndDate: o.termEndDate,
        effectiveDate: o.effectiveDate,
        sourceMatched: o.sourceMatched,
      })),
      asOfDate: effectiveAsOf,
      round: effectiveRound,
      documentVersion: effectiveDocVer,
      sourceCompareDocumentVersion: baseDocVerRaw ?? null,
      compareIdempotencyKey: compareReport.idempotencyKey || "",
      caseIdempotencyKey: caseInput?.idempotencyKey || "",
      officersIdempotencyKey: officersInput?.idempotencyKey || "",
      changeIdempotencyKey: changePf.normalized.idempotencyKey,
    },
    isolation: {
      officeIsolated: true,
      targetOfficeId: officeId,
      targetCorpKey: corpKey,
      corpRegNo,
      companyName,
    },
    agendaReadiness,
    nonOfficerAgendas: nonOfficerAgendas.map((a) => ({
      title: String(a.title || a.label || "").trim(),
      agendaType: classifyAgendaType(a),
      requiredOrgan: a.requiredOrgan || "",
      configuredOrgan: a.configuredOrgan || a.organ || null,
      note: "임원 변경등기(officer_change) 초안 범위 외 — 별도 처리 대상",
    })),
    organMismatches,
    noticeReadiness,
    resolutionReadiness,
    attachmentReadiness,
    missingInputs,
    unresolvedConfirmations,
    blockingIssues,
    warnings,
    changePreflight: {
      ok: changePf.ok,
      idempotencyKey: changePf.normalized.idempotencyKey,
      draftTitle: changePf.normalized.foundation.draftTitle,
      draftPrefix: changePf.normalized.draftPrefix,
      costPresetCode: changePf.normalized.costEstimatePayload?.presetCode || "G3001",
      registrationTaxKrw: changePf.normalized.tax.registrationTax,
      localEducationTaxKrw: changePf.normalized.tax.localEducationTax,
      courtFeeKrw: changePf.normalized.tax.courtFee,
      errors: changePf.errors || [],
      warnings: changePf.warnings || [],
      duplicateInChangeLedger: Boolean(changePf.idempotency?.duplicate),
    },
    changeHandoff: {
      targetIssue: "NSM-14106",
      plugin: "colaw-change",
      idempotencyKey: changePf.normalized.idempotencyKey,
      draftTitle: changePf.normalized.foundation.draftTitle,
      draftPrefix: changePf.normalized.draftPrefix,
      changeDraftInput,
      preparedChangeRecord: changePf.normalized,
      costEstimatePayload: changePf.normalized.costEstimatePayload,
    },
    readyForChangeDraft,
    summary: {
      agendaCount: agendaReadiness.length,
      officerAgendaCount: agendaReadiness.filter((a) => a.isOfficerChangeTarget).length,
      nonOfficerAgendaCount: nonOfficerAgendas.length,
      organMismatchCount: organMismatches.length,
      missingInputCount: missingInputs.length,
      unresolvedConfirmationCount: unresolvedConfirmations.length,
      blockingIssueCount: blockingIssues.length,
      warningCount: warnings.length,
      aiDraftGuardEnforced: aiDraftGuard.enforced,
      readyForChangeDraft,
    },
    safety: buildSafetyMeta(),
  };
}
