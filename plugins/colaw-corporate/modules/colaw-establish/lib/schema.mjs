// Input JSON validation and normalization for colaw-establish (steps 1-6).
import { ColawEstablishError } from "./errors.mjs";

export const DRAFT_PREFIX = "[AI초안]";

export const GUGUN_REQUIRED_SIDOS = new Set([
  "강원특별자치도",
  "강원도",
  "경기도",
  "경상남도",
  "경상북도",
  "전라남도",
  "전라북도",
  "전북특별자치도",
  "제주특별자치도",
  "충청남도",
  "충청북도",
  "전남광주통합특별시",
]);

const VALID_FIRM_STYLES = new Set(["prefix", "suffix", "unfixed"]);
const VALID_ESTABLISH_FORMS = new Set(["promoter", "subscription"]);
const VALID_CAPITAL_SCALES = new Set(["under10eok_max2", "under10eok_min3", "over10eok_min3"]);
const VALID_AUDIT_SYSTEMS = new Set(["audit_committee", "auditor", "none"]);
const VALID_REPRESENTATIVES = new Set(["ceo", "inside_director", "chief_exec", "exec"]);
const VALID_STOCK_METHODS = new Set(["par", "no_par"]);
const VALID_AGENT_TYPES = new Set(["scivener", "lawyer", "etc"]);
const VALID_SETTLEMENT_MONTHS = new Set([12, 9, 6, 3]);
const VALID_SPONSORS = new Set(["발기인대표", "발기인", "발기인(청약인)아님"]);
const VALID_POSITIONS = new Set(["사내이사", "사외이사", "독립이사", "기타비상무이사", "감사", "직책없음"]);
const VALID_CITIZENSHIPS = new Set([
  "내국인",
  "재외국민",
  "법인",
  "비법인",
  "국가및지자체",
  "일본국인",
  "미합중국인",
  "영국인",
  "중화인민공화국인",
  "프랑스국인",
  "독일국인",
  "호주국인",
  "캐나다국인",
  "기타외국인",
]);

function fail(message, field) {
  throw new ColawEstablishError("COLAW_BAD_INPUT", message, field ? { field } : undefined);
}

function asNonEmptyStr(val, field) {
  if (typeof val !== "string" || !val.trim()) fail(`${field} 은(는) 비어 있지 않은 문자열이어야 한다`, field);
  return val.trim();
}

function asBool(val, defaultVal) {
  return val === undefined ? defaultVal : Boolean(val);
}

function asNonNegInt(val, field, defaultVal = 0) {
  if (val === undefined || val === null || val === "") return defaultVal;
  const n = Number(val);
  if (!Number.isInteger(n) || n < 0) fail(`${field} 은(는) 0 이상의 정수여야 한다`, field);
  return n;
}

function asPosInt(val, field) {
  const n = Number(val);
  if (!Number.isInteger(n) || n <= 0) fail(`${field} 은(는) 1 이상의 정수여야 한다`, field);
  return n;
}

function asDateStr(val, field) {
  const s = asNonEmptyStr(val, field);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) fail(`${field} 은(는) YYYY-MM-DD 형식이어야 한다`, field);
  return s;
}

function asTwoDigit(val, min, max, field) {
  const s = String(val ?? "").trim();
  if (!/^\d{1,2}$/.test(s)) fail(`${field} 은(는) 숫자(${min}~${max})여야 한다`, field);
  const n = Number(s);
  if (n < min || n > max) fail(`${field} 범위(${min}~${max})를 벗어났다: ${s}`, field);
  return String(n).padStart(2, "0");
}

function normalizeMeeting(m, field, required = true) {
  if (!m || typeof m !== "object") {
    if (required) fail(`${field} 객체가 필요하다`, field);
    return null;
  }
  return {
    startDate: asDateStr(m.startDate, `${field}.startDate`),
    startHour: asTwoDigit(m.startHour, 0, 23, `${field}.startHour`),
    startMinute: asTwoDigit(m.startMinute, 0, 59, `${field}.startMinute`),
    endDate: asDateStr(m.endDate, `${field}.endDate`),
    endHour: asTwoDigit(m.endHour, 0, 23, `${field}.endHour`),
    endMinute: asTwoDigit(m.endMinute, 0, 59, `${field}.endMinute`),
  };
}

