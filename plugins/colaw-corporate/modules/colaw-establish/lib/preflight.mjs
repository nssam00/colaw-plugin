// Pre-execution data collection, normalization, legal consistency verification, and auto-completion pipeline.
import { ColawEstablishError } from "./errors.mjs";
import { assessHeavyTax, normalizeSido, parseAddressRegion } from "./region-tax.mjs";
import { applyDraftPrefix, DRAFT_PREFIX, GUGUN_REQUIRED_SIDOS, validateAndNormalizeInput } from "./schema.mjs";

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
const DIRECTOR_POSITIONS = new Set(["사내이사", "사외이사", "독립이사", "기타비상무이사"]);
const ENTITY_CITIZENSHIPS = new Set(["법인", "비법인", "국가및지자체"]);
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

const DEFAULT_FALLBACK_NEWSPAPER = "한국경제신문";
const VAGUE_OBJECT_PATTERN = /^(기타|일반사업|각종\s*사업|모든\s*사업|도소매업?|서비스업?|제조업?)$/i;
const INCIDENTAL_OBJECT_PATTERN = /부대(하는|되는)?\s*사업|관련된\s*부대사업|부대사업\s*일체/;

function addIssue(list, code, field, message) {
  list.push({ code, field, message });
}

function addFix(fixes, field, action, message) {
  fixes.push({ field, action, message });
}

function stripDraftPrefix(value) {
  const s = String(value || "").trim();
  return s.startsWith(DRAFT_PREFIX) ? s.slice(DRAFT_PREFIX.length).trim() : s;
}

function isValidCalendarDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function calculateAge(birthDateStr, refDate = new Date()) {
  const [y, m, d] = birthDateStr.split("-").map(Number);
  const cy = refDate.getFullYear();
  const cm = refDate.getMonth() + 1;
  const cd = refDate.getDate();
  let age = cy - y;
  if (cm < m || (cm === m && cd < d)) age -= 1;
  return age;
}

