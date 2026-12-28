// Standalone region parsing, overcrowded-zone heavy-tax assessment, and head-office transfer tax calculator.
// Mirrors docs/colaw-fee-logic.md §4·§5.1 and colaw-calc region/G2002 rules without cross-plugin runtime imports.

export const CANONICAL_SIDOS = [
  "서울특별시",
  "부산광역시",
  "대구광역시",
  "인천광역시",
  "광주광역시",
  "대전광역시",
  "울산광역시",
  "세종특별자치시",
  "경기도",
  "강원특별자치도",
  "강원도",
  "충청북도",
  "충청남도",
  "전북특별자치도",
  "전라북도",
  "전라남도",
  "경상북도",
  "경상남도",
  "제주특별자치도",
  "전남광주통합특별시",
];

const GUGUN_REQUIRED_SIDOS = new Set([
  "경기도",
  "강원특별자치도",
  "강원도",
  "충청북도",
  "충청남도",
  "전북특별자치도",
  "전라북도",
  "전라남도",
  "경상북도",
  "경상남도",
  "제주특별자치도",
  "전남광주통합특별시",
]);

const SIDO_ALIASES = new Map([
  ["서울", "서울특별시"],
  ["서울시", "서울특별시"],
  ["서울특별시", "서울특별시"],
  ["부산", "부산광역시"],
  ["부산시", "부산광역시"],
  ["부산광역시", "부산광역시"],
  ["대구", "대구광역시"],
  ["대구시", "대구광역시"],
  ["대구광역시", "대구광역시"],
  ["인천", "인천광역시"],
  ["인천시", "인천광역시"],
  ["인천광역시", "인천광역시"],
  ["광주", "광주광역시"],
  ["광주시", "광주광역시"],
  ["광주광역시", "광주광역시"],
  ["대전", "대전광역시"],
  ["대전시", "대전광역시"],
  ["대전광역시", "대전광역시"],
  ["울산", "울산광역시"],
  ["울산시", "울산광역시"],
  ["울산광역시", "울산광역시"],
  ["세종", "세종특별자치시"],
  ["세종시", "세종특별자치시"],
  ["세종특별자치시", "세종특별자치시"],
  ["경기", "경기도"],
  ["경기도", "경기도"],
  ["강원", "강원특별자치도"],
  ["강원도", "강원도"],
  ["강원특별자치도", "강원특별자치도"],
  ["충북", "충청북도"],
  ["충청북도", "충청북도"],
  ["충남", "충청남도"],
  ["충청남도", "충청남도"],
  ["전북", "전북특별자치도"],
  ["전라북도", "전라북도"],
  ["전북특별자치도", "전북특별자치도"],
  ["전남", "전라남도"],
  ["전라남도", "전라남도"],
  ["경북", "경상북도"],
  ["경상북도", "경상북도"],
  ["경남", "경상남도"],
  ["경상남도", "경상남도"],
  ["제주", "제주특별자치도"],
  ["제주도", "제주특별자치도"],
  ["제주특별자치도", "제주특별자치도"],
  ["전남광주통합특별시", "전남광주통합특별시"],
]);

const SIDO_MATCH_CANDIDATES = [...SIDO_ALIASES.keys()].sort((a, b) => b.length - a.length);
const CANONICAL_SIDO_SET = new Set(CANONICAL_SIDOS);

const NON_CAPITAL_SIDOS = new Set([
  "부산광역시",
  "대구광역시",
  "광주광역시",
  "대전광역시",
  "울산광역시",
  "세종특별자치시",
  "강원특별자치도",
  "강원도",
  "충청북도",
  "충청남도",
  "전북특별자치도",
  "전라북도",
  "전라남도",
  "경상북도",
  "경상남도",
  "제주특별자치도",
  "전남광주통합특별시",
]);

const GYEONGGI_OVERCROWDED_CITIES = new Set([
  "의정부시",
  "구리시",
  "하남시",
  "고양시",
  "수원시",
  "성남시",
  "안양시",
  "부천시",
  "광명시",
  "과천시",
  "의왕시",
  "군포시",
]);

const GYEONGGI_NON_OVERCROWDED_CITIES = new Set([
  "용인시",
  "화성시",
  "평택시",
  "안산시",
  "파주시",
  "김포시",
  "광주시",
  "오산시",
  "이천시",
  "안성시",
  "포천시",
  "양주시",
  "여주시",
  "동두천시",
  "양평군",
  "가평군",
  "연천군",
]);

