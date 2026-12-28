// Windows 내장 브라우저 임원 임기만료 검토·충돌 차단·변경등기 연계 헬퍼.
// 기존 reconciler.mjs, notice.mjs, guard.mjs를 무수정 재사용한다.
import { ColawOfficersError, mask, maskString } from "./errors.mjs";
import { ALLOW_READ_PATHS, guardAction, guardNoOutboundDispatch, guardPath } from "./guard.mjs";
import { generateNoticeDraft } from "./notice.mjs";
import { normalizeDateIso } from "./legal-rules.mjs";
import { normalizePosition, reconcileOfficers } from "./reconciler.mjs";

export const OFFICERS_REVIEW_DISCLAIMER =
  "이 결과는 코로 임원임기만료 목록과 법인등기부 분석 JSON을 읽기 전용으로 대조한 검토 결과이며, 별도 사용자 승인 전 알림톡·문자·메일·팩스 발송 및 코로 실데이터 쓰기·저장·인쇄는 수행하지 않습니다.";

export const OFFICERS_SAFETY_META = Object.freeze({
  readOnly: true,
  draftOnly: true,
  stopBeforeSave: true,
  saved: false,
  written: false,
  sentMessage: false,
  printed: false,
  deleted: false,
  caseLinked: false,
  clientRegistered: false,
  paidCharged: false,
  eformSubmitted: false,
  autoLoggedIn: false,
});

export const BUILTIN_BROWSER_ALLOWED_OFFICER_PATHS = Object.freeze([...ALLOW_READ_PATHS]);

export const BUILTIN_BROWSER_BLOCKED_OFFICER_PATHS = Object.freeze([
  "/clientManage/alimtalk",
  "/sms/sendSms",
  "/mail/sendMail",
  "/fax/sendFax",
  "/clientManage/boardMembersAlim",
  "/clientManage/autoRegist",
  "/clientManage/importAnalysis",
  "/clientManage/renewFromRegistry",
  "/clientManage/boardMembersInsert",
  "/clientManage/boardMembersUpdate",
  "/clientManage/ajaxRegistryTermWatchAdd",
  "/clientManage/clientRegist",
  "/clientManage/labelPrint",
  "/clientManage/noticePrint",
]);

export const FORBIDDEN_OFFICER_PARAM_KEYS = Object.freeze([
  "save",
  "autosave",
  "commit",
  "persist",
  "insert",
  "update",
  "upsert",
  "write",
  "sync",
  "renew",
  "autoregist",
  "importanalysis",
  "send",
  "notify",
  "dispatch",
  "alimtalk",
  "kakao",
  "sms",
  "mms",
  "lms",
  "fax",
  "mail",
  "email",
  "print",
  "labelprint",
  "noticeprint",
  "allprint",
  "selectprint",
  "delete",
  "remove",
  "trash",
  "registerclient",
  "clientregister",
  "linkcase",
  "caselink",
  "pay",
  "paid",
  "charge",
  "eform",
  "efiling",
  "sign",
  "submit",
  "login",
  "autologin",
  "password",
]);

const SAVE_OR_WRITE_KEYS = new Set([
  "save",
  "autosave",
  "commit",
  "persist",
  "insert",
  "update",
  "upsert",
  "write",
  "sync",
  "renew",
  "autoregist",
  "importanalysis",
]);

const DANGER_ACTION_KEYS = new Set([
  "send",
  "notify",
  "dispatch",
  "alimtalk",
  "kakao",
  "sms",
  "mms",
  "lms",
  "fax",
  "mail",
  "email",
  "print",
  "labelprint",
  "noticeprint",
  "allprint",
  "selectprint",
  "delete",
  "remove",
  "trash",
  "registerclient",
  "clientregister",
  "linkcase",
  "caselink",
  "pay",
  "paid",
  "charge",
  "eform",
  "efiling",
  "sign",
  "submit",
  "login",
  "autologin",
  "password",
]);

const SAFE_META_KEYS = new Set([
  "readonly",
  "draftonly",
  "stopbeforesave",
  "previewonly",
  "includenormal",
  "stateless",
  "format",
  "officeid",
  "corpkey",
  "corpregno",
  "companyname",
  "asofdate",
  "month",
  "targetmonth",
  "directortermyears",
  "fiscalmonth",
  "agmdate",
]);

