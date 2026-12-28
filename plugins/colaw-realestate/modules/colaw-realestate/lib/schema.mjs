// Schema normalization and exhaustive fail-closed isolation/consistency checks for colaw-realestate.
// Reuses Week 2 colaw-registry analyzer (read-only) and enforces recursive officeId / uniqueNumber / caseRef isolation.
import { analyzeRegistryText, validateAnalysisSchema } from "../../colaw-registry/lib/analyzer.mjs";
import { assessAllRegions } from "../../colaw-calc/lib/region.mjs";
import {
  BOND_LOCATIONS,
  BOND_METHODS,
  BUYER_TYPES,
  CANCELLATION_CAUSES,
  HOUSE_TYPES,
  NON_HOUSING_PROPERTY_TYPES,
  REALESTATE_TYPES,
  SALE_CATEGORIES,
  SALE_CAUSES,
  SALE_SHARE_TYPES,
  SETUP_CAUSES,
  SUBMIT_METHODS,
} from "./catalog.mjs";
import { ColawRealEstateError } from "./errors.mjs";
import { DRAFT_PREFIX, guardNoDraftPrefixBypass } from "./guard.mjs";

export const SCHEMA_VERSION = "1.0.0";

const OFFICE_ID_KEYS = new Set(["officeId", "targetOfficeId", "expectedOfficeId", "companyCode", "office_id"]);
const UNIQUE_NO_KEYS = new Set(["uniqueNumber", "propertyUniqueNumber", "propertyKey", "unique_number"]);
const CASE_REF_KEYS = new Set(["caseRef", "expectedCaseRef", "caseId", "case_ref", "case_id"]);

export function normalizeUniqueNumber(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  const digits = s.replace(/\D/g, "");
  if (digits.length === 14) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  return s.replace(/\s+/g, "");
}

export function applyMandatoryDraftPrefix(rawTitle, fallback = "근저당권말소") {
  const base = String(rawTitle ?? "").trim() || fallback;
  if (base.startsWith(`${DRAFT_PREFIX} `)) return base;
  if (base === DRAFT_PREFIX) return `${DRAFT_PREFIX} ${fallback}`;
  return `${DRAFT_PREFIX} ${base}`;
}

function collectKeyValues(obj, keySet, pathLabel, out, seen = new WeakSet(), { skipKeys = new Set() } = {}) {
  if (!obj || typeof obj !== "object") return;
  if (seen.has(obj)) return;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      collectKeyValues(obj[i], keySet, `${pathLabel}[${i}]`, out, seen, { skipKeys });
    }
    return;
  }

  for (const [k, v] of Object.entries(obj)) {
    if (skipKeys.has(k)) continue;
    const curPath = `${pathLabel}.${k}`;
    if (keySet.has(k) && v !== undefined && v !== null && String(v).trim() !== "") {
      out.push({ path: curPath, key: k, value: String(v).trim() });
    } else if (v && typeof v === "object") {
      collectKeyValues(v, keySet, curPath, out, seen, { skipKeys });
    }
  }
}

export function assertRecursiveOfficeIsolation(rootBundle, expectedOfficeId = "") {
  const hits = [];
  collectKeyValues(rootBundle, OFFICE_ID_KEYS, "bundle", hits);
  const exp = String(expectedOfficeId || "").trim();
  if (exp) hits.push({ path: "options.expectedOfficeId", key: "expectedOfficeId", value: exp });

  if (hits.length === 0) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "사무소 식별자(officeId)가 누락되었다(OFFICE_ID_REQUIRED)",
      { code: "OFFICE_ID_REQUIRED" },
    );
  }

  const distinct = [...new Set(hits.map((h) => h.value))];
  if (distinct.length > 1) {
    const detail = hits.map((h) => `${h.path}=${h.value}`).join(", ");
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `사무소 격리 위반: 서로 다른 officeId가 혼입되었다(${detail})`,
      { code: "OFFICE_ISOLATION_VIOLATION" },
    );
  }

  return distinct[0];
}

export function assertMutualPropertyConsistency(rootBundle, expectedUniqueNumber = "") {
  const hits = [];
  collectKeyValues(rootBundle, UNIQUE_NO_KEYS, "bundle", hits);
  const exp = normalizeUniqueNumber(expectedUniqueNumber);
  if (exp) hits.push({ path: "options.expectedUniqueNumber", key: "expectedUniqueNumber", value: exp });

  const normalized = hits.map((h) => ({ ...h, norm: normalizeUniqueNumber(h.value) })).filter((h) => h.norm);
  const distinct = [...new Set(normalized.map((h) => h.norm))];
  if (distinct.length > 1) {
    const detail = normalized.map((h) => `${h.path}=${h.norm}`).join(", ");
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `타 부동산 자료 혼입 감지: 서로 다른 고유번호가 존재한다(${detail})`,
      { code: "CROSS_PROPERTY_CONTAMINATION" },
    );
  }

  return distinct[0] || "";
}

export function assertMutualCaseConsistency(rootBundle, expectedCaseRef = "") {
  const hits = [];
  collectKeyValues(rootBundle, CASE_REF_KEYS, "bundle", hits);
  const exp = String(expectedCaseRef || "").trim();
  if (exp) hits.push({ path: "options.expectedCaseRef", key: "expectedCaseRef", value: exp });

  const distinct = [...new Set(hits.map((h) => h.value))];
  if (distinct.length > 1) {
    const detail = hits.map((h) => `${h.path}=${h.value}`).join(", ");
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `사건 식별자 불일치: 서로 다른 caseRef/caseId가 혼입되었다(${detail})`,
      { code: "CASE_REF_MISMATCH" },
    );
  }

  return distinct[0] || "";
}

function isValidIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ""))) return false;
  const [y, m, d] = String(s).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const PLAIN_POS_INT_RE = /^[1-9]\d*$/;
const GROUPED_POS_INT_RE = /^[1-9]\d{0,2}(?:,\d{3})+$/;
const PLAIN_NONNEG_INT_RE = /^(?:0|[1-9]\d*)$/;
const GROUPED_NONNEG_INT_RE = /^[1-9]\d{0,2}(?:,\d{3})+$/;
const PARTY_NAME_ALLOWED_RE = /^[가-힣A-Za-z0-9\s().·\-&/㈜㈔]+$/;
const PARTY_NAME_HAS_LETTER_RE = /[가-힣A-Za-z]/;
const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function parseStrictNonNegSafeInt(val, label, reasonCode = "INVALID_INTEGER") {
  if (typeof val === "number") {
    if (!Number.isSafeInteger(val) || val < 0) {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 0 이상의 안전 정수여야 한다: ${val}`, {
        code: reasonCode,
      });
    }
    return val;
  }
  if (typeof val === "string") {
    const s = val.trim();
    if (!PLAIN_NONNEG_INT_RE.test(s) && !GROUPED_NONNEG_INT_RE.test(s)) {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 0 이상의 정수 또는 정상 천단위 문자열이어야 한다: ${val}`, {
        code: reasonCode,
      });
    }
    const stripped = s.replace(/,/g, "");
    if (BigInt(stripped) > MAX_SAFE_BIGINT) {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}이(가) 안전 정수 범위를 초과했다: ${val}`, {
        code: reasonCode,
      });
    }
    return Number(stripped);
  }
  throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 0 이상의 정수여야 한다`, {
    code: reasonCode,
  });
}

