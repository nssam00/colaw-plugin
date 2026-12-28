// Windows 내장 브라우저 사건 등록 준비(상담 메모 정규화 · 누락 질문 · fail-closed 격리/중복 차단 · popupCaseInfo 미리보기 · 실제 등록/저장 전 중단) 헬퍼.
// 기존 catalog.mjs, errors.mjs, guard.mjs, idempotency.mjs, memo-parser.mjs, preflight.mjs, schema.mjs를 무수정 재사용한다.
import os from "node:os";
import path from "node:path";
import { CASE_CATEGORIES } from "./catalog.mjs";
import { ColawCaseError, mask, maskString } from "./errors.mjs";
import { ALLOW_SAVE_PATHS, guardAction, guardOfficeIsolation, guardPath } from "./guard.mjs";
import { extractIdentifiersFromMemo, parseConsultationMemo } from "./memo-parser.mjs";
import { runPreflight } from "./preflight.mjs";
import { normalizeCorpName, stripDraftPrefix } from "./schema.mjs";

export const CASE_REGISTER_DISCLAIMER =
  "이 결과는 상담 메모 정규화와 기존 사전 검증 로직을 재사용해 구성한 사건 등록 준비 미리보기이며, 별도 사용자 승인 전 실제 등록·저장·수정·타사건복제·삭제·인쇄·전송·결제·국세청 전송·eForm·고객등록은 수행하지 않습니다.";

export const CASE_REGISTER_SAFETY_META = Object.freeze({
  draftOnly: true,
  stopBeforeSave: true,
  saved: false,
  registered: false,
  updated: false,
  copied: false,
  submitted: false,
  printed: false,
  deleted: false,
  clientRegistered: false,
  paidIssued: false,
  eformSubmitted: false,
  paidCharged: false,
  ntsSent: false,
  sentMessage: false,
  autoLoggedIn: false,
});

export const BUILTIN_BROWSER_BLOCKED_CASE_SAVE_SELECTORS = Object.freeze([
  "#insert-case",
  "#save-case",
  "#btn-case-save",
  "#btn-ins",
  "#btn_Ins",
  "#btn-save",
]);

export const BUILTIN_BROWSER_BLOCKED_CASE_SAVE_PATHS = Object.freeze([...ALLOW_SAVE_PATHS]);

const SAVE_ACTION_KEYS = new Set([
  "save",
  "autosave",
  "register",
  "autoregister",
  "commit",
  "persist",
  "insert",
]);

const DANGER_ACTION_KEYS = new Set([
  "update",
  "upsert",
  "copy",
  "saveas",
  "clone",
  "carryover",
  "transfer",
  "delete",
  "remove",
  "trash",
  "print",
  "allprint",
  "selectprint",
  "capture",
  "submit",
  "eform",
  "efiling",
  "sign",
  "iros",
  "pay",
  "paid",
  "charge",
  "cms",
  "wetax",
  "nts",
  "sendnts",
  "taxbill",
  "cashbill",
  "send",
  "sms",
  "fax",
  "mail",
  "email",
  "notify",
  "alarm",
  "slippaper",
  "clientregister",
  "registerclient",
  "contactclient",
  "clientjoin",
  "findclient",
  "autoissuance",
  "aibizanalysis",
  "login",
  "autologin",
  "password",
]);

export const FORBIDDEN_CASE_PARAM_KEYS = Object.freeze([
  ...SAVE_ACTION_KEYS,
  ...DANGER_ACTION_KEYS,
]);

const SAFE_READ_META_KEYS = new Set([
  "draftonly",
  "stopbeforesave",
  "draftprefix",
  "readonly",
  "previewonly",
  "nodraftprefix",
  "saveapprovalrequired",
  "registerallowed",
  "previewallowed",
]);

const SAFE_FALSE_ONLY_FLAGS = new Set([
  "saved",
  "registered",
  "updated",
  "copied",
  "submitted",
  "printed",
  "deleted",
  "clientregistered",
  "paidissued",
  "eformsubmitted",
  "paidcharged",
  "ntssent",
  "sentmessage",
  "autologgedin",
  "savetriggered",
  "persisted",
]);

const ISOLATION_ERROR_CODES = new Set([
  "OFFICE_MISMATCH",
  "OFFICE_OVERRIDE_CONFLICT",
  "SESSION_OFFICE_MISSING",
  "MULTIPLE_OFFICES_IN_MEMO",
  "EXISTING_CASE_OFFICE_MISMATCH",
  "EXISTING_CASE_MISSING_OFFICE_ID",
  "EXISTING_CASE_MISSING_CORP_IDENTITY",
  "EXISTING_CASE_IDENTITY_CONFLICT",
  "EXISTING_CASE_IDENTITY_INVALID",
  "EXISTING_CASE_INSUFFICIENT_EVIDENCE",
  "INVALID_EXISTING_CASES_CONTAINER",
  "INVALID_EXISTING_CASE_ENTRY",
  "INVALID_LEDGER_RECORDS",
  "INVALID_LEDGER_RECORD_ENTRY",
  "CORP_MISMATCH",
  "CORP_KEY_MISMATCH",
  "CORP_OVERRIDE_CONFLICT",
  "CROSS_CORP_CONTAMINATION",
  "CROSS_CORP_IDENTIFIER_IN_MEMO",
  "CROSS_CORP_IDENTIFIER_IN_TEXT",
  "MULTIPLE_CORPS_IN_MEMO",
  "OFFICE_LEDGER_ISOLATION",
]);

const SAVE_SELECTOR_RE = /^#(insert-case|save-case|btn-case-save|btn-ins|btn_Ins|btn-save)\b/i;
const SAVE_PATH_RE = /(popupCaseInfoInsert|ajaxInsertCaseInfo)/i;
const SAVE_TEXT_RE =
  /^(?:(?:임시|초안|자동|신규|사건|확정|최종|바로|실제)\s*)*(?:저장|등록)(?:\s*하기|\s*완료|\s*버튼|\s*실행)?$|^확정(?:\s*하기)?$|^제출(?:\s*하기)?$/;
const PRINT_BUTTON_TEXT_RE = /(?:전체|선택|서류|문서|사건)?\s*(?:인쇄|출력|캡쳐)/;

const READONLY_LEDGER_SENTINEL = path.join(os.tmpdir(), "colaw-case-readonly-nonexistent-ledger.json");

const SECTION_LABELS = Object.freeze({
  caseInfo: "사건 기본·담당",
  client: "의뢰인",
  contactPerson: "의뢰측 담당자",
  counterparty: "상대방",
});

function normKey(k) {
  return String(k || "").replace(/[_\-\s]/g, "").toLowerCase();
}

function normTextToken(v) {
  return String(v || "").replace(/\s+/g, " ").trim();
}

function normOfficeToken(v) {
  return String(v || "").replace(/\s+/g, "").toUpperCase().trim();
}

function normCaseTitle(v) {
  return stripDraftPrefix(String(v || "")).replace(/\s+/g, " ").trim().toLowerCase();
}

function isTruthyActionValue(val) {
  if (val === true) return true;
  if (typeof val === "number") return val > 0;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    return Boolean(s && !["false", "0", "no", "off", "none", "null", "undefined", "never", "blocked"].includes(s));
  }
  return Boolean(val);
}