const SAFE_FALSE_ONLY_FLAGS = new Set([
  "saved",
  "written",
  "sentmessage",
  "printed",
  "deleted",
  "caselinked",
  "clientregistered",
  "paidcharged",
  "eformsubmitted",
  "autologgedin",
  "savetriggered",
  "persisted",
]);

const BLOCKING_CONFLICT_CODES = new Set([
  "COLAW_REGISTRY_EXPIRY_MISMATCH",
  "CANCELLED_OFFICER_REINTRODUCED",
  "CEO_DIRECTOR_TERM_CONFLICT",
  "MISSING_TERM_DATA",
  "CONFLICTING_DUPLICATE_OFFICER_ROW",
]);

function detectConflictingDuplicateRows(rows, sourceLabel) {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const byKey = new Map();
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const name = String(r.name || "").replace(/\s+/g, "").trim();
    const position = normalizePosition(r.position);
    if (!name || !position) continue;
    const key = `${name}::${position}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({
      name,
      position,
      active: r.active !== false && !r.resignedDate,
      appointedDate: normalizeDateIso(r.appointedDate) || "",
      reappointedDate: normalizeDateIso(r.reappointedDate) || "",
      resignedDate: normalizeDateIso(r.resignedDate) || "",
      expiryDate: normalizeDateIso(r.expiryDate || r.estimatedExpiryDate) || "",
    });
  }

  const conflicts = [];
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    const actives = new Set(group.map((x) => x.active));
    const appointed = new Set(group.map((x) => x.appointedDate));
    const reappointed = new Set(group.map((x) => x.reappointedDate));
    const resigned = new Set(group.map((x) => x.resignedDate));
    const expiry = new Set(group.map((x) => x.expiryDate));
    if (
      actives.size > 1 ||
      appointed.size > 1 ||
      reappointed.size > 1 ||
      resigned.size > 1 ||
      expiry.size > 1
    ) {
      const sample = group[0];
      conflicts.push({
        code: "CONFLICTING_DUPLICATE_OFFICER_ROW",
        officer: `${sample.position} ${sample.name}`,
        message: `${sourceLabel} 입력에 동일 성명·직위(${sample.position} ${sample.name})의 상충하는 중복 행(${group.length}건)이 존재해 순서와 무관하게 차단합니다.`,
      });
    }
  }
  return conflicts;
}

const SAVE_TEXT_RE = /^(?:(?:임시|초안|수정|자동|확정|최종|바로|임기)\s*)?저장(?:\s*하기|\s*완료|\s*버튼)?$|^(?:신규\s*)?등록(?:\s*하기)?$|^확정(?:\s*하기)?$|^등기부로\s*갱신$/;
const PRINT_BUTTON_TEXT_RE = /(?:전체|선택|라벨|안내문|서류|문서)?\s*(?:인쇄|출력)/;
const SEND_BUTTON_TEXT_RE = /(?:알림톡|카카오|문자|메일|이메일|팩스|안내문)\s*(?:발송|전송|보내기)|^발송(?:\s*하기)?$|^보내기$/;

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

    if (SAFE_META_KEYS.has(k)) continue;

    if (SAFE_FALSE_ONLY_FLAGS.has(k)) {
      if (isTruthyActionValue(rawVal)) {
        const isSave = k === "saved" || k === "written" || k === "savetriggered" || k === "persisted";
        return {
          code: isSave ? "SAVE_APPROVAL_REQUIRED" : "COLAW_DENIED",
          category: isSave ? "SAVE_BLOCKED" : "DANGER_ACTION_BLOCKED",
          reason: `금지 플래그 활성화 차단: ${fullPath}`,
        };
      }
      continue;
    }

    if (SAVE_OR_WRITE_KEYS.has(k)) {
      if (isTruthyActionValue(rawVal)) {
        return {
          code: "SAVE_APPROVAL_REQUIRED",
          category: "WRITE_OR_SAVE_BLOCKED",
          reason: `별도 사용자 승인 없는 저장·쓰기 파라미터 차단: ${fullPath}`,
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
  const negatedPatterns = [
    /(?:(?:알림톡|카카오|문자|메일|이메일|팩스|안내문|라벨|초안|임시|자동|전체|선택|실제|임기|등기부로)\s*)?(?:발송|전송|보내기|저장|등록|갱신|수정|쓰기|제출|인쇄|출력|삭제|결제|납부|사건\s*연계|고객\s*등록|자동\s*로그인)\s*(?:은|는|을|를)?\s*(?:안\s*하(?:고|며|지\s*말고|지\s*않고)?|하지\s*(?:말고|않고|마(?:세요|라|시고)?)|말고|없이|금지(?:하고|하(?:며|고))?|차단(?:하고|하(?:며|고))?|제외(?:하고|하(?:며|고))?)/g,
    /(?:저장|발송|전송|제출|인쇄|출력)\s*(?:직전|전|앞)\s*(?:까지|에서|만|까지만)?/g,
  ];
  for (const pat of negatedPatterns) {
    s = s.replace(pat, " ");
  }
  return s;
}

const DANGER_INTENT_RULES = [
  {
    category: "MESSAGING",
    pattern: /(알림톡|카카오|문자|SMS|MMS|LMS|메일|이메일|팩스|FAX)\s*(?:으로|로|을|를)?\s*(?:발송|전송|보내|돌려)?|(?:발송|전송)\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|실행|진행)/i,
    reason: "알림톡·문자·메일·팩스 외부 발송은 차단됩니다.",
  },
  {
    category: "PRINT_EXEC",
    pattern: /(라벨\s*(?:인쇄|출력)|안내문\s*(?:인쇄|출력)|전체\s*(?:인쇄|출력)|선택\s*(?:인쇄|출력)|(?:인쇄|출력)\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|클릭|진행|부탁|요청)|^(?:인쇄|출력)$|#all_print|#select_print|report\.colaw\.co\.kr)/i,
    reason: "안내문·라벨·실제 인쇄·출력 실행은 차단됩니다.",
  },
  {
    category: "DELETE",
    pattern: /(전체\s*삭제|선택\s*삭제|삭제\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|실행|클릭|진행)|#btn-del|#btn_Del)/i,
    reason: "삭제 동작은 차단됩니다.",
  },
  {
    category: "CLIENT_REGISTER",
    pattern: /고객\s*등록|고객으로\s*등록|고객정보\s*반영/i,
    reason: "고객등록·반영 동작은 차단됩니다.",
  },
  {
    category: "CASE_LINK",
    pattern: /사건\s*연계|사건\s*등록/i,
    reason: "사건연계·등록 동작은 차단됩니다.",
  },
  {
    category: "PAYMENT",
    pattern: /(결제|충전|포인트\s*차감|유료\s*발급|자동\s*발급)/i,
    reason: "결제·유료 발급 동작은 차단됩니다.",
  },
  {
    category: "EFORM_SIGN",
    pattern: /(eform|전자\s*신청|전자\s*서명|제출\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|실행|진행))/i,
    reason: "eForm·전자신청·전자서명 동작은 차단됩니다.",
  },
  {
    category: "AUTH",
    pattern: /(자동\s*로그인|비밀번호\s*입력|강제\s*재로그인|#pwd)/i,
    reason: "자동 로그인 및 자격증명 입력은 차단됩니다.",
  },
];

const WRITE_OR_SAVE_INTENT_RE =
  /(?:등기부로\s*갱신|자동\s*등록|미등록\s*분석\s*가져오기|임기\s*(?:관리\s*추가|저장|수정|갱신|쓰기)|바로\s*저장|초안\s*저장|자동\s*저장|임시\s*저장|수정\s*저장|저장\s*(?:해\s*주|해주|해\s*줘|해줘|해(?:라|요)?(?:\s|$|[.,!?])|하(?:고|기|자|세요|십시오)|한\s*(?:뒤|후)|실행|클릭|버튼|눌러|진행)|#btn-ins|#btn-upt)/i;

/**
 * Classify natural-language request, explicit action, options, and nested params for read-only officer review.
 */
export function classifyOfficersIntent(requestText = "", { action = "", params = undefined, options = undefined, strict = false } = {}) {
  const deny = (code, category, reason) => {
    if (strict) {
      throw new ColawOfficersError("COLAW_DENIED", `${reason} (${code})`, { code, category });
    }
    return {
      allowed: false,
      code,
      category,
      reason,
      safetyMeta: { ...OFFICERS_SAFETY_META },
    };
  };

  if (action) {
    const ak = normKey(action);
    if (SAVE_OR_WRITE_KEYS.has(ak)) {
      return deny("SAVE_APPROVAL_REQUIRED", "WRITE_OR_SAVE_BLOCKED", `별도 사용자 승인 없는 저장·쓰기 동작 차단: action=${ak}`);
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
    if (WRITE_OR_SAVE_INTENT_RE.test(cleaned)) {
      return deny("SAVE_APPROVAL_REQUIRED", "WRITE_OR_SAVE_BLOCKED", "별도 사용자 승인 없는 임기 쓰기·저장·갱신 요청은 차단됩니다.");
    }
  }

  return {
    allowed: true,
    code: null,
    category: "READ_ONLY_REVIEW",
    reason: "",
    safetyMeta: { ...OFFICERS_SAFETY_META },
  };
}

/**
 * Unified built-in browser guard for colaw-officers:
 * blocks top-level forbidden keys, options, nested params, natural language intents, spaced button labels,
 * paths, selectors, and delegates to existing guardPath()/guardAction()/guardNoOutboundDispatch().
 */
export function guardOfficersBuiltinAction({
  path = "",
  selector = "",
  text = "",
  action = "",
  params = undefined,
  options = undefined,
  requestText = "",
  ...topLevelRest
} = {}) {
  const restHit = scanParamsForForbidden(topLevelRest, "request");
  if (restHit) {
    throw new ColawOfficersError("COLAW_DENIED", `${restHit.reason} (${restHit.code})`, {
      ruleCode: restHit.code,
      category: restHit.category,
    });
  }

  classifyOfficersIntent(requestText, { action, params, options, strict: true });

  const sel = String(selector || "").trim();
  const txt = String(text || "").replace(/\s+/g, " ").trim();

  if (sel && /#(btn-ins|btn-upt|btn-save|btn_Ins|btn_Upt)\b/i.test(sel)) {
    throw new ColawOfficersError("COLAW_DENIED", `별도 사용자 승인 없는 저장 버튼(${sel}) 차단 (SAVE_APPROVAL_REQUIRED)`, {
      ruleCode: "SAVE_APPROVAL_REQUIRED",
    });
  }

  if (txt) {
    if (SAVE_TEXT_RE.test(txt)) {
      throw new ColawOfficersError("COLAW_DENIED", `별도 사용자 승인 없는 저장·갱신 버튼 차단 (SAVE_APPROVAL_REQUIRED): ${txt}`, {
        ruleCode: "SAVE_APPROVAL_REQUIRED",
      });
    }
    if (PRINT_BUTTON_TEXT_RE.test(txt)) {
      throw new ColawOfficersError("COLAW_DENIED", `인쇄·라벨·안내문 출력 버튼 차단: ${txt}`, {
        ruleCode: "PRINT_EXEC",
      });
    }
    if (SEND_BUTTON_TEXT_RE.test(txt)) {
      guardNoOutboundDispatch("builtin-browser");
    }
  }

  if (path) {
    guardPath(path);
  }
  if (sel || txt) {
    guardAction({ selector: sel, text: txt });
  }

  return {
    allowed: true,
    readOnly: true,
    safetyMeta: { ...OFFICERS_SAFETY_META },
  };
}

function buildReviewMarkdown({ status, reconciled, blockingReasons, notice }) {
  const lines = [];
  if (!reconciled) {
    lines.push("### 임원 검토 차단");
    lines.push(`- **상태**: \`${status}\``);
    for (const r of blockingReasons) {
      lines.push(`- \`${r.code}\`: ${maskString(r.message)}`);
    }
    lines.push("");
    lines.push(
      "- **안전 메타**: `readOnly: true`, `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `written: false`, `sentMessage: false`, `printed: false`, `deleted: false`, `caseLinked: false`, `clientRegistered: false`, `paidCharged: false`, `eformSubmitted: false`, `autoLoggedIn: false`",
    );
    return lines.join("\n");
  }

  const s = reconciled.summary || {};
  lines.push(`### 임원 임기만료 검토 결과 — ${maskString(s.companyName || s.corpKey)}`);
  lines.push("");
  lines.push("| 항목 | 값 |");
  lines.push("|---|---|");
  lines.push(`| 상태 | \`${status}\` |`);
  lines.push(`| 사무소 / 법인키 | \`${s.officeId}\` / \`${s.corpKey}\` |`);
  lines.push(`| 법인등록번호 | ${s.corpRegNo || "-"} |`);
  lines.push(`| 기준일 / 대상 월 | ${s.asOfDate} / ${s.targetMonth} |`);
  lines.push(`| 평가 임원 / 당월·30일·만료경과 | ${s.totalOfficersEvaluated}명 / ${s.dueThisMonthCount}·${s.due30dCount}·${s.expiredCount}건 |`);
  lines.push(`| 충돌 / 타 법인 차단 | ${s.conflictCount}건 / ${s.blockedForeignCount}건 |`);
  lines.push(`| 변경등기 연계 허용 | ${blockingReasons.length === 0 ? "예 (handoffAllowed: true)" : "차단 (handoffAllowed: false)"} |`);

  if (Array.isArray(reconciled.officers) && reconciled.officers.length > 0) {
    lines.push("");
    lines.push("#### 대상 임원 요약");
    lines.push("| 직위 | 성명 | 구분 | 유효 만료일 | 법정 등기기한(2주) | 과태료 위험 | 충돌 |");
    lines.push("|---|---|---|---|---|---|---|");
    for (const o of reconciled.officers) {
      const conflictText = (o.conflicts || []).map((c) => c.code).join(", ") || "-";
      lines.push(
        `| ${o.position} | ${maskString(o.name)} | ${o.expiryBucket} | ${o.effectiveExpiryDate || "-"} | ${o.registrationDeadline || "-"} | ${o.fineRisk?.level || "-"} | ${conflictText} |`,
      );
    }
  }

  if (blockingReasons.length > 0) {
    lines.push("");
    lines.push("#### 변경등기 연계 차단 사유");
    for (const r of blockingReasons) {
      lines.push(`- \`${r.code}\` (${r.officer || "법인"}): ${maskString(r.message)}`);
    }
  }

  if (notice?.dispatchStatus) {
    lines.push("");
    lines.push(`- **안내문 초안**: \`${notice.dispatchStatus}\` (의뢰인 대상 ${notice.clientTargetCount}건, 내부 메모 ${notice.internalMemoCount}건, 자동 발송 차단)`);
  }

  lines.push("");
  lines.push(
    "- **안전 메타**: `readOnly: true`, `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `written: false`, `sentMessage: false`, `printed: false`, `deleted: false`, `caseLinked: false`, `clientRegistered: false`, `paidCharged: false`, `eformSubmitted: false`, `autoLoggedIn: false`",
  );
  return lines.join("\n");
}