function parseStrictPositiveSafeInt(val, label, reasonCode = "INVALID_MAX_CLAIM_AMOUNT") {
  if (typeof val === "number") {
    if (!Number.isSafeInteger(val) || val <= 0) {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 0보다 큰 안전 정수여야 한다: ${val}`, {
        code: reasonCode,
      });
    }
    return val;
  }
  if (typeof val === "string") {
    const s = val.trim();
    if (!PLAIN_POS_INT_RE.test(s) && !GROUPED_POS_INT_RE.test(s)) {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 양의 정수 또는 정상 천단위 쉼표 문자열이어야 한다: ${val}`, {
        code: reasonCode,
      });
    }
    const stripped = s.replace(/,/g, "");
    if (BigInt(stripped) > MAX_SAFE_BIGINT) {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}이(가) 안전 정수 범위를 초과했다: ${val}`, {
        code: reasonCode,
      });
    }
    const n = Number(stripped);
    if (!Number.isSafeInteger(n) || n <= 0) {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 0보다 큰 안전 정수여야 한다: ${val}`, {
        code: reasonCode,
      });
    }
    return n;
  }
  throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 0보다 큰 안전 정수 또는 정상 천단위 문자열이어야 한다`, {
    code: reasonCode,
  });
}

function parseNonNegInt(val, label, fallback = 0) {
  if (val === undefined || val === null || val === "") return fallback;
  return parseStrictNonNegSafeInt(val, label, "INVALID_INTEGER");
}

function parsePositiveInt(val, label, fallback = 1) {
  if (val === undefined || val === null || val === "") return fallback;
  const n = parseNonNegInt(val, label, fallback);
  if (n < 1) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 1 이상의 정수여야 한다: ${val}`);
  }
  return n;
}

function isPlainObject(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function validatePartyNameString(raw, label, invalidCode = "INVALID_PARTY_NAME") {
  if (typeof raw !== "string") {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} 이름은 문자열이어야 한다(${invalidCode})`, {
      code: invalidCode,
    });
  }
  const name = raw.trim();
  if (name.length < 2 || name.length > 80) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} 이름은 2~80자여야 한다: ${name || "(빈값)"} (${invalidCode})`, {
      code: invalidCode,
    });
  }
  if (
    name === "[object Object]" ||
    /[[\]{}<>]/.test(name) ||
    CONTROL_CHAR_RE.test(name) ||
    !PARTY_NAME_HAS_LETTER_RE.test(name) ||
    !PARTY_NAME_ALLOWED_RE.test(name)
  ) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} 이름 형식이 올바르지 않다: ${name} (${invalidCode})`, {
      code: invalidCode,
    });
  }
  return name;
}

function parseStrictPartyNames(val, label, { allowEmpty = false, missingCode = "INVALID_PARTY_NAME", invalidCode = "INVALID_PARTY_NAME" } = {}) {
  if (val === undefined || val === null) {
    if (allowEmpty) return [];
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}을(를) 1인 이상 입력해야 한다(${missingCode})`, {
      code: missingCode,
    });
  }

  let items = [];
  if (typeof val === "string") {
    if (!val.trim()) {
      if (allowEmpty) return [];
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}을(를) 1인 이상 입력해야 한다(${missingCode})`, {
        code: missingCode,
      });
    }
    const parts = val.split(",");
    for (const part of parts) {
      if (!part.trim()) {
        throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}에 빈 항목이 포함되어 있다(${invalidCode})`, {
          code: invalidCode,
        });
      }
      items.push(validatePartyNameString(part, label, invalidCode));
    }
  } else if (isPlainObject(val)) {
    if (!Object.prototype.hasOwnProperty.call(val, "name") || typeof val.name !== "string") {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} 객체에는 문자열 name 필드가 필수다(${invalidCode})`, {
        code: invalidCode,
      });
    }
    items.push(validatePartyNameString(val.name, label, invalidCode));
  } else if (Array.isArray(val)) {
    if (val.length === 0) {
      if (allowEmpty) return [];
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}을(를) 1인 이상 입력해야 한다(${invalidCode})`, {
        code: invalidCode,
      });
    }
    for (let i = 0; i < val.length; i++) {
      const elem = val[i];
      if (typeof elem === "string") {
        items.push(validatePartyNameString(elem, `${label}[${i}]`, invalidCode));
      } else if (isPlainObject(elem)) {
        if (!Object.prototype.hasOwnProperty.call(elem, "name") || typeof elem.name !== "string") {
          throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}[${i}] 객체에는 문자열 name 필드가 필수다(${invalidCode})`, {
            code: invalidCode,
          });
        }
        items.push(validatePartyNameString(elem.name, `${label}[${i}]`, invalidCode));
      } else {
        throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}[${i}]의 형식이 올바르지 않다(${invalidCode})`, {
          code: invalidCode,
        });
      }
    }
  } else {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 허용된 이름 형식(문자열, {name}, 또는 배열)이어야 한다(${invalidCode})`, {
      code: invalidCode,
    });
  }

  return [...new Set(items)];
}

function collectStrictPartyField(sources, label, { missingCode, allowEmpty = false } = {}) {
  const present = sources.filter(({ present: isPresent }) => isPresent);
  if (present.length === 0) {
    if (allowEmpty) return undefined;
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}을(를) 1인 이상 입력해야 한다(${missingCode})`, {
      code: missingCode,
    });
  }
  const collected = [];
  for (const src of present) {
    if (src.value === undefined || src.value === null) continue;
    collected.push(...parseStrictPartyNames(src.value, label, { allowEmpty: false, missingCode, invalidCode: "INVALID_PARTY_NAME" }));
  }
  const unique = [...new Set(collected)];
  if (unique.length === 0) {
    if (allowEmpty) return undefined;
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}을(를) 1인 이상 입력해야 한다(${missingCode})`, {
      code: missingCode,
    });
  }
  return unique;
}

function resolveRegistryAnalysis({ rawRegistry, registryText, options, asOfDate }) {
  let registryAnalysis;
  if (rawRegistry && typeof rawRegistry === "object") {
    if (rawRegistry.kind === "corporate") {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        "법인등기부는 부동산등기 eForm 입력으로 사용할 수 없다(NON_REAL_ESTATE_REGISTRY)",
        { code: "NON_REAL_ESTATE_REGISTRY" },
      );
    }
    validateAnalysisSchema(rawRegistry);
    registryAnalysis = rawRegistry;
  } else if (typeof registryText === "string" && registryText.trim()) {
    registryAnalysis = analyzeRegistryText(registryText, {
      source: options.registrySource || "inline-text",
      asOfDate,
    });
    if (registryAnalysis.kind !== "real_estate") {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        "법인등기부는 부동산등기 eForm 입력으로 사용할 수 없다(NON_REAL_ESTATE_REGISTRY)",
        { code: "NON_REAL_ESTATE_REGISTRY" },
      );
    }
  } else {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "등기부 분석 결과(registry JSON) 또는 원문(registryText)이 필요하다",
      { code: "MISSING_REGISTRY_INPUT" },
    );
  }
  return registryAnalysis;
}

export function detectRegType(rawInputs = {}, options = {}) {
  const root = rawInputs && typeof rawInputs === "object" ? rawInputs : {};
  const input = root.input && typeof root.input === "object" ? root.input : root;
  const setupObj = (input.setup && typeof input.setup === "object")
    ? input.setup
    : (root.setup && typeof root.setup === "object" ? root.setup : null);
  const cancelObj = (input.cancellation && typeof input.cancellation === "object")
    ? input.cancellation
    : (root.cancellation && typeof root.cancellation === "object" ? root.cancellation : null);
  const saleObj = (input.sale && typeof input.sale === "object")
    ? input.sale
    : (root.sale && typeof root.sale === "object" ? root.sale : null);

  const hasSetupObj = Boolean(setupObj);
  const hasCancelObj = Boolean(cancelObj);
  const hasSaleObj = Boolean(saleObj);
  const sectionCount = Number(hasSetupObj) + Number(hasCancelObj) + Number(hasSaleObj);

  const optType = String(options.regType || "").trim();
  const setupType = String(setupObj?.type || "").trim();
  const cancelType = String(cancelObj?.type || "").trim();
  const saleType = String(saleObj?.type || "").trim();
  const inputType = String(input.regType ?? root.regType ?? "").trim();

  if (sectionCount > 1) {
    const presentNames = [
      hasCancelObj ? "cancellation" : "",
      hasSetupObj ? "setup" : "",
      hasSaleObj ? "sale" : "",
    ].filter(Boolean);
    const distinct = [...new Set([optType, setupType, cancelType, saleType, inputType].filter(Boolean))];
    if (distinct.length > 1) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `${presentNames.join("·")} 섹션이 동시에 존재하며 등기유형이 충돌한다(${distinct.join(" vs ")}) (REG_TYPE_SECTION_MISMATCH)`,
        { code: "REG_TYPE_SECTION_MISMATCH" },
      );
    }
    if (!optType && !inputType && !setupType && !cancelType && !saleType) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `${presentNames.join("·")} 섹션이 동시에 존재해 등기유형이 모호하다. --type 또는 regType을 명시하라(REG_TYPE_SECTION_MISMATCH)`,
        { code: "REG_TYPE_SECTION_MISMATCH" },
      );
    }
    // Even if one type was declared, mixing incompatible sections without matching section type fails closed
    if (
      (hasSaleObj && (hasSetupObj || hasCancelObj)) ||
      (hasSetupObj && hasCancelObj)
    ) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `${presentNames.join("·")} 섹션은 함께 입력할 수 없다. 등기유형별로 분리 요청하라(REG_TYPE_SECTION_MISMATCH)`,
        { code: "REG_TYPE_SECTION_MISMATCH" },
      );
    }
  }

  const chosen =
    optType ||
    saleType ||
    setupType ||
    cancelType ||
    inputType ||
    (hasSaleObj ? "ownership_transfer_sale" : hasSetupObj ? "mortgage_setup" : "mortgage_cancel");
  const meta = REALESTATE_TYPES[chosen];
  if (!meta || !meta.active) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않거나 아직 예약된 등기 유형이다: ${chosen} (현재 활성: ${Object.values(REALESTATE_TYPES).filter((t) => t.active).map((t) => t.key).join(", ")})`,
      { code: "UNSUPPORTED_REG_TYPE" },
    );
  }
  return chosen;
}