function parseRrnDate(digits) {
  const yy = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  const genderDigit = Number(digits[6]);
  let century = null;
  if ([1, 2, 5, 6].includes(genderDigit)) century = 1900;
  else if ([3, 4, 7, 8].includes(genderDigit)) century = 2000;
  else if ([9, 0].includes(genderDigit)) century = 1800;
  if (century === null) return { valid: false, birthDate: null, genderDigit };

  const yyyy = century + yy;
  const dateStr = `${String(yyyy).padStart(4, "0")}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  return { valid: isValidCalendarDate(dateStr), birthDate: dateStr, genderDigit };
}

function parseMeetingDateTime(m, field, errors) {
  if (!m || typeof m !== "object") {
    addIssue(errors, "MEETING_REQUIRED", field, `${field} 일시 정보가 필요합니다.`);
    return null;
  }
  const startDate = String(m.startDate ?? "").trim();
  const endDate = String(m.endDate ?? "").trim();
  const sh = String(m.startHour ?? "").trim();
  const sm = String(m.startMinute ?? "").trim();
  const eh = String(m.endHour ?? "").trim();
  const em = String(m.endMinute ?? "").trim();

  let ok = true;
  if (!isValidCalendarDate(startDate)) {
    addIssue(errors, "INVALID_DATE", `${field}.startDate`, `${field}.startDate 가 유효한 YYYY-MM-DD 날짜가 아닙니다.`);
    ok = false;
  }
  if (!isValidCalendarDate(endDate)) {
    addIssue(errors, "INVALID_DATE", `${field}.endDate`, `${field}.endDate 가 유효한 YYYY-MM-DD 날짜가 아닙니다.`);
    ok = false;
  }
  const checkTwoDigit = (val, min, max, subField) => {
    if (!/^\d{1,2}$/.test(val)) {
      addIssue(errors, "INVALID_TIME", subField, `${subField} 은(는) ${min}~${max} 범위 숫자여야 합니다.`);
      ok = false;
      return null;
    }
    const n = Number(val);
    if (n < min || n > max) {
      addIssue(errors, "INVALID_TIME", subField, `${subField} 이(가) 허용 범위(${min}~${max})를 벗어났습니다.`);
      ok = false;
      return null;
    }
    return String(n).padStart(2, "0");
  };

  const nsh = checkTwoDigit(sh, 0, 23, `${field}.startHour`);
  const nsm = checkTwoDigit(sm, 0, 59, `${field}.startMinute`);
  const neh = checkTwoDigit(eh, 0, 23, `${field}.endHour`);
  const nem = checkTwoDigit(em, 0, 59, `${field}.endMinute`);

  if (!ok) return null;
  const startKey = `${startDate} ${nsh}:${nsm}`;
  const endKey = `${endDate} ${neh}:${nem}`;
  if (endKey < startKey) {
    addIssue(errors, "MEETING_TIME_ORDER", field, `${field} 종료 일시가 시작 일시보다 빠를 수 없습니다.`);
  }

  return {
    startDate,
    startHour: nsh,
    startMinute: nsm,
    endDate,
    endHour: neh,
    endMinute: nem,
  };
}

function normalizeFirmSection(rf, errors, warnings, fixes) {
  let firmStyle = rf.firmStyle ? String(rf.firmStyle).trim() : "prefix";
  if (!rf.firmStyle) {
    addFix(fixes, "foundation.firmStyle", "default", "상호 형식이 지정되지 않아 기본값 'prefix'(주식회사 앞표기)를 적용했습니다.");
  } else if (!VALID_FIRM_STYLES.has(firmStyle)) {
    addIssue(errors, "INVALID_FIRM_STYLE", "foundation.firmStyle", `foundation.firmStyle 값이 올바르지 않습니다: ${firmStyle}`);
    firmStyle = "prefix";
  }

  let cleanFirmName = stripDraftPrefix(rf.firmName).replace(/\s+/g, " ").trim();
  if (!cleanFirmName) {
    addIssue(errors, "FIRM_NAME_REQUIRED", "foundation.firmName", "상호(foundation.firmName)가 비어 있습니다.");
    return { firmStyle, firmName: "", corporationName: undefined };
  }

  if (firmStyle !== "unfixed") {
    const prefixMatch = cleanFirmName.match(/^(주식회사|\(주\)|㈜)\s*/);
    const suffixMatch = cleanFirmName.match(/\s*(주식회사|\(주\)|㈜)$/);

    if (prefixMatch && suffixMatch) {
      addIssue(
        errors,
        "FIRM_NAME_DUPLICATE_CORP_TYPE",
        "foundation.firmName",
        "상호 앞뒤 모두에 '주식회사/(주)/㈜' 표기가 중복 포함되어 있습니다. 본명만 남기거나 한쪽만 지정하세요.",
      );
    } else if (prefixMatch) {
      const stripped = cleanFirmName.slice(prefixMatch[0].length).trim();
      if (!stripped) {
        addIssue(errors, "FIRM_NAME_REQUIRED", "foundation.firmName", "회사 종류 표기 외 실제 상호 본명이 필요합니다.");
      } else {
        cleanFirmName = stripped;
        if (firmStyle !== "prefix") {
          firmStyle = "prefix";
        }
        addFix(
          fixes,
          "foundation.firmName",
          "normalize_firm_prefix",
          `상호 앞의 '${prefixMatch[1]}' 표기를 분리하고 firmStyle='prefix'로 정규화했습니다.`,
        );
      }
    } else if (suffixMatch) {
      const stripped = cleanFirmName.slice(0, cleanFirmName.length - suffixMatch[0].length).trim();
      if (!stripped) {
        addIssue(errors, "FIRM_NAME_REQUIRED", "foundation.firmName", "회사 종류 표기 외 실제 상호 본명이 필요합니다.");
      } else {
        cleanFirmName = stripped;
        if (firmStyle !== "suffix") {
          firmStyle = "suffix";
        }
        addFix(
          fixes,
          "foundation.firmName",
          "normalize_firm_suffix",
          `상호 뒤의 '${suffixMatch[1]}' 표기를 분리하고 firmStyle='suffix'로 정규화했습니다.`,
        );
      }
    }
  } else if (!cleanFirmName.includes("주식회사")) {
    addIssue(
      warnings,
      "UNFIXED_FIRM_MISSING_STOCK_CORP",
      "foundation.firmName",
      "비정형 상호(unfixed)를 선택했으나 상호에 '주식회사' 문구가 포함되어 있지 않습니다(상법 제19조 확인 필요).",
    );
  }

  const corporationName = rf.corporationName ? stripDraftPrefix(rf.corporationName).replace(/\s+/g, " ").trim() : undefined;
  return { firmStyle, firmName: cleanFirmName, corporationName };
}

function normalizeObjectSection(ro, errors, warnings, fixes) {
  if (!ro || typeof ro !== "object") {
    addIssue(errors, "OBJECT_SECTION_REQUIRED", "object", "사업목적(object) 섹션이 필요합니다.");
    return { mode: "textarea", items: [] };
  }

  const mode = ro.mode ? String(ro.mode).trim() : "textarea";
  if (mode !== "textarea" && mode !== "lines") {
    addIssue(errors, "INVALID_OBJECT_MODE", "object.mode", `object.mode 는 'textarea' 또는 'lines' 여야 합니다: ${mode}`);
  }

  const rawLines =
    typeof ro.items === "string"
      ? ro.items.split(/\r?\n/)
      : Array.isArray(ro.items)
        ? ro.items.flatMap((x) => (typeof x === "string" ? x.split(/\r?\n/) : []))
        : [];

  const cleaned = [];
  const seen = new Set();
  let numberingNormalized = false;
  let duplicatesRemoved = 0;

  for (const line of rawLines) {
    const trimmed = String(line || "").trim();
    if (!trimmed) continue;

    // Strip repeated leading numbers/bullets like "1. 1. ...", "제1호", "①", "- ".
    let body = trimmed;
    while (true) {
      const next = body.replace(/^(?:\d+\s*[.)]\s*|제\s*\d+\s*호\s*|[①-⑳]\s*|[-•·*]\s*)/, "").trim();
      if (next === body) break;
      body = next;
    }
    body = body.replace(/\s+/g, " ").trim();
    if (!body) continue;

    if (mode === "lines" && body !== trimmed) numberingNormalized = true;
    if (mode === "textarea" && body !== trimmed.replace(/^\d+\.\s*/, "")) numberingNormalized = true;

    if (seen.has(body)) {
      duplicatesRemoved += 1;
      continue;
    }
    seen.add(body);
    cleaned.push(body);
  }

  if (cleaned.length === 0) {
    addIssue(errors, "OBJECT_ITEMS_REQUIRED", "object.items", "사업목적은 최소 1개 이상 입력해야 합니다.");
    return { mode: mode === "lines" ? "lines" : "textarea", items: [] };
  }

  const incidentalIndices = [];
  cleaned.forEach((txt, idx) => {
    if (INCIDENTAL_OBJECT_PATTERN.test(txt)) incidentalIndices.push(idx);
  });

  if (incidentalIndices.length === 0) {
    cleaned.push("위 각 호에 관련된 부대사업 일체");
    addFix(fixes, "object.items", "append_incidental", "사업목적 말미에 '위 각 호에 관련된 부대사업 일체' 조항을 자동 추가했습니다.");
  } else {
    const lastIdx = incidentalIndices[incidentalIndices.length - 1];
    const incidentalText = cleaned[lastIdx];
    const rest = cleaned.filter((_, i) => !incidentalIndices.includes(i));
    if (lastIdx !== cleaned.length - 1 || incidentalIndices.length > 1) {
      cleaned.length = 0;
      cleaned.push(...rest, incidentalText);
      addFix(fixes, "object.items", "reorder_incidental", "부대사업 조항을 사업목적 마지막 항목으로 정리했습니다.");
    }
  }

  if (duplicatesRemoved > 0) {
    addFix(fixes, "object.items", "deduplicate", `중복된 사업목적 ${duplicatesRemoved}건을 제거했습니다.`);
  }
  if (numberingNormalized) {
    addFix(fixes, "object.items", "normalize_numbering", `사업목적 번호·불릿 형식을 ${mode} 모드에 맞게 정규화했습니다.`);
  }

  for (const item of cleaned) {
    if (!INCIDENTAL_OBJECT_PATTERN.test(item) && (VAGUE_OBJECT_PATTERN.test(item) || item.length <= 2)) {
      addIssue(
        warnings,
        "VAGUE_OBJECT_ITEM",
        "object.items",
        `사업목적 '${item}' 이(가) 지나치게 포괄적입니다. 등기 반려 방지를 위해 코로 목적추천 또는 한국표준산업분류 기준으로 구체화하세요.`,
      );
    }
  }

  const finalItems = mode === "lines" ? cleaned : cleaned.map((txt, idx) => `${idx + 1}. ${txt}`);
  return { mode: mode === "lines" ? "lines" : "textarea", items: finalItems };
}

function normalizePublicMethod(rawPublicMethod, sido, errors, warnings, fixes) {
  const regionLabel = sido || "서울특별시";
  if (rawPublicMethod && typeof rawPublicMethod === "object" && !Array.isArray(rawPublicMethod)) {
    const type = String(rawPublicMethod.type || "").trim();
    const region = String(rawPublicMethod.region || regionLabel).trim();
    if (type === "newspaper") {
      const newspaper = String(rawPublicMethod.newspaper || "").trim();
      if (!newspaper) {
        addIssue(errors, "PUBLIC_METHOD_REQUIRED", "baseitem.publicMethod", "신문 공고방법 객체에 newspaper(신문명)가 필요합니다.");
        return "";
      }
      const completed = `회사의 공고는 ${region}에서 발행되는 일간 ${newspaper}에 게재한다.`;
      addFix(fixes, "baseitem.publicMethod", "format_object", "공고방법 객체(신문)를 정관 표준 문구로 완성했습니다.");
      return completed;
    }
    if (type === "homepage") {
      const url = String(rawPublicMethod.url || "").trim();
      const fallback = String(rawPublicMethod.fallbackNewspaper || "").trim();
      if (!url) {
        addIssue(errors, "PUBLIC_METHOD_REQUIRED", "baseitem.publicMethod", "홈페이지 공고방법 객체에 url 이 필요합니다.");
        return "";
      }
      if (!fallback) {
        addIssue(
          errors,
          "PUBLIC_METHOD_MISSING_FALLBACK_NEWSPAPER",
          "baseitem.publicMethod",
          "홈페이지 공고 시 전산장애 대비 예비 일간신문(fallbackNewspaper) 지정이 필수입니다(상법 제289조 제3항).",
        );
        return "";
      }
      const completed = `회사의 공고는 회사의 인터넷 홈페이지(${url})에 게재한다. 다만, 전산장애 또는 그 밖의 부득이한 사유로 회사의 인터넷 홈페이지에 공고를 할 수 없는 때에는 ${region}에서 발행되는 일간 ${fallback}에 게재한다.`;
      addFix(fixes, "baseitem.publicMethod", "format_object", "공고방법 객체(홈페이지+예비 일간신문)를 정관 표준 문구로 완성했습니다.");
      return completed;
    }
    addIssue(errors, "PUBLIC_METHOD_REQUIRED", "baseitem.publicMethod", "공고방법 객체 type 은 'newspaper' 또는 'homepage' 여야 합니다.");
    return "";
  }

  const text = String(rawPublicMethod ?? "").replace(/\s+/g, " ").trim();
  if (!text) {
    addIssue(errors, "PUBLIC_METHOD_REQUIRED", "baseitem.publicMethod", "공고방법(baseitem.publicMethod)을 입력해야 합니다.");
    return "";
  }

  if (/^https?:\/\/\S+$/i.test(text)) {
    const completed = `회사의 공고는 회사의 인터넷 홈페이지(${text})에 게재한다. 다만, 전산장애 또는 그 밖의 부득이한 사유로 회사의 인터넷 홈페이지에 공고를 할 수 없는 때에는 ${regionLabel}에서 발행되는 일간 ${DEFAULT_FALLBACK_NEWSPAPER}에 게재한다.`;
    addFix(
      fixes,
      "baseitem.publicMethod",
      "complete_homepage_fallback",
      `URL만 입력되어 홈페이지 공고 및 예비 일간신문(${DEFAULT_FALLBACK_NEWSPAPER}) 문구로 완성했습니다.`,
    );
    addIssue(
      warnings,
      "PUBLIC_METHOD_DEFAULT_NEWSPAPER_USED",
      "baseitem.publicMethod",
      `예비 일간신문을 기본값(${DEFAULT_FALLBACK_NEWSPAPER})으로 채웠습니다. 정관상 다른 일간신문을 쓰려면 수정하세요.`,
    );
    return completed;
  }

  if (!/게재한다|한다\.?$/.test(text) && (/신문/.test(text) || text.length <= 20)) {
    const completed = `회사의 공고는 ${regionLabel}에서 발행되는 일간 ${text}에 게재한다.`;
    addFix(fixes, "baseitem.publicMethod", "complete_newspaper_phrase", `일간신문 명칭('${text}')을 공고방법 표준 문구로 완성했습니다.`);
    return completed;
  }

  if (/(홈페이지|인터넷|전자적\s*방법)/.test(text) && !/신문/.test(text)) {
    addIssue(
      errors,
      "PUBLIC_METHOD_MISSING_FALLBACK_NEWSPAPER",
      "baseitem.publicMethod",
      "인터넷 홈페이지 공고 시 전산장애 등에 대비한 예비 일간신문 문구가 반드시 포함되어야 합니다(상법 제289조 제3항).",
    );
  }

  return text;
}

function normalizeExecutives(rawExecs, errors, warnings, fixes) {
  if (!Array.isArray(rawExecs) || rawExecs.length === 0) {
    addIssue(errors, "NO_EXECUTIVES", "executives", "임원/발기인(executives)은 최소 1명 이상이어야 합니다.");
    return [];
  }

  const now = new Date();
  const list = [];

  for (let i = 0; i < rawExecs.length; i++) {
    const item = rawExecs[i];
    const prefix = `executives[${i}]`;
    if (!item || typeof item !== "object") {
      addIssue(errors, "INVALID_EXECUTIVE", prefix, `${prefix} 은(는) 객체여야 합니다.`);
      continue;
    }

    let sponsorRole = String(item.sponsorRole ?? "").trim();
    if (sponsorRole === "발기인아님") {
      sponsorRole = "발기인(청약인)아님";
      addFix(fixes, `${prefix}.sponsorRole`, "normalize_sponsor_role", `'발기인아님'을 코로 표준값 '발기인(청약인)아님'으로 정규화했습니다.`);
    }
    if (!VALID_SPONSORS.has(sponsorRole)) {
      addIssue(errors, "INVALID_SPONSOR_ROLE", `${prefix}.sponsorRole`, `${prefix}.sponsorRole 값이 올바르지 않습니다: ${sponsorRole || "(비어 있음)"}`);
    }

    const position = String(item.position ?? "").trim();
    if (!VALID_POSITIONS.has(position)) {
      addIssue(errors, "INVALID_POSITION", `${prefix}.position`, `${prefix}.position 값이 올바르지 않습니다: ${position || "(비어 있음)"}`);
    }
    if (sponsorRole === "발기인(청약인)아님" && position === "직책없음") {
      addIssue(errors, "NON_PROMOTER_POSITION_REQUIRED", `${prefix}.position`, `${prefix}: 비발기인 임원은 '직책없음'을 선택할 수 없습니다.`);
    }

    const name = String(item.name ?? "").trim();
    if (!name) addIssue(errors, "EXEC_NAME_REQUIRED", `${prefix}.name`, `${prefix}.name(성명)이 필요합니다.`);

    const address = String(item.address ?? "").trim();
    if (!address) addIssue(errors, "EXEC_ADDRESS_REQUIRED", `${prefix}.address`, `${prefix}.address(주소)가 필요합니다.`);

    const citizenship = item.citizenship ? String(item.citizenship).trim() : "내국인";
    if (!VALID_CITIZENSHIPS.has(citizenship)) {
      addIssue(errors, "INVALID_CITIZENSHIP", `${prefix}.citizenship`, `${prefix}.citizenship 값이 올바르지 않습니다: ${citizenship}`);
    }
    let etcCitizenship = "";
    if (citizenship === "기타외국인") {
      etcCitizenship = String(item.etcCitizenship ?? "").trim();
      if (!etcCitizenship) {
        addIssue(errors, "ETC_CITIZENSHIP_REQUIRED", `${prefix}.etcCitizenship`, `${prefix}: 기타외국인 선택 시 국적(etcCitizenship)을 입력해야 합니다.`);
      }
    }

    const idType = item.idType ? String(item.idType).trim() : "rrn";
    let formattedRrn = "";
    let birthDate = "";
    const minor = Boolean(item.minor);
    const isEntity = ENTITY_CITIZENSHIPS.has(citizenship);

    if (idType === "rrn") {
      const rawRrn = String(item.rrn ?? "").replace(/\s+/g, "");
      const digits = rawRrn.replace(/-/g, "");
      if (!/^\d{13}$/.test(digits)) {
        addIssue(
          errors,
          "INVALID_RRN_FORMAT",
          `${prefix}.rrn`,
          `${prefix}.rrn 은(는) 13자리 숫자(주민등록번호 또는 법인등록번호)여야 합니다.`,
        );
      } else if (!isEntity) {
        const parsed = parseRrnDate(digits);
        if (!parsed.valid) {
          addIssue(
            errors,
            "INVALID_RRN_DATE",
            `${prefix}.rrn`,
            `${prefix}.rrn 의 생년월일(앞 6자리) 또는 성별·세기 코드(7번째 자리)가 유효한 날짜가 아닙니다.`,
          );
        } else {
          if (citizenship === "내국인" && [5, 6, 7, 8].includes(parsed.genderDigit)) {
            addIssue(
              warnings,
              "RRN_CITIZENSHIP_MISMATCH",
              `${prefix}.citizenship`,
              `${prefix}: 외국인등록번호 형식(7번째 자리 5~8)이나 내국인으로 설정되어 있습니다.`,
            );
          }
          const age = calculateAge(parsed.birthDate, now);
          if (age < 19 && !minor) {
            addIssue(
              warnings,
              "MINOR_FLAG_CHECK",
              `${prefix}.minor`,
              `${prefix}: 만 19세 미만으로 판별되나 minor 플래그가 false 입니다(미성년자 취임·출자 시 법정대리인 동의 필요).`,
            );
          }
        }
        formattedRrn = `${digits.slice(0, 6)}-${digits.slice(6, 13)}`;
      } else {
        formattedRrn = `${digits.slice(0, 6)}-${digits.slice(6, 13)}`;
      }
    } else if (idType === "birth") {
      const rawBirth = String(item.birthDate ?? "").trim().replace(/-/g, "");
      if (!/^\d{8}$/.test(rawBirth)) {
        addIssue(
          errors,
          "INVALID_BIRTH_DATE",
          `${prefix}.birthDate`,
          `${prefix}.birthDate 은(는) YYYY-MM-DD 또는 YYYYMMDD 형식이어야 합니다.`,
        );
      } else {
        const normBirth = `${rawBirth.slice(0, 4)}-${rawBirth.slice(4, 6)}-${rawBirth.slice(6, 8)}`;
        if (!isValidCalendarDate(normBirth)) {
          addIssue(errors, "INVALID_BIRTH_DATE", `${prefix}.birthDate`, `${prefix}.birthDate 가 실제 달력 날짜가 아닙니다.`);
        } else {
          const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
          if (normBirth > todayStr) {
            addIssue(errors, "INVALID_BIRTH_DATE", `${prefix}.birthDate`, `${prefix}.birthDate 가 미래 날짜입니다.`);
          } else {
            const age = calculateAge(normBirth, now);
            if (age < 19 && !minor) {
              addIssue(
                warnings,
                "MINOR_FLAG_CHECK",
                `${prefix}.minor`,
                `${prefix}: 만 19세 미만으로 판별되나 minor 플래그가 false 입니다.`,
              );
            }
          }
          birthDate = normBirth;
        }
      }
      if (citizenship === "내국인") {
        addIssue(
          warnings,
          "DOMESTIC_BIRTH_ID_WARNING",
          `${prefix}.idType`,
          `${prefix}: 내국인 임원·발기인은 실무 등기·코로 등록 시 주민등록번호(rrn) 입력이 일반적으로 필요합니다.`,
        );
      }
    } else {
      addIssue(errors, "INVALID_ID_TYPE", `${prefix}.idType`, `${prefix}.idType 은(는) 'rrn' 또는 'birth' 여야 합니다.`);
    }

    let shares = null;
    if (item.shares && typeof item.shares === "object") {
      const parseShare = (val, subField) => {
        if (val === undefined || val === null || val === "") return 0;
        const n = Number(val);
        if (!Number.isInteger(n) || n < 0) {
          addIssue(errors, "INVALID_SHARE_COUNT", subField, `${subField} 은(는) 0 이상의 정수여야 합니다.`);
          return 0;
        }
        return n;
      };
      shares = {
        common: parseShare(item.shares.common, `${prefix}.shares.common`),
        preferred: parseShare(item.shares.preferred, `${prefix}.shares.preferred`),
        etc: parseShare(item.shares.etc, `${prefix}.shares.etc`),
      };
    }

    const hasRepUndefined = item.hasRepresentation === undefined;
    const hasRepresentation = Boolean(item.hasRepresentation);
    const jointRepresentation = Boolean(item.jointRepresentation);

    if (sponsorRole === "발기인(청약인)아님" && shares && shares.common + shares.preferred + shares.etc > 0) {
      addIssue(
        errors,
        "NON_PROMOTER_HAS_SHARES",
        `${prefix}.shares`,
        `${prefix}: '발기인(청약인)아님'은 설립 시 인수주식을 가질 수 없습니다.`,
      );
    }

    list.push({
      _hasRepUndefined: hasRepUndefined,
      sponsorRole,
      position,
      name,
      romanName: item.romanName ? String(item.romanName).trim() : "",
      idType,
      ...(idType === "birth" ? { birthDate } : { rrn: formattedRrn }),
      citizenship,
      etcCitizenship,
      address,
      hasRepresentation,
      jointRepresentation,
      minor,
      ...(shares ? { shares } : {}),
    });
  }

  return list;
}

export function runPreflight(raw, { draftPrefixOverride = undefined } = {}) {
  const errors = [];
  const warnings = [];
  const fixes = [];

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    addIssue(errors, "INVALID_ROOT", "", "입력 JSON 최상위는 객체여야 합니다.");
    return {
      ok: false,
      summary: {
        corporationName: "",
        sido: "",
        gugun: "",
        capitalTotal: null,
        totalIssuedShares: 0,
        totalAuthorizedShares: 0,
        heavyTax: false,
        errorCount: errors.length,
        warningCount: 0,
        fixCount: 0,
      },
      errors,
      warnings,
      fixes,
      taxAssessment: null,
      guidance: null,
      establishInput: null,
      normalized: null,
    };
  }

  const draftPrefix = draftPrefixOverride !== undefined ? Boolean(draftPrefixOverride) : raw.draftPrefix !== false;
  const rf = raw.foundation && typeof raw.foundation === "object" ? raw.foundation : {};
  const rb = raw.baseitem && typeof raw.baseitem === "object" ? raw.baseitem : {};
  const ra = raw.articles && typeof raw.articles === "object" ? raw.articles : {};
  const rt = raw.tax && typeof raw.tax === "object" ? raw.tax : {};

  if (!raw.foundation || typeof raw.foundation !== "object") {
    addIssue(errors, "FOUNDATION_REQUIRED", "foundation", "foundation 섹션이 필요합니다.");
  }
  if (!raw.baseitem || typeof raw.baseitem !== "object") {
    addIssue(errors, "BASEITEM_REQUIRED", "baseitem", "baseitem 섹션이 필요합니다.");
  }
  if (!raw.articles || typeof raw.articles !== "object") {
    addIssue(errors, "ARTICLES_REQUIRED", "articles", "articles 섹션이 필요합니다.");
  }

  // 1. 상호 정규화
  const firmInfo = normalizeFirmSection(rf, errors, warnings, fixes);

  // 2. 본점 주소·행정구역 추출 및 세금 중과 판별
  const officeAddress = String(rb.officeAddress ?? "").replace(/\s+/g, " ").trim();
  if (!officeAddress) {
    addIssue(errors, "OFFICE_ADDRESS_REQUIRED", "baseitem.officeAddress", "본점 주소(baseitem.officeAddress)가 필요합니다.");
  }
  const parsedRegion = parseAddressRegion(officeAddress);

  let sido = rf.sido ? normalizeSido(rf.sido) : "";
  if (rf.sido && sido !== String(rf.sido).trim()) {
    addFix(fixes, "foundation.sido", "normalize_sido", `시·도 명칭 '${String(rf.sido).trim()}'을(를) '${sido}'로 정규화했습니다.`);
  }
  if (!sido && parsedRegion.sido) {
    sido = parsedRegion.sido;
    addFix(fixes, "foundation.sido", "extract_from_address", `본점 주소에서 시·도('${sido}')를 자동 추출했습니다.`);
  } else if (sido && parsedRegion.sido && sido !== parsedRegion.sido) {
    addIssue(
      errors,
      "ADDRESS_SIDO_MISMATCH",
      "foundation.sido",
      `foundation.sido('${sido}')와 본점 주소에서 추출한 시·도('${parsedRegion.sido}')가 일치하지 않습니다.`,
    );
  }
  if (!sido) {
    addIssue(errors, "SIDO_REQUIRED", "foundation.sido", "본점 시·도(foundation.sido)가 없으며 주소에서도 추출할 수 없습니다.");
  }

  let gugun = rf.gugun ? String(rf.gugun).trim() : "";
  if (sido && GUGUN_REQUIRED_SIDOS.has(sido)) {
    if (!gugun && parsedRegion.gugun) {
      gugun = parsedRegion.gugun;
      addFix(fixes, "foundation.gugun", "extract_from_address", `본점 주소에서 시·군('${gugun}')을 자동 추출했습니다.`);
    } else if (gugun && parsedRegion.gugun && gugun !== parsedRegion.gugun) {
      addIssue(
        errors,
        "ADDRESS_GUGUN_MISMATCH",
        "foundation.gugun",
        `foundation.gugun('${gugun}')와 본점 주소에서 추출한 시·군('${parsedRegion.gugun}')이 일치하지 않습니다.`,
      );
    }
    if (!gugun) {
      addIssue(
        errors,
        "GUGUN_REQUIRED",
        "foundation.gugun",
        `본점행정구역 '${sido}' 선택 시 시·군(foundation.gugun)은 필수이며 주소에서도 추출하지 못했습니다.`,
      );
    }
  } else if (sido && gugun) {
    addFix(fixes, "foundation.gugun", "clear_unneeded_gugun", `'${sido}'는 코로 입력 시 gugun 이 비어 있어야 하므로 '${gugun}'을 비웠습니다.`);
    gugun = "";
  }

  const taxAssessment = assessHeavyTax({
    sido,
    gugun,
    sigungu: parsedRegion.sigungu,
    address: officeAddress,
  });

  let heavyTax;
  const rawHeavyTax = rt.heavyTax;
  if (rawHeavyTax === undefined || rawHeavyTax === null || rawHeavyTax === "auto") {
    if (taxAssessment.recommendedHeavyTax !== null) {
      heavyTax = taxAssessment.recommendedHeavyTax;
      addFix(
        fixes,
        "tax.heavyTax",
        "auto_assess_heavy_tax",
        `본점 소재지 기준 과밀억제권역 판별 결과에 따라 tax.heavyTax=${heavyTax} 로 자동 설정했습니다.`,
      );
    } else {
      heavyTax = false;
    }
  } else {
    heavyTax = Boolean(rawHeavyTax);
    if (taxAssessment.recommendedHeavyTax !== null && heavyTax !== taxAssessment.recommendedHeavyTax) {
      if (taxAssessment.recommendedHeavyTax) {
        addIssue(
          warnings,
          "HEAVY_TAX_MISMATCH",
          "tax.heavyTax",
          `본점 소재지(${sido}${gugun ? ` ${gugun}` : ""})는 과밀억제권역(중과 대상)으로 판별되나 tax.heavyTax=false 로 설정되어 있습니다. 중과제외 업종·산업단지 해당 여부를 확인하세요.`,
        );
      } else {
        addIssue(
          warnings,
          "HEAVY_TAX_UNNECESSARY",
          "tax.heavyTax",
          `본점 소재지(${sido}${gugun ? ` ${gugun}` : ""})는 비과밀지역으로 판별되나 tax.heavyTax=true 로 설정되어 있습니다.`,
        );
      }
    }
  }

  if (taxAssessment.needsConfirmation) {
    addIssue(warnings, "OVER_CROWDED_AREA_NEEDS_CONFIRMATION", "tax.heavyTax", taxAssessment.reason);
  }

  // 3. 자본금·주식 정합성
  const stockIssueMethod = rf.stockIssueMethod ? String(rf.stockIssueMethod).trim() : "par";
  if (!VALID_STOCK_METHODS.has(stockIssueMethod)) {
    addIssue(errors, "INVALID_STOCK_ISSUE_METHOD", "foundation.stockIssueMethod", `foundation.stockIssueMethod 오류: ${stockIssueMethod}`);
  }

  let parValue = 0;
  if (stockIssueMethod === "par") {
    const pv = Number(rb.parValue);
    if (!Number.isInteger(pv) || pv <= 0) {
      addIssue(errors, "INVALID_PAR_VALUE", "baseitem.parValue", "액면가(baseitem.parValue)는 1 이상의 정수여야 합니다.");
    } else {
      parValue = pv;
      if (parValue < 100) {
        addIssue(errors, "PAR_VALUE_MIN_100", "baseitem.parValue", `1주의 금액(parValue=${parValue}원)은 상법 제329조 제3항에 따라 100원 이상이어야 합니다.`);
      }
    }
  }

  const sharesMissingAll =
    rb.commonShares === undefined && rb.preferredShares === undefined && rb.etcShares === undefined;
  const givenCapitalRaw = rb.capitalTotal ?? raw.capitalTotal;
  const hasGivenCapital = givenCapitalRaw !== undefined && givenCapitalRaw !== null && givenCapitalRaw !== "";

  let commonShares = 0;
  let preferredShares = 0;
  let etcShares = 0;

  if (sharesMissingAll && stockIssueMethod === "par" && parValue > 0 && hasGivenCapital) {
    const cap = Number(givenCapitalRaw);
    if (!Number.isInteger(cap) || cap <= 0) {
      addIssue(errors, "INVALID_CAPITAL_TOTAL", "baseitem.capitalTotal", "자본총액(capitalTotal)은 1 이상의 정수여야 합니다.");
    } else if (cap % parValue !== 0) {
      addIssue(
        errors,
        "CAPITAL_NOT_DIVISIBLE",
        "baseitem.capitalTotal",
        `자본총액(${cap})이 1주 액면가(${parValue})로 나누어떨어지지 않습니다.`,
      );
    } else {
      commonShares = cap / parValue;
      addFix(
        fixes,
        "baseitem.commonShares",
        "derive_shares_from_capital",
        `자본총액(${cap}) / 액면가(${parValue})로부터 보통주 ${commonShares}주를 자동 산출했습니다.`,
      );
    }
  } else {
    const parseNonNeg = (val, field) => {
      if (val === undefined || val === null || val === "") return 0;
      const n = Number(val);
      if (!Number.isInteger(n) || n < 0) {
        addIssue(errors, "INVALID_SHARE_COUNT", field, `${field} 은(는) 0 이상의 정수여야 합니다.`);
        return 0;
      }
      return n;
    };
    commonShares = parseNonNeg(rb.commonShares, "baseitem.commonShares");
    preferredShares = parseNonNeg(rb.preferredShares, "baseitem.preferredShares");
    etcShares = parseNonNeg(rb.etcShares, "baseitem.etcShares");
  }

  const totalIssuedShares = commonShares + preferredShares + etcShares;
  if (totalIssuedShares <= 0) {
    addIssue(errors, "NO_ISSUED_SHARES", "baseitem.commonShares", "설립 시 발행주식총수(보통·우선·기타 합계)는 최소 1주 이상이어야 합니다.");
  }

  if (rb.totalIssuedShares !== undefined && rb.totalIssuedShares !== null && rb.totalIssuedShares !== "") {
    const givenIssued = Number(rb.totalIssuedShares);
    if (!Number.isInteger(givenIssued) || givenIssued !== totalIssuedShares) {
      addIssue(
        errors,
        "SHARES_TOTAL_MISMATCH",
        "baseitem.totalIssuedShares",
        `입력된 totalIssuedShares(${rb.totalIssuedShares})와 보통·우선·기타 주식 합계(${totalIssuedShares})가 일치하지 않습니다.`,
      );
    }
  }

  const computedCapitalTotal = stockIssueMethod === "par" && parValue > 0 ? parValue * totalIssuedShares : null;
  if (stockIssueMethod === "par" && hasGivenCapital && computedCapitalTotal !== null) {
    const givenCap = Number(givenCapitalRaw);
    if (!Number.isFinite(givenCap) || givenCap !== computedCapitalTotal) {
      addIssue(
        errors,
        "CAPITAL_MISMATCH",
        "baseitem.capitalTotal",
        `입력된 자본총액(${givenCap})과 '1주 액면가(${parValue}) × 발행주식총수(${totalIssuedShares}) = ${computedCapitalTotal}'이 일치하지 않습니다.`,
      );
    }
  }

  const etcShareName = etcShares > 0 ? String(rb.etcShareName ?? "").trim() : "";
  if (etcShares > 0 && !etcShareName) {
    addIssue(errors, "ETC_SHARE_NAME_REQUIRED", "baseitem.etcShareName", "기타주식 수량이 1주 이상이면 etcShareName 이 필수입니다.");
  }

  const totalAuthorizedShares = Number(rb.totalAuthorizedShares);
  if (!Number.isInteger(totalAuthorizedShares) || totalAuthorizedShares <= 0) {
    addIssue(errors, "INVALID_AUTHORIZED_SHARES", "baseitem.totalAuthorizedShares", "발행할 주식의 총수(totalAuthorizedShares)는 1 이상의 정수여야 합니다.");
  } else if (totalIssuedShares > totalAuthorizedShares) {
    addIssue(
      errors,
      "AUTHORIZED_SHARES_LT_ISSUED",
      "baseitem.totalAuthorizedShares",
      `설립 시 발행주식총수(${totalIssuedShares})가 발행할 주식의 총수(${totalAuthorizedShares})보다 많을 수 없습니다.`,
    );
  }

  // 4. 임원/발기인 정규화 및 주식 배정 검증
  const executives = normalizeExecutives(raw.executives, errors, warnings, fixes);
  const promoters = executives.filter((e) => e.sponsorRole !== "발기인(청약인)아님");
  if (executives.length > 0 && promoters.length === 0) {
    addIssue(errors, "NO_PROMOTER", "executives", "최소 1명의 발기인(발기인대표 또는 발기인)이 필요합니다.");
  }

  if (promoters.length === 1 && !promoters[0].shares && totalIssuedShares > 0) {
    promoters[0].shares = { common: commonShares, preferred: preferredShares, etc: etcShares };
    addFix(fixes, "executives[0].shares", "assign_single_promoter_shares", "단독 발기인에게 전체 발행주식수를 자동 배정했습니다.");
  } else if (promoters.length >= 2 && promoters.some((p) => !p.shares)) {
    addIssue(errors, "PROMOTER_SHARES_MISSING", "executives", "발기인이 2명 이상이면 모든 발기인에게 인수주식수(shares)를 지정해야 합니다.");
  }

  if (promoters.length > 0 && promoters.every((p) => p.shares != null)) {
    promoters.forEach((p, idx) => {
      const pSum = p.shares.common + p.shares.preferred + p.shares.etc;
      if (pSum <= 0) {
        addIssue(
          errors,
          "PROMOTER_ZERO_SHARES",
          `executives`,
          `발기인 '${p.name || `#${idx + 1}`}'은(는) 상법 제293조에 따라 최소 1주 이상을 인수해야 합니다.`,
        );
      }
    });
    const sumCommon = promoters.reduce((acc, p) => acc + p.shares.common, 0);
    const sumPref = promoters.reduce((acc, p) => acc + p.shares.preferred, 0);
    const sumEtc = promoters.reduce((acc, p) => acc + p.shares.etc, 0);
    if (totalIssuedShares > 0 && (sumCommon !== commonShares || sumPref !== preferredShares || sumEtc !== etcShares)) {
      addIssue(
        errors,
        "PROMOTER_SHARES_MISMATCH",
        "executives",
        `발기인 인수주식 합계(보통 ${sumCommon}, 우선 ${sumPref}, 기타 ${sumEtc})가 발행주식총수(보통 ${commonShares}, 우선 ${preferredShares}, 기타 ${etcShares})와 일치하지 않습니다.`,
      );
    }
  }

  const promoterRepCount = promoters.filter((p) => p.sponsorRole === "발기인대표").length;
  if (promoters.length > 0 && promoterRepCount !== 1) {
    addIssue(
      warnings,
      "PROMOTER_REP_CHECK",
      "executives",
      promoterRepCount === 0
        ? "발기인 중 '발기인대표'가 지정되어 있지 않습니다."
        : `발기인대표가 ${promoterRepCount}명 지정되어 있습니다. 통상 1명을 지정합니다.`,
    );
  }

  // 5. 지배구조 정합성 & 조사보고자 검증
  const directors = executives.filter((e) => DIRECTOR_POSITIONS.has(e.position));
  const directorCount = directors.length;
  const auditorCount = executives.filter((e) => e.position === "감사").length;

  if (executives.length > 0 && directorCount === 0) {
    addIssue(errors, "NO_DIRECTOR", "executives", "최소 1명 이상의 이사(사내이사·사외이사·독립이사·기타비상무이사)가 필요합니다.");
  }

  let capitalScale = rf.capitalScale ? String(rf.capitalScale).trim() : "";
  if (!capitalScale) {
    capitalScale =
      computedCapitalTotal !== null && computedCapitalTotal >= 1_000_000_000
        ? "over10eok_min3"
        : directorCount >= 3
          ? "under10eok_min3"
          : "under10eok_max2";
    addFix(
      fixes,
      "foundation.capitalScale",
      "infer_capital_scale",
      `자본총액과 이사 수(${directorCount}명)를 기준으로 capitalScale='${capitalScale}'을 자동 판별했습니다.`,
    );
  } else if (!VALID_CAPITAL_SCALES.has(capitalScale)) {
    addIssue(errors, "INVALID_CAPITAL_SCALE", "foundation.capitalScale", `foundation.capitalScale 오류: ${capitalScale}`);
  } else if (computedCapitalTotal !== null) {
    if (computedCapitalTotal >= 1_000_000_000 && capitalScale !== "over10eok_min3") {
      addIssue(
        errors,
        "CAPITAL_SCALE_MISMATCH",
        "foundation.capitalScale",
        `자본총액(${computedCapitalTotal.toLocaleString()}원)이 10억 원 이상이므로 capitalScale 은 'over10eok_min3' 이어야 합니다.`,
      );
    } else if (computedCapitalTotal < 1_000_000_000 && capitalScale === "over10eok_min3") {
      addIssue(
        errors,
        "CAPITAL_SCALE_MISMATCH",
        "foundation.capitalScale",
        `자본총액(${computedCapitalTotal.toLocaleString()}원)이 10억 원 미만이므로 'over10eok_min3' 을 선택할 수 없습니다.`,
      );
    }
  }

  if (executives.length > 0 && directorCount > 0) {
    if (capitalScale === "under10eok_max2" && directorCount > 2) {
      addIssue(
        errors,
        "DIRECTOR_COUNT_MISMATCH",
        "foundation.capitalScale",
        `capitalScale='under10eok_max2' 는 이사가 1~2명이어야 하나 현재 ${directorCount}명입니다('under10eok_min3' 사용 필요).`,
      );
    } else if ((capitalScale === "under10eok_min3" || capitalScale === "over10eok_min3") && directorCount < 3) {
      addIssue(
        errors,
        "DIRECTOR_COUNT_MISMATCH",
        "foundation.capitalScale",
        `capitalScale='${capitalScale}' 은 이사가 3명 이상이어야 하나 현재 ${directorCount}명입니다.`,
      );
    }
  }

  const auditSystem = rf.auditSystem ? String(rf.auditSystem).trim() : "auditor";
  if (!VALID_AUDIT_SYSTEMS.has(auditSystem)) {
    addIssue(errors, "INVALID_AUDIT_SYSTEM", "foundation.auditSystem", `foundation.auditSystem 오류: ${auditSystem}`);
  } else {
    if ((capitalScale === "over10eok_min3" || (computedCapitalTotal !== null && computedCapitalTotal >= 1_000_000_000)) && auditSystem === "none") {
      addIssue(errors, "AUDIT_REQUIRED_OVER_10EOK", "foundation.auditSystem", "자본금 10억 원 이상에서는 감사없음(none)을 선택할 수 없습니다.");
    }
    if (auditSystem === "auditor" && executives.length > 0 && auditorCount === 0) {
      addIssue(errors, "AUDITOR_MISSING", "executives", "감사제도(auditor) 선택 시 '감사' 직책 임원이 최소 1명 필요합니다.");
    }
    if (auditSystem === "none" && auditorCount > 0) {
      addIssue(errors, "AUDITOR_CONFLICT_WITH_NONE", "foundation.auditSystem", "감사없음(none)을 선택했으나 임원 목록에 감사가 포함되어 있습니다.");
    }
    if (auditSystem === "audit_committee") {
      if (capitalScale === "under10eok_max2" || (executives.length > 0 && directorCount < 3)) {
        addIssue(errors, "AUDIT_COMMITTEE_REQUIRES_BOARD", "foundation.auditSystem", "감사위원회(audit_committee)는 이사가 3명 이상인 이사회 구성 시에만 선택할 수 있습니다.");
      }
      if (auditorCount > 0) {
        addIssue(errors, "AUDITOR_CONFLICT_WITH_COMMITTEE", "executives", "감사위원회 선택 시 별도 감사(auditor)를 선임할 수 없습니다.");
      }
    }
  }

  const executiveOfficer = Boolean(rf.executiveOfficer);
  if (executiveOfficer && capitalScale === "under10eok_max2") {
    addIssue(errors, "EXEC_OFFICER_REQUIRES_BOARD", "foundation.executiveOfficer", "집행임원 제도는 이사가 3명 이상인 경우에만 설정할 수 있습니다.");
  }

  let representativeType = rf.representativeType ? String(rf.representativeType).trim() : "";
  if (!representativeType) {
    representativeType = executiveOfficer
      ? "chief_exec"
      : directorCount >= 3 || capitalScale !== "under10eok_max2"
        ? "ceo"
        : "inside_director";
    addFix(
      fixes,
      "foundation.representativeType",
      "infer_representative_type",
      `지배구조 조건에 맞춰 representativeType='${representativeType}'을 자동 설정했습니다.`,
    );
  } else if (!VALID_REPRESENTATIVES.has(representativeType)) {
    addIssue(errors, "INVALID_REPRESENTATIVE_TYPE", "foundation.representativeType", `foundation.representativeType 오류: ${representativeType}`);
  } else if (executiveOfficer) {
    if (representativeType !== "chief_exec" && representativeType !== "exec") {
      addIssue(
        errors,
        "REPRESENTATIVE_MISMATCH",
        "foundation.representativeType",
        "집행임원(executiveOfficer=true) 선택 시 representativeType 은 'chief_exec' 또는 'exec' 여야 합니다.",
      );
    }
  } else {
    if (representativeType !== "ceo" && representativeType !== "inside_director") {
      addIssue(
        errors,
        "REPRESENTATIVE_MISMATCH",
        "foundation.representativeType",
        "집행임원 미도입 시 representativeType 은 'ceo'(대표이사) 또는 'inside_director'(사내이사)여야 합니다.",
      );
    } else if (directorCount === 1 && representativeType === "ceo") {
      addIssue(
        errors,
        "SINGLE_DIRECTOR_NO_CEO",
        "foundation.representativeType",
        "이사가 1명인 소규모 회사에서는 대표이사(ceo) 대신 사내이사(inside_director)를 선택해야 합니다.",
      );
    } else if ((directorCount >= 3 || capitalScale !== "under10eok_max2") && representativeType === "inside_director") {
      addIssue(
        errors,
        "BOARD_REQUIRES_CEO",
        "foundation.representativeType",
        "이사 3인 이상(이사회 구성)에서는 대표이사(ceo)를 선택해야 합니다.",
      );
    }
  }

  if (directors.length === 1 && directors[0]._hasRepUndefined) {
    directors[0].hasRepresentation = true;
    addFix(fixes, "executives[0].hasRepresentation", "default_single_director_rep", "단독 이사의 대표권(hasRepresentation)을 true로 자동 설정했습니다.");
  }

  for (let i = 0; i < executives.length; i++) {
    const e = executives[i];
    if (!DIRECTOR_POSITIONS.has(e.position) && (e.hasRepresentation || e.jointRepresentation)) {
      addIssue(
        errors,
        "NON_DIRECTOR_REPRESENTATION",
        `executives[${i}]`,
        `이사가 아닌 직책(${e.position})에 대표권 또는 공동대표권을 부여할 수 없습니다.`,
      );
    }
    if (e.jointRepresentation && !e.hasRepresentation) {
      addIssue(
        errors,
        "JOINT_REP_INVALID",
        `executives[${i}].jointRepresentation`,
        "공동대표(jointRepresentation=true) 선택 시 hasRepresentation 도 true 여야 합니다.",
      );
    }
  }
  const repDirectors = directors.filter((d) => d.hasRepresentation);
  const jointRepDirectors = directors.filter((d) => d.jointRepresentation);
  if (directors.length > 0 && repDirectors.length === 0) {
    addIssue(errors, "NO_REPRESENTATIVE_DIRECTOR", "executives", "최소 1명의 이사가 대표권(hasRepresentation=true)을 가져야 합니다.");
  }
  if (jointRepDirectors.length === 1) {
    addIssue(errors, "JOINT_REP_INVALID", "executives", "공동대표는 2명 이상 지정되어야 합니다(현재 1명만 jointRepresentation=true).");
  }

  // 조사보고자 검증
  const establishForm = rf.establishForm ? String(rf.establishForm).trim() : "promoter";
  if (!VALID_ESTABLISH_FORMS.has(establishForm)) {
    addIssue(errors, "INVALID_ESTABLISH_FORM", "foundation.establishForm", `foundation.establishForm 오류: ${establishForm}`);
  }

  const invRaw = ra.investigator && typeof ra.investigator === "object" ? ra.investigator : { type: "officer" };
  const invType = invRaw.type ? String(invRaw.type).trim() : "officer";
  let investigator = { type: "officer", notaryName: "", notaryAddress: "" };
  const nonPromoterOfficers = executives.filter(
    (e) => e.sponsorRole === "발기인(청약인)아님" && (DIRECTOR_POSITIONS.has(e.position) || e.position === "감사"),
  );

  if (invType !== "officer" && invType !== "notary") {
    addIssue(errors, "INVALID_INVESTIGATOR_TYPE", "articles.investigator.type", "articles.investigator.type 은 'officer' 또는 'notary' 여야 합니다.");
  } else if (invType === "officer") {
    if (establishForm === "promoter" && executives.length > 0 && nonPromoterOfficers.length === 0) {
      addIssue(
        errors,
        "INVESTIGATOR_MISSING",
        "articles.investigator",
        "발기설립 시 상법 제298조에 따른 설립경과 조사보고자(발기인이 아닌 이사/감사) 또는 공증인(investigator.type='notary')이 필요합니다.",
      );
    }
  } else {
    const notaryName = String(invRaw.notaryName ?? "").trim();
    const notaryAddress = String(invRaw.notaryAddress ?? "").trim();
    if (!notaryName || !notaryAddress) {
      addIssue(
        errors,
        "INVESTIGATOR_NOTARY_INCOMPLETE",
        "articles.investigator",
        "공증인 조사보고(investigator.type='notary') 선택 시 notaryName 과 notaryAddress 가 모두 필요합니다.",
      );
    }
    if (nonPromoterOfficers.length > 0) {
      addIssue(
        warnings,
        "NOTARY_DELETES_NON_PROMOTER_OFFICERS",
        "articles.investigator.type",
        "코로 5단계에서 공증인 조사보고(nonnotarycheck)를 선택하면 기존 '발기인(청약인)아님' 이사·감사가 삭제 처리될 수 있으니 유의하세요.",
      );
    }
    investigator = { type: "notary", notaryName, notaryAddress };
  }

  // 6. 사업목적·공고방법·정관·일정·잔고증명서 검증
  const objectSection = normalizeObjectSection(raw.object, errors, warnings, fixes);
  const publicMethod = normalizePublicMethod(rb.publicMethod, sido, errors, warnings, fixes);

  const settlementMonth = ra.settlementMonth === undefined ? 12 : Number(ra.settlementMonth);
  if (!VALID_SETTLEMENT_MONTHS.has(settlementMonth)) {
    addIssue(errors, "INVALID_SETTLEMENT_MONTH", "articles.settlementMonth", "결산월(articles.settlementMonth)은 12, 9, 6, 3 중 하나여야 합니다.");
  }

  const notary = Boolean(ra.notary);
  const needsMandatoryNotary =
    (computedCapitalTotal !== null && computedCapitalTotal >= 1_000_000_000) || establishForm === "subscription";
  if (needsMandatoryNotary && !notary) {
    addIssue(
      errors,
      "ARTICLES_NOTARY_REQUIRED",
      "articles.notary",
      "자본금 10억 원 이상 또는 모집설립에서는 정관 공증(articles.notary=true)이 필수입니다(상법 제292조).",
    );
  }
  const notaryOffice = notary ? String(ra.notaryOffice ?? "").trim() : "";
  const notaryDate = notary ? String(ra.notaryDate ?? "").trim() : "";
  if (notary) {
    if (!notaryOffice) addIssue(errors, "NOTARY_OFFICE_REQUIRED", "articles.notaryOffice", "정관 공증 시 공증사무소(notaryOffice)가 필요합니다.");
    if (!isValidCalendarDate(notaryDate)) {
      addIssue(errors, "INVALID_DATE", "articles.notaryDate", "정관 공증일(notaryDate)은 유효한 YYYY-MM-DD 날짜여야 합니다.");
    }
  }

  const paymentBank = String(ra.paymentBank ?? "").trim();
  const paymentBranch = String(ra.paymentBranch ?? "").trim();
  const paymentCompleteDate = String(ra.paymentCompleteDate ?? "").trim();
  if (!paymentBank) addIssue(errors, "PAYMENT_BANK_REQUIRED", "articles.paymentBank", "주금납입 은행(articles.paymentBank)이 필요합니다.");
  if (!paymentBranch) addIssue(errors, "PAYMENT_BRANCH_REQUIRED", "articles.paymentBranch", "주금납입 지점(articles.paymentBranch)이 필요합니다.");
  if (!isValidCalendarDate(paymentCompleteDate)) {
    addIssue(errors, "INVALID_DATE", "articles.paymentCompleteDate", "주금납입 완료일(articles.paymentCompleteDate)은 유효한 YYYY-MM-DD 날짜여야 합니다.");
  }

  const canUseBalanceCert =
    establishForm === "promoter" && computedCapitalTotal !== null && computedCapitalTotal < 1_000_000_000;
  let balanceCertificate;
  if (ra.balanceCertificate === undefined) {
    balanceCertificate = canUseBalanceCert;
    addFix(
      fixes,
      "articles.balanceCertificate",
      "auto_balance_certificate",
      `10억 미만 발기설립 여부에 따라 잔고증명서 대체(balanceCertificate=${balanceCertificate})를 자동 설정했습니다.`,
    );
  } else {
    balanceCertificate = Boolean(ra.balanceCertificate);
    if (balanceCertificate && !canUseBalanceCert) {
      addIssue(
        errors,
        "BALANCE_CERTIFICATE_NOT_ALLOWED",
        "articles.balanceCertificate",
        "잔고증명서 대체는 자본금 10억 원 미만 발기설립(promoter)에서만 가능합니다(상법 제295조 제1항).",
      );
    }
  }

  const generalMeeting = parseMeetingDateTime(ra.generalMeeting, "articles.generalMeeting", errors);
  const boardMeeting = ra.boardMeeting ? parseMeetingDateTime(ra.boardMeeting, "articles.boardMeeting", errors) : null;
  if (directorCount >= 3 && !boardMeeting) {
    addIssue(
      warnings,
      "BOARD_MEETING_RECOMMENDED",
      "articles.boardMeeting",
      "이사가 3명 이상(이사회 구성)인 경우 대표이사 선임을 위한 창립 이사회 의사록 일시(articles.boardMeeting) 입력이 권장됩니다.",
    );
  }
  if (isValidCalendarDate(paymentCompleteDate) && generalMeeting && paymentCompleteDate > generalMeeting.endDate) {
    addIssue(
      warnings,
      "PAYMENT_AFTER_MEETING",
      "articles.paymentCompleteDate",
      "주금납입 완료일이 발기인총회 종료일보다 늦습니다. 납입·총회 일자를 확인하세요.",
    );
  }

  // 대리인 검증
  const rawAgent = rf.agent && typeof rf.agent === "object" ? rf.agent : { sameAsCompany: true };
  const sameAsCompany = rawAgent.sameAsCompany === undefined ? true : Boolean(rawAgent.sameAsCompany);
  let agent = { sameAsCompany };
  if (!sameAsCompany) {
    const agentType = rawAgent.type ? String(rawAgent.type).trim() : "lawyer";
    if (!VALID_AGENT_TYPES.has(agentType)) {
      addIssue(errors, "INVALID_AGENT_TYPE", "foundation.agent.type", `foundation.agent.type 오류: ${agentType}`);
    }
    const agentName = String(rawAgent.name ?? "").trim();
    if (!agentName) addIssue(errors, "AGENT_NAME_REQUIRED", "foundation.agent.name", "대리인 성명(foundation.agent.name)이 필요합니다.");
    const residentNumber = rawAgent.residentNumber ? String(rawAgent.residentNumber).trim() : "";
    if (residentNumber && !/^\d{13}$/.test(residentNumber.replace(/[\s-]/g, ""))) {
      addIssue(errors, "INVALID_AGENT_RRN", "foundation.agent.residentNumber", "대리인 주민등록번호는 13자리 숫자여야 합니다.");
    }
    agent = {
      sameAsCompany: false,
      type: agentType,
      name: agentName,
      residentNumber,
      tel: rawAgent.tel ? String(rawAgent.tel).trim() : "",
      fax: rawAgent.fax ? String(rawAgent.fax).trim() : "",
      email: rawAgent.email ? String(rawAgent.email).trim() : "",
      zip: rawAgent.zip ? String(rawAgent.zip).trim() : "",
      address: rawAgent.address ? String(rawAgent.address).trim() : "",
    };
  }

  // 상호 중복 확인 안내 (항상 포함)
  const jurisdiction = gugun ? `${sido} ${gugun}` : sido || "관할 등기소";
  const duplicateNameCheck = {
    url: "https://www.iros.go.kr",
    jurisdiction,
    searchKeyword: firmInfo.firmName,
    note: `인터넷등기소(iros.go.kr) 법인 상호검색에서 '${jurisdiction}' 관할 내 동일·유사 상호('${firmInfo.firmName}') 여부를 사전 확인하세요.`,
  };
  addIssue(
    warnings,
    "DUPLICATE_NAME_CHECK_REQUIRED",
    "foundation.firmName",
    duplicateNameCheck.note,
  );

  // 7. 1단계 입력 JSON 조립
  const cleanExecutives = executives.map(({ _hasRepUndefined, ...rest }) => rest);
  let attachDocs = undefined;
  if (Array.isArray(rt.attachDocs)) {
    attachDocs = rt.attachDocs.map((d, i) => {
      const docName = String(d?.name ?? "").trim();
      const docCount = Number(d?.count ?? 1);
      if (!docName) addIssue(errors, "ATTACH_DOC_NAME_REQUIRED", `tax.attachDocs[${i}].name`, "첨부서면 이름이 필요합니다.");
      if (!Number.isInteger(docCount) || docCount <= 0) {
        addIssue(errors, "INVALID_ATTACH_DOC_COUNT", `tax.attachDocs[${i}].count`, "첨부서면 통수는 1 이상의 정수여야 합니다.");
      }
      return { name: docName, count: docCount };
    });
  }

  const establishInput = {
    draftPrefix,
    foundation: {
      firmStyle: firmInfo.firmStyle,
      firmName: firmInfo.firmName,
      ...(firmInfo.corporationName ? { corporationName: firmInfo.corporationName } : {}),
      sido,
      gugun,
      branchInstall: Boolean(rf.branchInstall),
      establishForm,
      capitalScale,
      auditSystem,
      executiveOfficer,
      representativeType,
      stockIssueMethod,
      stockOption: Boolean(rf.stockOption),
      stockTransferRestriction: Boolean(rf.stockTransferRestriction),
      managerSystem: Boolean(rf.managerSystem),
      existPeriod: Boolean(rf.existPeriod),
      dissolutionReason: Boolean(rf.dissolutionReason),
      agent,
    },
    baseitem: {
      romanName: rb.romanName ? String(rb.romanName).trim() : "",
      officeAddress,
      registry: rb.registry ? String(rb.registry).trim() : "",
      publicMethod,
      parValue,
      totalAuthorizedShares,
      commonShares,
      preferredShares,
      etcShares,
      ...(etcShares > 0 ? { etcShareName } : {}),
    },
    object: objectSection,
    executives: cleanExecutives,
    articles: {
      settlementMonth,
      notary,
      ...(notary ? { notaryOffice, notaryDate } : {}),
      officerPayClause: Boolean(ra.officerPayClause),
      paymentBank,
      paymentBranch,
      paymentCompleteDate,
      balanceCertificate,
      ...(generalMeeting ? { generalMeeting } : {}),
      ...(boardMeeting ? { boardMeeting } : {}),
      investigator,
    },
    tax: {
      heavyTax,
      registApplicantTaxBankNumber: rt.registApplicantTaxBankNumber ? String(rt.registApplicantTaxBankNumber).trim() : "",
      ...(attachDocs ? { attachDocs } : {}),
    },
  };

  let normalized = null;
  if (errors.length === 0) {
    try {
      normalized = validateAndNormalizeInput(establishInput, { draftPrefixOverride });
    } catch (e) {
      const field = e instanceof ColawEstablishError ? e.details?.field || "" : "";
      addIssue(errors, "SCHEMA_VALIDATION_FAILED", field, e.message);
    }
  }

  const displayFirm = applyDraftPrefix(firmInfo.firmName, firmInfo.corporationName, firmInfo.firmStyle, draftPrefix);

  return {
    ok: errors.length === 0,
    summary: {
      corporationName: normalized ? normalized.foundation.corporationName : displayFirm.corporationName,
      sido,
      gugun,
      capitalTotal: computedCapitalTotal,
      totalIssuedShares,
      totalAuthorizedShares: Number.isInteger(totalAuthorizedShares) ? totalAuthorizedShares : 0,
      heavyTax,
      errorCount: errors.length,
      warningCount: warnings.length,
      fixCount: fixes.length,
    },
    errors,
    warnings,
    fixes,
    taxAssessment,
    guidance: {
      duplicateNameCheck,
      objectRecommendationNote:
        "사업목적이 모호하거나 한국표준산업분류와 맞지 않을 경우 코로 3단계 화면의 목적추천 기능이나 등기예규를 참고해 구체화하세요.",
      heavyTaxExemptionNote: taxAssessment.exemptionNote || "",
    },
    establishInput,
    normalized,
  };
}