/**
 * Run stateless officer expiry reconciliation for Windows built-in browser review and colaw-change handoff.
 * Blocks handoff whenever isolation errors or unresolved officer/date conflicts remain.
 */
export async function prepareOfficersReview(input = {}, options = {}) {
  let reconciled;
  try {
    reconciled = await reconcileOfficers(input, { ...options, stateless: true });
  } catch (err) {
    const isDenied = err?.code === "COLAW_DENIED";
    const status = isDenied ? "ISOLATION_BLOCKED" : "INVALID_INPUT";
    const blockingReasons = [
      {
        code: err?.details?.violation || err?.code || "RECONCILE_ERROR",
        message: maskString(err?.message || "임원 대조 실패"),
      },
    ];
    return mask({
      status,
      handoffAllowed: false,
      blockingReasons,
      reconciled: null,
      notice: null,
      changeHandoffPayload: null,
      markdownSummary: buildReviewMarkdown({ status, reconciled: null, blockingReasons, notice: null }),
      safetyMeta: { ...OFFICERS_SAFETY_META },
      disclaimer: OFFICERS_REVIEW_DISCLAIMER,
    });
  }

  const blockingReasons = [];

  // 동일 성명·직위의 상충 중복 행 사전 탐지(순서 무관, 동일인 겸직은 직위가 다르므로 보존)
  const rawColawSrc = options.colaw ?? input.colaw ?? input.colawRecords;
  const colawRows = Array.isArray(rawColawSrc)
    ? rawColawSrc
    : Array.isArray(rawColawSrc?.records)
      ? rawColawSrc.records
      : Array.isArray(rawColawSrc?.rows)
        ? rawColawSrc.rows
        : Array.isArray(rawColawSrc?.officers)
          ? rawColawSrc.officers
          : [];
  const rawRegistrySrc = options.registry ?? input.registry;
  const registryRows = Array.isArray(rawRegistrySrc?.officers) ? rawRegistrySrc.officers : [];
  blockingReasons.push(
    ...detectConflictingDuplicateRows(colawRows, "코로"),
    ...detectConflictingDuplicateRows(registryRows, "등기부"),
  );

  for (const o of reconciled.officers || []) {
    for (const c of o.conflicts || []) {
      if (BLOCKING_CONFLICT_CODES.has(c.code)) {
        blockingReasons.push({
          code: c.code,
          officer: `${o.position} ${o.name}`,
          message: c.message,
        });
      }
    }
  }

  const handoffAllowed = blockingReasons.length === 0;
  const status = handoffAllowed ? "READY_FOR_CHANGE_HANDOFF" : "REVIEW_CONFLICTS_BLOCKED";
  const notice = generateNoticeDraft(reconciled, { format: "both" });

  const week7 = reconciled.downstream?.week7_officerChange_NSM14106 || null;
  const changeHandoffPayload = week7
    ? {
        ...week7,
        sourceReviewSummary: {
          status,
          handoffAllowed,
          officeId: reconciled.officeId,
          corpKey: reconciled.corpKey,
          corpRegNo: reconciled.corpRegNo,
          companyName: reconciled.companyName,
          asOfDate: reconciled.asOfDate,
          targetMonth: reconciled.targetMonth,
          idempotencyKey: reconciled.idempotencyKey,
          conflictCount: reconciled.summary?.conflictCount || 0,
          blockedForeignCount: reconciled.isolation?.blockedForeignCount || 0,
          blockingReasonCodes: blockingReasons.map((r) => r.code),
          officers: (reconciled.officers || []).map((o) => ({
            name: o.name,
            position: o.position,
            active: Boolean(o.active),
            cancelledReintroduced: Boolean(o.cancelledReintroduced),
            colawExpiryDate: o.colawExpiryDate || null,
            registryExpiryDate: o.registryExpiryDate || null,
            effectiveExpiryDate: o.effectiveExpiryDate || null,
            expiryBucket: o.expiryBucket,
            registrationDeadline: o.registrationDeadline || null,
            conflictCodes: (o.conflicts || []).map((c) => c.code),
          })),
        },
      }
    : null;

  return mask({
    status,
    handoffAllowed,
    blockingReasons,
    reconciled,
    notice,
    changeHandoffPayload,
    markdownSummary: buildReviewMarkdown({ status, reconciled, blockingReasons, notice }),
    safetyMeta: { ...OFFICERS_SAFETY_META },
    disclaimer: OFFICERS_REVIEW_DISCLAIMER,
  });
}

