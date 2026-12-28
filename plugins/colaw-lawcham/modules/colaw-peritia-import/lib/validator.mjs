// Full validator for corp.officer.colaw_exchange@v1 (parity port of RAG-15274 validate.go)
// plus receiver-side deferred/missing/basis-hold classification that always blocks auto-apply.
import { computePayloadSha256 } from "./canonical.mjs";

export const SCHEMA_ID = "corp.officer.colaw_exchange@v1";
export const CURRENT_SCHEMA_VERSION = "1.0.0";
export const MIN_COMPATIBLE_VERSION = "1.0.0";
export const TRANSFER_MODE_MANUAL_EXPORT_ONLY = "manual_export_only";
export const PLACEHOLDER_MERGE_POLICY_LOCAL_ONLY = "local_merge_only";
export const VERIFICATION_STATUS_VERIFIED = "verified";

// Violation codes (matches RAG-15274 types.go)
export const CODE_INVALID_JSON = "invalid_json";
export const CODE_UNSUPPORTED_SCHEMA = "unsupported_schema";
export const CODE_LEGACY_VERSION = "legacy_version";
export const CODE_INCOMPATIBLE_VERSION = "incompatible_version";
export const CODE_CHECKSUM_MISMATCH = "checksum_mismatch";
export const CODE_READ_ONLY_VIOLATION = "read_only_violation";
export const CODE_FORBIDDEN_KEY = "forbidden_key";
export const CODE_PII_SECRET_LEAK = "pii_secret_leak";
export const CODE_PII_RRN_OR_CORP_REG = "pii_rrn_or_corp_reg";
export const CODE_PII_BIZ_REG = "pii_biz_reg";
export const CODE_PII_PHONE = "pii_phone";
export const CODE_PII_EMAIL = "pii_email";
export const CODE_PII_ADDRESS = "pii_address";
export const CODE_PII_REAL_NAME = "pii_real_name";
export const CODE_CASE_NUMBER_DETECTED = "case_number_detected";
export const CODE_RAW_ATTACHMENT_DETECTED = "raw_attachment_detected";
export const CODE_MISSING_REQUIRED_FIELD = "missing_required_field";
export const CODE_INVALID_TOKEN = "invalid_token";
export const CODE_INVALID_PLACEHOLDER = "invalid_placeholder";
export const CODE_UNVERIFIED_LEGAL_BASIS = "unverified_legal_basis";
export const CODE_INVALID_REFERENCE = "invalid_reference";
export const CODE_INVALID_DATE = "invalid_date";
export const CODE_CASE_REF_MISMATCH = "case_ref_mismatch";

// Warning codes (matches RAG-15274 + receiver basis_hold_detected)
export const WARN_STATUS_DEFERRED = "status_deferred";
export const WARN_MISSING_BASE_DATE = "missing_base_date";
export const WARN_MISSING_DOCUMENTS = "missing_documents";
export const WARN_HOLD_REASONS_PRESENT = "hold_reasons_present";
export const WARN_UNCONFIRMED_FACTS = "unconfirmed_facts";
export const WARN_BASIS_HOLD_DETECTED = "basis_hold_detected";

export const FORBIDDEN_PII_KEYS = new Set([
  "name",
  "real_name",
  "officer_name",
  "company_name",
  "person_name",
  "full_name",
  "rrn",
  "resident_no",
  "resident_reg_no",
  "jumin",
  "jumin_no",
  "corp_reg_no",
  "biz_reg_no",
  "phone",
  "mobile",
  "tel",
  "telephone",
  "email",
  "address",
  "street_address",
  "detail_address",
  "birth_date",
  "birthdate",
  "aply_no",
  "case_id",
  "raw_case_id",
  "case_no",
  "case_number",
  "docket_no",
]);

export const FORBIDDEN_ATTACHMENT_KEYS = new Set([
  "attachment",
  "attachments",
  "raw_attachment",
  "raw_attachments",
  "file_data",
  "file_bytes",
  "file_content",
  "file_path",
  "filepath",
  "file_name",
  "filename",
  "original_filename",
  "raw_file",
  "base64",
  "content_base64",
  "blob",
  "pdf_base64",
  "hwpx_base64",
  "doc_bytes",
]);

export const VALID_DOC_KINDS = new Set([
  "convocation_notice",
  "notice_waiver_consent",
  "shareholders_minutes",
  "written_resolution",
  "board_minutes",
  "notarization_pack",
  "acceptance_letter",
  "officer_seal_cert",
  "power_of_attorney",
  "registry_application",
  "attachment_checklist",
  "articles_copy",
  "shareholder_list",
  "registration_tax_receipt",
]);

export const VALID_ISSUE_IDS = new Set([
  "term",
  "governance",
  "procedure",
  "attachments",
]);

const VALID_REVIEW_STATUSES = new Set(["determined", "conditional", "deferred"]);
const VALID_DOC_STATUSES = new Set(["required", "conditional", "excluded", "deferred"]);