const INCHEON_GEOMDAN_KEYWORDS = [
  "검단구", "검단", "대곡동", "불로동", "마전동", "금곡동", "오류동", "왕길동", "당하동", "원당동",
];

const INCHEON_FEZ_KEYWORDS = [
  "송도동", "송도국제도시", "송도과학로", "송도문화로",
  "청라동", "청라국제도시", "청라커낼로",
  "영종", "운서동", "운남동", "운북동", "중산동", "을왕동", "남북동", "덕교동", "무의동",
];

const INCHEON_IND_KEYWORDS = ["남동국가산업단지", "남동공단"];
const SIHEUNG_EXEMPT_KEYWORDS = ["반월특수지역", "시화국가산업단지", "시화공단"];
const SIHEUNG_CHECK_KEYWORDS = ["정왕동", "배곧"];

const NAMYANGJU_OVERCROWDED_KEYWORDS = [
  "호평동", "평내동", "금곡동", "일패동", "이패동", "삼패동", "가운동", "수석동",
  "지금동", "도농동", "다산동", "다산1동", "다산2동", "양정동", "다산중앙로", "다산지금로", "다산순환로",
];

const NAMYANGJU_NON_OVERCROWDED_KEYWORDS = [
  "와부읍", "진접읍", "화도읍", "진건읍", "오남읍", "퇴계원읍", "별내면", "별내동", "수동면", "조안면",
];

export const FLAT_CHANGE_REG_TAX_KRW = 40200;
export const FLAT_CHANGE_EDU_TAX_KRW = 8040;
export const HEAD_OFFICE_OUTSIDE_BASE_REG_TAX_KRW = 112500;
export const HEAD_OFFICE_OUTSIDE_BASE_EDU_TAX_KRW = 22500;