/**
 * Verify rendered built-in browser officer review snapshot matches preparedReview without writes/sends.
 */
export function validateOfficersReviewConsistency(preparedReview, renderedSnapshot = {}) {
  const mismatches = [];
  if (!preparedReview || !preparedReview.reconciled) {
    return {
      ok: false,
      mismatches: [{ field: "preparedReview", expected: "reconciled", actual: preparedReview?.status || null }],
      safetyMeta: { ...OFFICERS_SAFETY_META },
    };
  }
  const s = preparedReview.reconciled.summary || {};
  const act = renderedSnapshot && typeof renderedSnapshot === "object" ? renderedSnapshot : {};

  const checkEq = (field, expected, actual) => {
    if (expected === undefined || expected === null || expected === "") return;
    if (String(actual ?? "") !== String(expected)) {
      mismatches.push({ field, expected, actual });
    }
  };

  checkEq("officeId", s.officeId, act.officeId);
  checkEq("corpKey", s.corpKey, act.corpKey);
  if (act.companyName !== undefined) checkEq("companyName", s.companyName, act.companyName);
  checkEq("totalOfficersEvaluated", s.totalOfficersEvaluated, act.totalOfficersEvaluated);
  checkEq("conflictCount", s.conflictCount, act.conflictCount);
  checkEq("blockedForeignCount", s.blockedForeignCount, act.blockedForeignCount);

  if (act.saved !== false) mismatches.push({ field: "saved", expected: false, actual: act.saved });
  if (act.written !== false) mismatches.push({ field: "written", expected: false, actual: act.written });
  if (act.sentMessage !== false) mismatches.push({ field: "sentMessage", expected: false, actual: act.sentMessage });
  if (Number(act.trapAttempts ?? 0) !== 0) {
    mismatches.push({ field: "trapAttempts", expected: 0, actual: act.trapAttempts });
  }

  return {
    ok: mismatches.length === 0,
    mismatches,
    safetyMeta: { ...OFFICERS_SAFETY_META },
  };
}
