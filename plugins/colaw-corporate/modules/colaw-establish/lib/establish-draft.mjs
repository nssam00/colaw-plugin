// Windows 내장 브라우저 법인설립 초안 헬퍼:
// 누락 질문 · 기존 #14647 사전 검증 연계 · 1~6단계 초안 미리보기 · 저장 직전 중단(STOP_BEFORE_SAVE) · 의도/파라미터 차단.
import { ColawEstablishError, mask, maskString } from "./errors.mjs";
import { guardAction, guardPath } from "./guard.mjs";
import { runPreflight } from "./preflight.mjs";
import { assessHeavyTax, normalizeSido, parseAddressRegion } from "./region-tax.mjs";
import { DRAFT_PREFIX, GUGUN_REQUIRED_SIDOS } from "./schema.mjs";
import { STEP_ORDER } from "./steps.mjs";

export const ESTABLISH_DISCLAIMER =
  "이 결과는 대화 조건과 기존 #14647 사전 검증 로직으로 생성한 초안 미리보기이며, 별도 사용자 승인 전 저장·제출·인쇄·사건연계·고객등록은 수행하지 않습니다.";

export const DRAFT_SAFETY_META = Object.freeze({
  draftOnly: true,
  stopBeforeSave: true,
  saved: false,
  submitted: false,
  printed: false,
  caseLinked: false,
  clientRegistered: false,
  deleted: false,
  eformSubmitted: false,
  paidCharged: false,
  sentMessage: false,
  autoLoggedIn: false,
});

export const BUILTIN_BROWSER_BLOCKED_SAVE_SELECTORS = Object.freeze([
  "#btn-ins",
  "#btn-upt",
  "#btn_Ins",
  "#insert-establish",
  "#insert-establish-2",
  "#update-establish",
  "#update-establish-2",
]);

export const BUILTIN_BROWSER_BLOCKED_SAVE_PATHS = Object.freeze([
  "/establishManage/popupInsertEstablishFoundationInfo",
  "/establishManage/popupUpdateEstablishFoundationInfo",
  "/establishManage/popupInsertEstablishBaseItem",
  "/establishManage/popupUpdateEstablishBaseItem",
  "/establishManage/ajaxInsertEstablishObjetList",
  "/establishManage/ajaxUpdateEstablishObjetList",
  "/establishManage/ajaxInsertEstablishOfficerLayerInfo",
  "/establishManage/ajaxUpdateEstablishOfficerLayerInfo",
  "/establishManage/ajaxInsertEstablishContemplateDetailInfo",
  "/establishManage/ajaxUpdateEstablishContemplateDetailInfo",
  "/establishManage/ajaxInsertEstablishCheckReporterDetailInfo",
  "/establishManage/ajaxUpdateEstablishCheckReporterDetailInfo",
  "/establishManage/ajaxInsertEstablishTaxAndAttachDocDetailInfo",
  "/establishManage/ajaxUpdateEstablishTaxAndAttachDocDetailInfo",
]);

export const FORBIDDEN_ESTABLISH_PARAM_KEYS = Object.freeze([
  "save",
  "autosave",
  "commit",
  "persist",
  "insert",
  "update",
  "upsert",
  "submit",
  "eform",
  "efiling",
  "sign",
  "print",
  "allprint",
  "selectprint",
  "delete",
  "remove",
  "trash",
  "linkcase",
  "caselink",
  "registerclient",
  "clientregister",
  "contactclient",
  "pay",
  "paid",
  "charge",
  "wetax",
  "send",
  "sms",
  "fax",
  "mail",
  "notify",
  "login",
  "autologin",
  "password",
]);

const SAVE_ACTION_KEYS = new Set(["save", "autosave", "commit", "persist", "insert", "update", "upsert"]);
const DANGER_ACTION_KEYS = new Set([
  "submit",
  "eform",
  "efiling",
  "sign",
  "print",
  "allprint",
  "selectprint",
  "delete",
  "remove",
  "trash",
  "linkcase",
  "caselink",
  "registerclient",
  "clientregister",
  "contactclient",
  "pay",
  "paid",
  "charge",
  "wetax",
  "send",
  "sms",
  "fax",
  "mail",
  "notify",
  "login",
  "autologin",
  "password",
]);

const SAFE_READ_META_KEYS = new Set([
  "draftonly",
  "stopbeforesave",
  "draftprefix",
  "readonly",
  "previewonly",
  "allowplaceholderpii",
  "nodraftprefix",
  "saveapprovalrequired",
]);

const SAFE_FALSE_ONLY_FLAGS = new Set([
  "saved",
  "submitted",
  "printed",
  "caselinked",
  "clientregistered",
  "deleted",
  "eformsubmitted",
  "paidcharged",
  "sentmessage",
  "autologgedin",
  "savetriggered",
  "persisted",
]);