function bigIntGcd(a, b) {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function reduceFraction(numBig, denBig) {
  if (denBig <= 0n || numBig < 0n) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", "지분 분수 값이 올바르지 않다(INVALID_SHARE_SPEC)", {
      code: "INVALID_SHARE_SPEC",
    });
  }
  if (numBig === 0n) {
    return {
      numerator: 0,
      denominator: 1,
      numBig: 0n,
      denBig: 1n,
      text: "0",
    };
  }
  const g = bigIntGcd(numBig, denBig);
  const rn = numBig / g;
  const rd = denBig / g;
  const text = rn === rd ? "1/1" : `${rn.toString()}/${rd.toString()}`;
  return {
    numerator: rn <= MAX_SAFE_BIGINT ? Number(rn) : null,
    denominator: rd <= MAX_SAFE_BIGINT ? Number(rd) : null,
    numBig: rn,
    denBig: rd,
    text,
  };
}

export function parseShareFraction(raw, label = "지분", { allowEqualOne = true } = {}) {
  if (raw === undefined || raw === null || raw === "") return null;

  let numBig = null;
  let denBig = null;

  if (typeof raw === "string") {
    const s = raw.trim();
    if (!s) return null;
    if (/^(단독|단독소유|전부|전체)$/.test(s)) {
      numBig = 1n;
      denBig = 1n;
    } else {
      const slash = s.match(/^([1-9]\d*)\s*\/\s*([1-9]\d*)$/);
      const korean = s.match(/^([1-9]\d*)\s*분의\s*([1-9]\d*)$/);
      if (slash) {
        numBig = BigInt(slash[1]);
        denBig = BigInt(slash[2]);
      } else if (korean) {
        denBig = BigInt(korean[1]);
        numBig = BigInt(korean[2]);
      } else {
        throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} 형식이 올바르지 않다: ${s} (예: "1/2", "2분의 1", "단독소유") (INVALID_SHARE_SPEC)`, {
          code: "INVALID_SHARE_SPEC",
        });
      }
    }
  } else if (isPlainObject(raw)) {
    const hasNum = Object.prototype.hasOwnProperty.call(raw, "numerator") || Object.prototype.hasOwnProperty.call(raw, "shareNumerator");
    const hasDen = Object.prototype.hasOwnProperty.call(raw, "denominator") || Object.prototype.hasOwnProperty.call(raw, "shareDenominator");
    if (hasNum || hasDen) {
      const nVal = raw.numerator ?? raw.shareNumerator;
      const dVal = raw.denominator ?? raw.shareDenominator;
      const n = parseStrictPositiveSafeInt(nVal, `${label} 분자`, "INVALID_SHARE_SPEC");
      const d = parseStrictPositiveSafeInt(dVal, `${label} 분모`, "INVALID_SHARE_SPEC");
      numBig = BigInt(n);
      denBig = BigInt(d);
    } else if (typeof raw.text === "string" && raw.text.trim()) {
      return parseShareFraction(raw.text, label, { allowEqualOne });
    } else {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} 객체에는 numerator/denominator 또는 text 필드가 필요하다(INVALID_SHARE_SPEC)`, {
        code: "INVALID_SHARE_SPEC",
      });
    }
  } else {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} 형식이 올바르지 않다(INVALID_SHARE_SPEC)`, {
      code: "INVALID_SHARE_SPEC",
    });
  }

  if (numBig <= 0n || denBig <= 0n || numBig > denBig || numBig > MAX_SAFE_BIGINT || denBig > MAX_SAFE_BIGINT) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 0 < 분자 <= 분모 인 안전 양의 정수여야 한다(${numBig}/${denBig}) (INVALID_SHARE_SPEC)`, {
      code: "INVALID_SHARE_SPEC",
    });
  }
  if (!allowEqualOne && numBig === denBig) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 일부 지분(분자 < 분모)이어야 한다(${numBig}/${denBig}) (INVALID_SHARE_SPEC)`, {
      code: "INVALID_SHARE_SPEC",
    });
  }
  return reduceFraction(numBig, denBig);
}

function parseStrictPartiesWithShares(
  val,
  label,
  { allowEmpty = false, missingCode = "INVALID_PARTY_NAME", duplicateCode = "DUPLICATE_PARTY_NAME" } = {},
) {
  if (val === undefined || val === null) {
    if (allowEmpty) return [];
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}을(를) 1인 이상 입력해야 한다(${missingCode})`, {
      code: missingCode,
    });
  }

  const out = [];
  const parseOneObject = (obj, objLabel) => {
    if (!Object.prototype.hasOwnProperty.call(obj, "name") || typeof obj.name !== "string") {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${objLabel} 객체에는 문자열 name 필드가 필수다(INVALID_PARTY_NAME)`, {
        code: "INVALID_PARTY_NAME",
      });
    }
    const name = validatePartyNameString(obj.name, objLabel, "INVALID_PARTY_NAME");
    let share = null;
    if (Object.prototype.hasOwnProperty.call(obj, "share") && obj.share !== undefined && obj.share !== null && obj.share !== "") {
      share = parseShareFraction(obj.share, `${objLabel}.share`);
    } else if (
      Object.prototype.hasOwnProperty.call(obj, "numerator") ||
      Object.prototype.hasOwnProperty.call(obj, "denominator") ||
      Object.prototype.hasOwnProperty.call(obj, "shareNumerator") ||
      Object.prototype.hasOwnProperty.call(obj, "shareDenominator")
    ) {
      share = parseShareFraction(obj, `${objLabel}.share`);
    }
    return { name, share };
  };

  if (typeof val === "string") {
    if (!val.trim()) {
      if (allowEmpty) return [];
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}을(를) 1인 이상 입력해야 한다(${missingCode})`, {
        code: missingCode,
      });
    }
    const parts = val.split(",");
    for (const part of parts) {
      if (!part.trim()) {
        throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}에 빈 항목이 포함되어 있다(INVALID_PARTY_NAME)`, {
          code: "INVALID_PARTY_NAME",
        });
      }
      out.push({ name: validatePartyNameString(part, label, "INVALID_PARTY_NAME"), share: null });
    }
  } else if (isPlainObject(val)) {
    out.push(parseOneObject(val, label));
  } else if (Array.isArray(val)) {
    if (val.length === 0) {
      if (allowEmpty) return [];
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}을(를) 1인 이상 입력해야 한다(${missingCode})`, {
        code: missingCode,
      });
    }
    for (let i = 0; i < val.length; i++) {
      const elem = val[i];
      if (typeof elem === "string") {
        out.push({ name: validatePartyNameString(elem, `${label}[${i}]`, "INVALID_PARTY_NAME"), share: null });
      } else if (isPlainObject(elem)) {
        out.push(parseOneObject(elem, `${label}[${i}]`));
      } else {
        throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}[${i}]의 형식이 올바르지 않다(INVALID_PARTY_NAME)`, {
          code: "INVALID_PARTY_NAME",
        });
      }
    }
  } else {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}은(는) 허용된 이름 형식(문자열, {name, share?}, 또는 배열)이어야 한다(INVALID_PARTY_NAME)`, {
      code: "INVALID_PARTY_NAME",
    });
  }

  const seen = new Set();
  for (const p of out) {
    if (seen.has(p.name)) {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}에 동일인(${p.name})이 중복되었다(${duplicateCode})`, {
        code: duplicateCode,
      });
    }
    seen.add(p.name);
  }
  return out;
}

function inferUnder85FromRegistry(registry, saleCategory) {
  const exclusive = String(registry?.titleSection?.exclusivePart || "");
  const addr = String(registry?.titleSection?.address || "");
  const text = exclusive || addr;
  const m = text.match(/(\d+(?:\.\d+)?)\s*㎡/);
  if (m) {
    const area = Number(m[1]);
    if (Number.isFinite(area) && area > 0) return area <= 85;
  }
  return saleCategory === "housing";
}

function parseStrictOptionalNonNeg(val, label, reasonCode = "INVALID_OFFICIAL_PRICE") {
  if (val === undefined || val === null || val === "") return 0;
  return parseStrictNonNegSafeInt(val, label, reasonCode);
}

export function normalizeOwnershipTransferSaleInput(rawInputs = {}, options = {}) {
  // 1. Block any [AI초안] bypass anywhere inside options or input payloads first
  guardNoDraftPrefixBypass(options, rawInputs);

  const root = rawInputs && typeof rawInputs === "object" ? rawInputs : {};
  const input = root.input && typeof root.input === "object" ? root.input : root;
  const registryText = options.registryText ?? input.registryText ?? root.registryText ?? "";
  const rawRegistry = options.registry ?? input.registry ?? root.registry ?? null;
  const caseInput = options.caseInput ?? input.caseInput ?? root.caseInput ?? null;
  const sale = input.sale && typeof input.sale === "object"
    ? input.sale
    : root.sale && typeof root.sale === "object"
      ? root.sale
      : {};

  const asOfDate = String(options.asOfDate || input.asOfDate || root.asOfDate || new Date().toISOString().slice(0, 10)).trim();
  if (!isValidIsoDate(asOfDate)) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `기준일(--as-of)은 YYYY-MM-DD 형식이어야 한다: ${asOfDate}`);
  }

  // 2. Exhaustive isolation & consistency check across ALL raw nested inputs before transformation
  const bundleForCheck = {
    top: {
      officeId: input.officeId ?? root.officeId,
      uniqueNumber: input.uniqueNumber ?? root.uniqueNumber,
      caseRef: input.caseRef ?? root.caseRef,
    },
    registry: rawRegistry,
    sale,
    caseInput,
    options: {
      officeId: options.officeId,
      uniqueNumber: options.uniqueNumber,
      caseRef: options.caseRef,
    },
  };

  const officeId = assertRecursiveOfficeIsolation(bundleForCheck, options.expectedOfficeId || "");
  const checkedUniqueNumber = assertMutualPropertyConsistency(bundleForCheck, options.expectedUniqueNumber || "");
  const caseRef = assertMutualCaseConsistency(bundleForCheck, options.expectedCaseRef || "");

  // 3. Validate registration type
  const regTypeKey = String(options.regType || sale.type || input.regType || root.regType || "ownership_transfer_sale").trim();
  if (regTypeKey !== "ownership_transfer_sale") {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `소유권이전(매매) 입력의 regType은 ownership_transfer_sale이어야 한다: ${regTypeKey}`,
      { code: "UNSUPPORTED_REG_TYPE" },
    );
  }

  // 4. Parse or validate Week 2 colaw-registry output
  const registryAnalysis = resolveRegistryAnalysis({ rawRegistry, registryText, options, asOfDate });
  const analyzedUnique = normalizeUniqueNumber(registryAnalysis.meta?.uniqueNumber || "");
  const uniqueNumber = assertMutualPropertyConsistency(
    { checkedUniqueNumber: { uniqueNumber: checkedUniqueNumber }, analyzed: { uniqueNumber: analyzedUnique } },
    options.expectedUniqueNumber || "",
  );
  if (!uniqueNumber) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "부동산 고유번호(uniqueNumber)를 등기부 또는 입력에서 확인할 수 없다",
      { code: "MISSING_UNIQUE_NUMBER" },
    );
  }

  // 5. Required sale fields (strict validation)
  const rawSalePrice = sale.salePrice ?? input.salePrice;
  const salePrice = parseStrictPositiveSafeInt(rawSalePrice, "매매대금(salePrice)", "INVALID_SALE_PRICE");

  const hasOwn = (obj, k) => Boolean(obj && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, k));
  const rawBuyersVal = hasOwn(sale, "buyers")
    ? sale.buyers
    : hasOwn(sale, "buyer")
      ? sale.buyer
      : hasOwn(input, "buyers")
        ? input.buyers
        : hasOwn(input, "buyer")
          ? input.buyer
          : undefined;
  const buyers = parseStrictPartiesWithShares(rawBuyersVal, "매수인(buyer/buyers)", {
    allowEmpty: false,
    missingCode: "MISSING_BUYER",
    duplicateCode: "DUPLICATE_BUYER_NAME",
  });

  const hasExplicitSellers =
    (hasOwn(sale, "sellers") && sale.sellers !== undefined && sale.sellers !== null) ||
    (hasOwn(sale, "seller") && sale.seller !== undefined && sale.seller !== null) ||
    (hasOwn(input, "sellers") && input.sellers !== undefined && input.sellers !== null) ||
    (hasOwn(input, "seller") && input.seller !== undefined && input.seller !== null);
  const rawSellersVal = hasOwn(sale, "sellers")
    ? sale.sellers
    : hasOwn(sale, "seller")
      ? sale.seller
      : hasOwn(input, "sellers")
        ? input.sellers
        : input.seller;
  const sellers = hasExplicitSellers
    ? parseStrictPartiesWithShares(rawSellersVal, "매도인(seller/sellers)", {
        allowEmpty: false,
        missingCode: "INVALID_PARTY_NAME",
        duplicateCode: "DUPLICATE_SELLER_NAME",
      })
    : undefined;

  // 6. Dates & trade report
  const causeType = String(sale.causeType ?? input.causeType ?? "매매").trim();
  if (!SALE_CAUSES[causeType]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 소유권이전 등기원인이다: ${causeType} (가능: ${Object.keys(SALE_CAUSES).join(", ")})`,
      { code: "INVALID_SALE_CAUSE_TYPE" },
    );
  }

  const causeDate = String(sale.causeDate ?? input.causeDate ?? "").trim();
  if (!causeDate || !isValidIsoDate(causeDate)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `매매 계약일자(causeDate)는 YYYY-MM-DD 형식으로 필수 입력이다: ${causeDate || "(누락)"}`,
      { code: "INVALID_CAUSE_DATE" },
    );
  }

  const rawBalanceDate = String(sale.balanceDate ?? input.balanceDate ?? "").trim();
  if (rawBalanceDate && !isValidIsoDate(rawBalanceDate)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `잔금일자(balanceDate)는 YYYY-MM-DD 형식이어야 한다: ${rawBalanceDate} (INVALID_BALANCE_DATE)`,
      { code: "INVALID_BALANCE_DATE" },
    );
  }
  if (rawBalanceDate && rawBalanceDate < causeDate) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `잔금일자(${rawBalanceDate})가 매매 계약일자(${causeDate})보다 빠르다(BALANCE_DATE_BEFORE_CONTRACT_DATE)`,
      { code: "BALANCE_DATE_BEFORE_CONTRACT_DATE" },
    );
  }

  const rawTradeReportDate = String(sale.tradeReportDate ?? input.tradeReportDate ?? "").trim();
  if (rawTradeReportDate && !isValidIsoDate(rawTradeReportDate)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `거래신고일자(tradeReportDate)는 YYYY-MM-DD 형식이어야 한다: ${rawTradeReportDate} (INVALID_TRADE_REPORT_DATE)`,
      { code: "INVALID_TRADE_REPORT_DATE" },
    );
  }
  if (rawTradeReportDate && rawTradeReportDate < causeDate) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `거래신고일자(${rawTradeReportDate})가 매매 계약일자(${causeDate})보다 빠르다(TRADE_REPORT_DATE_BEFORE_CONTRACT_DATE)`,
      { code: "TRADE_REPORT_DATE_BEFORE_CONTRACT_DATE" },
    );
  }
  const tradeReportNo = String(sale.tradeReportNo ?? input.tradeReportNo ?? "").trim();

  // 7. Sale category (F1015 housing vs F1003 non_housing) & defense against F1003 housing bug
  const rawSaleCategory = String(sale.saleCategory ?? input.saleCategory ?? "").trim();
  const rawCalcCode = String(sale.colawCalcCode ?? input.colawCalcCode ?? "").trim().toUpperCase();
  const rawPropertyType = String(sale.propertyType ?? input.propertyType ?? "").trim();
  if (rawSaleCategory && !SALE_CATEGORIES[rawSaleCategory]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 saleCategory다: ${rawSaleCategory} (가능: ${Object.keys(SALE_CATEGORIES).join(", ")}) (INVALID_PROPERTY_TYPE)`,
      { code: "INVALID_PROPERTY_TYPE" },
    );
  }
  if (rawCalcCode && rawCalcCode !== "F1015" && rawCalcCode !== "F1003") {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `매매 지원 계산코드는 F1015 또는 F1003뿐이다: ${rawCalcCode} (INVALID_PROPERTY_TYPE)`,
      { code: "INVALID_PROPERTY_TYPE" },
    );
  }

  let saleCategory;
  if (rawSaleCategory) {
    saleCategory = rawSaleCategory;
  } else if (rawCalcCode === "F1003") {
    saleCategory = "non_housing";
  } else if (rawCalcCode === "F1015") {
    saleCategory = "housing";
  } else if (NON_HOUSING_PROPERTY_TYPES[rawPropertyType]) {
    saleCategory = "non_housing";
  } else if (registryAnalysis.meta?.propertyKind === "토지") {
    saleCategory = "non_housing";
  } else {
    saleCategory = "housing";
  }

  // Defend F1003 critical bug: reject housing propertyType on non_housing category
  if (saleCategory === "non_housing" && rawPropertyType && /주택/.test(rawPropertyType) && !/비주택/.test(rawPropertyType)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `F1003(비주택 매매) 화면에서 주택(${rawPropertyType})을 선택할 수 없다. 주택 매매는 saleCategory='housing'(F1015)을 사용하라(INVALID_PROPERTY_TYPE)`,
      { code: "INVALID_PROPERTY_TYPE" },
    );
  }

  const propertyType = saleCategory === "non_housing"
    ? (rawPropertyType || (registryAnalysis.meta?.propertyKind === "토지" ? "토지" : "비주택"))
    : "주택";
  if (saleCategory === "non_housing" && !NON_HOUSING_PROPERTY_TYPES[propertyType]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 비주택 propertyType이다: ${propertyType} (가능: ${Object.keys(NON_HOUSING_PROPERTY_TYPES).join(", ")}) (INVALID_PROPERTY_TYPE)`,
      { code: "INVALID_PROPERTY_TYPE" },
    );
  }

  const rawHouseType = String(sale.houseType ?? input.houseType ?? "공동").trim();
  if (!HOUSE_TYPES[rawHouseType]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 houseType이다: ${rawHouseType} (가능: ${Object.keys(HOUSE_TYPES).join(", ")}) (INVALID_PROPERTY_TYPE)`,
      { code: "INVALID_PROPERTY_TYPE" },
    );
  }
  const houseType = rawHouseType;

  const rawHouseCount = String(sale.houseCount ?? input.houseCount ?? "1").replace(/\D/g, "") || "1";
  const houseCountNum = Number(rawHouseCount);
  if (!Number.isSafeInteger(houseCountNum) || houseCountNum < 1) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `1세대 주택 수(houseCount)가 올바르지 않다: ${sale.houseCount ?? input.houseCount}`);
  }
  const houseCount = houseCountNum >= 4 ? "4" : String(houseCountNum);

  // 8. Share type & transfer share
  const shareType = String(sale.shareType ?? input.shareType ?? "전체").trim();
  if (!SALE_SHARE_TYPES[shareType]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 이전 지분 구분(shareType)이다: ${shareType} (가능: ${Object.keys(SALE_SHARE_TYPES).join(", ")}) (INVALID_SHARE_SPEC)`,
      { code: "INVALID_SHARE_SPEC" },
    );
  }

  let transferShare;
  if (shareType === "일부") {
    if (sale.transferShare !== undefined || input.transferShare !== undefined) {
      transferShare = parseShareFraction(sale.transferShare ?? input.transferShare, "이전 지분(transferShare)", {
        allowEqualOne: false,
      });
    } else if (
      hasOwn(sale, "shareNumerator") || hasOwn(sale, "shareDenominator") ||
      hasOwn(input, "shareNumerator") || hasOwn(input, "shareDenominator")
    ) {
      transferShare = parseShareFraction(
        {
          numerator: sale.shareNumerator ?? input.shareNumerator,
          denominator: sale.shareDenominator ?? input.shareDenominator,
        },
        "이전 지분(shareNumerator/shareDenominator)",
        { allowEqualOne: false },
      );
    } else {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        "일부 지분 이전(shareType='일부')에는 transferShare 또는 shareNumerator/shareDenominator가 필수다(INVALID_SHARE_SPEC)",
        { code: "INVALID_SHARE_SPEC" },
      );
    }
  } else {
    transferShare = reduceFraction(1n, 1n);
  }

  // 9. Official prices
  const officialPrice = parseStrictOptionalNonNeg(sale.officialPrice ?? input.officialPrice, "주택공시가격(officialPrice)", "INVALID_OFFICIAL_PRICE");
  const fullOfficialPrice = parseStrictOptionalNonNeg(
    sale.fullOfficialPrice ?? input.fullOfficialPrice ?? officialPrice,
    "전체 주택공시가격(fullOfficialPrice)",
    "INVALID_OFFICIAL_PRICE",
  );
  if (shareType === "일부" && officialPrice > 0 && fullOfficialPrice > 0 && fullOfficialPrice < officialPrice) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `전체 주택공시가격(${fullOfficialPrice})이 이전분 공시가격(${officialPrice})보다 작을 수 없다(INVALID_OFFICIAL_PRICE)`,
      { code: "INVALID_OFFICIAL_PRICE" },
    );
  }
  const buildingOfficialPrice = parseStrictOptionalNonNeg(
    sale.buildingOfficialPrice ?? input.buildingOfficialPrice,
    "건물 시가표준액(buildingOfficialPrice)",
    "INVALID_OFFICIAL_PRICE",
  );
  const landOfficialPrice = parseStrictOptionalNonNeg(
    sale.landOfficialPrice ?? input.landOfficialPrice,
    "토지 시가표준액(landOfficialPrice)",
    "INVALID_OFFICIAL_PRICE",
  );

  // 10. Tax/bond/filing options
  const submitMethod = String(sale.submitMethod ?? input.submitMethod ?? "이폼").trim();
  if (!SUBMIT_METHODS[submitMethod]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 제출형태다: ${submitMethod} (가능: ${Object.keys(SUBMIT_METHODS).join(", ")})`,
      { code: "INVALID_SUBMIT_METHOD" },
    );
  }

  const buyerType = String(sale.buyerType ?? input.buyerType ?? "개인").trim();
  if (!BUYER_TYPES[buyerType]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 매입자 구분(buyerType)이다: ${buyerType} (가능: ${Object.keys(BUYER_TYPES).join(", ")})`,
      { code: "INVALID_BUYER_TYPE" },
    );
  }

  const bondMethod = String(sale.bondMethod ?? input.bondMethod ?? "할인").trim();
  if (!BOND_METHODS[bondMethod]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 채권 매입방식(bondMethod)이다: ${bondMethod} (가능: ${Object.keys(BOND_METHODS).join(", ")})`,
      { code: "INVALID_BOND_METHOD" },
    );
  }

  const address = String(registryAnalysis.titleSection?.address || "").trim();
  const regions = address ? assessAllRegions({ address }) : null;

  const rawBondLocation = String(sale.bondLocation ?? input.bondLocation ?? "").trim();
  if (rawBondLocation && !BOND_LOCATIONS[rawBondLocation]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 채권 소재지 구분(bondLocation)이다: ${rawBondLocation} (가능: ${Object.keys(BOND_LOCATIONS).join(", ")})`,
      { code: "INVALID_BOND_LOCATION" },
    );
  }
  const bondLocation = rawBondLocation || regions?.bondLocation?.bondLocation || "metro";

  const regulatedArea =
    sale.regulatedArea !== undefined
      ? Boolean(sale.regulatedArea)
      : input.regulatedArea !== undefined
        ? Boolean(input.regulatedArea)
        : Boolean(regions?.regulatedArea?.isRegulatedArea);

  const under85 =
    sale.under85 !== undefined
      ? Boolean(sale.under85)
      : input.under85 !== undefined
        ? Boolean(input.under85)
        : inferUnder85FromRegistry(registryAnalysis, saleCategory);

  const propertyCount = parsePositiveInt(sale.propertyCount ?? input.propertyCount ?? 1, "propertyCount(부동산 수)", 1);
  const buildingCount = parseNonNegInt(
    sale.buildingCount ?? input.buildingCount ?? (propertyType === "토지" ? 0 : propertyCount),
    "buildingCount(건물 수)",
    propertyType === "토지" ? 0 : propertyCount,
  );
  const landCount = parseNonNegInt(
    sale.landCount ?? input.landCount ?? (propertyType === "비주택" ? 0 : propertyCount),
    "landCount(토지 수)",
    propertyType === "비주택" ? 0 : propertyCount,
  );
  const certCount = parseNonNegInt(sale.certCount ?? input.certCount ?? 3, "certCount(등본 통수)", 3);
  const internetCert =
    sale.internetCert !== undefined
      ? Boolean(sale.internetCert)
      : input.internetCert !== undefined
        ? Boolean(input.internetCert)
        : true;
  const heavyTaxExempt = Boolean(sale.heavyTaxExempt ?? input.heavyTaxExempt ?? false);
  const bondExempt = Boolean(sale.bondExempt ?? input.bondExempt ?? false);
  const confirmDoc = Boolean(sale.confirmDoc ?? input.confirmDoc ?? false);
  const tradeReport =
    sale.tradeReport !== undefined
      ? Boolean(sale.tradeReport)
      : input.tradeReport !== undefined
        ? Boolean(input.tradeReport)
        : Boolean(tradeReportNo || rawTradeReportDate);
  const allowPartialShareTransfer = Boolean(sale.allowPartialShareTransfer ?? input.allowPartialShareTransfer ?? false);
  const simultaneousPriorTransfer = Boolean(sale.simultaneousPriorTransfer ?? input.simultaneousPriorTransfer ?? false);
  const mortgagePayoffAtClosing = Boolean(sale.mortgagePayoffAtClosing ?? input.mortgagePayoffAtClosing ?? false);
  const mortgageAssumption = Boolean(sale.mortgageAssumption ?? input.mortgageAssumption ?? false);

  const shortAddr = address ? address.split(/\s+/).slice(0, 4).join(" ") : uniqueNumber;
  const fallbackTitle = `소유권이전(매매) ${shortAddr}`;
  const draftTitle = applyMandatoryDraftPrefix(sale.draftTitle ?? input.draftTitle ?? root.draftTitle, fallbackTitle);

  return {
    schemaVersion: SCHEMA_VERSION,
    officeId,
    caseRef: caseRef || null,
    asOfDate,
    regType: "ownership_transfer_sale",
    saleCategory,
    colawCalcCode: SALE_CATEGORIES[saleCategory].colawCalcCode,
    uniqueNumber,
    salePrice,
    officialPrice,
    fullOfficialPrice,
    buildingOfficialPrice,
    landOfficialPrice,
    buyers,
    sellers,
    hasExplicitSellers,
    shareType,
    transferShare,
    shareNumerator: transferShare.numerator,
    shareDenominator: transferShare.denominator,
    houseCount,
    houseType,
    propertyType,
    bondLocation,
    regulatedArea,
    under85,
    heavyTaxExempt,
    buyerType,
    bondExempt,
    bondMethod,
    submitMethod,
    propertyCount,
    buildingCount,
    landCount,
    certCount,
    internetCert,
    confirmDoc,
    tradeReport,
    tradeReportNo,
    tradeReportDate: rawTradeReportDate,
    balanceDate: rawBalanceDate,
    causeType,
    causeDate,
    allowPartialShareTransfer,
    simultaneousPriorTransfer,
    mortgagePayoffAtClosing,
    mortgageAssumption,
    draftPrefix: true,
    draftTitle,
    memo: String(sale.memo ?? input.memo ?? "").trim(),
    registry: registryAnalysis,
    regions,
    caseInput,
  };
}