// 금지 플래그 오류 메시지에 rawVal(원문 입력값)을 절대 포함하지 않는다.
function scanParamsForForbidden(value, pathPrefix = "params", seen = new WeakSet()) {
  if (!value || typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = scanParamsForForbidden(value[i], `${pathPrefix}[${i}]`, seen);
      if (hit) return hit;
    }
    return null;
  }

  for (const [rawKey, rawVal] of Object.entries(value)) {
    const k = normKey(rawKey);
    const fullPath = `${pathPrefix}.${rawKey}`;

    if (SAFE_READ_META_KEYS.has(k)) continue;

    if (SAFE_FALSE_ONLY_FLAGS.has(k)) {
      if (isTruthyActionValue(rawVal)) {
        const isSave = k === "saved" || k === "registered" || k === "savetriggered" || k === "persisted";
        return {
          code: isSave ? "SAVE_APPROVAL_REQUIRED" : "COLAW_DENIED",
          category: isSave ? "SAVE_BLOCKED" : "DANGER_ACTION_BLOCKED",
          reason: `금지 플래그 활성화 차단: ${fullPath}`,
        };
      }
      continue;
    }

    if (SAVE_ACTION_KEYS.has(k)) {
      if (isTruthyActionValue(rawVal)) {
        return {
          code: "SAVE_APPROVAL_REQUIRED",
          category: "SAVE_BLOCKED",
          reason: `별도 사용자 승인 없는 저장·등록 파라미터 차단: ${fullPath}`,
        };
      }
      continue;
    }

    if (DANGER_ACTION_KEYS.has(k)) {
      if (isTruthyActionValue(rawVal)) {
        return {
          code: "COLAW_DENIED",
          category: "DANGER_ACTION_BLOCKED",
          reason: `위험 동작 파라미터 차단: ${fullPath}`,
        };
      }
      continue;
    }

    if (rawVal && typeof rawVal === "object") {
      const nested = scanParamsForForbidden(rawVal, fullPath, seen);
      if (nested) return nested;
    }
  }
  return null;
}

function stripNegatedClauses(text) {
  let s = String(text || "");
  // 안전한 준비·검토·화면 문맥을 먼저 제거(단, 뒤따르는 실행 동사는 남기기 위해 명사구만 마스킹)
  s = s.replace(
    /실제\s*등록\s*[·,/]?\s*저장\s*(?:직전|전|앞)\s*(?:에서|까지|까지만|중단)?/g,
    " ",
  );
  const negatedPatterns = [
    /(?:(?:실제|임시|초안|신규|사건|자동|전체|선택|전자|국세청)\s*)?(?:등록|저장|수정|복제|제출|인쇄|출력|캡쳐|삭제|결제|납부|발송|전송|고객\s*등록|자동\s*로그인)\s*(?:은|는|을|를)?\s*(?:안\s*하(?:고|며|지\s*말고|지\s*않고)?|하지\s*(?:말고|않고|마(?:세요|라|시고)?)|말고|없이|금지(?:하고|하(?:며|고))?|차단(?:하고|하(?:며|고))?|제외(?:하고|하(?:며|고))?)/g,
    /(?:등록|저장|제출|인쇄|출력|발송|전송)\s*(?:직전|전|앞)\s*(?:까지|에서|만|까지만)?/g,
  ];
  for (const pat of negatedPatterns) {
    s = s.replace(pat, " ");
  }
  s = s.replace(/사건\s*등록\s*(?:화면|준비|미리보기|검토|초안|팝업|도우미)/g, " ");
  return s;
}

