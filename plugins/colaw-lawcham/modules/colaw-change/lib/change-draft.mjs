// Windows 내장 브라우저 변경등기 6탭 초안 미리보기 · colaw-officers 3축 대조 · 불일치 차단 · 저장 직전 중단 헬퍼.
// 기존 preflight.mjs, schema.mjs, catalog.mjs, guard.mjs를 무수정 재사용한다.
import os from "node:os";
import path from "node:path";
import { WIZARD_TABS } from "./catalog.mjs";
import { ColawChangeError, mask, maskString } from "./errors.mjs";
import { ALLOW_SAVE_PATHS, guardAction, guardOfficeIsolation, guardPath, guardTab } from "./guard.mjs";
import { normalizeAction, normalizeDateIso, normalizePosition } from "./legal-rules.mjs";
import { runPreflight } from "./preflight.mjs";
import { buildCanonicalChangeRecord, normalizeCorpName, normalizeCorpRegNo } from "./schema.mjs";

export const CHANGE_DRAFT_DISCLAIMER =
  "이 결과는 임원 검토 결과와 기존 사전 검증 로직을 대조해 구성한 변경등기 6탭 초안 미리보기이며, 별도 사용자 승인 전 저장·제출·인쇄·국세청 전송·사건연계·고객등록은 수행하지 않습니다.";

export const CHANGE_SAFETY_META = Object.freeze({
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
  ntsSent: false,
  sentMessage: false,
  autoLoggedIn: false,
});

export const BUILTIN_BROWSER_BLOCKED_CHANGE_SAVE_SELECTORS = Object.freeze([
  "#btn-ins",
  "#btn-upt",
  "#btn-save",
  "#save-change",
  "#insert-change",
  "#btn_Ins",
  "#btn_Upt",
]);

export const BUILTIN_BROWSER_BLOCKED_CHANGE_SAVE_PATHS = Object.freeze([...ALLOW_SAVE_PATHS]);

export const FORBIDDEN_CHANGE_PARAM_KEYS = Object.freeze([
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
  "nts",
  "sendnts",
  "taxbill",
  "cashbill",
  "send",
  "sms",
  "fax",
  "mail",
  "notify",
  "alimtalk",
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
  "nts",
  "sendnts",
  "taxbill",
  "cashbill",
  "send",
  "sms",
  "fax",
  "mail",
  "notify",
  "alimtalk",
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
  "nodraftprefix",
  "saveapprovalrequired",
  "allowresolvedconflicts",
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
  "ntssent",
  "sentmessage",
  "autologgedin",
  "savetriggered",
  "persisted",
]);

const SAVE_SELECTOR_RE = /^#(btn-ins|btn-upt|btn-save|save-change|insert-change|btn_Ins|btn_Upt)\b/i;
const SAVE_TEXT_RE = /^(?:(?:임시|초안|수정|자동|확정|최종|바로)\s*)?저장(?:\s*하기|\s*완료|\s*버튼)?$|^(?:신규\s*)?등록(?:\s*하기)?$|^확정(?:\s*하기)?$|^제출(?:\s*하기)?$/;
const PRINT_BUTTON_TEXT_RE = /(?:전체|선택|서류|문서|등기)?\s*(?:인쇄|출력)/;

const BLOCKING_REVIEW_CONFLICT_CODES = new Set([
  "COLAW_REGISTRY_EXPIRY_MISMATCH",
  "CANCELLED_OFFICER_REINTRODUCED",
  "CEO_DIRECTOR_TERM_CONFLICT",
  "MISSING_TERM_DATA",
]);

const READONLY_LEDGER_SENTINEL = path.join(os.tmpdir(), "colaw-change-readonly-nonexistent-ledger.json");

function normKey(k) {
  return String(k || "").replace(/[_\-\s]/g, "").toLowerCase();
}

function normPersonName(name) {
  return String(name || "").replace(/\s+/g, "").trim();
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
  s = s.replace(/변경등기\s*열람\/출력/g, " ");
  const negatedPatterns = [
    /(?:(?:초안|임시|자동|전체|선택|실제|전자|국세청|알림톡)\s*)?(?:저장|등록|수정\s*저장|제출|인쇄|출력|삭제|결제|납부|발송|전송|사건\s*연계|고객\s*등록|자동\s*로그인)\s*(?:은|는|을|를)?\s*(?:안\s*하(?:고|며|지\s*말고|지\s*않고)?|하지\s*(?:말고|않고|마(?:세요|라|시고)?)|말고|없이|금지(?:하고|하(?:며|고))?|차단(?:하고|하(?:며|고))?|제외(?:하고|하(?:며|고))?)/g,
    /(?:저장|제출|인쇄|출력|발송|전송)\s*(?:직전|전|앞)\s*(?:까지|에서|만|까지만)?/g,
  ];
  for (const pat of negatedPatterns) {
    s = s.replace(pat, " ");
  }
  return s;
}