function stripLeadingPostalCode(address) {
  return String(address || "")
    .trim()
    .replace(/^(\(\d{5}\)|\[\d{5}\]|\d{5})\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function includesAny(text, keywords) {
  return keywords.some((kw) => text.includes(kw));
}

function trunc10(amount) {
  return Math.floor(Math.max(0, Number(amount) || 0) / 10) * 10;
}

/**
 * Normalize Korean province/metropolitan city alias to its canonical name.
 */
export function normalizeSido(rawSido) {
  const s = String(rawSido || "").trim();
  if (!s) return "";
  return SIDO_ALIASES.get(s) || s;
}

/**
 * Parse sido, gugun, sigungu, and subDistrict from a Korean street/parcel address.
 */
export function parseAddressRegion(address) {
  const normalizedAddress = stripLeadingPostalCode(address);
  if (!normalizedAddress) {
    return { sido: "", gugun: "", sigungu: "", subDistrict: "", normalizedAddress: "" };
  }

  let matchedAlias = "";
  for (const cand of SIDO_MATCH_CANDIDATES) {
    if (!normalizedAddress.startsWith(cand)) continue;
    const rest = normalizedAddress.slice(cand.length);
    const isFullSuffix = /(특별자치도|특별자치시|특별시|광역시|도)$/.test(cand);
    if (rest === "" || /^\s/.test(rest) || isFullSuffix) {
      matchedAlias = cand;
      break;
    }
  }

  const sido = matchedAlias ? normalizeSido(matchedAlias) : "";
  const remainder = matchedAlias ? normalizedAddress.slice(matchedAlias.length).trim() : normalizedAddress;
  const tokens = remainder ? remainder.split(/\s+/).filter(Boolean) : [];

  let gugun = "";
  let sigungu = "";
  let subDistrict = "";

  if (sido && GUGUN_REQUIRED_SIDOS.has(sido)) {
    for (let i = 0; i < Math.min(tokens.length, 3); i++) {
      const tok = tokens[i];
      const attachedMatch = tok.match(/^([가-힣]+?(?:시|군))([가-힣]+구)$/);
      if (attachedMatch) {
        gugun = attachedMatch[1];
        sigungu = attachedMatch[1];
        subDistrict = attachedMatch[2];
        break;
      }
      if (/^[가-힣]+(시|군)$/.test(tok)) {
        gugun = tok;
        sigungu = tok;
        const nextTok = tokens[i + 1];
        if (nextTok && /^[가-힣]+구$/.test(nextTok)) {
          subDistrict = nextTok;
        }
        break;
      }
    }
  } else if (tokens.length > 0) {
    for (let i = 0; i < Math.min(tokens.length, 2); i++) {
      const tok = tokens[i];
      if (/^[가-힣]+(구|군)$/.test(tok)) {
        sigungu = tok;
        break;
      }
    }
  }

  return { sido, gugun, sigungu, subDistrict, normalizedAddress };
}

/**
 * Assess whether an address falls within the Capital Region Overcrowded Control Zone (3x heavy tax).
 */
export function assessHeavyTax({ sido = "", gugun = "", sigungu = "", address = "" } = {}) {
  const parsed = address ? parseAddressRegion(address) : { sido: "", gugun: "", sigungu: "" };
  const normSido = normalizeSido(sido || parsed.sido);
  const normGugun = String(gugun || parsed.gugun || "").trim();
  const effectiveSigungu = String(sigungu || normGugun || parsed.sigungu || "").trim();
  const addrText = String(address || "").replace(/\s+/g, " ").trim();

  if (!normSido || (!CANONICAL_SIDO_SET.has(normSido) && !NON_CAPITAL_SIDOS.has(normSido))) {
    return {
      isOvercrowdedArea: null,
      recommendedHeavyTax: null,
      regionCategory: "unknown",
      needsConfirmation: true,
      reason: normSido
        ? `인식할 수 없는 시·도(${normSido})여서 과밀억제권역 여부를 자동 판별할 수 없습니다.`
        : "시·도 정보가 없어 과밀억제권역 여부를 판별할 수 없습니다.",
    };
  }

  if (NON_CAPITAL_SIDOS.has(normSido)) {
    return {
      isOvercrowdedArea: false,
      recommendedHeavyTax: false,
      regionCategory: "non_overcrowded",
      needsConfirmation: false,
      reason: `${normSido}는 수도권정비계획법상 과밀억제권역에 해당하지 않아 일반과세 대상입니다.`,
    };
  }

  if (normSido === "서울특별시") {
    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "overcrowded",
      needsConfirmation: false,
      reason: "서울특별시 전 지역은 수도권정비계획법상 과밀억제권역(3배 중과 대상)입니다.",
    };
  }

  if (normSido === "인천광역시") {
    if (effectiveSigungu === "강화군" || effectiveSigungu === "옹진군") {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: `인천광역시 ${effectiveSigungu}는 과밀억제권역 제외 지역입니다.`,
      };
    }
    if (includesAny(addrText, INCHEON_GEOMDAN_KEYWORDS) || effectiveSigungu === "검단구") {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: "인천광역시 서구 검단 지역은 과밀억제권역 제외(성장관리권역) 지역입니다.",
      };
    }
    if (includesAny(addrText, INCHEON_FEZ_KEYWORDS)) {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: "인천경제자유구역(송도·청라·영종지구)은 과밀억제권역 제외 지역입니다.",
      };
    }
    if (includesAny(addrText, INCHEON_IND_KEYWORDS)) {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: "남동국가산업단지 내 지역은 과밀억제권역 제외 대상입니다.",
      };
    }
    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "overcrowded",
      needsConfirmation: false,
      reason: `인천광역시(${effectiveSigungu || "제외지역 외"})는 과밀억제권역(3배 중과 대상)입니다.`,
    };
  }

  // 경기도
  if (!normGugun) {
    return {
      isOvercrowdedArea: null,
      recommendedHeavyTax: null,
      regionCategory: "unknown",
      needsConfirmation: true,
      reason: "경기도는 시·군별로 과밀억제권역 여부가 달라 시·군(gugun) 입력이 필요합니다.",
    };
  }

  if (GYEONGGI_OVERCROWDED_CITIES.has(normGugun)) {
    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "overcrowded",
      needsConfirmation: false,
      reason: `경기도 ${normGugun}는 전 지역이 과밀억제권역(3배 중과 대상)입니다.`,
    };
  }

  if (normGugun === "시흥시") {
    if (includesAny(addrText, SIHEUNG_EXEMPT_KEYWORDS)) {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: "경기도 시흥시 반월특수지역(시화국가산업단지)은 과밀억제권역 제외 대상입니다.",
      };
    }
    const needsCheck = includesAny(addrText, SIHEUNG_CHECK_KEYWORDS);
    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "partial_overcrowded",
      needsConfirmation: needsCheck,
      reason: needsCheck
        ? "경기도 시흥시는 원칙적 과밀억제권역이나 정왕동·배곧 일대는 반월특수지역 제외 구간이 혼재하므로 확인이 필요합니다."
        : "경기도 시흥시는 반월특수지역을 제외하고 과밀억제권역입니다.",
    };
  }

  if (normGugun === "남양주시") {
    if (includesAny(addrText, NAMYANGJU_OVERCROWDED_KEYWORDS)) {
      return {
        isOvercrowdedArea: true,
        recommendedHeavyTax: true,
        regionCategory: "partial_overcrowded",
        needsConfirmation: false,
        reason: "경기도 남양주시 내 과밀억제권역 동에 해당합니다.",
      };
    }
    if (includesAny(addrText, NAMYANGJU_NON_OVERCROWDED_KEYWORDS)) {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: "경기도 남양주시 내 비과밀 읍·면·동에 해당합니다.",
      };
    }
    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "partial_overcrowded_ambiguous",
      needsConfirmation: true,
      reason: "남양주시는 동별 과밀 여부가 달라 법정동 확인이 필요합니다(보수적으로 과밀 처리).",
    };
  }

  if (GYEONGGI_NON_OVERCROWDED_CITIES.has(normGugun)) {
    return {
      isOvercrowdedArea: false,
      recommendedHeavyTax: false,
      regionCategory: "non_overcrowded",
      needsConfirmation: false,
      reason: `경기도 ${normGugun}는 과밀억제권역이 아니므로 일반과세 대상입니다.`,
    };
  }

  return {
    isOvercrowdedArea: false,
    recommendedHeavyTax: false,
    regionCategory: "non_overcrowded",
    needsConfirmation: true,
    reason: `경기도 ${normGugun}는 과밀억제권역 목록에 포함되어 있지 않으나 행정구역 명칭 확인이 필요합니다.`,
  };
}