export function normalizeRealEstateInput(rawInputs = {}, options = {}) {
  const regType = detectRegType(rawInputs, options);
  if (regType === "ownership_transfer_sale") {
    return normalizeOwnershipTransferSaleInput(rawInputs, { ...options, regType });
  }
  if (regType === "mortgage_setup") {
    return normalizeMortgageSetupInput(rawInputs, { ...options, regType });
  }
  return normalizeMortgageCancelInput(rawInputs, { ...options, regType });
}

export function normalizeMortgageSetupInput(rawInputs = {}, options = {}) {
  // 1. Block any [AI초안] bypass anywhere inside options or input payloads first
  guardNoDraftPrefixBypass(options, rawInputs);

  const root = rawInputs && typeof rawInputs === "object" ? rawInputs : {};
  const input = root.input && typeof root.input === "object" ? root.input : root;
  const registryText = options.registryText ?? input.registryText ?? root.registryText ?? "";
  const rawRegistry = options.registry ?? input.registry ?? root.registry ?? null;
  const caseInput = options.caseInput ?? input.caseInput ?? root.caseInput ?? null;
  const setup = input.setup && typeof input.setup === "object"
    ? input.setup
    : root.setup && typeof root.setup === "object"
      ? root.setup
      : {};

  const asOfDate = String(options.asOfDate || input.asOfDate || root.asOfDate || new Date().toISOString().slice(0, 10)).trim();
  if (!isValidIsoDate(asOfDate)) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `기준일(--as-of)은 YYYY-MM-DD 형식이어야 한다: ${asOfDate}`);
  }

  // 2. Exhaustive isolation & consistency check across ALL raw nested inputs before transformation
  const bundleForCheck = {
    top: {
      officeId: input.officeId ?? root.officeId,
      uniqueNumber: input.uniqueNumber ?? root.uniqueNumber,
      caseRef: input.caseRef ?? root.caseRef,
    },
    registry: rawRegistry,
    setup,
    caseInput,
    options: {
      officeId: options.officeId,
      uniqueNumber: options.uniqueNumber,
      caseRef: options.caseRef,
    },
  };

  const officeId = assertRecursiveOfficeIsolation(bundleForCheck, options.expectedOfficeId || "");
  const checkedUniqueNumber = assertMutualPropertyConsistency(bundleForCheck, options.expectedUniqueNumber || "");
  const caseRef = assertMutualCaseConsistency(bundleForCheck, options.expectedCaseRef || "");

  // 3. Validate registration type (must be mortgage_setup)
  const regTypeKey = String(options.regType || setup.type || input.regType || root.regType || "mortgage_setup").trim();
  if (regTypeKey !== "mortgage_setup") {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `근저당 설정 입력의 regType은 mortgage_setup이어야 한다: ${regTypeKey}`,
      { code: "UNSUPPORTED_REG_TYPE" },
    );
  }

  // 4. Parse or validate Week 2 colaw-registry output
  const registryAnalysis = resolveRegistryAnalysis({ rawRegistry, registryText, options, asOfDate });
  const analyzedUnique = normalizeUniqueNumber(registryAnalysis.meta?.uniqueNumber || "");
  const uniqueNumber = assertMutualPropertyConsistency(
    { checkedUniqueNumber: { uniqueNumber: checkedUniqueNumber }, analyzed: { uniqueNumber: analyzedUnique } },
    options.expectedUniqueNumber || "",
  );
  if (!uniqueNumber) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "부동산 고유번호(uniqueNumber)를 등기부 또는 입력에서 확인할 수 없다",
      { code: "MISSING_UNIQUE_NUMBER" },
    );
  }

  // 5. Required mortgage setup fields (strict type & format validation)
  const rawMaxClaim = setup.maxClaimAmount ?? setup.bondMaxAmount ?? input.maxClaimAmount ?? input.bondMaxAmount;
  const maxClaimAmount = parseStrictPositiveSafeInt(rawMaxClaim, "채권최고액(maxClaimAmount)", "INVALID_MAX_CLAIM_AMOUNT");

  const hasOwn = (obj, k) => Boolean(obj && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, k));
  const debtors = collectStrictPartyField(
    [
      { present: hasOwn(setup, "debtors"), value: setup.debtors },
      { present: hasOwn(setup, "debtor"), value: setup.debtor },
      { present: hasOwn(input, "debtors"), value: input.debtors },
      { present: hasOwn(input, "debtor"), value: input.debtor },
    ],
    "채무자(debtor/debtors)",
    { missingCode: "MISSING_DEBTOR" },
  );

  const creditors = collectStrictPartyField(
    [
      { present: hasOwn(setup, "creditors"), value: setup.creditors },
      { present: hasOwn(setup, "creditor"), value: setup.creditor },
      { present: hasOwn(input, "creditors"), value: input.creditors },
      { present: hasOwn(input, "creditor"), value: input.creditor },
    ],
    "근저당권자(creditor/creditors)",
    { missingCode: "MISSING_CREDITOR" },
  );

  const obligorSources = [
    { present: hasOwn(setup, "obligors"), value: setup.obligors },
    { present: hasOwn(setup, "obligor"), value: setup.obligor },
    { present: hasOwn(input, "obligors"), value: input.obligors },
    { present: hasOwn(input, "obligor"), value: input.obligor },
  ];
  const hasExplicitObligors = obligorSources.some((s) => s.present && s.value !== undefined && s.value !== null);
  const obligors = hasExplicitObligors
    ? collectStrictPartyField(obligorSources, "근저당권설정자(obligor/obligors)", { missingCode: "INVALID_PARTY_NAME", allowEmpty: false })
    : undefined;

  const causeType = String(setup.causeType ?? input.causeType ?? "설정계약").trim();
  if (!SETUP_CAUSES[causeType]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 설정 등기원인이다: ${causeType} (가능: ${Object.keys(SETUP_CAUSES).join(", ")})`,
      { code: "INVALID_SETUP_CAUSE_TYPE" },
    );
  }

  const causeDate = String(setup.causeDate ?? input.causeDate ?? "").trim();
  if (!causeDate || !isValidIsoDate(causeDate)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `설정 원인일자(causeDate)는 YYYY-MM-DD 형식으로 필수 입력이다: ${causeDate || "(누락)"}`,
      { code: "INVALID_CAUSE_DATE" },
    );
  }

  const submitMethod = String(setup.submitMethod ?? input.submitMethod ?? "이폼").trim();
  if (!SUBMIT_METHODS[submitMethod]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 제출형태다: ${submitMethod} (가능: ${Object.keys(SUBMIT_METHODS).join(", ")})`,
      { code: "INVALID_SUBMIT_METHOD" },
    );
  }

  const buyerType = String(setup.buyerType ?? input.buyerType ?? "개인").trim();
  if (!BUYER_TYPES[buyerType]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 채권 매입자 구분(buyerType)이다: ${buyerType} (가능: ${Object.keys(BUYER_TYPES).join(", ")})`,
      { code: "INVALID_BUYER_TYPE" },
    );
  }

  const bondMethod = String(setup.bondMethod ?? input.bondMethod ?? "할인").trim();
  if (!BOND_METHODS[bondMethod]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 채권 매입방식(bondMethod)이다: ${bondMethod} (가능: ${Object.keys(BOND_METHODS).join(", ")})`,
      { code: "INVALID_BOND_METHOD" },
    );
  }

  const propertyCount = parsePositiveInt(setup.propertyCount ?? input.propertyCount ?? 1, "propertyCount(부동산 수)", 1);
  const certCount = parseNonNegInt(setup.certCount ?? input.certCount ?? 3, "certCount(등본 통수)", 3);
  const nameChangeCount = parseNonNegInt(setup.nameChangeCount ?? input.nameChangeCount ?? 0, "nameChangeCount(표시변경 건수)", 0);
  const internetCert =
    setup.internetCert !== undefined
      ? Boolean(setup.internetCert)
      : input.internetCert !== undefined
        ? Boolean(input.internetCert)
        : true;
  const farmerDiscount = Boolean(setup.farmerDiscount ?? input.farmerDiscount ?? false);
  const bondExempt = Boolean(setup.bondExempt ?? input.bondExempt ?? false);
  const allowPartialShareSetup = Boolean(setup.allowPartialShareSetup ?? input.allowPartialShareSetup ?? false);
  const simultaneousOwnershipTransfer = Boolean(setup.simultaneousOwnershipTransfer ?? input.simultaneousOwnershipTransfer ?? false);
  const jointCollateral =
    setup.jointCollateral !== undefined
      ? Boolean(setup.jointCollateral)
      : input.jointCollateral !== undefined
        ? Boolean(input.jointCollateral)
        : propertyCount > 1;
  const existingJointCollateralNo = String(setup.existingJointCollateralNo ?? input.existingJointCollateralNo ?? "").trim();

  const address = String(registryAnalysis.titleSection?.address || "").trim();
  const shortAddr = address ? address.split(/\s+/).slice(0, 4).join(" ") : uniqueNumber;
  const fallbackTitle = `근저당설정 ${shortAddr}`;
  const draftTitle = applyMandatoryDraftPrefix(setup.draftTitle ?? input.draftTitle ?? root.draftTitle, fallbackTitle);

  return {
    schemaVersion: SCHEMA_VERSION,
    officeId,
    caseRef: caseRef || null,
    asOfDate,
    regType: "mortgage_setup",
    uniqueNumber,
    maxClaimAmount,
    debtors,
    creditors,
    obligors,
    hasExplicitObligors,
    allowPartialShareSetup,
    simultaneousOwnershipTransfer,
    propertyCount,
    jointCollateral,
    existingJointCollateralNo,
    certCount,
    internetCert,
    farmerDiscount,
    nameChangeCount,
    buyerType,
    bondExempt,
    bondMethod,
    causeType,
    causeDate,
    submitMethod,
    draftPrefix: true,
    draftTitle,
    memo: String(setup.memo ?? input.memo ?? "").trim(),
    registry: registryAnalysis,
    caseInput,
  };
}