export function applyDraftPrefix(firmName, corporationName, firmStyle, enabled = true) {
  const rawFirm = String(firmName || "").trim();
  const cleanFirm = rawFirm.startsWith(DRAFT_PREFIX) ? rawFirm.slice(DRAFT_PREFIX.length).trim() : rawFirm;

  let outFirm = cleanFirm;
  if (enabled) {
    outFirm = `${DRAFT_PREFIX} ${cleanFirm}`;
  }

  let outCorp;
  if (corporationName && String(corporationName).trim()) {
    const rawCorp = String(corporationName).trim();
    const cleanCorp = rawCorp.startsWith(DRAFT_PREFIX) ? rawCorp.slice(DRAFT_PREFIX.length).trim() : rawCorp;
    outCorp = enabled ? `${DRAFT_PREFIX} ${cleanCorp}` : cleanCorp;
  } else {
    const baseCorp =
      firmStyle === "prefix"
        ? `주식회사 ${cleanFirm}`
        : firmStyle === "suffix"
          ? `${cleanFirm} 주식회사`
          : cleanFirm;
    outCorp = enabled ? `${DRAFT_PREFIX} ${baseCorp}` : baseCorp;
  }

  return { firmName: outFirm, corporationName: outCorp };
}

function normalizeExecutive(item, index) {
  const prefix = `executives[${index}]`;
  if (!item || typeof item !== "object") fail(`${prefix} 은(는) 객체여야 한다`, prefix);

  let sponsorRole = asNonEmptyStr(item.sponsorRole, `${prefix}.sponsorRole`);
  if (sponsorRole === "발기인아님") sponsorRole = "발기인(청약인)아님";
  if (!VALID_SPONSORS.has(sponsorRole)) {
    fail(`${prefix}.sponsorRole 값이 올바르지 않다: ${sponsorRole}`, `${prefix}.sponsorRole`);
  }

  const position = asNonEmptyStr(item.position, `${prefix}.position`);
  if (!VALID_POSITIONS.has(position)) {
    fail(`${prefix}.position 값이 올바르지 않다: ${position}`, `${prefix}.position`);
  }

  if (sponsorRole === "발기인(청약인)아님" && position === "직책없음") {
    fail(`${prefix}: 발기인(청약인)아님 선택 시 직책은 필수이다`, `${prefix}.position`);
  }

  const name = asNonEmptyStr(item.name, `${prefix}.name`);
  const address = asNonEmptyStr(item.address, `${prefix}.address`);
  const citizenship = item.citizenship ? String(item.citizenship).trim() : "내국인";
  if (!VALID_CITIZENSHIPS.has(citizenship)) {
    fail(`${prefix}.citizenship 값이 올바르지 않다: ${citizenship}`, `${prefix}.citizenship`);
  }
  let etcCitizenship = "";
  if (citizenship === "기타외국인") {
    etcCitizenship = asNonEmptyStr(item.etcCitizenship, `${prefix}.etcCitizenship`);
  }

  const idType = item.idType ? String(item.idType).trim() : "rrn";
  let rrn1 = "";
  let rrn2 = "";
  let birthDate = "";
  if (idType === "rrn") {
    const rawRrn = asNonEmptyStr(item.rrn, `${prefix}.rrn`).replace(/\s+/g, "");
    const digits = rawRrn.replace(/-/g, "");
    if (!/^\d{13}$/.test(digits)) {
      fail(`${prefix}.rrn 은(는) 13자리 주민/법인번호여야 한다`, `${prefix}.rrn`);
    }
    rrn1 = digits.slice(0, 6);
    rrn2 = digits.slice(6, 13);
  } else if (idType === "birth") {
    const rawBirth = asNonEmptyStr(item.birthDate, `${prefix}.birthDate`).replace(/-/g, "");
    if (!/^\d{8}$/.test(rawBirth)) {
      fail(`${prefix}.birthDate 은(는) YYYY-MM-DD 또는 YYYYMMDD 형식이어야 한다`, `${prefix}.birthDate`);
    }
    birthDate = `${rawBirth.slice(0, 4)}-${rawBirth.slice(4, 6)}-${rawBirth.slice(6, 8)}`;
  } else {
    fail(`${prefix}.idType 은(는) 'rrn' 또는 'birth' 여야 한다`, `${prefix}.idType`);
  }

  const shares = item.shares && typeof item.shares === "object"
    ? {
        common: asNonNegInt(item.shares.common, `${prefix}.shares.common`, 0),
        preferred: asNonNegInt(item.shares.preferred, `${prefix}.shares.preferred`, 0),
        etc: asNonNegInt(item.shares.etc, `${prefix}.shares.etc`, 0),
      }
    : null;

  return {
    sponsorRole,
    position,
    name,
    romanName: item.romanName ? String(item.romanName).trim() : "",
    idType,
    rrn1,
    rrn2,
    birthDate,
    citizenship,
    etcCitizenship,
    address,
    hasRepresentation: asBool(item.hasRepresentation, false),
    jointRepresentation: asBool(item.jointRepresentation, false),
    minor: asBool(item.minor, false),
    shares,
  };
}