/**
 * Resolve colaw-calc G2002 compatible 3-tier location code ("1" 서울, "2" 과밀-서울외, "3" 지방-과밀외).
 */
export function assessLocation3({ address = "", sido = "", gugun = "", sigungu = "", explicitLocation = "" } = {}) {
  const parsed = parseAddressRegion(address);
  const effSido = normalizeSido(sido || parsed.sido);
  const effGugun = String(gugun || parsed.gugun || "").trim();
  const effSigungu = String(sigungu || parsed.sigungu || effGugun || "").trim();
  const overcrowded = assessHeavyTax({ sido: effSido, gugun: effGugun, sigungu: effSigungu, address });

  let locationCode = "";
  const exp = String(explicitLocation ?? "").trim().toLowerCase();
  if (["1", "seoul", "서울", "서울특별시"].includes(exp)) {
    locationCode = "1";
  } else if (["2", "overcrowded", "과밀", "과밀억제지역-서울외"].includes(exp)) {
    locationCode = "2";
  } else if (["3", "non_overcrowded", "지방", "과밀외", "비과밀", "지방-과밀억제지역외"].includes(exp)) {
    locationCode = "3";
  } else if (effSido === "서울특별시") {
    locationCode = "1";
  } else if (overcrowded.isOvercrowdedArea === true) {
    locationCode = "2";
  } else if (overcrowded.isOvercrowdedArea === false) {
    locationCode = "3";
  }

  const locationLabel =
    locationCode === "1"
      ? "서울특별시(과밀억제권역)"
      : locationCode === "2"
        ? "과밀억제권역(서울 외)"
        : locationCode === "3"
          ? "과밀억제권역 외"
          : "미판별";

  return {
    locationCode,
    locationLabel,
    parsed: {
      sido: effSido,
      gugun: effGugun,
      sigungu: effSigungu,
      subDistrict: parsed.subDistrict || "",
      normalizedAddress: parsed.normalizedAddress || String(address || "").trim(),
    },
    overcrowded,
  };
}

/**
 * Normalize head-office transfer jurisdiction scope labels/codes.
 */
export function normalizeTransferScope(raw) {
  const s = String(raw || "").replace(/\s+/g, "").trim().toLowerCase();
  if (!s) return "";
  if (["in_jurisdiction", "in", "관내", "관할안", "관할내", "동일관할"].includes(s)) {
    return "in_jurisdiction";
  }
  if (["outside_jurisdiction", "out", "outside", "관외", "관할밖", "관할외", "타관", "타관할"].includes(s)) {
    return "outside_jurisdiction";
  }
  return s;
}

/**
 * Calculate registration license tax, local education tax, and court filing fee for head-office transfer.
 */