export function normalizeMortgageCancelInput(rawInputs = {}, options = {}) {
  // 1. Block any [AI초안] bypass anywhere inside options or input payloads first
  guardNoDraftPrefixBypass(options, rawInputs);

  const root = rawInputs && typeof rawInputs === "object" ? rawInputs : {};
  const input = root.input && typeof root.input === "object" ? root.input : root;
  const registryText = options.registryText ?? input.registryText ?? root.registryText ?? "";
  const rawRegistry = options.registry ?? input.registry ?? root.registry ?? null;
  const caseInput = options.caseInput ?? input.caseInput ?? root.caseInput ?? null;
  const cancellation = input.cancellation && typeof input.cancellation === "object"
    ? input.cancellation
    : root.cancellation && typeof root.cancellation === "object"
      ? root.cancellation
      : {};

  const asOfDate = String(options.asOfDate || input.asOfDate || root.asOfDate || new Date().toISOString().slice(0, 10)).trim();
  if (!isValidIsoDate(asOfDate)) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `기준일(--as-of)은 YYYY-MM-DD 형식이어야 한다: ${asOfDate}`);
  }

  // 2. Exhaustive isolation & consistency check across ALL raw nested inputs before transformation
  const bundleForCheck = {
    top: {
      officeId: input.officeId ?? root.officeId,
      uniqueNumber: input.uniqueNumber ?? root.uniqueNumber,
      caseRef: input.caseRef ?? root.caseRef,
    },
    registry: rawRegistry,
    cancellation,
    caseInput,
    options: {
      officeId: options.officeId,
      uniqueNumber: options.uniqueNumber,
      caseRef: options.caseRef,
    },
  };

  const officeId = assertRecursiveOfficeIsolation(bundleForCheck, options.expectedOfficeId || "");
  const checkedUniqueNumber = assertMutualPropertyConsistency(bundleForCheck, options.expectedUniqueNumber || "");
  const caseRef = assertMutualCaseConsistency(bundleForCheck, options.expectedCaseRef || "");

  // 3. Validate registration type (Week 5 only)
  const regTypeKey = String(cancellation.type || input.regType || "mortgage_cancel").trim();
  const typeMeta = REALESTATE_TYPES[regTypeKey];
  if (!typeMeta || !typeMeta.active) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않거나 아직 예약된 등기 유형이다: ${regTypeKey} (현재 활성: mortgage_cancel)`,
      { code: "UNSUPPORTED_REG_TYPE" },
    );
  }

  // 4. Parse or validate Week 2 colaw-registry output
  let registryAnalysis;
  if (rawRegistry && typeof rawRegistry === "object") {
    if (rawRegistry.kind === "corporate") {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        "법인등기부는 근저당 말소(부동산등기 eForm) 입력으로 사용할 수 없다(NON_REAL_ESTATE_REGISTRY)",
        { code: "NON_REAL_ESTATE_REGISTRY" },
      );
    }
    validateAnalysisSchema(rawRegistry);
    registryAnalysis = rawRegistry;
  } else if (typeof registryText === "string" && registryText.trim()) {
    registryAnalysis = analyzeRegistryText(registryText, {
      source: options.registrySource || "inline-text",
      asOfDate,
    });
    if (registryAnalysis.kind !== "real_estate") {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        "법인등기부는 근저당 말소(부동산등기 eForm) 입력으로 사용할 수 없다(NON_REAL_ESTATE_REGISTRY)",
        { code: "NON_REAL_ESTATE_REGISTRY" },
      );
    }
  } else {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "등기부 분석 결과(registry JSON) 또는 원문(registryText)이 필요하다",
      { code: "MISSING_REGISTRY_INPUT" },
    );
  }

  // Re-verify uniqueNumber consistency after parsing raw text
  const analyzedUnique = normalizeUniqueNumber(registryAnalysis.meta?.uniqueNumber || "");
  const uniqueNumber = assertMutualPropertyConsistency(
    { checkedUniqueNumber: { uniqueNumber: checkedUniqueNumber }, analyzed: { uniqueNumber: analyzedUnique } },
    options.expectedUniqueNumber || "",
  );
  if (!uniqueNumber) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "부동산 고유번호(uniqueNumber)를 등기부 또는 입력에서 확인할 수 없다",
      { code: "MISSING_UNIQUE_NUMBER" },
    );
  }

  // 5. Cause & submit parameters
  const causeType = String(cancellation.causeType ?? input.causeType ?? "해지").trim();
  if (!CANCELLATION_CAUSES[causeType]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 말소 등기원인이다: ${causeType} (가능: ${Object.keys(CANCELLATION_CAUSES).join(", ")})`,
      { code: "INVALID_CAUSE_TYPE" },
    );
  }

  const causeDate = String(cancellation.causeDate ?? input.causeDate ?? "").trim();
  if (!causeDate || !isValidIsoDate(causeDate)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `말소 원인일자(causeDate)는 YYYY-MM-DD 형식으로 필수 입력이다: ${causeDate || "(누락)"}`,
      { code: "INVALID_CAUSE_DATE" },
    );
  }

  const submitMethod = String(cancellation.submitMethod ?? input.submitMethod ?? "이폼").trim();
  if (!SUBMIT_METHODS[submitMethod]) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `지원하지 않는 제출형태다: ${submitMethod} (가능: ${Object.keys(SUBMIT_METHODS).join(", ")})`,
      { code: "INVALID_SUBMIT_METHOD" },
    );
  }

  // Distinguish undefined (not specified) vs explicit empty array [] (blocked downstream!)
  const hasExplicitTargetRanks =
    Object.prototype.hasOwnProperty.call(cancellation, "targetRanks") ||
    Object.prototype.hasOwnProperty.call(input, "targetRanks");
  const rawTargetRanks = Object.prototype.hasOwnProperty.call(cancellation, "targetRanks")
    ? cancellation.targetRanks
    : input.targetRanks;
  let targetRanks;
  if (!hasExplicitTargetRanks || rawTargetRanks === undefined || rawTargetRanks === null) {
    targetRanks = undefined;
  } else if (Array.isArray(rawTargetRanks)) {
    targetRanks = rawTargetRanks.map((r) => String(r).trim()).filter(Boolean);
  } else {
    targetRanks = String(rawTargetRanks).split(",").map((r) => r.trim()).filter(Boolean);
  }

  const selectAllActive = Boolean(cancellation.selectAllActive ?? input.selectAllActive ?? false);
  const propertyCount = parsePositiveInt(cancellation.propertyCount ?? input.propertyCount ?? 1, "propertyCount(부동산 수)", 1);
  const certCount = parseNonNegInt(cancellation.certCount ?? input.certCount ?? 3, "certCount(등본 통수)", 3);
  const internetCert =
    cancellation.internetCert !== undefined
      ? Boolean(cancellation.internetCert)
      : input.internetCert !== undefined
        ? Boolean(input.internetCert)
        : true;

  const address = String(registryAnalysis.titleSection?.address || "").trim();
  const shortAddr = address ? address.split(/\s+/).slice(0, 4).join(" ") : uniqueNumber;
  const fallbackTitle = `근저당말소 ${shortAddr}`;
  const draftTitle = applyMandatoryDraftPrefix(cancellation.draftTitle ?? input.draftTitle ?? root.draftTitle, fallbackTitle);

  return {
    schemaVersion: SCHEMA_VERSION,
    officeId,
    caseRef: caseRef || null,
    asOfDate,
    regType: regTypeKey,
    uniqueNumber,
    propertyCount,
    certCount,
    internetCert,
    causeType,
    causeDate,
    submitMethod,
    targetRanks,
    hasExplicitTargetRanks,
    selectAllActive,
    draftPrefix: true,
    draftTitle,
    memo: String(cancellation.memo ?? input.memo ?? "").trim(),
    registry: registryAnalysis,
    caseInput,
  };
}