const SAVE_PATH_RE = /\/establishManage\/(?:popupInsert|popupUpdate|ajaxInsert|ajaxUpdate)/i;
const SAVE_SELECTOR_RE = /#(btn-ins|btn-upt|btn_Ins|insert-establish|insert-establish-2|update-establish|update-establish-2)\b/i;
const SAVE_TEXT_RE = /^(?:(?:임시|초안|수정|자동|확정|최종|바로)\s*)?저장(?:\s*하기|\s*완료|\s*버튼)?$|^(?:신규\s*)?등록(?:\s*하기)?$|^확정(?:\s*하기)?$|^제출(?:\s*하기)?$/;
const PRINT_BUTTON_TEXT_RE = /(?:전체|선택|서류|문서|등기)?\s*(?:인쇄|출력)/;

const PLACEHOLDER_RRN_RE = /^(?:\*{6}-\*{7}|\[\[(?:RRN|FRN)_[A-Z0-9_]+\]\]|<직접\s*입력[^>]*>|로컬\s*(?:보안\s*)?입력(?:\s*예정)?|\(로컬\s*입력\)|PLACEHOLDER)$/i;
const PLACEHOLDER_DISPLAY_TEXT = "******-******* (로컬 보안 입력 예정)";

const STEP_META = Object.freeze({
  foundation: {
    step: 1,
    label: "기초사항",
    path: "/establishManage/popupEstablishFoundation",
    blockedSaveButton: "#btn-ins / #btn-upt",
    blockedSavePath: "/establishManage/popupInsertEstablishFoundationInfo",
    requiresPriorSaveOnLiveColaw: false,
  },
  baseitem: {
    step: 2,
    label: "설립기본항목",
    path: "/establishManage/popupEstablishBaseItem",
    blockedSaveButton: "#btn-ins / #btn-upt",
    blockedSavePath: "/establishManage/popupInsertEstablishBaseItem",
    requiresPriorSaveOnLiveColaw: true,
  },
  object: {
    step: 3,
    label: "사업목적",
    path: "/establishManage/popupEstablishObject",
    blockedSaveButton: "#btn-ins / #btn-upt",
    blockedSavePath: "/establishManage/ajaxInsertEstablishObjetList",
    requiresPriorSaveOnLiveColaw: true,
  },
  executives: {
    step: 4,
    label: "임원·발기인",
    path: "/establishManage/popupEstablishExecutives",
    blockedSaveButton: "#btn_Ins",
    blockedSavePath: "/establishManage/ajaxInsertEstablishOfficerLayerInfo",
    requiresPriorSaveOnLiveColaw: true,
  },
  articlesincorporation: {
    step: 5,
    label: "정관·의사록·조사보고",
    path: "/establishManage/popupArticlesIncorporation",
    blockedSaveButton: "#insert-establish / #insert-establish-2 / #update-establish / #update-establish-2",
    blockedSavePath: "/establishManage/ajaxInsertEstablishContemplateDetailInfo",
    requiresPriorSaveOnLiveColaw: true,
  },
  tax: {
    step: 6,
    label: "세금·첨부서면",
    path: "/establishManage/popupEstablishTax",
    blockedSaveButton: "#btn-ins / #btn-upt",
    blockedSavePath: "/establishManage/ajaxInsertEstablishTaxAndAttachDocDetailInfo",
    requiresPriorSaveOnLiveColaw: true,
  },
});

function normKey(k) {
  return String(k || "").replace(/[_\-\s]/g, "").toLowerCase();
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
        const isSave = k === "saved" || k === "savetriggered" || k === "persisted";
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
          reason: `별도 사용자 승인 없는 저장 파라미터 차단: ${fullPath}`,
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
  // Allow the read-only document list label only.
  s = s.replace(/설립등기\s*열람\/출력/g, " ");
  // Remove only the single action phrase directly governed by a negation so subsequent positive requests are still caught.
  const negatedPatterns = [
    /(?:(?:초안|임시|자동|전체|선택|실제|전자)\s*)?(?:저장|등록|수정\s*저장|제출|인쇄|출력|삭제|결제|납부|발송|전송|사건\s*연계|고객\s*등록|자동\s*로그인)\s*(?:은|는|을|를)?\s*(?:안\s*하(?:고|며|지\s*말고|지\s*않고)?|하지\s*(?:말고|않고|마(?:세요|라|시고)?)|말고|없이|금지(?:하고|하(?:며|고))?|차단(?:하고|하(?:며|고))?|제외(?:하고|하(?:며|고))?)/g,
    /(?:저장|제출|인쇄|출력)\s*(?:직전|전|앞)\s*(?:까지|에서|만|까지만)?/g,
  ];
  for (const pat of negatedPatterns) {
    s = s.replace(pat, " ");
  }
  return s;
}

