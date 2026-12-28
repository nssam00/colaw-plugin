// Statutory term calculation, registration deadlines, expiry buckets, and Commercial Act fine risk engine.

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

export function isAuditorPosition(position) {
  const pos = String(position || "");
  return /감사/.test(pos) && !/감사위원/.test(pos);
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
    (c) => c.code === "CEO_DIRECTOR_TERM_CONFLICT" || c.code === "COLAW_REGISTRY_EXPIRY_MISMATCH",
  );

  if (overdueDays !== null && overdueDays > 0) {
    return {
      level: "critical",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays,
      daysUntilRegistrationDeadline,
      legalBasis: "상법 제635조 제1항 제1호(등기해태 500만 원 이하 과태료)",
      reason: `본점 2주 등기기한 ${overdueDays}일 경과 — 등기해태 과태료 위험(즉시 중임·퇴임 등기 필요)`,
    };
  }

  if (
    bucket === "expired" ||
    (bucket === "due_this_month" && daysUntilExpiry !== null && daysUntilExpiry <= 14) ||
    hasSevereConflict
  ) {
    return {
      level: "high",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays: 0,
      daysUntilRegistrationDeadline,
      legalBasis: "상법 제635조 제1항 제1호 / 제317조·제183조(2주 이내 본점 등기)",
      reason:
        bucket === "expired"
          ? `임기 만료 경과(2주 등기기한 내, 남은 등기기한 ${daysUntilRegistrationDeadline ?? 0}일)`
          : hasSevereConflict
            ? "임기 불일치·충돌 감지 — 보수적 기준일 적용 및 기한 재확인 필요"
            : `당월 만료 및 14일 이내 도래(D-${daysUntilExpiry})`,
    };
  }

  if (bucket === "due_this_month" || bucket === "due_30d" || bucket === "missing_data") {
    return {
      level: "medium",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays: 0,
      daysUntilRegistrationDeadline,
      legalBasis: "상법 제635조 제1항 제1호(2주 이내 등기 원칙)",
      reason:
        bucket === "missing_data"
          ? "취임일·만료일 누락으로 만료 도래 여부 즉시 확인 필요"
          : `당월 또는 30일 이내 만료 예정(D-${daysUntilExpiry}) — 정기주총·이사회 및 등기 준비 필요`,
    };
  }

  if (bucket === "due_60d" || bucket === "due_90d") {
    return {
      level: "low",
      statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
      overdueDays: 0,
      daysUntilRegistrationDeadline,
      legalBasis: "상법 제635조 제1항 제1호(예방 관리)",
      reason: `${bucket === "due_60d" ? "60일" : "90일"} 이내 만료 예정(D-${daysUntilExpiry})`,
    };
  }

  return {
    level: "none",
    statutoryMaxFineKrw: STATUTORY_MAX_FINE_KRW,
    overdueDays: 0,
    daysUntilRegistrationDeadline,
    legalBasis: "상법 제635조 제1항 제1호",
    reason: bucket === "inactive" ? "현행 임원 아님(말소/퇴임)" : "만료 여유 있음(90일 초과)",
  };
}

export function deriveChangeMetadata({ position, bucket, conflicts = [], hasBoardOfDirectors = true }) {
  if (conflicts.some((c) => c.code === "CANCELLED_OFFICER_REINTRODUCED")) {
    return {
      changeTypeCandidates: ["코로목록정리"],
      recommendedPrimaryAction: "코로 임기목록 정리(등기부상 말소·퇴임된 임원)",
      requiredResolutionOrgan: "해당없음(코로 목록 정리)",
    };
  }

  if (bucket === "missing_data") {
    return {
      changeTypeCandidates: ["확인필요"],
      recommendedPrimaryAction: "법인등기부 원본 또는 취임·중임일 보완 입력",
      requiredResolutionOrgan: "확인필요",
    };
  }

  const pos = String(position || "");
  let changeTypeCandidates = ["중임", "퇴임"];
  let requiredResolutionOrgan = "주주총회(이사 선임)";

  if (/대표이사/.test(pos)) {
    changeTypeCandidates = ["중임", "퇴임", "대표권변경"];
    requiredResolutionOrgan = hasBoardOfDirectors
      ? "주주총회(이사 선임) 및 이사회(대표이사 선정)"
      : "주주총회(이사회 미설치 소규모 법인)";
  } else if (isAuditorPosition(pos)) {
    changeTypeCandidates = ["중임", "퇴임"];
    requiredResolutionOrgan = "주주총회(감사 선임)";
  }

  let recommendedPrimaryAction = "유지(정기 점검)";
  if (bucket === "expired" || bucket === "due_this_month" || bucket === "due_30d") {
    recommendedPrimaryAction = "중임 또는 퇴임·후임선임 등기 진행";
  } else if (bucket === "due_60d" || bucket === "due_90d") {
    recommendedPrimaryAction = "만료 임박 사전 안내 및 중임 의사 확인";
  }

  return {
    changeTypeCandidates,
    recommendedPrimaryAction,
    requiredResolutionOrgan,
  };
}