const CASE_REF_RE = /^CASE-(?:[0-9A-F]{10}|ANON)$/;
const CORP_TOKEN_RE = /^CORP-[0-9]{2,}$/;
const OFF_TOKEN_RE = /^OFF-[0-9]{2,}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const FACT_FINGERPRINT_RE = /^(?:sha256:)?[0-9a-f]{16,64}$/;
const PLACEHOLDER_RE = /^\{\{(?:CORP-[0-9]{2,}|OFF-[0-9]{2,}|CASE)\.[a-z0-9_]+\}\}$/;

const RRN_OR_CORP_REG_RE = /\b\d{6}\s*[-–]\s*[0-9*＊]{7}\b/;
const BIZ_REG_NO_RE = /\b\d{3}-\d{2}-\d{5}\b/;
const PHONE_RE = /(?:^|[^0-9])((?:\+82[-. ]?(?:\(0\)|0)?(?:1[016789]|2|[3-6][1-5]|70)|01[016789]|02|0[3-6][1-5]|070|050[0-9])[-. ]?[0-9]{3,4}[-. ]?[0-9]{4})(?:$|[^0-9])/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const ADDRESS_RE = /(?:서울특별시|부산광역시|대구광역시|인천광역시|광주광역시|대전광역시|울산광역시|세종특별자치시|경기도|강원특별자치도|강원도|충청북도|충청남도|전북특별자치도|전라북도|전라남도|경상북도|경상남도|제주특별자치도|서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)\s+[가-힣0-9]+(?:시|군|구)\s+[가-힣0-9\-·\s,()]{2,50}/;
const LOWER_CASE_NO_RE = /\b\d{4}(?:가합|가단|가소|나|카합|카단|카기|카명|비합|비단|타경|타채|고합|고단|고정|노|드합|드단|느합|느단|구합|구단|누|초기|회합|하합|과|호)\d{1,7}\b/;
const SUP_CASE_NO_RE = /\b\d{4}(?:다|두|도|마|모|스|허|추)\d{2,7}\b/;
const OFFICE_CASE_NO_RE = /(?:(?:사건번호|접수번호|등기접수번호)\s*[:：]\s*\S+|\b(?:IROS|APLY|COLAW|REG)-\d{4,8}-[A-Za-z0-9-]+\b|\b\d{4}-(?:등기|법인|상업|임원|민사|형사|가사|신청)-\d{1,7}\b)/;
const DATA_URL_BASE64_RE = /data:[a-z0-9/+.-]+;base64,[A-Za-z0-9+/=]{16,}/i;
const MAGIC_BASE64_RE = /(?:JVBERi0|UEsDB|0M8R4KGx|iVBORw0KGgo|\/9j\/)[A-Za-z0-9+/=]{12,}/;
const LONG_BASE64_RE = /^[A-Za-z0-9+/]{120,}={0,2}$/;
const UNIX_FILE_PATH_RE = /(?:^|[\s"'])(?:\/(?:Users|home|var|tmp|etc|opt|mnt|Volumes)\/[^\s"'<>]+|~\/[^\s"'<>]+|file:\/\/[^\s"'<>]+)/;
const WIN_FILE_PATH_RE = /[A-Za-z]:\\[^\s"'<>]+/;
const RAW_FILE_NAME_RE = /[^\s/"'<>]+\.(?:pdf|hwp|hwpx|docx?|xlsx?|pptx?|png|jpe?g|tiff?|zip|eml|msg|txt|csv)\b/i;
const EXPLICIT_NAME_RE = /(?:성명|실명|이름|대표자명|임원명|고객명|의뢰인|담당자|상호|회사명|법인명)\s*[:：]\s*(?:주식회사\s+[가-힣A-Za-z0-9]+|[가-힣]{2,12})/;
const CORP_JOINT_RE = /주식회사\s+([가-힣A-Za-z0-9]+)/g;
const CORP_PAREN_NAME_RE = /(?:\(주\)\s*[가-힣A-Za-z0-9]+|㈜\s*[가-힣A-Za-z0-9]+)/;
const ROLE_NAME_RE = /(?:대표이사|사내이사|사외이사|기타비상무이사|상근감사|비상근감사|감사|이사)\s+([가-힣]{2,4})(?:$|[\s,.()\[\]·/])/g;
const PRECEDENT_PATH_RE = /^legal_bases\[\d+\]\.(?:precedent_no|locator|title|summary)$/;

const CORP_LEGAL_SUBJECT_PREFIXES = [
  "임원", "변경", "등기", "설립", "정관", "총회", "주주", "이사회", "자본금",
  "해산", "청산", "합병", "분할", "전환", "소규모", "특례", "의사록", "대표이사",
  "감사", "이사", "법령", "규정", "원칙", "업무", "기관", "신주", "사채",
];

const KOREAN_SURNAMES = new Set([
  "김", "이", "박", "최", "정", "강", "조", "윤",
  "장", "임", "한", "오", "서", "신", "권", "황",
  "안", "송", "류", "유", "홍", "전", "고", "문",
  "양", "손", "배", "백", "허", "남", "심", "노",
  "하", "곽", "성", "차", "주", "우", "구", "나",
  "민", "진", "지", "엄", "채", "원", "천", "방",
  "공", "현", "함", "변", "염", "여", "추", "도",
  "소", "석", "선", "설", "마", "길", "연", "위",
  "표", "명", "기", "반", "왕", "금", "옥", "육",
  "인", "맹", "제", "모", "탁", "국", "어", "은",
  "편", "용", "피", "부", "사", "경", "감", "예",
]);

const LEGAL_NON_PERSON_WORDS = new Set([
  "임기", "임원", "선임", "중임", "해임", "사임",
  "퇴임", "취임", "전원", "결원", "후임", "보선",
  "정원", "변경", "등기", "확인", "검토", "대상",
  "목록", "인감", "직무", "권한", "책임", "보수",
  "명부", "회의", "결의", "출석", "동의", "승낙",
  "선정", "선출", "지위", "자격", "연임", "만료",
  "종료", "신규", "기존", "현행", "전임", "재임",
  "상근", "비상근", "겸직", "겸임", "유임", "연장",
  "단축", "적용", "제외", "포함", "여부", "규정",
  "조항", "특례", "원칙", "예외", "관련", "관한",
  "대한", "경우", "유지", "도래", "경과", "공증",
  "안건", "소집", "서면", "유효", "강행", "주주",
  "구분", "형식", "방식", "표시", "명시", "기재",
  "반영", "본인", "대리", "임의", "필요", "기준",
  "산정", "만기", "시점", "기간", "기한", "사실",
  "사유", "해당", "미상", "상충", "보류", "조건",
  "절차", "서류", "작성", "제출", "참고", "원본",
  "사본", "인원", "이상", "미만", "이하", "초과",
  "종결", "이사회", "주주총회", "정관", "상법", "총수",
  "기관", "선정기관", "미선임", "미등기", "미확인",
  "선임시", "중임시", "취임시", "퇴임시", "사임시",
  "변경등기", "임기만료", "임기연장", "임기단축", "중임등기",
  "선임결의", "해임결의", "취임승낙", "선임안건", "중임대상",
  "중임여부", "보수한도", "등기신청", "등기해태", "등기기한",
  "업무처리", "성명", "주소", "날인", "서명", "보고",
  "소명", "첨부", "수행", "대행", "대표", "각각",
  "최장", "최소", "최대", "최종", "최초", "공동",
  "단독", "각자", "전부", "일부", "직접", "간접",
  "정기", "임시", "특별", "일반", "보유", "전체",
]);

const LEGAL_NAME_SUFFIX_HINTS = ["를", "을", "가", "이", "은", "는", "의", "에", "로", "와", "과", "도", "만", "및", "등", "한", "할", "된", "적", "별", "용", "시", "중"];

function stripStandaloneHexHashes(s) {
  return String(s || "").replace(/(?<![A-Za-z0-9])(?=[0-9a-fA-F]*[0-9])(?=[0-9a-fA-F]*[a-fA-F])(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{40}|[0-9a-fA-F]{64}|[0-9a-fA-F]{128})(?![A-Za-z0-9])/g, " ");
}

function hasPhonePII(s) {
  return PHONE_RE.test(stripStandaloneHexHashes(s));
}

function hasRawAttachmentString(s, path) {
  if (path === "payload_sha256" || path === "fact_table_fingerprint" || path === "placeholder_rules.pattern") {
    return false;
  }
  if (DATA_URL_BASE64_RE.test(s) || MAGIC_BASE64_RE.test(s) || UNIX_FILE_PATH_RE.test(s) || WIN_FILE_PATH_RE.test(s)) {
    return true;
  }
  if (!/[\s]/.test(s) && LONG_BASE64_RE.test(s)) {
    return true;
  }
  if (RAW_FILE_NAME_RE.test(s)) {
    return true;
  }
  return false;
}

function hasCaseNumberLeak(s, path, precedentEntries) {
  if (LOWER_CASE_NO_RE.test(s) || OFFICE_CASE_NO_RE.test(s)) {
    return true;
  }
  if (SUP_CASE_NO_RE.test(s)) {
    if (PRECEDENT_PATH_RE.test(path)) {
      const dot = path.indexOf(".");
      if (dot > 0 && precedentEntries.has(path.slice(0, dot))) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function isLegalCorpPhrase(word) {
  return CORP_LEGAL_SUBJECT_PREFIXES.some((p) => word.startsWith(p));
}

function isLegalTermCandidate(cand) {
  if (LEGAL_NON_PERSON_WORDS.has(cand)) return true;
  const chars = [...cand];
  for (const suf of LEGAL_NAME_SUFFIX_HINTS) {
    if (cand.endsWith(suf) && chars.length >= 3) {
      const stem = cand.slice(0, cand.length - suf.length);
      if (LEGAL_NON_PERSON_WORDS.has(stem)) return true;
    }
  }
  if (chars.length === 3 && chars[0] === "미" && LEGAL_NON_PERSON_WORDS.has(chars.slice(1).join(""))) {
    return true;
  }
  if (chars.length === 4) {
    const left = chars.slice(0, 2).join("");
    const right = chars.slice(2).join("");
    if (LEGAL_NON_PERSON_WORDS.has(left) || LEGAL_NON_PERSON_WORDS.has(right)) {
      return true;
    }
  }
  return false;
}

function hasRealNameLeak(s, path) {
  if (path.startsWith("placeholder_rules.")) return false;
  if (EXPLICIT_NAME_RE.test(s) || CORP_PAREN_NAME_RE.test(s)) return true;

  CORP_JOINT_RE.lastIndex = 0;
  let m;
  while ((m = CORP_JOINT_RE.exec(s)) !== null) {
    if (m[1] && !isLegalCorpPhrase(m[1])) return true;
  }

  ROLE_NAME_RE.lastIndex = 0;
  while ((m = ROLE_NAME_RE.exec(s)) !== null) {
    const cand = m[1];
    if (!cand || isLegalTermCandidate(cand)) continue;
    const first = [...cand][0];
    if (KOREAN_SURNAMES.has(first)) return true;
  }
  return false;
}

function collectVerifiedPrecedentPaths(root) {
  const out = new Set();
  if (!Array.isArray(root?.legal_bases)) return out;
  for (let i = 0; i < root.legal_bases.length; i++) {
    const item = root.legal_bases[i];
    if (item && typeof item === "object" && item.source_kind === "precedent") {
      out.add(`legal_bases[${i}]`);
    }
  }
  return out;
}

function maskSecretPreview(s) {
  const rs = [...String(s || "")];
  if (rs.length <= 2) return "**";
  return rs[0] + "*".repeat(rs.length - 2) + rs[rs.length - 1];
}

function parseSemVer(s) {
  const parts = String(s || "").trim().split(".");
  if (parts.length !== 3) return null;
  const nums = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    nums.push(Number(p));
  }
  return { major: nums[0], minor: nums[1], patch: nums[2] };
}

function compareSemVer(a, b) {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return 0;
}

function validateVersions(schemaVerStr, minCompatStr, addViolation) {
  const sv = parseSemVer(schemaVerStr);
  if (!sv) {
    addViolation(CODE_INCOMPATIBLE_VERSION, "schema_version", `유효하지 않은 SemVer schema_version: "${schemaVerStr ?? ""}"`);
  }
  const mv = parseSemVer(minCompatStr);
  if (!mv) {
    addViolation(CODE_INCOMPATIBLE_VERSION, "min_compatible_version", `유효하지 않은 SemVer min_compatible_version: "${minCompatStr ?? ""}"`);
  }
  if (!sv || !mv) return;
  if (compareSemVer(mv, sv) > 0) {
    addViolation(CODE_INCOMPATIBLE_VERSION, "min_compatible_version", `min_compatible_version(${minCompatStr})은 schema_version(${schemaVerStr})보다 클 수 없습니다.`);
    return;
  }
  const curVer = parseSemVer(CURRENT_SCHEMA_VERSION);
  const minSupported = parseSemVer(MIN_COMPATIBLE_VERSION);
  if (compareSemVer(sv, minSupported) < 0) {
    addViolation(CODE_LEGACY_VERSION, "schema_version", `구버전 규격(${schemaVerStr})은 최소 호환 버전(${MIN_COMPATIBLE_VERSION}) 미만이라 가져올 수 없습니다.`);
    return;
  }
  if (sv.major > curVer.major || compareSemVer(curVer, mv) < 0) {
    addViolation(CODE_INCOMPATIBLE_VERSION, "schema_version", `현재 수신기(${CURRENT_SCHEMA_VERSION})와 호환되지 않는 상위 버전(schema_version=${schemaVerStr}, min_compatible_version=${minCompatStr})입니다.`);
  }
}

function isValidRfc3339(s) {
  if (typeof s !== "string" || !s.trim()) return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)) return false;
  return !Number.isNaN(Date.parse(s));
}

/**
 * Validate a corp.officer.colaw_exchange@v1 JSON payload (string, Buffer, or parsed object).
 * Never mutates input; always returns autoApplyBlocked: true.
 */
export function validateExchangeJson(rawTextOrObj, { knownSecrets = [], expectedCaseRef = "", skipChecksum = false } = {}) {
  const violations = [];
  const warnings = [];
  const blockedItems = { officers: [], issues: [], documents: [] };

  const addViolation = (code, path, detail) => {
    violations.push({ code, path, detail });
  };
  const addWarning = (code, detail) => {
    warnings.push({ code, detail });
  };

  let rawText = "";
  let pkg = null;

  if (typeof rawTextOrObj === "string" || Buffer.isBuffer(rawTextOrObj)) {
    rawText = rawTextOrObj.toString("utf8");
    if (!rawText.trim()) {
      addViolation(CODE_INVALID_JSON, "", "빈 JSON 입력입니다.");
      return {
        valid: false,
        importable: false,
        autoApplyBlocked: true,
        autoApplyReason: "규격/보안 검증 실패로 자동 반영 및 가져오기가 차단됩니다.",
        checksumValid: false,
        expectedSha256: "",
        actualSha256: "",
        schema: "",
        schemaVersion: "",
        minCompatibleVersion: "",
        caseRef: "",
        overallStatus: "",
        readyForDrafting: false,
        basisHoldCount: 0,
        violations,
        warnings,
        blockedItems,
        package: null,
      };
    }
    try {
      pkg = JSON.parse(rawText);
    } catch (e) {
      addViolation(CODE_INVALID_JSON, "", `JSON 파싱 실패: ${e.message}`);
      return {
        valid: false,
        importable: false,
        autoApplyBlocked: true,
        autoApplyReason: "JSON 파싱 실패로 자동 반영 및 가져오기가 차단됩니다.",
        checksumValid: false,
        expectedSha256: "",
        actualSha256: "",
        schema: "",
        schemaVersion: "",
        minCompatibleVersion: "",
        caseRef: "",
        overallStatus: "",
        readyForDrafting: false,
        basisHoldCount: 0,
        violations,
        warnings,
        blockedItems,
        package: null,
      };
    }
  } else if (rawTextOrObj && typeof rawTextOrObj === "object") {
    pkg = rawTextOrObj;
    rawText = JSON.stringify(rawTextOrObj);
  } else {
    addViolation(CODE_INVALID_JSON, "", "최상위 JSON 값은 객체여야 합니다.");
    return {
      valid: false,
      importable: false,
      autoApplyBlocked: true,
      autoApplyReason: "최상위 JSON 값이 객체가 아닙니다.",
      checksumValid: false,
      expectedSha256: "",
      actualSha256: "",
      schema: "",
      schemaVersion: "",
      minCompatibleVersion: "",
      caseRef: "",
      overallStatus: "",
      readyForDrafting: false,
      basisHoldCount: 0,
      violations,
      warnings,
      blockedItems,
      package: null,
    };
  }

  if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) {
    addViolation(CODE_INVALID_JSON, "", "최상위 JSON 값은 객체여야 합니다.");
    return {
      valid: false,
      importable: false,
      autoApplyBlocked: true,
      autoApplyReason: "최상위 JSON 값이 객체가 아닙니다.",
      checksumValid: false,
      expectedSha256: "",
      actualSha256: "",
      schema: "",
      schemaVersion: "",
      minCompatibleVersion: "",
      caseRef: "",
      overallStatus: "",
      readyForDrafting: false,
      basisHoldCount: 0,
      violations,
      warnings,
      blockedItems,
      package: null,
    };
  }

  // 1. AST scan for forbidden keys, raw attachments, PII, case numbers, real names
  const precedentEntries = collectVerifiedPrecedentPaths(pkg);
  const scanString = (s, p) => {
    if (!s) return;
    if ((p === "payload_sha256" && SHA256_HEX_RE.test(s)) || (p === "fact_table_fingerprint" && FACT_FINGERPRINT_RE.test(s))) {
      return;
    }
    if (RRN_OR_CORP_REG_RE.test(s)) addViolation(CODE_PII_RRN_OR_CORP_REG, p, "주민등록번호 또는 법인등록번호 패턴이 감지되었습니다.");
    if (BIZ_REG_NO_RE.test(s)) addViolation(CODE_PII_BIZ_REG, p, "사업자등록번호 패턴이 감지되었습니다.");
    if (hasPhonePII(s)) addViolation(CODE_PII_PHONE, p, "전화/휴대폰 연락처 패턴이 감지되었습니다.");
    if (EMAIL_RE.test(s)) addViolation(CODE_PII_EMAIL, p, "이메일 주소 패턴이 감지되었습니다.");
    if (ADDRESS_RE.test(s)) addViolation(CODE_PII_ADDRESS, p, "상세 주소 패턴이 감지되었습니다.");
    if (hasRawAttachmentString(s, p)) addViolation(CODE_RAW_ATTACHMENT_DETECTED, p, "원문 첨부(base64·로컬 파일 경로·원문 파일명)가 감지되었습니다.");
    if (hasCaseNumberLeak(s, p, precedentEntries)) addViolation(CODE_CASE_NUMBER_DETECTED, p, "사건번호 또는 기관 접수번호 패턴이 감지되었습니다.");
    if (hasRealNameLeak(s, p)) addViolation(CODE_PII_REAL_NAME, p, "실명 또는 상호 패턴이 감지되었습니다.");
  };
  const scanAST = (val, p) => {
    if (val === null || val === undefined) return;
    if (typeof val === "string") {
      scanString(val, p);
      return;
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        scanAST(val[i], `${p}[${i}]`);
      }
      return;
    }
    if (typeof val === "object") {
      for (const [k, child] of Object.entries(val)) {
        const childPath = p ? `${p}.${k}` : k;
        const normKey = k.trim().toLowerCase();
        if (FORBIDDEN_ATTACHMENT_KEYS.has(normKey)) {
          addViolation(CODE_RAW_ATTACHMENT_DETECTED, childPath, `금지된 원문 첨부/파일 키(${k})가 포함되어 있습니다.`);
        } else if (FORBIDDEN_PII_KEYS.has(normKey)) {
          addViolation(CODE_FORBIDDEN_KEY, childPath, `금지된 원문 식별/사건번호 키(${k})가 포함되어 있습니다.`);
        }
        scanAST(child, childPath);
      }
    }
  };
  scanAST(pkg, "");

  // 2. KnownSecrets leak scan against local vault / raw source secrets
  if (Array.isArray(knownSecrets) && knownSecrets.length > 0) {
    for (const rawSec of knownSecrets) {
      const sec = String(rawSec || "").trim();
      if ([...sec].length < 2) continue;
      if (rawText.includes(sec)) {
        addViolation(CODE_PII_SECRET_LEAK, "$", `원문 식별정보(${maskSecretPreview(sec)})가 비식별 페이로드에 잔존합니다.`);
      }
    }
  }

  // 3. Canonical JSON payload_sha256 check
  let actualSha256 = "";
  let checksumValid = false;
  try {
    actualSha256 = computePayloadSha256(rawText);
  } catch (e) {
    addViolation(CODE_CHECKSUM_MISMATCH, "payload_sha256", `정규 JSON 체크섬 계산 실패: ${e.message}`);
  }
  const expectedSha256 = typeof pkg.payload_sha256 === "string" ? pkg.payload_sha256 : "";
  if (!skipChecksum) {
    if (!SHA256_HEX_RE.test(expectedSha256)) {
      addViolation(CODE_CHECKSUM_MISMATCH, "payload_sha256", "payload_sha256은 64자리 소문자 hex 문자열이어야 합니다.");
    } else if (actualSha256 && expectedSha256 !== actualSha256) {
      addViolation(CODE_CHECKSUM_MISMATCH, "payload_sha256", `무결성 체크섬 불일치: 기대=${expectedSha256} 실제=${actualSha256}`);
    } else if (actualSha256) {
      checksumValid = true;
    }
  } else {
    checksumValid = true;
  }

  // 4. Schema & SemVer compatibility
  const schema = typeof pkg.schema === "string" ? pkg.schema : "";
  const schemaVersion = typeof pkg.schema_version === "string" ? pkg.schema_version : "";
  const minCompatibleVersion = typeof pkg.min_compatible_version === "string" ? pkg.min_compatible_version : "";

  if (schema !== SCHEMA_ID) {
    if (schema.startsWith("corp.officer.colaw_exchange@v0")) {
      addViolation(CODE_LEGACY_VERSION, "schema", `지원 중단된 구버전 스키마(${schema})입니다. 필요 스키마: ${SCHEMA_ID}`);
    } else {
      addViolation(CODE_UNSUPPORTED_SCHEMA, "schema", `지원하지 않는 스키마(${schema})입니다. 필요 스키마: ${SCHEMA_ID}`);
    }
  }
  validateVersions(schemaVersion, minCompatibleVersion, addViolation);

  // 5. Read-only & no auto-apply enforcement
  if (pkg.read_only !== true) {
    addViolation(CODE_READ_ONLY_VIOLATION, "read_only", "read_only는 반드시 true여야 합니다.");
  }
  if (pkg.transfer_mode !== TRANSFER_MODE_MANUAL_EXPORT_ONLY) {
    addViolation(CODE_READ_ONLY_VIOLATION, "transfer_mode", `transfer_mode는 "${TRANSFER_MODE_MANUAL_EXPORT_ONLY}"여야 합니다.`);
  }
  if (pkg.review_summary?.auto_apply_allowed !== false) {
    addViolation(CODE_READ_ONLY_VIOLATION, "review_summary.auto_apply_allowed", "auto_apply_allowed는 반드시 false여야 합니다.");
  }

  // 6. CaseRef / FactTableFingerprint / RecipeID / GeneratedAt
  const caseRef = typeof pkg.case_ref === "string" ? pkg.case_ref : "";
  if (!CASE_REF_RE.test(caseRef)) {
    addViolation(CODE_INVALID_TOKEN, "case_ref", "case_ref는 CASE-XXXXXXXXXX 또는 CASE-ANON 형식이어야 합니다.");
  } else if (expectedCaseRef && caseRef !== expectedCaseRef) {
    addViolation(CODE_CASE_REF_MISMATCH, "case_ref", `사건 참조 불일치(타 사건 차단): 기대=${expectedCaseRef} 실제=${caseRef}`);
  }
  if (!String(pkg.fact_table_fingerprint || "").trim()) {
    addViolation(CODE_MISSING_REQUIRED_FIELD, "fact_table_fingerprint", "fact_table_fingerprint가 비어 있습니다.");
  }
  if (!String(pkg.recipe_id || "").trim()) {
    addViolation(CODE_MISSING_REQUIRED_FIELD, "recipe_id", "recipe_id가 비어 있습니다.");
  }
  if (!isValidRfc3339(pkg.generated_at)) {
    addViolation(CODE_INVALID_DATE, "generated_at", "generated_at은 RFC3339 형식이어야 합니다.");
  }

  // 7. Company & officer tokens
  if (!CORP_TOKEN_RE.test(String(pkg.company?.token || ""))) {
    addViolation(CODE_INVALID_TOKEN, "company.token", "company.token은 CORP-NN 형식이어야 합니다.");
  }
  const officerSet = new Set();
  const officers = Array.isArray(pkg.officers) ? pkg.officers : [];
  for (let i = 0; i < officers.length; i++) {
    const o = officers[i];
    const p = `officers[${i}]`;
    const tok = String(o?.token || "");
    if (!OFF_TOKEN_RE.test(tok)) {
      addViolation(CODE_INVALID_TOKEN, `${p}.token`, `임원 토큰 "${tok}"는 OFF-NN 형식이어야 합니다.`);
    } else if (officerSet.has(tok)) {
      addViolation(CODE_INVALID_TOKEN, `${p}.token`, `임원 토큰 "${tok}"가 중복되었습니다.`);
    } else {
      officerSet.add(tok);
    }
    if (!Array.isArray(o?.roles) || o.roles.length === 0) {
      addViolation(CODE_MISSING_REQUIRED_FIELD, `${p}.roles`, "임원 역할(roles)이 비어 있습니다.");
    }
    for (let j = 0; j < (o?.placeholders || []).length; j++) {
      const ph = o.placeholders[j];
      if (!PLACEHOLDER_RE.test(String(ph || ""))) {
        addViolation(CODE_INVALID_PLACEHOLDER, `${p}.placeholders[${j}]`, `유효하지 않은 자리표시자: "${ph}"`);
      }
    }
    if (o?.term_status === "deferred" || (Array.isArray(o?.hold_reasons) && o.hold_reasons.length > 0)) {
      blockedItems.officers.push({ token: tok, reason: (o.hold_reasons || ["임원 임기 검토 보류"]).join("; ") });
    }
  }

  // 8. Legal bases verification
  const basisSet = new Set();
  const legalBases = Array.isArray(pkg.legal_bases) ? pkg.legal_bases : [];
  for (let i = 0; i < legalBases.length; i++) {
    const b = legalBases[i];
    const p = `legal_bases[${i}]`;
    const bid = String(b?.id || "").trim();
    if (!bid) {
      addViolation(CODE_MISSING_REQUIRED_FIELD, `${p}.id`, "법적 근거 id가 비어 있습니다.");
    } else {
      basisSet.add(bid);
    }
    if (b?.verification_status !== VERIFICATION_STATUS_VERIFIED) {
      addViolation(CODE_UNVERIFIED_LEGAL_BASIS, `${p}.verification_status`, `미검증 법적 근거(${b?.verification_status})는 전달할 수 없습니다.`);
    }
  }

  // 9. Review summary & 4 issues referential integrity
  const overallStatus = String(pkg.review_summary?.overall_status || "");
  const readyForDrafting = pkg.review_summary?.ready_for_drafting === true;
  if (!VALID_REVIEW_STATUSES.has(overallStatus)) {
    addViolation(CODE_MISSING_REQUIRED_FIELD, "review_summary.overall_status", `유효하지 않은 overall_status: "${overallStatus}"`);
  }
  const issues = Array.isArray(pkg.issues) ? pkg.issues : [];
  for (let i = 0; i < issues.length; i++) {
    const iss = issues[i];
    const p = `issues[${i}]`;
    if (!VALID_ISSUE_IDS.has(iss?.id)) {
      addViolation(CODE_INVALID_REFERENCE, `${p}.id`, `유효하지 않은 쟁점 id: "${iss?.id}"`);
    }
    if (!VALID_REVIEW_STATUSES.has(iss?.status)) {
      addViolation(CODE_MISSING_REQUIRED_FIELD, `${p}.status`, `유효하지 않은 쟁점 status: "${iss?.status}"`);
    }
    for (const bid of iss?.legal_basis_ids || []) {
      if (!basisSet.has(bid)) {
        addViolation(CODE_INVALID_REFERENCE, `${p}.legal_basis_ids`, `존재하지 않는 legal_basis_id 참조: "${bid}"`);
      }
    }
    const issueBasisMissing = iss?.status !== "deferred" && Array.isArray(iss?.legal_basis_ids) && iss.legal_basis_ids.length === 0;
    if (iss?.status === "deferred" || (Array.isArray(iss?.hold_reasons) && iss.hold_reasons.length > 0) || issueBasisMissing) {
      blockedItems.issues.push({
        id: iss?.id || `issues[${i}]`,
        status: iss?.status || "",
        reason: (iss?.hold_reasons || (issueBasisMissing ? ["검증된 법적 근거 미연결"] : ["쟁점 검토 보류"])).join("; "),
      });
    }
  }

  // 10. 14 document specs & referential integrity
  const documents = Array.isArray(pkg.documents) ? pkg.documents : [];
  if (documents.length === 0) {
    addViolation(CODE_MISSING_REQUIRED_FIELD, "documents", "documents 목록이 비어 있습니다.");
  }
  for (let i = 0; i < documents.length; i++) {
    const d = documents[i];
    const p = `documents[${i}]`;
    if (!VALID_DOC_KINDS.has(d?.doc_kind)) {
      addViolation(CODE_INVALID_REFERENCE, `${p}.doc_kind`, `유효하지 않은 문서 종류 코드: "${d?.doc_kind}"`);
    }
    if (!VALID_DOC_STATUSES.has(d?.status)) {
      addViolation(CODE_MISSING_REQUIRED_FIELD, `${p}.status`, `유효하지 않은 문서 status: "${d?.status}"`);
    }
    if (d?.status === "excluded" && !String(d?.exclusion_reason || "").trim()) {
      addViolation(CODE_MISSING_REQUIRED_FIELD, `${p}.exclusion_reason`, "제외(excluded) 문서는 exclusion_reason이 필수입니다.");
    }
    for (const ot of d?.officer_tokens || []) {
      if (!officerSet.has(ot)) {
        addViolation(CODE_INVALID_REFERENCE, `${p}.officer_tokens`, `존재하지 않는 임원 토큰 참조: "${ot}"`);
      }
    }
    for (const bid of d?.legal_basis_ids || []) {
      if (!basisSet.has(bid)) {
        addViolation(CODE_INVALID_REFERENCE, `${p}.legal_basis_ids`, `존재하지 않는 legal_basis_id 참조: "${bid}"`);
      }
    }
    for (let j = 0; j < (d?.placeholders || []).length; j++) {
      const ph = d.placeholders[j];
      if (!PLACEHOLDER_RE.test(String(ph || ""))) {
        addViolation(CODE_INVALID_PLACEHOLDER, `${p}.placeholders[${j}]`, `유효하지 않은 자리표시자: "${ph}"`);
      }
    }
    if (d?.status === "deferred") {
      blockedItems.documents.push({
        docKind: d.doc_kind,
        reason: String(d.hold_reason || d.condition || "문서 검토 보류").trim(),
      });
    }
  }

  // 11. Placeholder rules policy enforcement
  const pr = pkg.placeholder_rules;
  if (
    !pr ||
    pr.merge_policy !== PLACEHOLDER_MERGE_POLICY_LOCAL_ONLY ||
    pr.case_scoped_only !== true ||
    pr.forbidden_in_payload !== true ||
    pr.prohibit_external_transmission !== true ||
    pr.prohibit_log_and_seo !== true ||
    !Array.isArray(pr.allowed_placeholders) ||
    pr.allowed_placeholders.length === 0 ||
    pr.allowed_placeholders.some((a) => a?.local_only !== true)
  ) {
    addViolation(CODE_INVALID_PLACEHOLDER, "placeholder_rules", "placeholder_rules는 코로 로컬 병합 전용(local_merge_only)·사건 격리·외부전송/로그/SEO 금지를 명시해야 합니다.");
  }

  // 12. Receiver-side warnings & basis hold checks (auto-apply always blocked)
  if (overallStatus === "deferred" || !readyForDrafting) {
    addWarning(WARN_STATUS_DEFERRED, "검토 상태가 보류(deferred)이거나 초안 작성 준비가 완료되지 않아 자동 반영이 차단됩니다.");
  }
  if (!pkg.base_dates?.required_dates_complete) {
    const keys = Array.isArray(pkg.base_dates?.missing_date_keys) ? pkg.base_dates.missing_date_keys.join(", ") : "";
    addWarning(WARN_MISSING_BASE_DATE, `필수 기준일(${keys})이 누락 또는 상충 상태입니다.`);
  }
  if (Array.isArray(pkg.missing_items?.missing_documents) && pkg.missing_items.missing_documents.length > 0) {
    addWarning(WARN_MISSING_DOCUMENTS, `누락된 원천 서류: ${pkg.missing_items.missing_documents.join(", ")}`);
  }
  if (Array.isArray(pkg.review_summary?.hold_reasons) && pkg.review_summary.hold_reasons.length > 0) {
    addWarning(WARN_HOLD_REASONS_PRESENT, `보류 사유 ${pkg.review_summary.hold_reasons.length}건이 존재합니다.`);
  }
  if (Array.isArray(pkg.missing_items?.follow_up_questions) && pkg.missing_items.follow_up_questions.length > 0) {
    addWarning(WARN_UNCONFIRMED_FACTS, `추가 확인 질문 ${pkg.missing_items.follow_up_questions.length}건이 남아 있습니다.`);
  }

  const citationBlocked = Number(pkg.review_summary?.citation_audit?.blocked_count || 0);
  const citationUnverified = Number(pkg.review_summary?.citation_audit?.unverified_text_count || 0);
  const basisHoldCount =
    (citationBlocked > 0 ? citationBlocked : 0) +
    (citationUnverified > 0 ? citationUnverified : 0) +
    blockedItems.issues.length +
    blockedItems.documents.length;

  if (citationBlocked > 0 || citationUnverified > 0 || blockedItems.issues.length > 0) {
    addWarning(
      WARN_BASIS_HOLD_DETECTED,
      `근거 보류·차단 항목이 감지되었습니다(차단 인용=${citationBlocked}, 미검증 텍스트=${citationUnverified}, 보류 쟁점=${blockedItems.issues.length}, 보류 문서=${blockedItems.documents.length}).`,
    );
  }

  const valid = violations.length === 0;
  return {
    valid,
    importable: valid,
    autoApplyBlocked: true,
    autoApplyReason: valid
      ? "유효한 비식별 패키지라도 사람 검토 및 승인 전 자동 반영은 항상 차단됩니다."
      : "규격/보안 위반이 감지되어 가져오기 및 자동 반영이 즉시 차단됩니다.",
    checksumValid,
    expectedSha256,
    actualSha256,
    schema,
    schemaVersion,
    minCompatibleVersion,
    caseRef,
    overallStatus,
    readyForDrafting,
    basisHoldCount,
    violations,
    warnings,
    blockedItems,
    package: pkg,
  };
}