export function validateAndNormalizeInput(raw, { draftPrefixOverride = undefined } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    fail("입력 JSON 최상위는 객체여야 한다");
  }

  const draftPrefix = draftPrefixOverride !== undefined ? Boolean(draftPrefixOverride) : raw.draftPrefix !== false;

  // 1. foundation
  const rf = raw.foundation;
  if (!rf || typeof rf !== "object") fail("foundation 섹션이 필요하다", "foundation");
  const firmStyle = rf.firmStyle ? String(rf.firmStyle).trim() : "prefix";
  if (!VALID_FIRM_STYLES.has(firmStyle)) fail(`foundation.firmStyle 오류: ${firmStyle}`, "foundation.firmStyle");

  const rawFirmName = asNonEmptyStr(rf.firmName, "foundation.firmName");
  const { firmName, corporationName } = applyDraftPrefix(rawFirmName, rf.corporationName, firmStyle, draftPrefix);

  const sido = asNonEmptyStr(rf.sido, "foundation.sido");
  const gugun = rf.gugun ? String(rf.gugun).trim() : "";
  if (GUGUN_REQUIRED_SIDOS.has(sido) && !gugun) {
    fail(`본점행정구역 '${sido}' 선택 시 foundation.gugun(시군)은 필수이다`, "foundation.gugun");
  }

  const establishForm = rf.establishForm ? String(rf.establishForm).trim() : "promoter";
  if (!VALID_ESTABLISH_FORMS.has(establishForm)) {
    fail(`foundation.establishForm 오류: ${establishForm}`, "foundation.establishForm");
  }

  const capitalScale = rf.capitalScale ? String(rf.capitalScale).trim() : "under10eok_max2";
  if (!VALID_CAPITAL_SCALES.has(capitalScale)) {
    fail(`foundation.capitalScale 오류: ${capitalScale}`, "foundation.capitalScale");
  }

  const auditSystem = rf.auditSystem ? String(rf.auditSystem).trim() : "auditor";
  if (!VALID_AUDIT_SYSTEMS.has(auditSystem)) {
    fail(`foundation.auditSystem 오류: ${auditSystem}`, "foundation.auditSystem");
  }
  if (capitalScale === "over10eok_min3" && auditSystem === "none") {
    fail("자본금 10억 이상에서는 감사없음(none)을 선택할 수 없다", "foundation.auditSystem");
  }

  const executiveOfficer = asBool(rf.executiveOfficer, false);
  const defaultRep = capitalScale === "under10eok_max2" ? "inside_director" : "ceo";
  const representativeType = rf.representativeType ? String(rf.representativeType).trim() : defaultRep;
  if (!VALID_REPRESENTATIVES.has(representativeType)) {
    fail(`foundation.representativeType 오류: ${representativeType}`, "foundation.representativeType");
  }

  const stockIssueMethod = rf.stockIssueMethod ? String(rf.stockIssueMethod).trim() : "par";
  if (!VALID_STOCK_METHODS.has(stockIssueMethod)) {
    fail(`foundation.stockIssueMethod 오류: ${stockIssueMethod}`, "foundation.stockIssueMethod");
  }

  const rawAgent = rf.agent && typeof rf.agent === "object" ? rf.agent : { sameAsCompany: true };
  const sameAsCompany = asBool(rawAgent.sameAsCompany, true);
  let agent = { sameAsCompany };
  if (!sameAsCompany) {
    const agentType = rawAgent.type ? String(rawAgent.type).trim() : "lawyer";
    if (!VALID_AGENT_TYPES.has(agentType)) fail(`foundation.agent.type 오류: ${agentType}`, "foundation.agent.type");
    agent = {
      sameAsCompany: false,
      type: agentType,
      name: asNonEmptyStr(rawAgent.name, "foundation.agent.name"),
      residentNumber: rawAgent.residentNumber ? String(rawAgent.residentNumber).trim() : "",
      tel: rawAgent.tel ? String(rawAgent.tel).trim() : "",
      fax: rawAgent.fax ? String(rawAgent.fax).trim() : "",
      email: rawAgent.email ? String(rawAgent.email).trim() : "",
      zip: rawAgent.zip ? String(rawAgent.zip).trim() : "",
      address: rawAgent.address ? String(rawAgent.address).trim() : "",
    };
  }

  const foundation = {
    firmStyle,
    firmName,
    corporationName,
    sido,
    gugun,
    branchInstall: asBool(rf.branchInstall, false),
    establishForm,
    capitalScale,
    auditSystem,
    executiveOfficer,
    representativeType,
    stockIssueMethod,
    stockOption: asBool(rf.stockOption, false),
    stockTransferRestriction: asBool(rf.stockTransferRestriction, false),
    managerSystem: asBool(rf.managerSystem, false),
    existPeriod: asBool(rf.existPeriod, false),
    dissolutionReason: asBool(rf.dissolutionReason, false),
    agent,
  };

  // 2. baseitem
  const rb = raw.baseitem;
  if (!rb || typeof rb !== "object") fail("baseitem 섹션이 필요하다", "baseitem");
  const officeAddress = asNonEmptyStr(rb.officeAddress, "baseitem.officeAddress");
  const publicMethod = asNonEmptyStr(rb.publicMethod, "baseitem.publicMethod");
  const parValue = stockIssueMethod === "par" ? asPosInt(rb.parValue, "baseitem.parValue") : 0;
  const totalAuthorizedShares = asPosInt(rb.totalAuthorizedShares, "baseitem.totalAuthorizedShares");
  const commonShares = asNonNegInt(rb.commonShares, "baseitem.commonShares", 0);
  const preferredShares = asNonNegInt(rb.preferredShares, "baseitem.preferredShares", 0);
  const etcShares = asNonNegInt(rb.etcShares, "baseitem.etcShares", 0);
  const totalIssuedShares = commonShares + preferredShares + etcShares;
  if (totalIssuedShares <= 0) {
    fail("보통·우선·기타 주식 중 최소 1개 이상 1주 이상이어야 한다", "baseitem.commonShares");
  }
  if (totalIssuedShares > totalAuthorizedShares) {
    fail(
      `설립 시 발행주식총수(${totalIssuedShares})가 발행할 주식의 총수(${totalAuthorizedShares})를 초과할 수 없다`,
      "baseitem.totalAuthorizedShares",
    );
  }
  const etcShareName = etcShares > 0 ? asNonEmptyStr(rb.etcShareName, "baseitem.etcShareName") : "";

  const baseitem = {
    romanName: rb.romanName ? String(rb.romanName).trim() : "",
    officeAddress,
    registry: rb.registry ? String(rb.registry).trim() : "",
    publicMethod,
    parValue,
    totalAuthorizedShares,
    commonShares,
    preferredShares,
    etcShares,
    etcShareName,
    totalIssuedShares,
    capitalTotal: stockIssueMethod === "par" ? parValue * totalIssuedShares : null,
  };

  // 3. object
  const ro = raw.object;
  if (!ro || typeof ro !== "object") fail("object 섹션이 필요하다", "object");
  const mode = ro.mode ? String(ro.mode).trim() : "textarea";
  if (mode !== "textarea" && mode !== "lines") fail(`object.mode 오류: ${mode}`, "object.mode");
  if (!Array.isArray(ro.items) || ro.items.length === 0) {
    fail("object.items 는 1개 이상의 문자열 배열이어야 한다", "object.items");
  }
  const items = ro.items.map((x, i) => asNonEmptyStr(x, `object.items[${i}]`));
  const object = { mode, items };

  // 4. executives
  if (!Array.isArray(raw.executives) || raw.executives.length === 0) {
    fail("executives 는 1명 이상의 배열이어야 한다", "executives");
  }
  const executives = raw.executives.map(normalizeExecutive);
  const promoters = executives.filter((e) => e.sponsorRole !== "발기인(청약인)아님");
  if (promoters.length === 0) {
    fail("최소 1명의 발기인(발기인대표 또는 발기인)이 필요하다", "executives");
  }
  if (promoters.every((p) => p.shares != null)) {
    const sumCommon = promoters.reduce((acc, p) => acc + p.shares.common, 0);
    const sumPref = promoters.reduce((acc, p) => acc + p.shares.preferred, 0);
    const sumEtc = promoters.reduce((acc, p) => acc + p.shares.etc, 0);
    if (sumCommon !== commonShares || sumPref !== preferredShares || sumEtc !== etcShares) {
      fail(
        `발기인 인수주식 합계(보통 ${sumCommon}, 우선 ${sumPref}, 기타 ${sumEtc})가 baseitem(보통 ${commonShares}, 우선 ${preferredShares}, 기타 ${etcShares})과 일치하지 않는다`,
        "executives",
      );
    }
  } else if (promoters.length === 1) {
    promoters[0].shares = { common: commonShares, preferred: preferredShares, etc: etcShares };
  } else {
    fail("발기인이 2명 이상이면 각 발기인에 shares({ common, preferred, etc })를 지정해야 한다", "executives");
  }

  // 5. articles
  const ra = raw.articles;
  if (!ra || typeof ra !== "object") fail("articles 섹션이 필요하다", "articles");
  const settlementMonth = ra.settlementMonth === undefined ? 12 : Number(ra.settlementMonth);
  if (!VALID_SETTLEMENT_MONTHS.has(settlementMonth)) {
    fail(`articles.settlementMonth 은(는) 12, 9, 6, 3 중 하나여야 한다: ${ra.settlementMonth}`, "articles.settlementMonth");
  }
  const notary = asBool(ra.notary, false);
  const notaryOffice = notary ? asNonEmptyStr(ra.notaryOffice, "articles.notaryOffice") : "";
  const notaryDate = notary ? asDateStr(ra.notaryDate, "articles.notaryDate") : "";

  const invRaw = ra.investigator && typeof ra.investigator === "object" ? ra.investigator : { type: "officer" };
  const invType = invRaw.type ? String(invRaw.type).trim() : "officer";
  if (invType !== "officer" && invType !== "notary") {
    fail(`articles.investigator.type 은(는) 'officer' 또는 'notary' 여야 한다`, "articles.investigator.type");
  }
  const investigator =
    invType === "notary"
      ? {
          type: "notary",
          notaryName: asNonEmptyStr(invRaw.notaryName, "articles.investigator.notaryName"),
          notaryAddress: asNonEmptyStr(invRaw.notaryAddress, "articles.investigator.notaryAddress"),
        }
      : { type: "officer", notaryName: "", notaryAddress: "" };

  const articles = {
    settlementMonth,
    notary,
    notaryOffice,
    notaryDate,
    officerPayClause: asBool(ra.officerPayClause, false),
    paymentBank: asNonEmptyStr(ra.paymentBank, "articles.paymentBank"),
    paymentBranch: asNonEmptyStr(ra.paymentBranch, "articles.paymentBranch"),
    paymentCompleteDate: asDateStr(ra.paymentCompleteDate, "articles.paymentCompleteDate"),
    balanceCertificate: asBool(ra.balanceCertificate, true),
    generalMeeting: normalizeMeeting(ra.generalMeeting, "articles.generalMeeting", true),
    boardMeeting: normalizeMeeting(ra.boardMeeting, "articles.boardMeeting", false),
    investigator,
  };

  // 6. tax
  const rt = raw.tax && typeof raw.tax === "object" ? raw.tax : {};
  let attachDocs = null;
  if (Array.isArray(rt.attachDocs)) {
    attachDocs = rt.attachDocs.map((d, i) => ({
      name: asNonEmptyStr(d?.name, `tax.attachDocs[${i}].name`),
      count: asPosInt(d?.count ?? 1, `tax.attachDocs[${i}].count`),
    }));
  }
  const tax = {
    heavyTax: asBool(rt.heavyTax, false),
    registApplicantTaxBankNumber: rt.registApplicantTaxBankNumber ? String(rt.registApplicantTaxBankNumber).trim() : "",
    attachDocs,
  };

  return {
    draftPrefix,
    foundation,
    baseitem,
    object,
    executives,
    articles,
    tax,
  };
}