const DANGER_INTENT_RULES = [
  { category: "UPDATE_OR_COPY", pattern: /(다른\s*사건으로\s*저장|타\s*사건\s*복제|사건\s*복제|사건\s*이전|기존\s*사건\s*수정|이월\s*(?:해|실행)|#update-case|#save-as-case|popupCaseInfoUpdate|saveAsOther|copyCase)/i, reason: "기존 사건 수정·타사건복제·이월 동작은 차단됩니다." },
  { category: "DELETE", pattern: /(전체\s*삭제|선택\s*삭제|삭제\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|클릭|진행)|#delete-case|#btn-del|#btn_Del|popupCaseInfoDelete|\/trashManage\/)/i, reason: "삭제 동작은 차단됩니다." },
  { category: "PRINT_EXEC", pattern: /(전체\s*(?:인쇄|출력)|선택\s*(?:인쇄|출력)|화면\s*인쇄|(?:인쇄|출력|캡쳐)\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|클릭|진행|부탁|요청)|^(?:인쇄|출력)$|#print-case|#all_print|#select_print|report\.colaw\.co\.kr)/i, reason: "실제 인쇄·출력·캡쳐 실행은 차단됩니다." },
  { category: "CLIENT_OR_PAID_ISSUANCE", pattern: /(고객\s*(?:등록|연계|무단\s*등록)|AI\s*사업자\s*등록증?\s*분석|자동\s*발급|유료\s*발급|#find-client|#ai-biz-analysis|\/clientManage\/|autoIssuance)/i, reason: "고객 무단등록·연계·AI사업자분석·유료발급 동작은 차단됩니다." },
  { category: "EFORM_SIGN", pattern: /(eform|전자\s*신청|전자\s*서명|제출\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|진행)|#btn-eform)/i, reason: "eForm·전자신청·전자서명·제출 동작은 차단됩니다." },
  { category: "TAX_NTS", pattern: /(국세청\s*전송|세금계산서|현금영수증|barobill|sendTaxNts|#btn-nts-send)/i, reason: "국세청 전송·세무 증빙 동작은 차단됩니다." },
  { category: "PAYMENT", pattern: /(결제\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|진행)|납부\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|실행|진행)|SMS카드결제|포인트\s*차감|wetax|hyosungCms)/i, reason: "결제·CMS·납부 동작은 차단됩니다." },
  { category: "MESSAGING", pattern: /(문자|알림톡|팩스|메일|이메일|쪽지|알람\s*설정|에러\s*전송|\bSMS\b)\s*(?:을|를|으로|로)?\s*(?:보내|발송|전송|실행)?/i, reason: "문자·팩스·메일·쪽지·알람·에러전송은 차단됩니다." },
  { category: "AUTH", pattern: /(자동\s*로그인|비밀번호\s*입력|강제\s*재로그인|#pwd)/i, reason: "자동 로그인 및 자격증명 입력은 차단됩니다." },
];

const SAVE_INTENT_PATTERN =
  /(?:바로\s*(?:저장|등록)|초안\s*저장|임시\s*저장|자동\s*(?:저장|등록)|신규\s*(?:저장|등록)|사건\s*저장|확정\s*(?:저장|등록)|실제\s*(?:저장|등록)|(?:저장|등록)\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|해서|할게|합시다|합니다|실행|진행|클릭|버튼|눌러|부탁|요청)|(?:#insert-case|#save-case|#btn-case-save|#btn-ins|#btn_Ins|#btn-save)\s*(?:클릭|눌러|실행|호출)?)/i;

/**
 * Classify natural-language request, explicit action, options, and nested params for stop-before-save safety.
 */
export function classifyCaseRegisterIntent(requestText = "", { action = "", params = undefined, options = undefined, strict = false } = {}) {
  const deny = (code, category, reason) => {
    if (strict) {
      throw new ColawCaseError("COLAW_DENIED", `${reason} (${code})`);
    }
    return {
      allowed: false,
      code,
      category,
      reason,
      safetyMeta: { ...CASE_REGISTER_SAFETY_META },
    };
  };

  if (action) {
    const ak = normKey(action);
    if (SAVE_ACTION_KEYS.has(ak)) {
      return deny("SAVE_APPROVAL_REQUIRED", "SAVE_BLOCKED", `별도 사용자 승인 없는 저장·등록 동작 차단: action=${ak}`);
    }
    if (DANGER_ACTION_KEYS.has(ak)) {
      return deny("COLAW_DENIED", "DANGER_ACTION_BLOCKED", `위험 동작 차단: action=${ak}`);
    }
  }

  for (const [label, bag] of [
    ["params", params],
    ["options", options],
  ]) {
    if (bag && typeof bag === "object") {
      const hit = scanParamsForForbidden(bag, label);
      if (hit) return deny(hit.code, hit.category, hit.reason);
    }
  }

  const rawText = String(requestText || "").trim();
  if (rawText) {
    const cleaned = stripNegatedClauses(rawText);
    for (const rule of DANGER_INTENT_RULES) {
      if (rule.pattern.test(cleaned)) {
        return deny("COLAW_DENIED", rule.category, rule.reason);
      }
    }
    if (SAVE_INTENT_PATTERN.test(cleaned)) {
      return deny("SAVE_APPROVAL_REQUIRED", "SAVE_BLOCKED", "별도 사용자 승인 없는 실제 등록·저장 요청은 차단됩니다.");
    }
  }

  return {
    allowed: true,
    code: "PREVIEW_ALLOWED",
    category: "CASE_REGISTER_PREVIEW",
    reason: "사건 등록 미리보기 및 검증 범위입니다(실제 등록·저장 전 중단).",
    safetyMeta: { ...CASE_REGISTER_SAFETY_META },
  };
}

/**
 * Enforce both existing guard.mjs and stricter built-in browser stop-before-save rules.
 * Throws ColawCaseError("COLAW_DENIED", ...) on any violation.
 */
export function guardCaseBuiltinAction(input = {}) {
  const {
    selector = "",
    text = "",
    path: reqPath = "",
    action = "",
    params = undefined,
    options = undefined,
    ...rest
  } = input && typeof input === "object" ? input : {};

  const intent = classifyCaseRegisterIntent("", { action, params, options, strict: false });
  if (!intent.allowed) {
    throw new ColawCaseError("COLAW_DENIED", `${intent.reason} (${intent.code})`);
  }

  const topHit = scanParamsForForbidden(rest, "input");
  if (topHit) {
    throw new ColawCaseError("COLAW_DENIED", `${topHit.reason} (${topHit.code})`);
  }

  if (reqPath) {
    if (SAVE_PATH_RE.test(String(reqPath))) {
      throw new ColawCaseError("COLAW_DENIED", `내장 브라우저 저장·등록 직전 중단: 저장 경로 호출 금지 (${reqPath}) (SAVE_APPROVAL_REQUIRED)`);
    }
    guardPath(reqPath, { allowSave: false });
  }

  if (selector && SAVE_SELECTOR_RE.test(String(selector))) {
    throw new ColawCaseError("COLAW_DENIED", `내장 브라우저 저장·등록 직전 중단: 저장 버튼 클릭 금지 (${selector}) (SAVE_APPROVAL_REQUIRED)`);
  }

  const normalizedText = String(text || "").replace(/\s+/g, " ").trim();
  if (normalizedText) {
    if (SAVE_TEXT_RE.test(normalizedText)) {
      throw new ColawCaseError("COLAW_DENIED", "내장 브라우저 저장·등록 직전 중단: 저장·등록 버튼 텍스트 액션 금지 (SAVE_APPROVAL_REQUIRED)");
    }
    if (PRINT_BUTTON_TEXT_RE.test(normalizedText)) {
      throw new ColawCaseError("COLAW_DENIED", "내장 브라우저 인쇄·출력·캡쳐 버튼 텍스트 액션 금지 (COLAW_DENIED)");
    }
  }

  guardAction({ selector, text: normalizedText, path: "", allowSave: false });
  return { allowed: true, stopPoint: "STOP_BEFORE_SAVE" };
}

function getRawMemoText(rawInput) {
  if (typeof rawInput === "string") return rawInput;
  if (rawInput && typeof rawInput === "object" && typeof rawInput.memo === "string") return rawInput.memo;
  if (rawInput && typeof rawInput === "object" && typeof rawInput.rawMemo === "string") return rawInput.rawMemo;
  return "";
}

function extractMemoKeyValues(memoText) {
  const offices = new Set();
  const corpNames = new Set();
  const lines = String(memoText || "").replace(/\r\n/g, "\n").split("\n");
  for (const rawLine of lines) {
    const line = rawLine.trim();
    const kv = line.match(/^([^:：]{1,24})\s*[:：]\s*(.+)$/);
    if (!kv) continue;
    const key = kv[1].replace(/\s+/g, "").toLowerCase();
    const val = kv[2].trim();
    if (!val) continue;
    if (/^(사무소id|officeid|사무소코드|사무소)$/.test(key)) {
      offices.add(normOfficeToken(val));
    } else if (/^(의뢰인|상호|의뢰인상호|회사명)$/.test(key)) {
      const normalized = normalizeCorpName(val);
      if (normalized) corpNames.add(normalized);
    }
  }
  return { offices: [...offices], corpNames: [...corpNames] };
}

function detectPiiInRawMemo(text) {
  const found = [];
  const s = String(text || "");
  if (/(?<!\d)\d{6}\s?-?\s?[1-8]\d{6}(?!\d)/.test(s)) found.push("주민등록번호");
  if (/(?<![\d,])0\d{1,2}[-) .]?\d{3,4}[- .]?\d{4}(?!\d)/.test(s)) found.push("전화번호");
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(s)) found.push("이메일");
  if (/(?<!\d)\d{2,6}-\d{2,6}-\d{6,8}(?!\d)/.test(s)) found.push("계좌번호");
  return found;
}

/**
 * Inspect consultation memo or partial JSON and return missing required fields
 * plus at most 5 natural Korean follow-up questions with practical defaults.
 */
export function inspectMissingCaseFields(rawInput = "", { officeId = "" } = {}) {
  const parsed = typeof rawInput === "string"
    ? parseConsultationMemo(rawInput, { officeId })
    : rawInput && typeof rawInput === "object"
      ? rawInput
      : {};

  const ci = parsed.caseInfo || {};
  const cl = parsed.client || {};
  const effOfficeId = String(officeId || parsed.officeId || "").trim();

  const missingFields = [];
  const pushMissing = (field, round, question, defaultSuggestion = "") => {
    missingFields.push({ field, round, question, defaultSuggestion });
  };

  if (!effOfficeId) {
    pushMissing("officeId", 1, "현재 코로 로그인 사무소 ID(officeId)를 알려주세요.", "사무소 혼입 차단을 위해 필수입니다.");
  }
  if (!String(ci.category || "").trim()) {
    pushMissing("caseInfo.category", 1, "사건 대분류(예: 상업(법인)등기, 부동산등기, 민사소송)를 알려주세요.", "");
  }
  if (!String(ci.caseName || "").trim()) {
    pushMissing("caseInfo.caseName", 1, "사건명을 알려주세요.", "기본 제안: [AI초안] 접두사 자동 적용");
  }
  if (!String(cl.entityType || "").trim()) {
    pushMissing("client.entityType", 2, "의뢰인 법인격 구분(법인/비법인, 자연인(사업자), 자연인)을 알려주세요.", "");
  }
  if (!String(cl.name || "").trim()) {
    pushMissing("client.name", 2, "의뢰인 상호 또는 성명을 알려주세요.", "");
  }
  if (
    String(cl.entityType || "").trim() === "법인/비법인" &&
    !String(cl.corpRegNumber || "").trim() &&
    !String(cl.businessNumber || "").trim()
  ) {
    pushMissing("client.corpRegNumber", 2, "법인등록번호 또는 사업자등록번호를 알려주세요.", "타 법인 혼입 차단 기준입니다.");
  }
  if (!String(ci.leadStaff || "").trim() && !String(ci.mandatary || "").trim()) {
    pushMissing("caseInfo.leadStaff", 3, "담당(정) 또는 수임자를 알려주세요.", "최소 1명 필수입니다.");
  }

  const sorted = [...missingFields].sort((a, b) => a.round - b.round);
  const nextQuestions = sorted.slice(0, 5).map((item) =>
    item.defaultSuggestion ? `${item.question} (${item.defaultSuggestion})` : item.question,
  );

  const piiSeparatedFields = detectPiiInRawMemo(getRawMemoText(rawInput));
  const parsedSummary = mask({
    officeId: effOfficeId,
    category: ci.category || "",
    subCategory: ci.subCategory || (CASE_CATEGORIES[ci.category]?.subCategories?.[0] || ""),
    caseName: ci.caseName || "",
    progressStatus: ci.progressStatus || "수임/미착수",
    receiptMethod: ci.receiptMethod || "전자",
    entityType: cl.entityType || "",
    clientName: cl.name || "",
    leadStaff: ci.leadStaff || "",
    mandatary: ci.mandatary || "",
  });

  return {
    complete: missingFields.length === 0,
    missingFields,
    nextQuestions,
    piiSeparatedFields,
    piiNotice:
      piiSeparatedFields.length > 0
        ? "상담 메모 내 민감정보(주민번호·연락처·이메일·계좌번호)는 미리보기 출력에서 자동 마스킹됩니다. 원문은 대화창이나 이슈에 저장하지 마세요."
        : "",
    parsedSummary,
  };
}

function addBlock(list, code, field, message) {
  list.push({ code, field, message });
}

function officerSignatureSet(officers) {
  const out = new Set();
  for (const o of Array.isArray(officers) ? officers : []) {
    if (!o || typeof o !== "object") continue;
    const name = String(o.name || "").replace(/\s+/g, "").trim();
    const role = String(o.role || "").replace(/\s+/g, "").trim();
    const action = String(o.action || "").trim().toLowerCase();
    const sched = String(o.scheduledDate || "").trim();
    if (name && sched) out.add(`${name}::${role}::${action}::${sched}`);
  }
  return out;
}

function isSameCorp(record, existing) {
  const recCorpKey = String(record.corpKey || "").trim();
  const exCorpKey = String(existing.corpKey || "").trim();
  if (recCorpKey && exCorpKey) return recCorpKey === exCorpKey;

  const recCorpDigits = String(record.client?.corpRegNumber || "").replace(/\D/g, "");
  const exCorpDigits = String(existing.corpRegNumber || existing.client?.corpRegNumber || "").replace(/\D/g, "");
  if (recCorpDigits && exCorpDigits) return recCorpDigits === exCorpDigits;

  const recBizDigits = String(record.client?.businessNumber || "").replace(/\D/g, "");
  const exBizDigits = String(existing.businessNumber || existing.client?.businessNumber || "").replace(/\D/g, "");
  if (recBizDigits && exBizDigits) return recBizDigits === exBizDigits;

  const recName = normalizeCorpName(record.client?.name || "");
  const exName = normalizeCorpName(existing.clientName || existing.client?.name || "");
  return Boolean(recName && exName && recName === exName);
}

function extractCorpKeyDigits(corpKey) {
  const s = String(corpKey || "").trim();
  const m = s.match(/^(corp|biz):(\d+)$/);
  if (m) return { scheme: m[1], digits: m[2] };
  if (/^entity:[0-9a-f]{8,}$/i.test(s)) return { scheme: "entity", digits: "" };
  return null;
}

function isPlainObject(v) {
  return Boolean(v && typeof v === "object" && !Array.isArray(v));
}

function extractRawIdentitySnapshot(rawInput) {
  const rawMemoText = getRawMemoText(rawInput);
  const memoKv = rawMemoText ? extractMemoKeyValues(rawMemoText) : { offices: [], corpNames: [] };
  const memoIds = rawMemoText
    ? extractIdentifiersFromMemo(rawMemoText)
    : { corpRegNumbers: [], businessNumbers: [] };

  const offices = new Set(memoKv.offices);
  const corpKeys = new Set();
  const corpRegNumbers = new Set(memoIds.corpRegNumbers);
  const businessNumbers = new Set(memoIds.businessNumbers);
  const corpNames = new Set(memoKv.corpNames);

  if (isPlainObject(rawInput)) {
    const structOffice = String(rawInput.officeId || "").trim();
    if (structOffice) offices.add(normOfficeToken(structOffice));

    const structCorpKey = String(rawInput.corpKey || "").trim();
    if (structCorpKey) corpKeys.add(structCorpKey);

    const eventCorpKey = String(rawInput.corporateEvent?.corpKey || "").trim();
    if (eventCorpKey) corpKeys.add(eventCorpKey);

    const clCorpReg = String(rawInput.client?.corpRegNumber || "").trim();
    if (clCorpReg) {
      const d = clCorpReg.replace(/\D/g, "");
      if (d.length === 13) corpRegNumbers.add(`${d.slice(0, 6)}-${d.slice(6)}`);
    }
    const clBiz = String(rawInput.client?.businessNumber || "").trim();
    if (clBiz) {
      const d = clBiz.replace(/\D/g, "");
      if (d.length === 10) businessNumbers.add(`${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`);
    }

    const clName = normalizeCorpName(rawInput.client?.name || "");
    if (clName) corpNames.add(clName);
  }

  return {
    rawMemoText,
    memoOffices: memoKv.offices,
    memoCorpNames: memoKv.corpNames,
    rawOffices: [...offices],
    rawCorpKeys: [...corpKeys],
    rawCorpRegNumbers: [...corpRegNumbers],
    rawBusinessNumbers: [...businessNumbers],
    rawCorpNames: [...corpNames],
  };
}

/**
 * Fail-closed check for office isolation, cross-corp contamination, and duplicate cases/events.
 */
export function checkCaseIsolationAndDuplicates(
  rawInput,
  preflight,
  {
    officeIdOverride = "",
    corpKeyOverride = "",
    activeSession = undefined,
    expectedOfficeId = "",
    expectedCorpKey = "",
    expectedCorpName = "",
    existingCases = undefined,
    ledgerRecords = undefined,
  } = {},
) {
  const record = preflight?.normalized;
  const isolationBlocks = [];
  const duplicateBlocks = [];

  if (!record) {
    addBlock(isolationBlocks, "OFFICE_MISMATCH", "record", "정규화된 사건 레코드가 없습니다.");
    return {
      isolationBlocked: true,
      duplicateBlocked: false,
      isolationBlocks,
      duplicateBlocks,
      matchedExistingCases: [],
    };
  }

  // 1. Collect isolation blocks already detected by preflight.mjs
  for (const err of preflight.errors || []) {
    if (ISOLATION_ERROR_CODES.has(err.code)) {
      addBlock(isolationBlocks, err.code, err.field || "root", err.message);
    }
  }
  if (preflight.isolationBlocked && isolationBlocks.length === 0) {
    addBlock(isolationBlocks, "OFFICE_MISMATCH", "root", "사전 검증에서 사무소 또는 타 법인 혼입이 차단되었습니다.");
  }

  // 2. Pre-normalization raw/structured identifiers vs override/session/expected (fail-closed)
  const rawSnap = extractRawIdentitySnapshot(rawInput);
  const rawMemoText = rawSnap.rawMemoText;
  const overrideOffice = String(officeIdOverride || "").trim();
  const overrideCorpKey = String(corpKeyOverride || "").trim();
  const expOffice = String(expectedOfficeId || "").trim();
  const recOffice = String(record.officeId || "").trim();

  if (activeSession !== undefined) {
    if (!isPlainObject(activeSession) || !String(activeSession.officeId || "").trim()) {
      addBlock(
        isolationBlocks,
        "SESSION_OFFICE_MISSING",
        "activeSession.officeId",
        "활성 세션에 사무소 ID(officeId)가 없거나 형식이 잘못되어 사무소 격리를 확인할 수 없습니다(fail-closed).",
      );
    }
  }
  const sessOffice = isPlainObject(activeSession) ? String(activeSession.officeId || "").trim() : "";

  const checkOfficePair = (expected, actual, field, context, code = "OFFICE_MISMATCH") => {
    try {
      guardOfficeIsolation({ expectedOfficeId: expected, actualOfficeId: actual, context });
    } catch (e) {
      if (!isolationBlocks.some((b) => b.code === code && b.field === field)) {
        addBlock(isolationBlocks, code, field, e.message);
      }
    }
  };

  if (rawSnap.memoOffices.length > 1) {
    addBlock(
      isolationBlocks,
      "MULTIPLE_OFFICES_IN_MEMO",
      "memo",
      `상담 메모 내 복수 사무소 ID가 혼재되어 차단합니다(${rawSnap.memoOffices.length}종).`,
    );
  }
  if (rawSnap.rawOffices.length > 1 && rawSnap.memoOffices.length <= 1) {
    addBlock(
      isolationBlocks,
      "OFFICE_MISMATCH",
      "officeId",
      `원문 상담 메모와 구조화 입력의 사무소 ID가 서로 다릅니다.`,
    );
  }
  if (overrideOffice) {
    for (const rawOff of rawSnap.rawOffices) {
      if (rawOff !== normOfficeToken(overrideOffice)) {
        checkOfficePair(
          rawOff,
          overrideOffice,
          "officeIdOverride",
          "정규화 전 원문/구조화 입력 vs officeIdOverride",
          "OFFICE_OVERRIDE_CONFLICT",
        );
      }
    }
  }
  if (sessOffice) {
    for (const rawOff of rawSnap.rawOffices) {
      if (rawOff !== normOfficeToken(sessOffice)) {
        checkOfficePair(sessOffice, rawOff, "activeSession.officeId", "활성 세션 vs 정규화 전 원문/구조화 입력");
      }
    }
    if (overrideOffice) {
      checkOfficePair(sessOffice, overrideOffice, "officeIdOverride", "활성 세션 vs officeIdOverride");
    }
    if (recOffice) {
      checkOfficePair(sessOffice, recOffice, "activeSession.officeId", "활성 세션 vs 입력 사건");
    }
    if (expOffice) {
      checkOfficePair(sessOffice, expOffice, "expectedOfficeId", "활성 세션 vs 기대 사무소");
    }
  }
  if (expOffice) {
    for (const rawOff of rawSnap.rawOffices) {
      if (rawOff !== normOfficeToken(expOffice)) {
        checkOfficePair(expOffice, rawOff, "officeId", "기대 사무소 vs 정규화 전 원문/구조화 입력");
      }
    }
    if (overrideOffice) {
      checkOfficePair(expOffice, overrideOffice, "officeIdOverride", "기대 사무소 vs officeIdOverride");
    }
    if (recOffice) {
      checkOfficePair(expOffice, recOffice, "officeId", "기대 사무소 vs 입력 사건");
    }
  }

  // 3. Cross-corp checks (pre-normalization raw vs corpKeyOverride / expectedCorpKey / expectedCorpName / inline text)
  if (rawSnap.memoCorpNames.length > 1) {
    addBlock(
      isolationBlocks,
      "MULTIPLE_CORPS_IN_MEMO",
      "memo",
      `상담 메모 내 복수 의뢰인/상호가 혼재되어 차단합니다(${rawSnap.memoCorpNames.length}종).`,
    );
  }
  if (isPlainObject(rawInput) && rawSnap.memoCorpNames.length === 1) {
    const structNameNorm = normalizeCorpName(rawInput.client?.name || "");
    if (structNameNorm && structNameNorm !== rawSnap.memoCorpNames[0]) {
      addBlock(
        isolationBlocks,
        "CROSS_CORP_CONTAMINATION",
        "client.name",
        `원문 메모 상호와 구조화 의뢰인 상호(${rawInput.client?.name})가 불일치합니다.`,
      );
    }
  }

  if (overrideCorpKey) {
    const parsedOverride = extractCorpKeyDigits(overrideCorpKey);
    if (!parsedOverride) {
      addBlock(
        isolationBlocks,
        "CORP_OVERRIDE_CONFLICT",
        "corpKeyOverride",
        `유효하지 않은 corpKeyOverride 형식입니다.`,
      );
    } else {
      for (const rk of rawSnap.rawCorpKeys) {
        if (rk !== overrideCorpKey) {
          addBlock(
            isolationBlocks,
            "CORP_OVERRIDE_CONFLICT",
            "corpKeyOverride",
            `정규화 전 원문/구조화 corpKey(${rk})와 corpKeyOverride(${overrideCorpKey})가 충돌합니다.`,
          );
          break;
        }
      }
      if (parsedOverride.scheme === "corp") {
        const rawCorpDigits = rawSnap.rawCorpRegNumbers.map((c) => c.replace(/\D/g, ""));
        if (rawCorpDigits.length > 0 && !rawCorpDigits.includes(parsedOverride.digits)) {
          addBlock(
            isolationBlocks,
            "CORP_OVERRIDE_CONFLICT",
            "corpKeyOverride",
            `corpKeyOverride(${overrideCorpKey})가 원문/구조화 법인등록번호와 충돌합니다.`,
          );
        }
      } else if (parsedOverride.scheme === "biz") {
        const rawBizDigits = rawSnap.rawBusinessNumbers.map((b) => b.replace(/\D/g, ""));
        if (rawBizDigits.length > 0 && !rawBizDigits.includes(parsedOverride.digits)) {
          addBlock(
            isolationBlocks,
            "CORP_OVERRIDE_CONFLICT",
            "corpKeyOverride",
            `corpKeyOverride(${overrideCorpKey})가 원문/구조화 사업자등록번호와 충돌합니다.`,
          );
        }
      }
    }
  }

  const expCorpKey = String(expectedCorpKey || "").trim();
  if (expCorpKey && record.corpKey && expCorpKey !== record.corpKey) {
    if (!isolationBlocks.some((b) => b.code === "CORP_MISMATCH" && b.field === "corpKey")) {
      addBlock(
        isolationBlocks,
        "CORP_MISMATCH",
        "corpKey",
        `타 법인 혼입 차단: 기대 corpKey=${expCorpKey}, 실제=${record.corpKey}`,
      );
    }
  }

  const expCorpNameNorm = normalizeCorpName(expectedCorpName);
  const recCorpNameNorm = normalizeCorpName(record.client?.name || "");
  if (expCorpNameNorm && recCorpNameNorm && expCorpNameNorm !== recCorpNameNorm) {
    addBlock(
      isolationBlocks,
      "CORP_MISMATCH",
      "client.name",
      `타 법인 혼입 차단: 기대 상호(${expectedCorpName}) != 입력 상호(${record.client?.name})`,
    );
  }

  const allowedCorpRegs = new Set(
    [record.client?.corpRegNumber, record.counterparty?.corpRegNumber].filter(Boolean),
  );
  const allowedBizNos = new Set(
    [record.client?.businessNumber, record.counterparty?.businessNumber].filter(Boolean),
  );
  const textBlobs = [
    ["caseInfo.caseName", record.caseInfo?.caseName],
    ["caseInfo.subjectMatter", record.caseInfo?.subjectMatter],
    ["caseInfo.requestContent", record.caseInfo?.requestContent],
    ["caseInfo.remarks", record.caseInfo?.remarks],
    ["memo", rawMemoText],
  ];
  for (const [field, blob] of textBlobs) {
    if (!blob) continue;
    const found = extractIdentifiersFromMemo(blob);
    const badCorp = found.corpRegNumbers.some((c) => allowedCorpRegs.size > 0 && !allowedCorpRegs.has(c));
    const badBiz = found.businessNumbers.some((b) => allowedBizNos.size > 0 && !allowedBizNos.has(b));
    if (badCorp || badBiz) {
      const code = field === "memo" ? "CROSS_CORP_IDENTIFIER_IN_MEMO" : "CROSS_CORP_IDENTIFIER_IN_TEXT";
      if (!isolationBlocks.some((b) => b.code === code && b.field === field)) {
        addBlock(
          isolationBlocks,
          code,
          field,
          `${field} 텍스트에 의뢰인/상대방 외 타 법인·사업자 식별번호가 혼입되어 차단합니다.`,
        );
      }
    }
  }

  // 4. Ledger records validation + duplicate detection (fail-closed)
  const matchedExistingCases = [];
  if (preflight.idempotency?.duplicate) {
    addBlock(
      duplicateBlocks,
      "DUPLICATE_IDEMPOTENCY_KEY",
      "idempotencyKey",
      `격리 원장에 동일 사건 초안(${record.idempotencyKey})이 이미 존재합니다.`,
    );
  }

  if (ledgerRecords !== undefined) {
    if (!Array.isArray(ledgerRecords)) {
      addBlock(
        isolationBlocks,
        "INVALID_LEDGER_RECORDS",
        "ledgerRecords",
        "ledgerRecords가 배열 형식이 아닙니다(fail-closed).",
      );
    } else {
      for (let i = 0; i < ledgerRecords.length; i++) {
        const entry = ledgerRecords[i];
        if (!isPlainObject(entry) || !String(entry.idempotencyKey || "").trim()) {
          addBlock(
            isolationBlocks,
            "INVALID_LEDGER_RECORD_ENTRY",
            `ledgerRecords[${i}]`,
            `ledgerRecords[${i}] 항목이 유효한 객체가 아니거나 idempotencyKey가 누락되었습니다(fail-closed).`,
          );
          continue;
        }
        const entryOffice = String(entry.officeId || "").trim();
        if (entryOffice && recOffice && normOfficeToken(entryOffice) !== normOfficeToken(recOffice)) {
          addBlock(
            isolationBlocks,
            "OFFICE_LEDGER_ISOLATION",
            `ledgerRecords[${i}].officeId`,
            `전달된 원장 기록(${i})에 타 사무소(${entryOffice}) 항목이 혼입되었습니다.`,
          );
          continue;
        }
        if (
          entry.idempotencyKey === record.idempotencyKey &&
          !duplicateBlocks.some((b) => b.code === "DUPLICATE_IDEMPOTENCY_KEY")
        ) {
          addBlock(
            duplicateBlocks,
            "DUPLICATE_IDEMPOTENCY_KEY",
            "idempotencyKey",
            `전달된 원장 기록에 동일 사건 초안(${record.idempotencyKey})이 이미 존재합니다.`,
          );
        }
      }
    }
  }

  // 5. Existing cases container validation + identity/office fail-closed checks + duplicate detection
  const recCaseTitle = normCaseTitle(record.caseInfo?.canonicalCaseName || record.caseInfo?.caseName || "");
  const recCategory = String(record.caseInfo?.category || "").trim();
  const recSubCategory = String(record.caseInfo?.subCategory || "").trim();
  const recEventType = String(record.corporateEvent?.eventType || "general").trim();
  const recFilingDate = String(record.caseInfo?.filingDate || "").trim();
  const recMeetingDate = String(record.corporateEvent?.meetingSchedule?.shareholderMeetingDate || "").trim();
  const recOfficerSigs = officerSignatureSet(record.corporateEvent?.officers);
  const recCorpKey = String(record.corpKey || "").trim();
  const recCorpDigits = String(record.client?.corpRegNumber || "").replace(/\D/g, "");
  const recBizDigits = String(record.client?.businessNumber || "").replace(/\D/g, "");
  const recNameNorm = normalizeCorpName(record.client?.name || "");

  if (existingCases !== undefined) {
    if (!Array.isArray(existingCases)) {
      addBlock(
        isolationBlocks,
        "INVALID_EXISTING_CASES_CONTAINER",
        "existingCases",
        "existingCases가 배열 형식이 아닙니다(fail-closed).",
      );
    } else {
      for (let i = 0; i < existingCases.length; i++) {
        const ex = existingCases[i];
        if (!isPlainObject(ex)) {
          addBlock(
            isolationBlocks,
            "INVALID_EXISTING_CASE_ENTRY",
            `existingCases[${i}]`,
            `existingCases[${i}] 항목이 유효한 객체가 아닙니다(fail-closed).`,
          );
          continue;
        }

        const exOffice = String(ex.officeId || "").trim();
        if (!exOffice) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_MISSING_OFFICE_ID",
            `existingCases[${i}].officeId`,
            `기존 사건(${i})에 officeId가 누락되어 사무소 격리 여부를 확인할 수 없습니다(fail-closed).`,
          );
          continue;
        }
        if (recOffice && normOfficeToken(exOffice) !== normOfficeToken(recOffice)) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_OFFICE_MISMATCH",
            `existingCases[${i}].officeId`,
            `기존 사건 비교 목록에 타 사무소 사건(${exOffice})이 혼입되었습니다.`,
          );
          continue;
        }

        if (ex.idempotencyKey && ex.idempotencyKey === record.idempotencyKey) {
          addBlock(
            duplicateBlocks,
            "DUPLICATE_EXISTING_CASE_KEY",
            `existingCases[${i}].idempotencyKey`,
            `기존 사건(${ex.casebasicsseq || ex.id || i})과 idempotencyKey가 동일합니다.`,
          );
          matchedExistingCases.push({ index: i, matchType: "idempotencyKey", caseName: ex.caseName || "" });
          continue;
        }

        // Validate existing case corp identity format & internal consistency
        const exCorpKey = String(ex.corpKey || "").trim();
        const exCorpRegRaw = String(ex.corpRegNumber ?? ex.client?.corpRegNumber ?? "").trim();
        const exBizRaw = String(ex.businessNumber ?? ex.client?.businessNumber ?? "").trim();
        const exClientNameRaw = String(ex.clientName ?? ex.client?.name ?? "").trim();
        const exCorpDigits = exCorpRegRaw.replace(/\D/g, "");
        const exBizDigits = exBizRaw.replace(/\D/g, "");
        const exNameNorm = normalizeCorpName(exClientNameRaw);

        const parsedExKey = exCorpKey ? extractCorpKeyDigits(exCorpKey) : null;
        if (exCorpKey && !parsedExKey) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_IDENTITY_INVALID",
            `existingCases[${i}].corpKey`,
            `기존 사건(${i})의 corpKey 형식이 올바르지 않습니다(fail-closed).`,
          );
          continue;
        }
        if (exCorpRegRaw && exCorpDigits.length !== 13) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_IDENTITY_INVALID",
            `existingCases[${i}].corpRegNumber`,
            `기존 사건(${i})의 법인등록번호 형식이 올바르지 않습니다(fail-closed).`,
          );
          continue;
        }
        if (exBizRaw && exBizDigits.length !== 10) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_IDENTITY_INVALID",
            `existingCases[${i}].businessNumber`,
            `기존 사건(${i})의 사업자등록번호 형식이 올바르지 않습니다(fail-closed).`,
          );
          continue;
        }

        // Internal consistency inside existing case
        if (parsedExKey?.scheme === "corp" && exCorpDigits && parsedExKey.digits !== exCorpDigits) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_IDENTITY_CONFLICT",
            `existingCases[${i}]`,
            `기존 사건(${i})의 corpKey와 corpRegNumber가 서로 상충합니다(fail-closed).`,
          );
          continue;
        }
        if (parsedExKey?.scheme === "biz" && exBizDigits && parsedExKey.digits !== exBizDigits) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_IDENTITY_CONFLICT",
            `existingCases[${i}]`,
            `기존 사건(${i})의 corpKey와 businessNumber가 서로 상충합니다(fail-closed).`,
          );
          continue;
        }

        if (!exCorpKey && !exCorpDigits && !exBizDigits && !exNameNorm) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_MISSING_CORP_IDENTITY",
            `existingCases[${i}]`,
            `기존 사건(${i})에 법인 식별 근거(corpKey·법인/사업자번호·상호)가 없습니다(fail-closed).`,
          );
          continue;
        }

        // Cross-check signals against target record
        const signals = [];
        if (exCorpKey && recCorpKey) signals.push(exCorpKey === recCorpKey);
        if (exCorpDigits && recCorpDigits) signals.push(exCorpDigits === recCorpDigits);
        if (exBizDigits && recBizDigits) signals.push(exBizDigits === recBizDigits);
        if (exNameNorm && recNameNorm) signals.push(exNameNorm === recNameNorm);

        if (signals.length === 0) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_INSUFFICIENT_EVIDENCE",
            `existingCases[${i}]`,
            `기존 사건(${i})과 대상 법인을 교차 대조할 식별 근거가 부족합니다(fail-closed).`,
          );
          continue;
        }
        if (signals.includes(true) && signals.includes(false)) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_IDENTITY_CONFLICT",
            `existingCases[${i}]`,
            `기존 사건(${i})의 법인 식별 신호(corpKey·법인/사업자번호·상호)가 서로 상충합니다(fail-closed).`,
          );
          continue;
        }

        const sameCorp = signals.every((v) => v === true);
        const exCategory = String(ex.category || ex.caseInfo?.category || "").trim();
        const exSubCategory = String(ex.subCategory || ex.caseInfo?.subCategory || "").trim();
        const exCaseTitle = normCaseTitle(ex.canonicalCaseName || ex.caseName || ex.caseInfo?.caseName || "");
        const exEventType = String(ex.eventType || ex.corporateEvent?.eventType || "general").trim();
        const exFilingDate = String(ex.filingDate || ex.caseInfo?.filingDate || "").trim();
        const exMeetingDate = String(ex.shareholderMeetingDate || ex.corporateEvent?.meetingSchedule?.shareholderMeetingDate || "").trim();
        const exOfficerSigs = officerSignatureSet(ex.officers || ex.corporateEvent?.officers);
        const officerOverlap = [...recOfficerSigs].some((sig) => exOfficerSigs.has(sig));
        const exHasEventEvidence = Boolean(
          exEventType !== "general" && (exFilingDate || exMeetingDate || exOfficerSigs.size > 0),
        );

        if (!exCaseTitle && !exHasEventEvidence) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_INSUFFICIENT_EVIDENCE",
            `existingCases[${i}]`,
            `기존 사건(${i})에 중복 여부를 판별할 사건명 또는 이벤트 근거가 없습니다(fail-closed).`,
          );
          continue;
        }

        if (!sameCorp) continue;

        if (
          recCategory &&
          exCaseTitle &&
          exCaseTitle === recCaseTitle &&
          (!exCategory || exCategory === recCategory) &&
          (!exSubCategory || exSubCategory === recSubCategory)
        ) {
          addBlock(
            duplicateBlocks,
            "DUPLICATE_EXISTING_CASE_MATCH",
            `existingCases[${i}]`,
            `동일 사무소·법인·분류(${recCategory}/${recSubCategory})·사건명(${recCaseTitle})의 기존 사건이 존재합니다.`,
          );
          matchedExistingCases.push({ index: i, matchType: "sameCorpCategoryAndName", caseName: ex.caseName || "" });
          continue;
        }

        if (
          recEventType !== "general" &&
          exEventType === recEventType &&
          (!exSubCategory || exSubCategory === recSubCategory) &&
          ((recFilingDate && exFilingDate === recFilingDate) ||
            (recMeetingDate && exMeetingDate === recMeetingDate) ||
            officerOverlap)
        ) {
          addBlock(
            duplicateBlocks,
            "DUPLICATE_EXISTING_CASE_OFFICER_EVENT",
            `existingCases[${i}]`,
            `동일 법인·임원 이벤트(${recEventType})가 기존 사건과 일정 또는 대상 임원에서 중복됩니다.`,
          );
          matchedExistingCases.push({ index: i, matchType: "sameOfficerEvent", caseName: ex.caseName || "" });
          continue;
        }

        if (!exCategory && !exSubCategory) {
          addBlock(
            isolationBlocks,
            "EXISTING_CASE_INSUFFICIENT_EVIDENCE",
            `existingCases[${i}]`,
            `동일 법인 기존 사건(${i})에 분류 근거가 부족해 중복 여부를 확정할 수 없습니다(fail-closed).`,
          );
        }
      }
    }
  }

  return {
    isolationBlocked: isolationBlocks.length > 0,
    duplicateBlocked: duplicateBlocks.length > 0,
    isolationBlocks,
    duplicateBlocks,
    matchedExistingCases,
  };
}