export function calculateTransferRegistrationTax({
  capital = null,
  transferScope = "in_jurisdiction",
  oldLocation = "",
  newLocation = "",
  taxReduction = false,
  submitMethod = "전자",
} = {}) {
  const scope = normalizeTransferScope(transferScope);

  if (scope !== "outside_jurisdiction") {
    const courtFeeKrw = submitMethod === "전자" ? 2000 : submitMethod === "이폼" ? 4000 : 6000;
    return {
      registrationTaxKrw: FLAT_CHANGE_REG_TAX_KRW,
      localEducationTaxKrw: FLAT_CHANGE_EDU_TAX_KRW,
      totalStatutoryTaxKrw: FLAT_CHANGE_REG_TAX_KRW + FLAT_CHANGE_EDU_TAX_KRW,
      courtFeeKrw,
      overcrowdedHeavyTaxApplies: false,
      heavyTaxExemptReview: false,
      heavyTaxNote:
        "관내 본점이전은 지방세법상 정액 등록면허세(40,200원 + 지방교육세 8,040원) 대상이므로 과밀억제권역 3배 중과가 적용되지 않는다.",
    };
  }

  const courtFeeKrw = submitMethod === "전자" ? 20000 : submitMethod === "이폼" ? 28000 : 35000;
  const movingIntoOvercrowded = oldLocation === "3" && (newLocation === "1" || newLocation === "2");
  const capNum =
    capital === null || capital === undefined || capital === ""
      ? 0
      : Number(String(capital).replace(/,/g, "").trim());

  if (movingIntoOvercrowded && !taxReduction) {
    const rawBase = Number.isFinite(capNum) && capNum > 0 ? trunc10(capNum * 0.004) : 0;
    const baseTax = Math.max(HEAD_OFFICE_OUTSIDE_BASE_REG_TAX_KRW, rawBase);
    const registrationTaxKrw = baseTax * 3;
    const localEducationTaxKrw = trunc10(registrationTaxKrw * 0.2);
    return {
      registrationTaxKrw,
      localEducationTaxKrw,
      totalStatutoryTaxKrw: registrationTaxKrw + localEducationTaxKrw,
      courtFeeKrw,
      overcrowdedHeavyTaxApplies: true,
      heavyTaxExemptReview: false,
      heavyTaxNote:
        `비과밀 지역→과밀억제권역 관외 본점이전 3배 중과 대상(기준세액 ${baseTax.toLocaleString("en-US")}원 × 3 = 등록면허세 ${registrationTaxKrw.toLocaleString("en-US")}원, 지방교육세 ${localEducationTaxKrw.toLocaleString("en-US")}원, 구본점 등록면허세 미계산 2025-02-03 기준).`,
    };
  }

  if (movingIntoOvercrowded && taxReduction) {
    return {
      registrationTaxKrw: HEAD_OFFICE_OUTSIDE_BASE_REG_TAX_KRW,
      localEducationTaxKrw: HEAD_OFFICE_OUTSIDE_BASE_EDU_TAX_KRW,
      totalStatutoryTaxKrw: HEAD_OFFICE_OUTSIDE_BASE_REG_TAX_KRW + HEAD_OFFICE_OUTSIDE_BASE_EDU_TAX_KRW,
      courtFeeKrw,
      overcrowdedHeavyTaxApplies: false,
      heavyTaxExemptReview: true,
      heavyTaxNote:
        "비과밀→과밀 전입이나 중과제외·감면(taxReduction=true) 지정으로 기본 정액(112,500원 + 교육세 22,500원) 참고치를 산출했다. 지방세법상 중과제외 업종·요건 증빙을 반드시 확인하라.",
    };
  }

  return {
    registrationTaxKrw: HEAD_OFFICE_OUTSIDE_BASE_REG_TAX_KRW,
    localEducationTaxKrw: HEAD_OFFICE_OUTSIDE_BASE_EDU_TAX_KRW,
    totalStatutoryTaxKrw: HEAD_OFFICE_OUTSIDE_BASE_REG_TAX_KRW + HEAD_OFFICE_OUTSIDE_BASE_EDU_TAX_KRW,
    courtFeeKrw,
    overcrowdedHeavyTaxApplies: false,
    heavyTaxExemptReview: false,
    heavyTaxNote:
      "관외 본점이전 일반과세(과밀→과밀, 과밀→비과밀, 비과밀→비과밀) 대상: 등록면허세 112,500원 + 지방교육세 22,500원(구본점 등록면허세 미계산 2025-02-03 기준).",
  };
}
