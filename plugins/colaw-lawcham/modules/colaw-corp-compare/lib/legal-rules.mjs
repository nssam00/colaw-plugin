// Statutory rules, identifier normalizers, expiry/fine calculators, and organ derivation for colaw-corp-compare.
// Compatible with colaw-officers/lib/legal-rules.mjs and colaw-change/lib/legal-rules.mjs.

export const DIRECTOR_DEFAULT_TERM_YEARS = 3;
export const REGISTRATION_DEADLINE_DAYS = 14;
export const STATUTORY_MAX_FINE_KRW = 5000000;

export function normalizeDateIso(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const m = s.match(/(\d{4})\s*[.\-/년\s]\s*(\d{1,2})\s*[.\-/월\s]\s*(\d{1,2})일?/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function lastDayOfMonthIso(year, month) {
  const dt = new Date(Date.UTC(year, month, 0));
  return `${String(dt.getUTCFullYear()).padStart(4, "0")}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

export function addYearsIso(isoDate, years) {
  const norm = normalizeDateIso(isoDate);
  if (!norm) return null;
  const [y, mo, d] = norm.split("-").map(Number);
  const targetYear = y + Number(years);
  const dt = new Date(Date.UTC(targetYear, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) {
    return `${String(targetYear).padStart(4, "0")}-${String(mo).padStart(2, "0")}-28`;
  }
  return `${String(targetYear).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function addDaysIso(isoDate, days) {
  const norm = normalizeDateIso(isoDate);
  if (!norm) return null;
  const ms = Date.parse(`${norm}T00:00:00Z`) + Number(days) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso, toIso) {
  const aNorm = normalizeDateIso(fromIso);
  const bNorm = normalizeDateIso(toIso);
  if (!aNorm || !bNorm) return null;
  const a = Date.parse(`${aNorm}T00:00:00Z`);
  const b = Date.parse(`${bNorm}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

export function normalizeCorpRegNo(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length !== 13) return null;
  return `${digits.slice(0, 6)}-${digits.slice(6)}`;
}

export function normalizeBusinessNo(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length !== 10) return null;
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
}

export function normalizeCompanyName(raw) {
  return String(raw || "")
    .replace(/주식회사|\(주\)|㈜|유한회사|\(유\)|합명회사|합자회사/g, "")
    .replace(/\(합성\)/g, "")
    .replace(/\s+/g, "")
    .trim()
    .toLowerCase();
}

export function makeCorpKey({ corpKey = null, corpRegNo = null, businessNumber = null, companyName = null } = {}) {
  if (corpKey && String(corpKey).trim()) return String(corpKey).trim();
  const normReg = normalizeCorpRegNo(corpRegNo);
  if (normReg) return `corp:${normReg.replace("-", "")}`;
  const normBiz = normalizeBusinessNo(businessNumber);
  if (normBiz) return `biz:${normBiz.replace(/-/g, "")}`;
  const normName = normalizeCompanyName(companyName);
  if (normName) return `corp-name:${normName}`;
  return null;
}

export function normalizePosition(raw) {
  const s = String(raw || "").replace(/\s+/g, "").trim();
  if (!s) return "이사";
  if (/공동대표/.test(s)) return "공동대표이사";
  if (/대표이사|대표/.test(s)) return "대표이사";
  if (/사내이사/.test(s)) return "사내이사";
  if (/사외이사/.test(s)) return "사외이사";
  if (/기타비상무/.test(s)) return "기타비상무이사";
  if (/감사/.test(s) && !/감사위원/.test(s)) return "감사";
  if (/청산인/.test(s)) return "청산인";
  if (/이사/.test(s)) return "이사";
  return s;
}

export function normalizeName(raw) {
  return String(raw || "").replace(/\s+/g, "").trim();
}

export function officerMatchKey(name, position) {
  return `${normalizeName(name)}::${normalizePosition(position)}`;
}

export function isAuditorPosition(position) {
  const pos = String(position || "");
  return /감사/.test(pos) && !/감사위원/.test(pos);
}

export function isCeoPosition(position) {
  const pos = normalizePosition(position);
  return pos === "대표이사" || pos === "공동대표이사";
}

export function isDirectorPosition(position) {
  const pos = normalizePosition(position);
  return /이사/.test(pos) && !isAuditorPosition(pos);
}

export function normalizeAction(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (/^(reappointment|reappoint|중임)$/.test(s)) return "reappointment";
  if (/^(appointment|appoint|취임|선임)$/.test(s)) return "appointment";
  if (/^(resignation|resign|사임)$/.test(s)) return "resignation";
  if (/^(retirement|retire|퇴임|임기만료)$/.test(s)) return "retirement";
  if (/^(dismissal|dismiss|해임)$/.test(s)) return "dismissal";
  if (/^(amend|change|변경)$/.test(s)) return "change";
  if (/^(add|신설|추가)$/.test(s)) return "add";
  if (/^(remove|폐지|삭제)$/.test(s)) return "remove";
  return s || "reappointment";
}

export function calculateStatutoryExpiry({
  position,
  appointedDate = null,
  reappointedDate = null,
  directorTermYears = DIRECTOR_DEFAULT_TERM_YEARS,
  fiscalMonth = 12,
  agmDate = null,
} = {}) {
  const normReappointed = normalizeDateIso(reappointedDate);
  const normAppointed = normalizeDateIso(appointedDate);
  const termStart = normReappointed || normAppointed;

  if (!termStart) {
    return {
      termStart: null,
      statutoryExpiryDate: null,
      simple3YearExpiryDate: null,
      finalFiscalEndDate: null,
      isEstimatedAgm: false,
      basis: "취임일·중임일 누락으로 법정 만료일 산정 불가",
    };
  }

  const simple3Year = addYearsIso(termStart, DIRECTOR_DEFAULT_TERM_YEARS);

  if (isAuditorPosition(position)) {
    const fm = Math.min(12, Math.max(1, Number(fiscalMonth) || 12));
    const simpleYear = Number(simple3Year.slice(0, 4));
    const candidateEnd = lastDayOfMonthIso(simpleYear, fm);
    const finalFiscalEndDate = candidateEnd <= simple3Year ? candidateEnd : lastDayOfMonthIso(simpleYear - 1, fm);

    const endYear = Number(finalFiscalEndDate.slice(0, 4));
    const agmMonthRaw = fm + 3;
    const agmYear = endYear + (agmMonthRaw > 12 ? 1 : 0);
    const agmMonth = ((agmMonthRaw - 1) % 12) + 1;
    const estimatedAgmDate = lastDayOfMonthIso(agmYear, agmMonth);

    const explicitAgm = normalizeDateIso(agmDate);
    const useExplicit = explicitAgm && explicitAgm > finalFiscalEndDate;
    const statutoryExpiryDate = useExplicit ? explicitAgm : estimatedAgmDate;

    return {
      termStart,
      statutoryExpiryDate,
      simple3YearExpiryDate: simple3Year,
      finalFiscalEndDate,
      isEstimatedAgm: !useExplicit,
      basis: useExplicit
        ? `상법 제410조(최종 결산기 ${finalFiscalEndDate} 정기주총 종결일 ${explicitAgm} 반영)`
        : `상법 제410조(취임 후 3년 내 최종 결산기 ${finalFiscalEndDate} 정기주총 종결 시까지, 결산 후 3개월 말일 추정)`,
    };
  }

  const years = Math.min(3, Math.max(1, Number(directorTermYears) || DIRECTOR_DEFAULT_TERM_YEARS));
  const statutoryExpiryDate = addYearsIso(termStart, years);
  return {
    termStart,
    statutoryExpiryDate,
    simple3YearExpiryDate: simple3Year,
    finalFiscalEndDate: null,
    isEstimatedAgm: false,
    basis: `상법 제383조(${years}년 임기 기준, 정관 단축·정기주총 연장 특칙 별도 확인)`,
  };
}

export function calculateRegistrationDeadline(expiryDate) {
  return addDaysIso(expiryDate, REGISTRATION_DEADLINE_DAYS);
}

export function classifyExpiryBucket({ expiryDate, asOfDate, targetMonth, active = true }) {
  if (!active) return "inactive";
  const normExpiry = normalizeDateIso(expiryDate);
  if (!normExpiry) return "missing_data";
  const days = diffDaysIso(asOfDate, normExpiry);
  if (days === null) return "missing_data";
  if (days < 0) return "expired";
  if (targetMonth && normExpiry.startsWith(targetMonth)) return "due_this_month";
  if (days <= 30) return "due_30d";
  if (days <= 60) return "due_60d";
  if (days <= 90) return "due_90d";
  return "normal";
}

export function assessFineRisk({
  bucket,
  daysUntilExpiry,
  daysUntilRegistrationDeadline,
  overdueDays,
  conflicts = [],
}) {
  const hasSevereConflict = conflicts.some(
    (c) =>
      c.code === "CEO_DIRECTOR_TERM_CONFLICT" ||
      c.code === "COLAW_REGISTRY_EXPIRY_MISMATCH" ||
      c.code === "CONFLICTING_DUPLICATE_OFFICER_ROW",
  );

  if (overdueDays !== null && overdueDays > 0) {
    return {
      level: "critical",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays,
      daysUntilRegistrationDeadline,
      legalBasis: "상법 제635조 제1항 제1호",
      reason: `법정 등기기한(만료 후 2주) ${overdueDays}일 도과 — 등기해태 과태료 위험`,
    };
  }
  if (bucket === "expired") {
    return {
      level: "high",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays: 0,
      daysUntilRegistrationDeadline,
      legalBasis: "상법 제635조 제1항 제1호",
      reason: `임기 만료 경과 — 등기기한 잔여 ${daysUntilRegistrationDeadline ?? "?"}일`,
    };
  }
  if (bucket === "due_this_month" || (daysUntilExpiry !== null && daysUntilExpiry <= 30)) {
    return {
      level: hasSevereConflict ? "high" : "medium",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays: 0,
      daysUntilRegistrationDeadline,
      legalBasis: "상법 제635조 제1항 제1호",
      reason: hasSevereConflict
        ? "당월/30일 이내 만기 + 기준일·충돌 존재 — 보수적 기준일 확인 필요"
        : `만기 임박(D-${daysUntilExpiry ?? "?"})`,
    };
  }
  if (bucket === "missing_data") {
    return {
      level: "medium",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays: null,
      daysUntilRegistrationDeadline: null,
      legalBasis: "상법 제635조 제1항 제1호",
      reason: "취임일·중임일·만료일 누락으로 과태료 위험 산정 불가(사용자 확인 필요)",
    };
  }
  if (hasSevereConflict) {
    return {
      level: "medium",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays: 0,
      daysUntilRegistrationDeadline,
      legalBasis: "상법 제635조 제1항 제1호",
      reason: "코로-등기부 일자 또는 직위 임기 충돌 확인 필요",
    };
  }
  if (bucket === "due_60d" || bucket === "due_90d") {
    return {
      level: "low",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays: 0,
      daysUntilRegistrationDeadline,
      legalBasis: "상법 제635조 제1항 제1호",
      reason: `만기 예정(D-${daysUntilExpiry ?? "?"})`,
    };
  }
  return {
    level: "none",
    statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
    overdueDays: 0,
    daysUntilRegistrationDeadline,
    legalBasis: "상법 제635조 제1항 제1호",
    reason: "정상 범위",
  };
}

export function deriveRequiredOrgan({ changeSection = "officers", position = "", action = "reappointment", hasBoardOfDirectors = true } = {}) {
  if (changeSection === "articles") {
    return "주주총회_특별결의";
  }
  if (changeSection === "company") {
    return "주주총회_또는_이사회(정관변경_수반시_특별결의)";
  }
  if (changeSection === "shareholders") {
    return "주주명부_변경확인(이사회_승인필요시_별도확인)";
  }
  const pos = normalizePosition(position);
  const act = normalizeAction(action);
  if (isAuditorPosition(pos)) {
    return act === "resignation" || act === "retirement" ? "사임서_또는_만료확인(후임_선임은_주주총회)" : "주주총회";
  }
  if (isCeoPosition(pos)) {
    if (act === "resignation" || act === "retirement") {
      return hasBoardOfDirectors ? "사임서_및_이사회(후임대표_선임)" : "사임서_및_주주총회";
    }
    return hasBoardOfDirectors ? "이사회" : "주주총회";
  }
  if (act === "resignation" || act === "retirement") {
    return "사임서_또는_만료확인(후임_선임은_주주총회)";
  }
  return "주주총회";
}

export function normalizeOrganName(raw) {
  const s = String(raw || "").replace(/\s+/g, "").trim();
  if (!s) return "";
  if (/특별결의/.test(s)) return "주주총회_특별결의";
  if (/이사회/.test(s) && /주주총회|주총/.test(s)) return "주주총회_및_이사회";
  if (/이사회/.test(s)) return "이사회";
  if (/서면결의/.test(s)) return "서면결의";
  if (/주주총회|주총/.test(s)) return "주주총회";
  if (/사임서|만료/.test(s)) return "사임서_또는_만료확인";
  return s;
}

export function organsCompatible(required, configured) {
  const req = normalizeOrganName(required);
  const cfg = normalizeOrganName(configured);
  if (!req || !cfg) return true;
  if (req === cfg) return true;
  if (req === "주주총회" && (cfg === "서면결의" || cfg === "주주총회_특별결의" || cfg === "주주총회_및_이사회")) return true;
  if (req === "주주총회_특별결의" && cfg === "주주총회_특별결의") return true;
  if (req === "주주총회_및_이사회" && cfg === "주주총회_및_이사회") return true;
  if (req.startsWith("사임서") && (cfg.startsWith("사임서") || cfg === "주주총회" || cfg === "이사회")) return true;
  return false;
}