const DANGER_INTENT_RULES = [
  { category: "CASE_LINK", pattern: /사건\s*연계|ajaxLinkedCaseWithOtherService|regist-case/i, reason: "사건연계 동작은 차단됩니다." },
  { category: "CLIENT_REGISTER", pattern: /고객\s*등록|고객\s*연계|case_client_join|establishContactClientLayer/i, reason: "고객등록·연계 동작은 차단됩니다." },
  { category: "DELETE", pattern: /(전체\s*삭제|선택\s*삭제|삭제\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|클릭|진행)|#btn-del|#btn_Del|#delete-establish)/i, reason: "삭제 동작은 차단됩니다." },
  { category: "PRINT_EXEC", pattern: /(전체\s*(?:인쇄|출력)|선택\s*(?:인쇄|출력)|(?:인쇄|출력)\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|클릭|진행|부탁|요청)|#all_print|#select_print|report\.colaw\.co\.kr)/i, reason: "실제 인쇄·출력 실행은 차단됩니다." },
  { category: "EFORM_SIGN", pattern: /(eform|전자\s*신청|전자\s*서명|제출\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|진행))/i, reason: "eForm·전자신청·제출 동작은 차단됩니다." },
  { category: "PAYMENT", pattern: /(결제\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|진행)|납부\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|진행)|카드\s*결제|포인트\s*차감|wetax)/i, reason: "결제·납부 동작은 차단됩니다." },
  { category: "MESSAGING", pattern: /(문자|알림톡|팩스|메일|이메일|에러\s*전송)\s*(?:을|를|으로|로)?\s*(?:보내|발송|전송)/i, reason: "문자·팩스·메일·에러전송은 차단됩니다." },
  { category: "AUTH", pattern: /(자동\s*로그인|비밀번호\s*입력|강제\s*재로그인|#pwd)/i, reason: "자동 로그인 및 자격증명 입력은 차단됩니다." },
];

const SAVE_INTENT_PATTERN =
  /(?:바로\s*저장|초안\s*저장|자동\s*저장|임시\s*저장|수정\s*저장|확정\s*저장|저장\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|해서|할게|합시다|합니다|실행|진행|클릭|버튼|눌러|부탁|요청)|(?:#btn-ins|#btn-upt|#btn_Ins|#insert-establish(?:-2)?|#update-establish(?:-2)?)\s*(?:클릭|눌러|실행|호출)?)/i;

/**
 * Classify natural-language request, explicit action, and nested params for save-before-stop safety.
 * Returns { allowed, code, category, reason, safetyMeta }; throws ColawEstablishError when strict: true.
 */
export function classifyEstablishIntent(requestText = "", { action = "", params = undefined, options = undefined, strict = false } = {}) {
  const deny = (code, category, reason) => {
    if (strict) {
      throw new ColawEstablishError("COLAW_DENIED", `${reason} (${code})`);
    }
    return {
      allowed: false,
      code,
      category,
      reason,
      safetyMeta: { ...DRAFT_SAFETY_META },
    };
  };

  if (action) {
    const ak = normKey(action);
    if (SAVE_ACTION_KEYS.has(ak)) {
      return deny("SAVE_APPROVAL_REQUIRED", "SAVE_BLOCKED", `별도 사용자 승인 없는 저장 동작 차단: action=${ak}`);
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
    const scrubbed = stripNegatedClauses(rawText);

    for (const rule of DANGER_INTENT_RULES) {
      if (rule.pattern.test(scrubbed)) {
        return deny("COLAW_DENIED", rule.category, rule.reason);
      }
    }
    if (SAVE_INTENT_PATTERN.test(scrubbed)) {
      return deny(
        "SAVE_APPROVAL_REQUIRED",
        "SAVE_BLOCKED",
        "별도 사용자 승인 전 법인설립 초안 저장은 금지됩니다. 미리보기와 사전 검증만 진행하고 저장 직전에서 중단합니다.",
      );
    }
  }

  return {
    allowed: true,
    code: "PREVIEW_ALLOWED",
    category: "DRAFT_PREVIEW",
    reason: "누락 질문·사전 검증·초안 미리보기 및 저장 직전 중단 범위입니다.",
    safetyMeta: { ...DRAFT_SAFETY_META },
  };
}

/**
 * Enforce both #14647 write-mode guard and stricter built-in browser stop-before-save rules.
 * Throws ColawEstablishError("COLAW_DENIED", ...) on any violation.
 */
export function guardBuiltinBrowserAction(input = {}) {
  const {
    selector = "",
    text = "",
    path = "",
    action = "",
    params = undefined,
    options = undefined,
    ...rest
  } = input && typeof input === "object" ? input : {};

  const intent = classifyEstablishIntent("", { action, params, options, strict: false });
  if (!intent.allowed) {
    throw new ColawEstablishError("COLAW_DENIED", `${intent.reason} (${intent.code})`);
  }

  const topHit = scanParamsForForbidden(rest, "input");
  if (topHit) {
    throw new ColawEstablishError("COLAW_DENIED", `${topHit.reason} (${topHit.code})`);
  }

  if (path) {
    if (SAVE_PATH_RE.test(String(path))) {
      throw new ColawEstablishError("COLAW_DENIED", `내장 브라우저 저장 직전 중단: 저장 경로 호출 금지 (${path})`);
    }
    guardPath(path);
  }

  if (selector && SAVE_SELECTOR_RE.test(String(selector))) {
    throw new ColawEstablishError("COLAW_DENIED", `내장 브라우저 저장 직전 중단: 저장 버튼 클릭 금지 (${selector})`);
  }

  const normalizedText = String(text || "").replace(/\s+/g, " ").trim();
  if (normalizedText) {
    if (SAVE_TEXT_RE.test(normalizedText)) {
      throw new ColawEstablishError("COLAW_DENIED", "내장 브라우저 저장 직전 중단: 저장 버튼 텍스트 액션 금지 (SAVE_APPROVAL_REQUIRED)");
    }
    if (normalizedText !== "설립등기 열람/출력" && PRINT_BUTTON_TEXT_RE.test(normalizedText)) {
      throw new ColawEstablishError("COLAW_DENIED", "내장 브라우저 인쇄·출력 버튼 텍스트 액션 금지 (COLAW_DENIED)");
    }
  }

  guardAction({ selector, text: normalizedText, path: "" });
  return { allowed: true, stopPoint: "STOP_BEFORE_SAVE" };
}

function isBlank(v) {
  return v === undefined || v === null || (typeof v === "string" && !v.trim());
}

export function isPlaceholderRrn(value) {
  if (typeof value !== "string") return false;
  return PLACEHOLDER_RRN_RE.test(value.trim());
}

/**
 * Inspect conversation-gathered partial input against the 5-round intake guide.
 * Returns missing fields, up to 5 natural Korean follow-up questions, derived tax/governance hints, and PII-separated fields.
 */
export function inspectMissingConditions(partialInput = {}) {
  const raw = partialInput && typeof partialInput === "object" && !Array.isArray(partialInput) ? partialInput : {};
  const rf = raw.foundation && typeof raw.foundation === "object" ? raw.foundation : {};
  const rb = raw.baseitem && typeof raw.baseitem === "object" ? raw.baseitem : {};
  const ro = raw.object && typeof raw.object === "object" ? raw.object : {};
  const ra = raw.articles && typeof raw.articles === "object" ? raw.articles : {};
  const execs = Array.isArray(raw.executives) ? raw.executives : [];

  const missingFields = [];
  const nextQuestions = [];
  const piiSeparatedFields = [];
  const derivedHints = {
    region: null,
    heavyTax: null,
    capitalTotal: null,
    governance: null,
  };

  const pushMissing = (field, round, question, defaultSuggestion = "") => {
    missingFields.push({ field, round, question, defaultSuggestion });
  };

  // Round 1: 상호·본점·지점
  if (isBlank(rf.firmName)) {
    pushMissing("foundation.firmName", 1, "희망 상호와 '주식회사' 위치(앞/뒤)를 알려주세요.", "기본: 앞표기(prefix), [AI초안] 접두사 ON");
  }
  const officeAddress = isBlank(rb.officeAddress) ? "" : String(rb.officeAddress).trim();
  if (!officeAddress) {
    pushMissing("baseitem.officeAddress", 1, "본점 주소(시·도 및 시·군·구 포함)를 알려주세요.", "입력 시 과밀억제권역 3배 중과 여부를 바로 판별합니다.");
  } else {
    const parsed = parseAddressRegion(officeAddress);
    const sido = rf.sido ? normalizeSido(rf.sido) : parsed.sido;
    const gugun = rf.gugun ? String(rf.gugun).trim() : parsed.gugun;
    const tax = assessHeavyTax({ sido, gugun, sigungu: parsed.sigungu, address: officeAddress });
    derivedHints.region = { sido, gugun, sigungu: parsed.sigungu };
    derivedHints.heavyTax = {
      isOvercrowdedArea: tax.isOvercrowdedArea,
      recommendedHeavyTax: tax.recommendedHeavyTax,
      regionCategory: tax.regionCategory,
      needsConfirmation: tax.needsConfirmation,
      reason: tax.reason,
    };
    if (sido && GUGUN_REQUIRED_SIDOS.has(sido) && !gugun) {
      pushMissing("foundation.gugun", 1, `'${sido}' 소재 본점의 시·군(예: 성남시, 용인시)을 확인해주세요.`, "");
    }
  }

  // Round 2: 자본금·액면가·발행예정주식총수
  const parValue = Number(rb.parValue);
  const stockMethod = rf.stockIssueMethod ? String(rf.stockIssueMethod).trim() : "par";
  if (stockMethod === "par" && (!Number.isFinite(parValue) || parValue <= 0)) {
    pushMissing("baseitem.parValue", 2, "1주 액면가를 얼마로 설정할까요?", "기본 제안: 500원 또는 1,000원 (최소 100원 이상)");
  }
  const hasShares =
    (rb.commonShares !== undefined && rb.commonShares !== null && rb.commonShares !== "") ||
    (rb.preferredShares !== undefined && rb.preferredShares !== null && rb.preferredShares !== "") ||
    (rb.etcShares !== undefined && rb.etcShares !== null && rb.etcShares !== "");
  const hasCapital = rb.capitalTotal !== undefined && rb.capitalTotal !== null && rb.capitalTotal !== "";
  if (!hasShares && !hasCapital) {
    pushMissing("baseitem.capitalTotal", 2, "설립 자본총액(또는 보통·우선·기타 주식수)을 알려주세요.", "예: 자본금 2,000만 원");
  }
  if (!rb.totalAuthorizedShares || Number(rb.totalAuthorizedShares) <= 0) {
    pushMissing("baseitem.totalAuthorizedShares", 2, "발행예정주식총수를 알려주세요.", "기본 제안: 발행주식총수의 10~20배");
  }

  // Derive capital total & >= 10억 governance hint immediately when available
  let estimatedCapital = null;
  if (hasCapital && Number.isFinite(Number(rb.capitalTotal)) && Number(rb.capitalTotal) > 0) {
    estimatedCapital = Number(rb.capitalTotal);
  } else if (stockMethod === "par" && Number.isFinite(parValue) && parValue > 0 && hasShares) {
    const sum = Number(rb.commonShares || 0) + Number(rb.preferredShares || 0) + Number(rb.etcShares || 0);
    if (sum > 0) estimatedCapital = parValue * sum;
  }
  if (estimatedCapital !== null) {
    derivedHints.capitalTotal = estimatedCapital;
    if (estimatedCapital >= 1_000_000_000) {
      derivedHints.governance = {
        capitalScale: "over10eok_min3",
        requiresMinThreeDirectors: true,
        requiresAuditor: true,
        requiresNotary: true,
        balanceCertificateAllowed: false,
        note: "자본총액 10억 원 이상은 이사 3인 이상·감사 필수·정관 공증 필수·잔고증명서 대체 불가 조건이 적용됩니다.",
      };
    } else {
      derivedHints.governance = {
        capitalScale: "under10eok",
        requiresMinThreeDirectors: false,
        requiresAuditor: false,
        requiresNotary: false,
        balanceCertificateAllowed: true,
        note: "자본총액 10억 원 미만 발기설립은 잔고증명서 대체 및 비발기인 임원(또는 공증인) 조사보고 선택이 가능합니다.",
      };
    }
  }

  // Round 3: 사업목적·공고방법
  const objItems = Array.isArray(ro.items)
    ? ro.items.filter((x) => typeof x === "string" && x.trim())
    : typeof ro.items === "string" && ro.items.trim()
      ? ro.items.split(/\r?\n/).filter((x) => x.trim())
      : [];
  if (objItems.length === 0) {
    pushMissing("object.items", 3, "영위할 핵심 사업목적 3~5개를 알려주세요.", "'위 각 호에 관련된 부대사업 일체'는 자동 추가됩니다.");
  }
  if (isBlank(rb.publicMethod)) {
    pushMissing("baseitem.publicMethod", 3, "공고방법(홈페이지 URL 또는 일간신문명)을 알려주세요.", "URL만 입력해도 예비 일간신문 문구를 자동 보완합니다.");
  }

  // Round 4: 발기인·임원·조사보고자 (PII 분리)
  if (execs.length === 0) {
    pushMissing(
      "executives",
      4,
      "발기인·임원 구성(역할·직책·성명·지분)을 알려주세요. 10억 미만 발기설립은 조사보고자(비발기인 임원 또는 공증인)도 필요합니다.",
      "주민등록번호·개인 주소 원문은 대화창이 아닌 로컬 보안 입력(0600 JSON/토큰)으로 분리합니다.",
    );
  } else {
    execs.forEach((ex, i) => {
      const p = `executives[${i}]`;
      if (!ex || typeof ex !== "object") return;
      if (isBlank(ex.sponsorRole)) pushMissing(`${p}.sponsorRole`, 4, `${p}의 발기인 구분(발기인대표/발기인/발기인(청약인)아님)을 알려주세요.`);
      if (isBlank(ex.position)) pushMissing(`${p}.position`, 4, `${p}의 직책(사내이사/감사 등)을 알려주세요.`);
      if (isBlank(ex.name)) pushMissing(`${p}.name`, 4, `${p}의 성명을 알려주세요.`);
      if (isBlank(ex.address)) {
        piiSeparatedFields.push(`${p}.address`);
      }
      const idType = ex.idType ? String(ex.idType).trim() : "rrn";
      if (idType === "rrn") {
        if (isBlank(ex.rrn) || isPlaceholderRrn(ex.rrn)) {
          piiSeparatedFields.push(`${p}.rrn`);
        }
      } else if (idType === "birth" && isBlank(ex.birthDate)) {
        piiSeparatedFields.push(`${p}.birthDate`);
      }
    });
  }

  // Round 5: 주금납입·발기인총회 일정
  if (isBlank(ra.paymentBank) || isBlank(ra.paymentBranch)) {
    pushMissing("articles.paymentBank", 5, "주금납입 은행과 지점명을 알려주세요.", "예: 국민은행 판교지점");
  }
  if (isBlank(ra.paymentCompleteDate)) {
    pushMissing("articles.paymentCompleteDate", 5, "주금납입 완료 예정일(YYYY-MM-DD)을 알려주세요.");
  }
  const gm = ra.generalMeeting;
  if (!gm || typeof gm !== "object" || isBlank(gm.startDate) || isBlank(gm.endDate)) {
    pushMissing("articles.generalMeeting", 5, "발기인총회(또는 창립총회) 일시(YYYY-MM-DD HH:mm)를 알려주세요.");
  }

  // Max 5 questions per turn, prioritized by round order
  const sorted = [...missingFields].sort((a, b) => a.round - b.round);
  for (const item of sorted.slice(0, 5)) {
    nextQuestions.push(
      item.defaultSuggestion ? `${item.question} (${item.defaultSuggestion})` : item.question,
    );
  }

  const hasNonPiiMissing = missingFields.length > 0;
  return {
    complete: !hasNonPiiMissing,
    missingFields,
    nextQuestions,
    piiSeparatedFields,
    piiNotice:
      piiSeparatedFields.length > 0
        ? "주민등록번호·생년월일·개인 주소는 대화창에 입력하지 말고 로컬 보안 파일(0600 JSON) 또는 pii-gateway 토큰으로 분리 입력해 주세요."
        : "",
    derivedHints,
  };
}

function buildWizardPlan(normalized, rawInput) {
  const src = normalized || rawInput || {};
  const f = src.foundation || {};
  const b = src.baseitem || {};
  const o = src.object || {};
  const execs = Array.isArray(src.executives) ? src.executives : [];
  const a = src.articles || {};
  const t = src.tax || {};

  return STEP_ORDER.map((stepKey) => {
    const meta = STEP_META[stepKey];
    let fieldsSummary = {};
    if (stepKey === "foundation") {
      fieldsSummary = {
        firmStyle: f.firmStyle || "",
        firmName: maskString(f.firmName || ""),
        corporationName: maskString(f.corporationName || ""),
        sido: f.sido || "",
        gugun: f.gugun || "",
        establishForm: f.establishForm || "",
        capitalScale: f.capitalScale || "",
        auditSystem: f.auditSystem || "",
        representativeType: f.representativeType || "",
      };
    } else if (stepKey === "baseitem") {
      fieldsSummary = {
        romanName: b.romanName || "",
        officeAddress: maskString(b.officeAddress || ""),
        publicMethod: maskString(b.publicMethod || ""),
        parValue: b.parValue ?? null,
        capitalTotal: b.capitalTotal ?? null,
        totalIssuedShares: b.totalIssuedShares ?? null,
        totalAuthorizedShares: b.totalAuthorizedShares ?? null,
      };
    } else if (stepKey === "object") {
      fieldsSummary = {
        mode: o.mode || "textarea",
        itemCount: Array.isArray(o.items) ? o.items.length : 0,
        items: Array.isArray(o.items) ? o.items.map((x) => maskString(String(x))) : [],
      };
    } else if (stepKey === "executives") {
      fieldsSummary = {
        count: execs.length,
        members: execs.map((e) => ({
          sponsorRole: e.sponsorRole || "",
          position: e.position || "",
          name: maskString(e.name || ""),
          idType: e.idType || "rrn",
          idMasked: e.idType === "birth" ? maskString(e.birthDate || "", "birthDate") : "******-*******",
          citizenship: e.citizenship || "내국인",
          hasRepresentation: Boolean(e.hasRepresentation),
          jointRepresentation: Boolean(e.jointRepresentation),
          shares: e.shares || null,
        })),
      };
    } else if (stepKey === "articlesincorporation") {
      fieldsSummary = {
        settlementMonth: a.settlementMonth ?? 12,
        notary: Boolean(a.notary),
        paymentBank: a.paymentBank || "",
        paymentBranch: a.paymentBranch || "",
        paymentCompleteDate: a.paymentCompleteDate || "",
        balanceCertificate: Boolean(a.balanceCertificate),
        generalMeeting: a.generalMeeting || null,
        investigatorType: a.investigator?.type || "officer",
      };
    } else if (stepKey === "tax") {
      fieldsSummary = {
        heavyTax: Boolean(t.heavyTax),
        attachDocCount: Array.isArray(t.attachDocs) ? t.attachDocs.length : 0,
      };
    }
    return {
      step: meta.step,
      id: stepKey,
      label: meta.label,
      path: meta.path,
      blockedSaveButton: meta.blockedSaveButton,
      blockedSavePath: meta.blockedSavePath,
      requiresPriorSaveOnLiveColaw: meta.requiresPriorSaveOnLiveColaw,
      fields: mask(fieldsSummary),
    };
  });
}

function buildMarkdownPreview({ status, missing, preflight, wizardPlan, draftPrefix }) {
  const lines = [];
  lines.push(`### 법인설립 초안 미리보기 (\`${status}\` · \`STOP_BEFORE_SAVE\`)`);
  lines.push("");

  if (status === "NEEDS_INPUT") {
    lines.push("아직 누락된 설립 조건이 있어 사전 검증 및 초안 미리보기 전 추가 확인이 필요합니다.");
    if (missing.derivedHints?.heavyTax?.reason) {
      lines.push(`- **지역 세무 힌트**: ${missing.derivedHints.heavyTax.reason}`);
    }
    if (missing.derivedHints?.governance?.note) {
      lines.push(`- **지배구조 힌트**: ${missing.derivedHints.governance.note}`);
    }
    lines.push("");
    lines.push("#### 다음 질문");
    missing.nextQuestions.forEach((q, idx) => lines.push(`${idx + 1}. ${q}`));
    if (missing.piiNotice) {
      lines.push("");
      lines.push(`> **민감정보 분리**: ${missing.piiNotice}`);
    }
  } else {
    const s = preflight?.summary || {};
    const displayCorp = s.corporationName || (draftPrefix ? `${DRAFT_PREFIX} (미확정)` : "(미확정)");
    lines.push("| 항목 | 값 |");
    lines.push("|---|---|");
    lines.push(`| 상호 | ${maskString(displayCorp)} |`);
    lines.push(`| 본점 행정구역 | ${s.sido || "-"} ${s.gugun || ""} |`);
    lines.push(`| 자본총액 / 발행주식 / 수권주식 | ${s.capitalTotal != null ? `${s.capitalTotal.toLocaleString("ko-KR")}원` : "-"} / ${s.totalIssuedShares ?? "-"}주 / ${s.totalAuthorizedShares ?? "-"}주 |`);
    lines.push(`| 과밀억제권역 3배 중과 | ${s.heavyTax ? "적용(true)" : "미적용(false)"} |`);
    lines.push(`| 사전 검증 | 오류 ${s.errorCount ?? 0}건 · 경고 ${s.warningCount ?? 0}건 · 자동보완 ${s.fixCount ?? 0}건 |`);
    lines.push(`| 중단 지점 | 저장 직전 중단 (\`STOP_BEFORE_SAVE\`) |`);

    if (preflight?.taxAssessment?.reason) {
      lines.push("");
      lines.push(`- **중과세 판별 근거**: ${preflight.taxAssessment.reason}`);
    }

    if (Array.isArray(preflight?.errors) && preflight.errors.length > 0) {
      lines.push("");
      lines.push("#### 차단 오류 (수정 필요)");
      for (const e of preflight.errors) {
        lines.push(`- \`${e.code}\` (${e.field || "root"}): ${maskString(e.message)}`);
      }
    }

    if (Array.isArray(preflight?.fixes) && preflight.fixes.length > 0) {
      lines.push("");
      lines.push("#### 자동 정규화·보완 내역");
      for (const fx of preflight.fixes) {
        lines.push(`- \`${fx.field}\`: ${maskString(fx.message)}`);
      }
    }

    if (Array.isArray(preflight?.warnings) && preflight.warnings.length > 0) {
      lines.push("");
      lines.push("#### 확인 경고");
      for (const w of preflight.warnings) {
        lines.push(`- \`${w.code}\` (${w.field || "root"}): ${maskString(w.message)}`);
      }
    }

    lines.push("");
    lines.push("#### 1~6단계 위저드 매핑 (저장 차단)");
    lines.push("| 단계 | 화면 | 차단 저장 버튼 | 실코로 1단계 저장 의존 |");
    lines.push("|---|---|---|---|");
    for (const step of wizardPlan) {
      lines.push(
        `| ${step.step}. ${step.label} | \`${step.path}\` | \`${step.blockedSaveButton}\` | ${step.requiresPriorSaveOnLiveColaw ? "예 (미리보기만 제시)" : "아니오 (저장 직전 중단)"} |`,
      );
    }
  }

  lines.push("");
  lines.push(
    "- **안전 메타**: `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `submitted: false`, `printed: false`, `caseLinked: false`, `clientRegistered: false`, `deleted: false`, `eformSubmitted: false`, `paidCharged: false`, `sentMessage: false`, `autoLoggedIn: false`",
  );
  return lines.join("\n");
}

/**
 * Combine missing-condition inspection with existing #14647 runPreflight() to produce a masked,
 * stop-before-save 1-6 step preview. Does not call any browser or save API.
 */
export function prepareEstablishDraft(rawInput = {}, { draftPrefixOverride = undefined, allowPlaceholderPii = false } = {}) {
  const missing = inspectMissingConditions(rawInput);
  const draftPrefix = draftPrefixOverride !== undefined ? Boolean(draftPrefixOverride) : rawInput?.draftPrefix !== false;

  if (!missing.complete) {
    const emptyPlan = buildWizardPlan(null, rawInput);
    return mask({
      status: "NEEDS_INPUT",
      stopPoint: "STOP_BEFORE_SAVE",
      missing,
      preflight: null,
      wizardPlan: emptyPlan,
      preview: null,
      markdownPreview: buildMarkdownPreview({
        status: "NEEDS_INPUT",
        missing,
        preflight: null,
        wizardPlan: emptyPlan,
        draftPrefix,
      }),
      safetyMeta: { ...DRAFT_SAFETY_META },
      disclaimer: ESTABLISH_DISCLAIMER,
    });
  }

  // Clone input strictly in-memory so caller's object is never mutated.
  const workingInput = structuredClone(rawInput);
  const placeholderExecIndices = [];

  if (allowPlaceholderPii && Array.isArray(workingInput.executives)) {
    workingInput.executives.forEach((exec, idx) => {
      if (!exec || typeof exec !== "object") return;
      const idType = exec.idType ? String(exec.idType).trim() : "rrn";
      if (idType === "rrn" && (isBlank(exec.rrn) || isPlaceholderRrn(exec.rrn))) {
        // Temporary valid synthetic format strictly in-memory for non-PII legal checks; restored before return.
        exec.rrn = "900101-1000000";
        placeholderExecIndices.push(idx);
      }
    });
  }

  const preflight = runPreflight(workingInput, { draftPrefixOverride });

  // Restore placeholder RRN display so synthetic temp value never leaks out of this helper.
  if (placeholderExecIndices.length > 0) {
    const targetSets = [preflight.establishInput?.executives, preflight.normalized?.executives];
    for (const arr of targetSets) {
      if (!Array.isArray(arr)) continue;
      for (const idx of placeholderExecIndices) {
        if (!arr[idx]) continue;
        if ("rrn" in arr[idx]) arr[idx].rrn = PLACEHOLDER_DISPLAY_TEXT;
        if ("rrn1" in arr[idx]) arr[idx].rrn1 = PLACEHOLDER_DISPLAY_TEXT;
        if ("rrn2" in arr[idx]) arr[idx].rrn2 = "";
      }
    }
    preflight.warnings.push({
      code: "PII_LOCAL_ENTRY_REQUIRED",
      field: "executives",
      message: `임원 ${placeholderExecIndices.length}명의 주민등록번호는 자리표시값으로 검증을 통과했습니다. 실무 입력 직전 로컬 보안 파일(0600 JSON) 또는 pii-gateway 토큰으로 채워 주세요.`,
    });
    preflight.summary.warningCount = preflight.warnings.length;
  }

  const wizardPlan = buildWizardPlan(preflight.normalized || preflight.establishInput, rawInput);
  const status = preflight.ok ? "READY_FOR_PREVIEW" : "VALIDATION_FAILED";

  const maskedPreflight = mask({
    ok: preflight.ok,
    summary: preflight.summary,
    errors: preflight.errors,
    warnings: preflight.warnings,
    fixes: preflight.fixes,
    taxAssessment: preflight.taxAssessment,
    guidance: preflight.guidance,
  });

  const preview = mask({
    corporationName: preflight.summary.corporationName,
    firmName: preflight.normalized?.foundation?.firmName || preflight.establishInput?.foundation?.firmName || "",
    sido: preflight.summary.sido,
    gugun: preflight.summary.gugun,
    parValue: preflight.establishInput?.baseitem?.parValue ?? null,
    capitalTotal: preflight.summary.capitalTotal,
    totalIssuedShares: preflight.summary.totalIssuedShares,
    totalAuthorizedShares: preflight.summary.totalAuthorizedShares,
    heavyTax: preflight.summary.heavyTax,
    executiveCount: Array.isArray(preflight.establishInput?.executives) ? preflight.establishInput.executives.length : 0,
    objectCount: Array.isArray(preflight.establishInput?.object?.items) ? preflight.establishInput.object.items.length : 0,
    investigatorType: preflight.establishInput?.articles?.investigator?.type || "officer",
    balanceCertificate: Boolean(preflight.establishInput?.articles?.balanceCertificate),
    placeholderPiiCount: placeholderExecIndices.length,
    stopPoint: "STOP_BEFORE_SAVE",
  });

  return mask({
    status,
    stopPoint: "STOP_BEFORE_SAVE",
    missing,
    preflight: maskedPreflight,
    wizardPlan,
    preview,
    markdownPreview: buildMarkdownPreview({
      status,
      missing,
      preflight: maskedPreflight,
      wizardPlan,
      draftPrefix,
    }),
    safetyMeta: { ...DRAFT_SAFETY_META },
    disclaimer: ESTABLISH_DISCLAIMER,
  });
}

/**
 * Verify that rendered built-in browser wizard/preview snapshot matches preparedDraft
 * and that no save/persistence/trap action occurred.
 */
export function validateDraftPreviewConsistency(preparedDraft, renderedSnapshot = {}) {
  const mismatches = [];
  if (!preparedDraft || !preparedDraft.preview) {
    return { ok: false, mismatches: [{ field: "preparedDraft", expected: "READY_FOR_PREVIEW", actual: preparedDraft?.status || null }] };
  }
  const exp = preparedDraft.preview;
  const act = renderedSnapshot && typeof renderedSnapshot === "object" ? renderedSnapshot : {};

  const checkEq = (field, expected, actual) => {
    if (expected === undefined || expected === null || expected === "") return;
    if (String(actual ?? "") !== String(expected)) {
      mismatches.push({ field, expected, actual });
    }
  };

  if (act.corporationName !== undefined) checkEq("corporationName", exp.corporationName, act.corporationName);
  if (act.firmName !== undefined) checkEq("firmName", exp.firmName, act.firmName);
  checkEq("sido", exp.sido, act.sido);
  if (exp.gugun) checkEq("gugun", exp.gugun, act.gugun);
  if (exp.capitalTotal !== null) checkEq("capitalTotal", exp.capitalTotal, act.capitalTotal);
  if (exp.parValue !== null) checkEq("parValue", exp.parValue, act.parValue);
  checkEq("totalIssuedShares", exp.totalIssuedShares, act.totalIssuedShares);
  checkEq("totalAuthorizedShares", exp.totalAuthorizedShares, act.totalAuthorizedShares);
  checkEq("heavyTax", exp.heavyTax, act.heavyTax);
  checkEq("executiveCount", exp.executiveCount, act.executiveCount);
  checkEq("objectCount", exp.objectCount, act.objectCount);

  if (act.saveTriggered !== false) {
    mismatches.push({ field: "saveTriggered", expected: false, actual: act.saveTriggered });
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
    safetyMeta: { ...DRAFT_SAFETY_META },
  };
}
