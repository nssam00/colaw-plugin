// Address region parsing (sido/gugun) and Seoul Metropolitan Area overcrowded-zone heavy-tax assessment.
import { GUGUN_REQUIRED_SIDOS } from "./schema.mjs";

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

// Longest-first prefix candidates so "경기도 광주시 ..." never matches "광주".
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
  "검단구",
  "검단",
  "대곡동",
  "불로동",
  "마전동",
  "금곡동",
  "오류동",
  "왕길동",
  "당하동",
  "원당동",
];

const INCHEON_FEZ_KEYWORDS = [
  "송도동",
  "송도국제도시",
  "송도과학로",
  "송도문화로",
  "청라동",
  "청라국제도시",
  "청라커낼로",
  "영종",
  "운서동",
  "운남동",
  "운북동",
  "중산동",
  "을왕동",
  "남북동",
  "덕교동",
  "무의동",
];

const INCHEON_IND_KEYWORDS = ["남동국가산업단지", "남동공단"];

const SIHEUNG_EXEMPT_KEYWORDS = ["반월특수지역", "시화국가산업단지", "시화공단"];
const SIHEUNG_CHECK_KEYWORDS = ["정왕동", "배곧"];

const NAMYANGJU_OVERCROWDED_KEYWORDS = [
  "호평동",
  "평내동",
  "금곡동",
  "일패동",
  "이패동",
  "삼패동",
  "가운동",
  "수석동",
  "지금동",
  "도농동",
  "다산동",
  "다산1동",
  "다산2동",
  "양정동",
  "다산중앙로",
  "다산지금로",
  "다산순환로",
];

const NAMYANGJU_NON_OVERCROWDED_KEYWORDS = [
  "와부읍",
  "진접읍",
  "화도읍",
  "진건읍",
  "오남읍",
  "퇴계원읍",
  "별내면",
  "별내동",
  "수동면",
  "조안면",
];

const DEFAULT_EXEMPTION_NOTE =
  "과밀억제권역이라도 산업단지 내 입주 또는 지방세법 시행령 제26조 중과제외 업종(소프트웨어·지식산업 등 요건 충족 시)에 해당하면 중과 제외 가능하므로 최종 세액을 확인하세요.";

export function normalizeSido(rawSido) {
  const s = String(rawSido || "").trim();
  if (!s) return "";
  if (SIDO_ALIASES.has(s)) return SIDO_ALIASES.get(s);
  return s;
}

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