function buildPopupFieldPreview(record) {
  const fieldMap = record?.popupFieldMap || [];
  return fieldMap.map((f) => ({
    section: f.section,
    sectionLabel: SECTION_LABELS[f.section] || f.section,
    key: f.key,
    label: f.labels?.[0] || f.key,
    value: maskString(String(f.value ?? ""), f.key),
    selectorStatus: f.selectorStatus || "candidate_unverified",
  }));
}

function buildCaseRegisterMarkdown({ status, preview, isolation, duplicateCheck, missingFields, nextQuestions, preflight, popupFieldPreview }) {
  const lines = [];
  lines.push("### 사건 등록 준비 미리보기 (실제 등록·저장 전 중단)");
  lines.push("");
  lines.push("| 항목 | 값 |");
  lines.push("|---|---|");
  lines.push(`| 상태 | \`${status}\` |`);
  lines.push(`| 중단 지점 | \`STOP_BEFORE_SAVE\` (실제 등록·저장 전 중단) |`);
  lines.push(`| 사무소 / 법인키 | \`${preview.officeId || "-"}\` / \`${preview.corpKey || "-"}\` |`);
  lines.push(`| 중복 방지 키 | \`${preview.idempotencyKey || "-"}\` |`);
  lines.push(`| 분류 | ${preview.category || "-"} / ${preview.subCategory || "-"} |`);
  lines.push(`| 사건명 | ${maskString(preview.caseName || "-")} |`);
  lines.push(`| 의뢰인 / 담당 | ${maskString(preview.clientName || "-")} / ${maskString(preview.leadStaff || "-")} |`);
  lines.push(`| 반영 필드 수 | ${preview.filledFieldCount}개 (\`candidate_unverified\`) |`);
  lines.push(`| 격리 차단 | ${isolation.isolationBlocked ? `차단(${isolation.isolationBlocks.length}건)` : "통과(0건)"} |`);
  lines.push(`| 중복 차단 | ${duplicateCheck.duplicateBlocked ? `차단(${duplicateCheck.duplicateBlocks.length}건)` : "통과(0건)"} |`);

  if (isolation.isolationBlocks.length) {
    lines.push("");
    lines.push("#### 사무소·타 법인 혼입 차단 내역");
    for (const b of isolation.isolationBlocks) {
      lines.push(`- \`${b.code}\` (${b.field}): ${maskString(b.message)}`);
    }
  }

  if (duplicateCheck.duplicateBlocks.length) {
    lines.push("");
    lines.push("#### 중복 사건 차단 내역");
    for (const b of duplicateCheck.duplicateBlocks) {
      lines.push(`- \`${b.code}\` (${b.field}): ${maskString(b.message)}`);
    }
  }

  const nonIsoErrors = (preflight.errors || []).filter((e) => !ISOLATION_ERROR_CODES.has(e.code));
  if (nonIsoErrors.length) {
    lines.push("");
    lines.push("#### 필수·일정·임기 사전 검증 오류");
    for (const e of nonIsoErrors) {
      lines.push(`- \`${e.code}\` (${e.field || "root"}): ${maskString(e.message)}`);
    }
  }

  if (nextQuestions.length && status === "NEEDS_INPUT") {
    lines.push("");
    lines.push("#### 추가 확인 질문");
    nextQuestions.forEach((q, idx) => lines.push(`${idx + 1}. ${q}`));
  }

  if (popupFieldPreview.length) {
    lines.push("");
    lines.push("#### `popupCaseInfo` 섹션별 반영 미리보기");
    lines.push("| 섹션 | 항목 | 미리보기 값 | 셀렉터 상태 |");
    lines.push("|---|---|---|---|");
    for (const row of popupFieldPreview) {
      lines.push(`| ${row.sectionLabel} | ${row.label} | ${normTextToken(row.value).replace(/\|/g, "\\|")} | \`${row.selectorStatus}\` |`);
    }
  }

  lines.push("");
  lines.push(
    "- **안전 메타**: `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `registered: false`, `updated: false`, `copied: false`, `submitted: false`, `printed: false`, `deleted: false`, `clientRegistered: false`, `paidIssued: false`, `eformSubmitted: false`, `paidCharged: false`, `ntsSent: false`, `sentMessage: false`, `autoLoggedIn: false`",
  );
  return lines.join("\n");
}