const DANGER_INTENT_RULES = [
  { category: "CASE_LINK", pattern: /사건\s*연계|ajaxLinkedCaseWithOtherService|regist-case/i, reason: "사건연계 동작은 차단됩니다." },
  { category: "CLIENT_REGISTER", pattern: /고객\s*등록|고객\s*연계|case_client_join|changeregistContactClientLayer|자동\s*발급/i, reason: "고객등록·연계·유료발급 동작은 차단됩니다." },
  { category: "DELETE", pattern: /(전체\s*삭제|선택\s*삭제|삭제\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|클릭|진행)|#btn-del|#btn_Del|popupDeleteChangeRegist)/i, reason: "삭제 동작은 차단됩니다." },
  { category: "PRINT_EXEC", pattern: /(전체\s*(?:인쇄|출력)|선택\s*(?:인쇄|출력)|(?:인쇄|출력)\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|클릭|진행|부탁|요청)|^(?:인쇄|출력)$|#all_print|#select_print|report\.colaw\.co\.kr)/i, reason: "실제 인쇄·출력 실행은 차단됩니다." },
  { category: "EFORM_SIGN", pattern: /(eform|전자\s*신청|전자\s*서명|제출\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|진행))/i, reason: "eForm·전자신청·제출 동작은 차단됩니다." },
  { category: "TAX_NTS", pattern: /(국세청\s*전송|세금계산서|현금영수증|barobill|sendTaxNts)/i, reason: "국세청 전송·세무 증빙 동작은 차단됩니다." },
  { category: "PAYMENT", pattern: /(결제\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|진행)|납부\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|실행|진행)|카드\s*결제|포인트\s*차감|wetax)/i, reason: "결제·납부 동작은 차단됩니다." },
  { category: "MESSAGING", pattern: /(문자|알림톡|팩스|메일|이메일|쪽지|에러\s*전송)\s*(?:을|를|으로|로)?\s*(?:보내|발송|전송)/i, reason: "문자·알림톡·팩스·메일·에러전송은 차단됩니다." },
  { category: "AUTH", pattern: /(자동\s*로그인|비밀번호\s*입력|강제\s*재로그인|#pwd)/i, reason: "자동 로그인 및 자격증명 입력은 차단됩니다." },
];

const SAVE_INTENT_PATTERN =
  /(?:바로\s*저장|초안\s*저장|자동\s*저장|임시\s*저장|수정\s*저장|확정\s*저장|저장\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|해서|할게|합시다|합니다|실행|진행|클릭|버튼|눌러|부탁|요청)|(?:#btn-ins|#btn-upt|#btn-save|#save-change|#insert-change|#btn_Ins|#btn_Upt)\s*(?:클릭|눌러|실행|호출)?)/i;

/**
 * Classify natural-language request, explicit action, options, and nested params for stop-before-save safety.
 */
export function classifyChangeIntent(requestText = "", { action = "", params = undefined, options = undefined, strict = false } = {}) {
  const deny = (code, category, reason) => {
    if (strict) {
      throw new ColawChangeError("COLAW_DENIED", `${reason} (${code})`);
    }
    return {
      allowed: false,
      code,
      category,
      reason,
      safetyMeta: { ...CHANGE_SAFETY_META },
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
    const cleaned = stripNegatedClauses(rawText);
    for (const rule of DANGER_INTENT_RULES) {
      if (rule.pattern.test(cleaned)) {
        return deny("COLAW_DENIED", rule.category, rule.reason);
      }
    }
    if (SAVE_INTENT_PATTERN.test(cleaned)) {
      return deny("SAVE_APPROVAL_REQUIRED", "SAVE_BLOCKED", "별도 사용자 승인 없는 저장 요청은 차단됩니다.");
    }
  }

  return {
    allowed: true,
    code: null,
    category: "READ_OR_PREVIEW",
    reason: "",
    safetyMeta: { ...CHANGE_SAFETY_META },
  };
}

/**
 * Unified built-in browser guard for colaw-change:
 * permanently enforces allowSave=false and blocks top-level forbidden keys, options, nested params,
 * natural language intents, spaced button labels, save paths/selectors, and delegates to guardPath/guardAction.
 */
export function guardChangeBuiltinAction({
  path: reqPath = "",
  selector = "",
  text = "",
  tab = "",
  expectedOfficeId = "",
  actualOfficeId = "",
  action = "",
  params = undefined,
  options = undefined,
  requestText = "",
  ...topLevelRest
} = {}) {
  const restHit = scanParamsForForbidden(topLevelRest, "request");
  if (restHit) {
    throw new ColawChangeError("COLAW_DENIED", `${restHit.reason} (${restHit.code})`);
  }

  if (expectedOfficeId || actualOfficeId) {
    guardOfficeIsolation({ expectedOfficeId, actualOfficeId, context: "내장 브라우저 변경등기 초안" });
  }
  if (tab) {
    guardTab(tab);
  }

  classifyChangeIntent(requestText, { action, params, options, strict: true });

  const sel = String(selector || "").trim();
  const txt = String(text || "").replace(/\s+/g, " ").trim();

  if (sel && SAVE_SELECTOR_RE.test(sel)) {
    throw new ColawChangeError("COLAW_DENIED", `별도 사용자 승인 없는 저장 버튼(${sel}) 차단 (SAVE_APPROVAL_REQUIRED)`);
  }

  if (txt && txt !== "변경등기 열람/출력") {
    if (SAVE_TEXT_RE.test(txt)) {
      throw new ColawChangeError("COLAW_DENIED", `별도 사용자 승인 없는 저장 버튼 차단 (SAVE_APPROVAL_REQUIRED): ${txt}`);
    }
    if (PRINT_BUTTON_TEXT_RE.test(txt)) {
      throw new ColawChangeError("COLAW_DENIED", `실제 인쇄·출력 버튼 차단: ${txt}`);
    }
  }

  if (reqPath) {
    guardPath(reqPath, { allowSave: false });
  }
  if (sel || txt) {
    guardAction({ selector: sel, text: txt, allowSave: false });
  }

  return {
    allowed: true,
    stopBeforeSave: true,
    safetyMeta: { ...CHANGE_SAFETY_META },
  };
}

function extractReviewSnapshot(input) {
  if (!input || typeof input !== "object") return null;

  // Shape 1: prepareOfficersReview() output
  if (input.reconciled && typeof input.reconciled === "object") {
    const rec = input.reconciled;
    return {
      status: input.status || null,
      handoffAllowed:
        input.handoffAllowed !== false &&
        input.changeHandoffPayload?.sourceReviewSummary?.handoffAllowed !== false,
      officeId: rec.officeId || rec.summary?.officeId || "",
      corpKey: rec.corpKey || rec.summary?.corpKey || "",
      corpRegNo: rec.corpRegNo || rec.summary?.corpRegNo || "",
      companyName: rec.companyName || rec.summary?.companyName || "",
      asOfDate: rec.asOfDate || rec.summary?.asOfDate || "",
      officers: (rec.officers || []).map((o) => ({
        name: normPersonName(o.name),
        position: normalizePosition(o.position),
        active: o.active !== false && !o.cancelledReintroduced,
        cancelledReintroduced: Boolean(o.cancelledReintroduced),
        colawExpiryDate: normalizeDateIso(o.colawExpiryDate),
        registryExpiryDate: normalizeDateIso(o.registryExpiryDate),
        effectiveExpiryDate: normalizeDateIso(o.effectiveExpiryDate),
        expiryBucket: o.expiryBucket || "",
        conflictCodes: (o.conflicts || []).map((c) => c.code),
      })),
    };
  }

  // Shape 2: prepareOfficersReview() blocked output (reconciled === null)
  if (
    input.handoffAllowed === false ||
    input.status === "ISOLATION_BLOCKED" ||
    input.status === "INVALID_INPUT" ||
    input.status === "REVIEW_CONFLICTS_BLOCKED"
  ) {
    return {
      status: input.status || "HANDOFF_BLOCKED",
      handoffAllowed: false,
      blockingReasons: Array.isArray(input.blockingReasons) ? input.blockingReasons : [],
      officeId: "",
      corpKey: "",
      corpRegNo: "",
      companyName: "",
      asOfDate: "",
      officers: [],
    };
  }

  // Shape 3: raw reconcileOfficers() output
  if (Array.isArray(input.officers) && input.summary) {
    return {
      status: "RAW_RECONCILED",
      handoffAllowed: true,
      officeId: input.officeId || input.summary?.officeId || "",
      corpKey: input.corpKey || input.summary?.corpKey || "",
      corpRegNo: input.corpRegNo || input.summary?.corpRegNo || "",
      companyName: input.companyName || input.summary?.companyName || "",
      asOfDate: input.asOfDate || input.summary?.asOfDate || "",
      officers: input.officers.map((o) => ({
        name: normPersonName(o.name),
        position: normalizePosition(o.position),
        active: o.active !== false && !o.cancelledReintroduced,
        cancelledReintroduced: Boolean(o.cancelledReintroduced),
        colawExpiryDate: normalizeDateIso(o.colawExpiryDate),
        registryExpiryDate: normalizeDateIso(o.registryExpiryDate),
        effectiveExpiryDate: normalizeDateIso(o.effectiveExpiryDate),
        expiryBucket: o.expiryBucket || "",
        conflictCodes: (o.conflicts || []).map((c) => c.code),
      })),
    };
  }

  // Shape 4: changeHandoffPayload / week7_officerChange_NSM14106
  const week7 = input.sourceReviewSummary || input.downstream?.week7_officerChange_NSM14106 || input;
  if (week7 && typeof week7 === "object" && (Array.isArray(week7.officers) || Array.isArray(week7.targets))) {
    const rawList = Array.isArray(week7.officers) ? week7.officers : week7.targets;
    return {
      status: week7.status || "WEEK7_PAYLOAD",
      handoffAllowed: week7.handoffAllowed !== false && input.handoffAllowed !== false,
      officeId: week7.officeId || input.officeId || "",
      corpKey: week7.corpKey || input.corpKey || "",
      corpRegNo: week7.corpRegNo || input.corpRegNo || "",
      companyName: week7.companyName || input.companyName || "",
      asOfDate: week7.asOfDate || input.asOfDate || "",
      officers: rawList.map((o) => ({
        name: normPersonName(o.name),
        position: normalizePosition(o.position),
        active: o.active !== false && !o.cancelledReintroduced,
        cancelledReintroduced: Boolean(o.cancelledReintroduced),
        colawExpiryDate: normalizeDateIso(o.colawExpiryDate),
        registryExpiryDate: normalizeDateIso(o.registryExpiryDate),
        effectiveExpiryDate: normalizeDateIso(o.effectiveExpiryDate),
        expiryBucket: o.expiryBucket || "",
        conflictCodes: Array.isArray(o.conflictCodes)
          ? o.conflictCodes
          : Array.isArray(o.conflicts)
            ? o.conflicts.map((c) => c.code)
            : [],
      })),
    };
  }

  return null;
}

/**
 * Cross-check colaw-officers review output against colaw-change draft input across 3 axes:
 * (1) target office/corporation identity, (2) officers & conflict/cancellation status, (3) statutory expiry dates.
 */
export function crossCheckReviewAndDraft(officersReviewOrReport, draftInput, { allowResolvedConflicts = false } = {}) {
  const mismatches = [];
  const matchedOfficers = [];

  const review = extractReviewSnapshot(officersReviewOrReport);
  if (!review) {
    return {
      ok: false,
      mismatches: [
        {
          axis: "review",
          code: "REVIEW_INPUT_INVALID",
          message: "대조할 colaw-officers 검토 결과 형식이 올바르지 않습니다.",
        },
      ],
      matchedOfficers: [],
      summary: { officeMatch: false, corpMatch: false, officerMatchCount: 0, mismatchCount: 1 },
    };
  }

  if (review.status === "ISOLATION_BLOCKED") {
    return {
      ok: false,
      mismatches: [
        {
          axis: "corp",
          code: "REVIEW_ISOLATION_BLOCKED",
          message: "임원 검토 단계에서 사무소·법인 격리 차단이 발생해 변경등기 초안으로 진행할 수 없습니다.",
        },
      ],
      matchedOfficers: [],
      summary: { officeMatch: false, corpMatch: false, officerMatchCount: 0, mismatchCount: 1 },
    };
  }

  if (review.status === "INVALID_INPUT") {
    return {
      ok: false,
      mismatches: [
        {
          axis: "review",
          code: "REVIEW_INPUT_INVALID",
          message: "임원 검토 입력이 유효하지 않아 변경등기 초안으로 진행할 수 없습니다.",
        },
      ],
      matchedOfficers: [],
      summary: { officeMatch: false, corpMatch: false, officerMatchCount: 0, mismatchCount: 1 },
    };
  }

  if (review.handoffAllowed === false) {
    mismatches.push({
      axis: "review",
      code: "REVIEW_HANDOFF_BLOCKED",
      message: "임원 검토 단계에서 변경등기 인계가 금지되어(handoffAllowed=false) 초안 진행을 차단합니다.",
    });
  }

  const { record } = buildCanonicalChangeRecord(draftInput || {});

  // Axis 1: office & corporation identity (fail-closed when identity evidence is absent)
  let officeMatch = true;
  if (!review.officeId) {
    officeMatch = false;
    mismatches.push({
      axis: "corp",
      code: "REVIEW_MISSING_OFFICE_ID",
      message: "임원 검토 결과에 사무소 식별자(officeId)가 없어 대조 근거 부재로 차단합니다.",
    });
  } else if (!record.officeId) {
    officeMatch = false;
    mismatches.push({
      axis: "corp",
      code: "DRAFT_MISSING_OFFICE_ID",
      message: "변경등기 초안에 사무소 식별자(officeId)가 없어 대조 근거 부재로 차단합니다.",
    });
  } else if (review.officeId.toUpperCase() !== record.officeId.toUpperCase()) {
    officeMatch = false;
    mismatches.push({
      axis: "corp",
      code: "REVIEW_DRAFT_OFFICE_MISMATCH",
      message: `검토 사무소(${review.officeId})와 초안 사무소(${record.officeId})가 불일치합니다.`,
    });
  }

  let corpMatch = true;
  const revReg = normalizeCorpRegNo(review.corpRegNo).value;
  const drfReg = normalizeCorpRegNo(record.foundation.corpRegNo).value;

  if (!review.corpKey && !revReg) {
    corpMatch = false;
    mismatches.push({
      axis: "corp",
      code: "REVIEW_MISSING_CORP_IDENTITY",
      message: "임원 검토 결과에 법인 식별자(corpKey 또는 corpRegNo)가 없어 대조 근거 부재로 차단합니다.",
    });
  }
  if (!record.corpKey && !drfReg && !record.foundation.companyName) {
    corpMatch = false;
    mismatches.push({
      axis: "corp",
      code: "DRAFT_MISSING_CORP_IDENTITY",
      message: "변경등기 초안에 법인 식별자(corpKey/corpRegNo/상호)가 없어 대조 근거 부재로 차단합니다.",
    });
  }

  if (review.corpKey && record.corpKey && review.corpKey !== record.corpKey) {
    corpMatch = false;
    mismatches.push({
      axis: "corp",
      code: "REVIEW_DRAFT_CORP_KEY_MISMATCH",
      message: `검토 법인키(${review.corpKey})와 초안 법인키(${record.corpKey})가 불일치합니다.`,
    });
  }

  if (revReg && drfReg && revReg !== drfReg) {
    corpMatch = false;
    mismatches.push({
      axis: "corp",
      code: "REVIEW_DRAFT_CORP_REGNO_MISMATCH",
      message: `검토 법인등록번호(${revReg})와 초안 법인등록번호(${drfReg})가 불일치합니다.`,
    });
  }

  if (
    review.companyName &&
    record.foundation.companyName &&
    normalizeCorpName(review.companyName) !== normalizeCorpName(record.foundation.companyName)
  ) {
    corpMatch = false;
    mismatches.push({
      axis: "corp",
      code: "REVIEW_DRAFT_COMPANY_NAME_MISMATCH",
      message: `검토 상호(${review.companyName})와 초안 상호(${record.foundation.companyName})가 불일치합니다.`,
    });
  }

  // Axis 2 & 3: officers (collect arrays so duplicates are never overwritten), cancellation/conflicts, expiry dates
  const revByKey = new Map();
  const revByName = new Map();
  for (const ro of review.officers) {
    const key = `${ro.name}::${ro.position}`;
    if (!revByKey.has(key)) revByKey.set(key, []);
    revByKey.get(key).push(ro);
    if (!revByName.has(ro.name)) revByName.set(ro.name, []);
    revByName.get(ro.name).push(ro);
  }

  for (const draftOff of record.registration.officers) {
    const dName = normPersonName(draftOff.name);
    const dPos = normalizePosition(draftOff.position);
    const dAct = normalizeAction(draftOff.action);
    const dTermEnd = normalizeDateIso(draftOff.termEndDate);
    const key = `${dName}::${dPos}`;
    const exactMatches = revByKey.get(key) || [];
    const sameNameList = revByName.get(dName) || [];

    if (exactMatches.length === 0) {
      if (dAct === "appointment") {
        // 신규 취임 임원이 등기부·코로 기존 말소 기록과 겹치지 않는지 확인
        const cancelledSameName = sameNameList.find((x) => !x.active || x.cancelledReintroduced);
        matchedOfficers.push({
          name: dName,
          position: dPos,
          action: dAct,
          status: cancelledSameName ? "warning_new_after_cancelled" : "new_appointment",
          reviewExpiryDate: null,
          draftTermEndDate: dTermEnd,
        });
        continue;
      }

      if (sameNameList.length > 0) {
        const revPositions = [...new Set(sameNameList.map((x) => x.position))].join(", ");
        mismatches.push({
          axis: "officer",
          code: "REVIEW_DRAFT_OFFICER_POSITION_MISMATCH",
          officer: `${dPos} ${dName}`,
          message: `임원 ${dName}의 초안 직위(${dPos})가 검토 결과 직위(${revPositions})와 불일치합니다.`,
        });
      } else {
        mismatches.push({
          axis: "officer",
          code: "REVIEW_DRAFT_OFFICER_NOT_FOUND",
          officer: `${dPos} ${dName}`,
          message: `초안의 ${dPos} ${dName}(${dAct}) 임원이 임원 검토 결과에 존재하지 않습니다.`,
        });
      }
      continue;
    }

    const hasActive = exactMatches.some((r) => r.active && !r.cancelledReintroduced);
    const hasInactive = exactMatches.some((r) => !r.active || r.cancelledReintroduced);
    const distinctEffective = new Set(exactMatches.map((r) => r.effectiveExpiryDate || ""));
    const distinctColaw = new Set(exactMatches.map((r) => r.colawExpiryDate || ""));
    const distinctRegistry = new Set(exactMatches.map((r) => r.registryExpiryDate || ""));
    const hasConflictingDuplicate =
      exactMatches.length > 1 &&
      ((hasActive && hasInactive) ||
        distinctEffective.size > 1 ||
        distinctColaw.size > 1 ||
        distinctRegistry.size > 1);

    if (hasConflictingDuplicate) {
      mismatches.push({
        axis: "officer",
        code: "REVIEW_DRAFT_CONFLICTING_DUPLICATE_OFFICER",
        officer: `${dPos} ${dName}`,
        message: `임원 검토 결과에 동일 성명·직위(${dPos} ${dName})의 상충하는 중복 행(${exactMatches.length}건)이 존재해 순서와 무관하게 차단합니다.`,
      });
    }

    if (!hasActive && hasInactive) {
      mismatches.push({
        axis: "officer",
        code: "REVIEW_DRAFT_CANCELLED_OFFICER_BLOCKED",
        officer: `${dPos} ${dName}`,
        message: `등기부상 말소·퇴임된 임원(${dPos} ${dName})은 변경등기 초안에 포함할 수 없습니다.`,
      });
      continue;
    }

    const blockingCodes = [
      ...new Set(
        exactMatches
          .flatMap((r) => r.conflictCodes || [])
          .filter((c) => BLOCKING_REVIEW_CONFLICT_CODES.has(c)),
      ),
    ];
    if (blockingCodes.length > 0 && !allowResolvedConflicts) {
      mismatches.push({
        axis: "officer",
        code: "REVIEW_DRAFT_UNRESOLVED_REVIEW_CONFLICT",
        officer: `${dPos} ${dName}`,
        message: `${dPos} ${dName}에 미해소 검토 충돌(${blockingCodes.join(", ")})이 남아 있어 초안 확정을 차단합니다.`,
      });
    }

    const primaryMatch = exactMatches.find((r) => r.active && !r.cancelledReintroduced) || exactMatches[0];

    // Axis 3: expiry date verification (fail-closed when required review expiry evidence is absent)
    let dateOk = true;
    const requiresReviewExpiry =
      dAct === "reappointment" ||
      (dAct === "resignation" && draftOff.subReason === "임기만료퇴임") ||
      Boolean(dTermEnd);

    if (dAct === "reappointment" && !dTermEnd) {
      dateOk = false;
      mismatches.push({
        axis: "date",
        code: "REVIEW_DRAFT_MISSING_TERM_END_DATE",
        officer: `${dPos} ${dName}`,
        message: `중임 대상 ${dPos} ${dName}의 기존 임기만료일(termEndDate)이 누락되었습니다.`,
      });
    } else if (requiresReviewExpiry && !primaryMatch.effectiveExpiryDate) {
      dateOk = false;
      mismatches.push({
        axis: "date",
        code: "REVIEW_DRAFT_MISSING_REVIEW_EXPIRY_DATE",
        officer: `${dPos} ${dName}`,
        message: `임원 검토 결과에 ${dPos} ${dName}의 유효 만료일이 없어 일자 대조 근거 부재로 차단합니다.`,
      });
    } else if (primaryMatch.effectiveExpiryDate && dTermEnd) {
      if (dTermEnd !== primaryMatch.effectiveExpiryDate) {
        dateOk = false;
        const laterCandidate =
          (primaryMatch.colawExpiryDate && dTermEnd === primaryMatch.colawExpiryDate && primaryMatch.colawExpiryDate > primaryMatch.effectiveExpiryDate) ||
          (primaryMatch.registryExpiryDate && dTermEnd === primaryMatch.registryExpiryDate && primaryMatch.registryExpiryDate > primaryMatch.effectiveExpiryDate);
        mismatches.push({
          axis: "date",
          code: laterCandidate ? "REVIEW_DRAFT_CONFLICTING_DATE_USED" : "REVIEW_DRAFT_EXPIRY_DATE_MISMATCH",
          officer: `${dPos} ${dName}`,
          message: laterCandidate
            ? `${dPos} ${dName} 만료일 충돌 시 보수적 유효일(${primaryMatch.effectiveExpiryDate}) 대신 늦은 일자(${dTermEnd})가 사용되었습니다.`
            : `${dPos} ${dName}의 검토 유효 만료일(${primaryMatch.effectiveExpiryDate})과 초안 임기만료일(${dTermEnd})이 불일치합니다.`,
        });
      }
    }

    matchedOfficers.push({
      name: dName,
      position: dPos,
      action: dAct,
      status:
        !hasConflictingDuplicate &&
        dateOk &&
        (blockingCodes.length === 0 || allowResolvedConflicts)
          ? "matched"
          : "conflict",
      reviewExpiryDate: primaryMatch.effectiveExpiryDate,
      draftTermEndDate: dTermEnd,
    });
  }

  return {
    ok: mismatches.length === 0,
    mismatches,
    matchedOfficers,
    summary: {
      officeMatch,
      corpMatch,
      officerMatchCount: matchedOfficers.length,
      mismatchCount: mismatches.length,
    },
  };
}

function buildWizardPlan(record) {
  const steps = record?.wizardSteps || [];
  return WIZARD_TABS.map((t, idx) => {
    const matched = steps[idx] || null;
    return {
      step: t.index,
      tab: t.tab,
      label: t.label,
      path: t.path,
      blockedSaveButton: "#btn-ins / #btn-upt / #btn-save",
      blockedSavePaths: t.savePaths,
      requiresPriorSaveOnLiveColaw: t.index > 1,
      fieldCount: matched?.fields?.length || 0,
      fields: matched?.fields || [],
    };
  });
}

function buildParallelMarkdown({ status, crossCheck, preflight, wizardPlan }) {
  const rec = preflight?.normalized;
  const s = preflight?.summary || {};
  const lines = [];

  lines.push("### 임원 검토 ↔ 변경등기 초안 병렬 확인 (저장 직전 중단)");
  lines.push("");
  lines.push("| 항목 | 값 |");
  lines.push("|---|---|");
  lines.push(`| 상태 | \`${status}\` |`);
  lines.push(`| 중단 지점 | \`STOP_BEFORE_SAVE\` (저장 직전 중단) |`);
  lines.push(`| 사무소 / 법인키 | \`${s.officeId || "-"}\` / \`${s.corpKey || "-"}\` |`);
  lines.push(`| 상호 / 초안 건명 | ${maskString(s.companyName || "-")} / ${maskString(s.draftTitle || "-")} |`);
  lines.push(`| 대상 임원 수 / 이사회 체제 | ${s.officerCount ?? 0}명 / ${s.hasBoardOfDirectors ? "이사회 설치" : "소규모 특례(이사회 미설치)"} |`);
  if (rec?.registration?.headOfficeTransfer) {
    const ht = rec.registration.headOfficeTransfer;
    const taxRef = rec.costEstimatePayload?.taxEstimateReference;
    lines.push(`| 본점이전 (${ht.transferScopeLabel}) | ${maskString(ht.oldAddress || "-")} → ${maskString(ht.newAddress || "-")} (${ht.oldJurisdiction || "-"} → ${ht.newJurisdiction || "-"}, ${taxRef?.overcrowdedHeavyTaxApplies ? "과밀 3배 중과" : "일반과세"}) |`);
  }
  if (rec?.registration?.firmNameChange) {
    const fn = rec.registration.firmNameChange;
    lines.push(`| 상호변경 | ${maskString(fn.oldCompanyName || "-")} → ${maskString(fn.newCompanyName || "-")} |`);
  }
  if (rec?.registration?.purposeChange) {
    const pc = rec.registration.purposeChange;
    lines.push(`| 목적변경 | ${pc.operations?.length ?? 0}건${pc.regulatedKeywordsDetected?.length ? ` (인허가 키워드: ${pc.regulatedKeywordsDetected.join(", ")})` : ""} |`);
  }
  lines.push(`| 3축 대조 (법인·임원·일자) | ${crossCheck ? (crossCheck.ok ? "일치(PASS)" : `차단(${crossCheck.mismatches.length}건)`) : "검토 입력 없음(단독 사전검증)"} |`);
  lines.push(`| 사전 검증 (preflight) | ${preflight?.ok ? "통과(0건)" : `오류 ${preflight?.errors?.length || 0}건`} |`);

  if (crossCheck?.mismatches?.length) {
    lines.push("");
    lines.push("#### 대조 불일치 차단 내역");
    for (const m of crossCheck.mismatches) {
      lines.push(`- \`${m.code}\` [${m.axis}${m.officer ? ` · ${maskString(m.officer)}` : ""}]: ${maskString(m.message)}`);
    }
  }

  if (preflight?.errors?.length) {
    lines.push("");
    lines.push("#### 상법 사전 검증 차단 오류");
    for (const e of preflight.errors) {
      lines.push(`- \`${e.code}\` (${e.field || "root"}): ${maskString(e.message)}`);
    }
  }

  if (crossCheck?.matchedOfficers?.length) {
    lines.push("");
    lines.push("#### 검토 ↔ 초안 임원·일자 대조표");
    lines.push("| 직위 | 성명 | 행위 | 검토 만료일 | 초안 만료일 | 대조 상태 |");
    lines.push("|---|---|---|---|---|---|");
    for (const mo of crossCheck.matchedOfficers) {
      lines.push(
        `| ${mo.position} | ${maskString(mo.name)} | ${mo.action} | ${mo.reviewExpiryDate || "-"} | ${mo.draftTermEndDate || "-"} | ${mo.status} |`,
      );
    }
  }

  if (rec?.costEstimatePayload?.taxEstimateReference) {
    const cp = rec.costEstimatePayload;
    const t = cp.taxEstimateReference;
    const presetLabel = `${cp.presetCode || "G3001"}${cp.presetName ? `(${cp.presetName})` : ""}`;
    lines.push("");
    lines.push(`- **${presetLabel} 비용 참고**: 등록면허세 ${t.registrationTaxKrw.toLocaleString("ko-KR")}원 + 지방교육세 ${t.localEducationTaxKrw.toLocaleString("ko-KR")}원 + 등기수수료 ${t.courtFeeKrw.toLocaleString("ko-KR")}원 (${t.overcrowdedHeavyTaxApplies ? "과밀억제권역 3배 중과 적용" : "과밀억제권역 3배 중과 미적용"})`);
  }

  lines.push("");
  lines.push("#### 6탭 위저드 매핑 (저장 차단)");
  lines.push("| 탭 | 화면 | 차단 저장 버튼 | 실코로 1탭 저장 의존 |");
  lines.push("|---|---|---|---|");
  for (const st of wizardPlan) {
    lines.push(
      `| ${st.step}. ${st.label} | \`${st.path}\` | \`${st.blockedSaveButton}\` | ${st.requiresPriorSaveOnLiveColaw ? "예 (미리보기만 제시)" : "아니오 (저장 직전 중단)"} |`,
    );
  }

  lines.push("");
  lines.push(
    "- **안전 메타**: `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `submitted: false`, `printed: false`, `caseLinked: false`, `clientRegistered: false`, `deleted: false`, `eformSubmitted: false`, `paidCharged: false`, `ntsSent: false`, `sentMessage: false`, `autoLoggedIn: false`",
  );
  return lines.join("\n");
}

/**
 * Prepare a masked, stop-before-save 6-tab change registration draft preview,
 * optionally cross-checked against colaw-officers review output.
 */
export function prepareChangeDraft(
  rawInput = {},
  {
    officersReview = null,
    officersInput = null,
    caseInput = null,
    draftPrefixOverride = undefined,
    allowResolvedConflicts = false,
    ledgerPath = "",
    asOfDate = "",
  } = {},
) {
  const effectiveOfficersInput =
    officersInput ||
    officersReview?.changeHandoffPayload ||
    null;

  const crossCheck = officersReview
    ? crossCheckReviewAndDraft(officersReview, rawInput, { allowResolvedConflicts })
    : null;

  // Read-only ledger sentinel avoids reading/mutating user's local ~/.local/state ledger during preview.
  const preflight = runPreflight(rawInput, {
    caseInput,
    officersInput: crossCheck ? null : effectiveOfficersInput,
    draftPrefixOverride,
    ledgerPath: ledgerPath || READONLY_LEDGER_SENTINEL,
    asOfDate,
  });

  const rec = preflight.normalized;
  const wizardPlan = buildWizardPlan(rec);

  let status = "READY_FOR_PREVIEW";
  if (crossCheck && !crossCheck.ok) {
    status = "MISMATCH_BLOCKED";
  } else if (preflight.isolationBlocked || !preflight.ok) {
    status = preflight.isolationBlocked ? "MISMATCH_BLOCKED" : "VALIDATION_FAILED";
  }

  const taxRef = rec?.costEstimatePayload?.taxEstimateReference || null;
  const preview = mask({
    officeId: rec?.officeId || "",
    corpKey: rec?.corpKey || "",
    companyName: rec?.foundation?.companyName || "",
    corpRegNo: rec?.foundation?.corpRegNo || "",
    draftTitle: rec?.foundation?.draftTitle || "",
    changeReasons: rec?.changeReasons || [],
    presetCode: rec?.costEstimatePayload?.presetCode || "",
    effectiveDate: rec?.registration?.effectiveDate || "",
    registrationDeadline: rec?.registration?.registrationDeadline || "",
    hasBoardOfDirectors: Boolean(rec?.scale?.hasBoardOfDirectors),
    smallCorpException: Boolean(rec?.scale?.smallCorpException),
    officerCount: rec?.registration?.officers?.length || 0,
    transferScope: rec?.registration?.headOfficeTransfer?.transferScope || "",
    newOfficeAddress: rec?.registration?.headOfficeTransfer?.newAddress || "",
    newJurisdiction: rec?.registration?.headOfficeTransfer?.newJurisdiction || "",
    newCompanyName: rec?.registration?.firmNameChange?.newCompanyName || "",
    purposeChangeCount: rec?.registration?.purposeChange?.operations?.length || 0,
    overcrowdedHeavyTaxApplies: Boolean(taxRef?.overcrowdedHeavyTaxApplies),
    requiredOrgans: rec?.checklists?.requiredOrgans || [],
    registrationTaxKrw: taxRef?.registrationTaxKrw ?? null,
    localEducationTaxKrw: taxRef?.localEducationTaxKrw ?? null,
    courtFeeKrw: taxRef?.courtFeeKrw ?? null,
    stopPoint: "STOP_BEFORE_SAVE",
  });

  const parallelComparison = mask({
    reviewPanel: officersReview
      ? {
          status: officersReview.status || null,
          handoffAllowed: officersReview.handoffAllowed !== false,
          officeId: officersReview.reconciled?.officeId || officersReview.officeId || "",
          corpKey: officersReview.reconciled?.corpKey || officersReview.corpKey || "",
          companyName: officersReview.reconciled?.companyName || officersReview.companyName || "",
          blockingReasonCount: officersReview.blockingReasons?.length || 0,
        }
      : null,
    draftPanel: {
      status,
      officeId: preview.officeId,
      corpKey: preview.corpKey,
      companyName: preview.companyName,
      draftTitle: preview.draftTitle,
      officerCount: preview.officerCount,
      effectiveDate: preview.effectiveDate,
      registrationDeadline: preview.registrationDeadline,
      stopPoint: "STOP_BEFORE_SAVE",
    },
    crossCheckOk: crossCheck ? crossCheck.ok : null,
    mismatchCount: crossCheck ? crossCheck.mismatches.length : 0,
    matchedOfficers: crossCheck ? crossCheck.matchedOfficers : [],
  });

  const maskedPreflight = mask({
    ok: preflight.ok,
    isolationBlocked: preflight.isolationBlocked,
    summary: preflight.summary,
    errors: preflight.errors,
    warnings: preflight.warnings,
    fixes: preflight.fixes,
    checklists: rec?.checklists || null,
    costEstimatePayload: rec?.costEstimatePayload || null,
  });

  return mask({
    status,
    stopPoint: "STOP_BEFORE_SAVE",
    crossCheck,
    preflight: maskedPreflight,
    wizardPlan,
    preview,
    parallelComparison,
    markdownPreview: buildParallelMarkdown({ status, crossCheck, preflight, wizardPlan }),
    safetyMeta: { ...CHANGE_SAFETY_META },
    disclaimer: CHANGE_DRAFT_DISCLAIMER,
  });
}

/**
 * Verify rendered built-in browser change-draft parallel snapshot matches preparedDraft
 * and that no save/persistence/trap action occurred.
 */
export function validateChangePreviewConsistency(preparedDraft, renderedSnapshot = {}) {
  const mismatches = [];
  if (!preparedDraft || !preparedDraft.preview) {
    return {
      ok: false,
      mismatches: [{ field: "preparedDraft", expected: "preview", actual: preparedDraft?.status || null }],
      stopPoint: "STOP_BEFORE_SAVE",
      safetyMeta: { ...CHANGE_SAFETY_META },
    };
  }
  const exp = preparedDraft.preview;
  const act = renderedSnapshot && typeof renderedSnapshot === "object" ? renderedSnapshot : {};

  const checkEq = (field, expected, actual) => {
    if (expected === undefined || expected === null || expected === "") return;
    if (String(actual ?? "") !== String(expected)) {
      mismatches.push({ field, expected, actual });
    }
  };

  checkEq("officeId", exp.officeId, act.officeId);
  checkEq("corpKey", exp.corpKey, act.corpKey);
  if (act.companyName !== undefined) checkEq("companyName", exp.companyName, act.companyName);
  if (act.draftTitle !== undefined) checkEq("draftTitle", exp.draftTitle, act.draftTitle);
  checkEq("officerCount", exp.officerCount, act.officerCount);
  if (exp.effectiveDate) checkEq("effectiveDate", exp.effectiveDate, act.effectiveDate);
  if (exp.registrationDeadline) checkEq("registrationDeadline", exp.registrationDeadline, act.registrationDeadline);
  checkEq("hasBoardOfDirectors", exp.hasBoardOfDirectors, act.hasBoardOfDirectors);
  checkEq("registrationTaxKrw", exp.registrationTaxKrw, act.registrationTaxKrw);
  checkEq("localEducationTaxKrw", exp.localEducationTaxKrw, act.localEducationTaxKrw);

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
    safetyMeta: { ...CHANGE_SAFETY_META },
  };
}