export function parseAddressRegion(address) {
  const normalizedAddress = stripLeadingPostalCode(address);
  if (!normalizedAddress) {
    return {
      sido: "",
      gugun: "",
      sigungu: "",
      subDistrict: "",
      normalizedAddress: "",
    };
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

  return {
    sido,
    gugun,
    sigungu,
    subDistrict,
    normalizedAddress,
  };
}

export function assessHeavyTax({ sido, gugun = "", sigungu = "", address = "" } = {}) {
  const normSido = normalizeSido(sido);
  const normGugun = String(gugun || "").trim();
  const parsedFromAddr = address ? parseAddressRegion(address) : { sigungu: "", gugun: "" };
  const effectiveSigungu = String(sigungu || normGugun || parsedFromAddr.sigungu || parsedFromAddr.gugun || "").trim();
  const addrText = String(address || "").replace(/\s+/g, " ").trim();

  if (!normSido || (!CANONICAL_SIDO_SET.has(normSido) && !NON_CAPITAL_SIDOS.has(normSido))) {
    return {
      isOvercrowdedArea: null,
      recommendedHeavyTax: null,
      regionCategory: "unknown",
      needsConfirmation: true,
      reason: normSido ? `인식할 수 없는 시·도(${normSido})여서 과밀억제권역 여부를 자동 판별할 수 없습니다.` : "시·도 정보가 없어 과밀억제권역 여부를 판별할 수 없습니다.",
      exemptionNote: "",
    };
  }

  if (NON_CAPITAL_SIDOS.has(normSido)) {
    return {
      isOvercrowdedArea: false,
      recommendedHeavyTax: false,
      regionCategory: "non_overcrowded",
      needsConfirmation: false,
      reason: `${normSido}는 수도권정비계획법상 과밀억제권역에 해당하지 않아 등록면허세 일반과세(3배 중과 미적용) 대상입니다.`,
      exemptionNote: "",
    };
  }

  if (normSido === "서울특별시") {
    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "overcrowded",
      needsConfirmation: false,
      reason: "서울특별시 전 지역은 수도권정비계획법 시행령 별표 1에 따른 과밀억제권역이므로 3배 중과 적용 대상입니다.",
      exemptionNote: DEFAULT_EXEMPTION_NOTE,
    };
  }

  if (normSido === "인천광역시") {
    if (effectiveSigungu === "강화군" || effectiveSigungu === "옹진군") {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: `인천광역시 ${effectiveSigungu}는 수도권정비계획법상 과밀억제권역 제외 지역입니다.`,
        exemptionNote: "",
      };
    }

    if (includesAny(addrText, INCHEON_GEOMDAN_KEYWORDS) || effectiveSigungu === "검단구") {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: "인천광역시 서구 검단 지역은 과밀억제권역 제외(성장관리권역) 지역입니다.",
        exemptionNote: "",
      };
    }

    if (includesAny(addrText, INCHEON_FEZ_KEYWORDS)) {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: "인천경제자유구역(송도·청라·영종지구)은 수도권정비계획법상 과밀억제권역 제외 지역입니다.",
        exemptionNote: "",
      };
    }

    if (includesAny(addrText, INCHEON_IND_KEYWORDS)) {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: "남동국가산업단지 내 지역은 과밀억제권역 제외 대상입니다.",
        exemptionNote: "",
      };
    }

    const namdongNote =
      effectiveSigungu === "남동구"
        ? " 남동구 소재라도 남동국가산업단지 내 입주인 경우 중과 제외 대상이므로 소재지 단지 여부를 확인하세요. "
        : " ";

    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "overcrowded",
      needsConfirmation: false,
      reason: `인천광역시(${effectiveSigungu || "제외지역 외"})는 과밀억제권역에 해당하므로 3배 중과 적용 대상입니다.`,
      exemptionNote: `${namdongNote}${DEFAULT_EXEMPTION_NOTE}`.trim(),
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
      exemptionNote: "",
    };
  }

  if (GYEONGGI_OVERCROWDED_CITIES.has(normGugun)) {
    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "overcrowded",
      needsConfirmation: false,
      reason: `경기도 ${normGugun}는 전 지역이 수도권정비계획법상 과밀억제권역이므로 3배 중과 적용 대상입니다.`,
      exemptionNote: DEFAULT_EXEMPTION_NOTE,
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
        exemptionNote: "",
      };
    }
    const needsCheck = includesAny(addrText, SIHEUNG_CHECK_KEYWORDS);
    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "partial_overcrowded",
      needsConfirmation: needsCheck,
      reason: needsCheck
        ? "경기도 시흥시는 원칙적으로 과밀억제권역이나 정왕동·배곧 일대는 반월특수지역(시화국가산업단지) 제외 구간이 혼재하므로 해당 여부를 확인하세요."
        : "경기도 시흥시는 반월특수지역을 제외하고 과밀억제권역에 해당하므로 3배 중과 적용 대상입니다.",
      exemptionNote: DEFAULT_EXEMPTION_NOTE,
    };
  }

  if (normGugun === "남양주시") {
    if (includesAny(addrText, NAMYANGJU_OVERCROWDED_KEYWORDS)) {
      return {
        isOvercrowdedArea: true,
        recommendedHeavyTax: true,
        regionCategory: "partial_overcrowded",
        needsConfirmation: false,
        reason: "경기도 남양주시 내 과밀억제권역 해당 동(호평·평내·금곡·일패·이패·삼패·가운·수석·지금·도농·다산·양정)에 해당하므로 3배 중과 적용 대상입니다.",
        exemptionNote: DEFAULT_EXEMPTION_NOTE,
      };
    }
    if (includesAny(addrText, NAMYANGJU_NON_OVERCROWDED_KEYWORDS)) {
      return {
        isOvercrowdedArea: false,
        recommendedHeavyTax: false,
        regionCategory: "non_overcrowded_exception",
        needsConfirmation: false,
        reason: "경기도 남양주시 내 비과밀(성장관리·자연보전권역) 읍·면·동에 해당하므로 3배 중과 미적용 대상입니다.",
        exemptionNote: "",
      };
    }
    return {
      isOvercrowdedArea: true,
      recommendedHeavyTax: true,
      regionCategory: "partial_overcrowded_ambiguous",
      needsConfirmation: true,
      reason:
        "경기도 남양주시는 일부 동(호평·평내·금곡·다산 등)만 과밀억제권역이고 읍·면·별내동 등은 제외됩니다. 도로명 주소만으로는 법정동 특정이 어려워 보수적으로 중과(true)로 설정했으니 법정동을 확인하세요.",
      exemptionNote: DEFAULT_EXEMPTION_NOTE,
    };
  }

  if (GYEONGGI_NON_OVERCROWDED_CITIES.has(normGugun)) {
    return {
      isOvercrowdedArea: false,
      recommendedHeavyTax: false,
      regionCategory: "non_overcrowded",
      needsConfirmation: false,
      reason: `경기도 ${normGugun}는 수도권정비계획법상 과밀억제권역(성장관리·자연보전권역)이 아니므로 3배 중과 미적용 대상입니다.`,
      exemptionNote: "",
    };
  }

  return {
    isOvercrowdedArea: false,
    recommendedHeavyTax: false,
    regionCategory: "non_overcrowded",
    needsConfirmation: true,
    reason: `경기도 ${normGugun}는 과밀억제권역 14개 시 목록에 포함되어 있지 않으나, 행정구역 명칭을 다시 확인하세요.`,
    exemptionNote: "",
  };
}