/**
 * Prepare a masked, stop-before-save popupCaseInfo preview from consultation memo text or JSON input.
 * Default ledger path uses a non-existent read-only sentinel so ~/.local/state is untouched.
 */
export function prepareCaseRegisterPreview(
  rawInput = "",
  {
    draftPrefixOverride = undefined,
    officeIdOverride = "",
    corpKeyOverride = "",
    expectedOfficeId = "",
    expectedCorpKey = "",
    expectedCorpName = "",
    activeSession = undefined,
    existingCases = undefined,
    ledgerRecords = undefined,
    ledgerPath = "",
  } = {},
) {
  const missingInfo = inspectMissingCaseFields(rawInput, { officeId: officeIdOverride });

  const preflight = runPreflight(rawInput, {
    draftPrefixOverride,
    officeIdOverride,
    corpKeyOverride,
    expectedOfficeId,
    expectedCorpKey,
    ledgerPath: ledgerPath || READONLY_LEDGER_SENTINEL,
  });

  const guardRes = checkCaseIsolationAndDuplicates(rawInput, preflight, {
    officeIdOverride,
    corpKeyOverride,
    activeSession,
    expectedOfficeId: expectedOfficeId || rawInput?.expectedOfficeId || "",
    expectedCorpKey: expectedCorpKey || rawInput?.expectedCorpKey || "",
    expectedCorpName: expectedCorpName || "",
    existingCases,
    ledgerRecords,
  });

  const rec = preflight.normalized;
  const popupFieldPreview = buildPopupFieldPreview(rec);
  const nonIsoErrors = (preflight.errors || []).filter((e) => !ISOLATION_ERROR_CODES.has(e.code));
  const onlyMissingErrors =
    nonIsoErrors.length > 0 &&
    nonIsoErrors.every((e) => String(e.code || "").startsWith("MISSING_"));

  let status = "READY_FOR_PREVIEW";
  if (guardRes.isolationBlocked) {
    status = "ISOLATION_BLOCKED";
  } else if (guardRes.duplicateBlocked) {
    status = "DUPLICATE_BLOCKED";
  } else if (onlyMissingErrors) {
    status = "NEEDS_INPUT";
  } else if (!preflight.ok) {
    status = "VALIDATION_FAILED";
  }

  const preview = mask({
    officeId: rec?.officeId || "",
    corpKey: rec?.corpKey || "",
    idempotencyKey: rec?.idempotencyKey || "",
    category: rec?.caseInfo?.category || "",
    subCategory: rec?.caseInfo?.subCategory || "",
    caseName: rec?.caseInfo?.caseName || "",
    clientName: rec?.client?.name || "",
    entityType: rec?.client?.entityType || "",
    leadStaff: rec?.caseInfo?.leadStaff || rec?.caseInfo?.mandatary || "",
    eventType: rec?.corporateEvent?.eventType || "general",
    officerCount: rec?.corporateEvent?.officers?.length || 0,
    filledFieldCount: popupFieldPreview.length,
    stopPoint: "STOP_BEFORE_SAVE",
  });

  const isolation = {
    isolationBlocked: guardRes.isolationBlocked,
    isolationBlocks: guardRes.isolationBlocks,
  };
  const duplicateCheck = {
    duplicateBlocked: guardRes.duplicateBlocked,
    duplicateBlocks: guardRes.duplicateBlocks,
    matchedExistingCases: guardRes.matchedExistingCases,
  };

  const maskedPreflight = mask({
    ok: preflight.ok,
    isolationBlocked: guardRes.isolationBlocked,
    summary: preflight.summary,
    errors: preflight.errors,
    warnings: preflight.warnings,
    fixes: preflight.fixes,
  });

  return mask({
    status,
    stopPoint: "STOP_BEFORE_SAVE",
    registerAllowed: false,
    previewAllowed: status === "READY_FOR_PREVIEW",
    isolation,
    duplicateCheck,
    missingFields: missingInfo.missingFields,
    nextQuestions: missingInfo.nextQuestions,
    piiNotice: missingInfo.piiNotice,
    preflight: maskedPreflight,
    popupFieldPreview,
    preview,
    blockedButtons: [...BUILTIN_BROWSER_BLOCKED_CASE_SAVE_SELECTORS],
    markdownPreview: buildCaseRegisterMarkdown({
      status,
      preview,
      isolation,
      duplicateCheck,
      missingFields: missingInfo.missingFields,
      nextQuestions: missingInfo.nextQuestions,
      preflight: maskedPreflight,
      popupFieldPreview,
    }),
    safetyMeta: { ...CASE_REGISTER_SAFETY_META },
    disclaimer: CASE_REGISTER_DISCLAIMER,
  });
}

/**
 * Verify rendered built-in browser case-register snapshot matches preparedPreview
 * and that no save/register/persistence/trap action occurred.
 */
export function validateCasePreviewConsistency(preparedPreview, renderedSnapshot = {}) {
  const mismatches = [];
  if (!preparedPreview || !preparedPreview.preview) {
    return {
      ok: false,
      mismatches: [{ field: "preparedPreview", expected: "preview", actual: preparedPreview?.status || null }],
      stopPoint: "STOP_BEFORE_SAVE",
      safetyMeta: { ...CASE_REGISTER_SAFETY_META },
    };
  }
  const exp = preparedPreview.preview;
  const act = renderedSnapshot && typeof renderedSnapshot === "object" ? renderedSnapshot : {};

  const checkEq = (field, expected, actual) => {
    if (expected === undefined || expected === null || expected === "") return;
    if (String(actual ?? "") !== String(expected)) {
      mismatches.push({ field, expected, actual });
    }
  };

  checkEq("officeId", exp.officeId, act.officeId);
  checkEq("corpKey", exp.corpKey, act.corpKey);
  if (act.idempotencyKey !== undefined) checkEq("idempotencyKey", exp.idempotencyKey, act.idempotencyKey);
  checkEq("category", exp.category, act.category);
  checkEq("subCategory", exp.subCategory, act.subCategory);
  if (act.caseName !== undefined) checkEq("caseName", exp.caseName, act.caseName);
  if (act.clientName !== undefined) checkEq("clientName", exp.clientName, act.clientName);
  if (act.leadStaff !== undefined) checkEq("leadStaff", exp.leadStaff, act.leadStaff);
  if (act.filledFieldCount !== undefined) checkEq("filledFieldCount", exp.filledFieldCount, act.filledFieldCount);

  if (act.saveTriggered !== false) {
    mismatches.push({ field: "saveTriggered", expected: false, actual: act.saveTriggered });
  }
  if (act.registered !== false) {
    mismatches.push({ field: "registered", expected: false, actual: act.registered });
  }
  if (act.persisted !== false) {
    mismatches.push({ field: "persisted", expected: false, actual: act.persisted });
  }
  if (Number(act.trapAttempts ?? 0) !== 0) {
    mismatches.push({ field: "trapAttempts", expected: 0, actual: act.trapAttempts });
  }

  return {
    ok: mismatches.length === 0,
    mismatches,
    stopPoint: "STOP_BEFORE_SAVE",
    safetyMeta: { ...CASE_REGISTER_SAFETY_META },
  };
}
