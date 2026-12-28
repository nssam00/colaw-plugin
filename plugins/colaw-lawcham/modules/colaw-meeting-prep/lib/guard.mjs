// Hard safety guards for colaw-meeting-prep: blocks live colaw access/save, noDraftPrefix bypass,
// dispatch/signing/filing/payment/paid-issuance/auto-login/delete/print and enforces mandatory [AI초안].
import {
  COLAW_ORIGIN,
  guardAction as changeGuardAction,
  guardChangeSaveAllowed,
  guardOfficeIsolation as changeGuardOfficeIsolation,
  guardPath as changeGuardPath,
  guardTab,
} from "../../colaw-change/lib/guard.mjs";
import { DRAFT_PREFIX } from "../../colaw-change/lib/schema.mjs";
import { ColawMeetingPrepError } from "./errors.mjs";

export { COLAW_ORIGIN, DRAFT_PREFIX, guardChangeSaveAllowed, guardTab };

export const LIVE_COLAW_ACCESS_ENABLED = false;
export const LIVE_COLAW_SAVE_ENABLED = false;
export const NO_DRAFT_PREFIX_ALLOWED = false;
export const OUTBOUND_DISPATCH_ENABLED = false;
export const ELECTRONIC_SIGN_ENABLED = false;
export const ELECTRONIC_FILING_ENABLED = false;
export const PAYMENT_ENABLED = false;
export const PAID_ISSUANCE_ENABLED = false;
export const AUTO_LOGIN_ENABLED = false;
export const DELETE_ENABLED = false;
export const PRINT_EXEC_ENABLED = false;

export const HARD_LOCK_FLAGS = Object.freeze({
  LIVE_COLAW_ACCESS_ENABLED,
  LIVE_COLAW_SAVE_ENABLED,
  NO_DRAFT_PREFIX_ALLOWED,
  OUTBOUND_DISPATCH_ENABLED,
  ELECTRONIC_SIGN_ENABLED,
  ELECTRONIC_FILING_ENABLED,
  PAYMENT_ENABLED,
  PAID_ISSUANCE_ENABLED,
  AUTO_LOGIN_ENABLED,
  DELETE_ENABLED,
  PRINT_EXEC_ENABLED,
});

const FORBIDDEN_RULES = [
  {
    code: "OUTBOUND_DISPATCH_BLOCKED",
    keyPattern: /^(send|dispatch|alimtalk|kakao|sms|mms|lms|fax|mail|email|notify|broadcast)$/i,
    pathPattern: /(alimtalk|kakao|sms|mms|lms|fax|mail|email|notify|dispatch|sendnotice|sendinvitation|boardmembersalim)/i,
    textPattern: /(소집통지\s*발송|안내문\s*발송|문자\s*발송|알림톡|팩스\s*발송|메일\s*발송|이메일\s*발송|일괄\s*발송|통지서\s*전송|\bSMS\b|발송|전송)/i,
    reason: "소집통지서·안내문 발송(문자·알림톡·팩스·메일)은 전면 금지된다",
  },
  {
    code: "ELECTRONIC_SIGN_BLOCKED",
    keyPattern: /^(sign|esign|electronicsign|seal|stamp|certsign)$/i,
    pathPattern: /(\bsign\b|esign|electronicSign|certSign|stampDoc)/i,
    textPattern: /(전자서명|인감날인\s*대행|서명\s*요청|서명\s*실행|서명)/i,
    reason: "전자서명·날인 대행은 전면 금지된다",
  },
  {
    code: "ELECTRONIC_FILING_BLOCKED",
    keyPattern: /^(submit|file|filing|efiling|eform|iros|submitregistry)$/i,
    pathPattern: /(eFormManage|eform|efiling|electronicSubmit|\biros\b|submitRegistry)/i,
    textPattern: /(전자신청|등기\s*신청|eForm|인터넷등기소|제출\s*실행|신청\s*제출)/i,
    reason: "eForm·전자신청·인터넷등기소 제출은 전면 금지된다",
  },
  {
    code: "PAYMENT_BLOCKED",
    keyPattern: /^(pay|payment|wetax|etax|cms|card|charge|paytax|remit)$/i,
    pathPattern: /(payment|\bpay\b|cms|card|point|charge|wetax|etax|innopay|smscard|hyosungCms|payTax)/i,
    textPattern: /(결제|납부|송금|위택스|이택스|등록면허세\s*납부|수수료\s*결제)/i,
    reason: "결제·CMS·세금 납부·위택스 처리는 전면 금지된다",
  },
  {
    code: "PAID_ISSUANCE_BLOCKED",
    keyPattern: /^(paidissuance|autoissuance|buyregistry|purchaseregistry)$/i,
    pathPattern: /(autoIssuance|registryAiAnalysis|aiBizAnalysis|paidIssuance)/i,
    textPattern: /(유료\s*발급|유료\s*열람|자동\s*발급)/i,
    reason: "유료 등기부 열람·발급은 전면 금지된다",
  },
  {
    code: "DELETE_BLOCKED",
    keyPattern: /^(delete|remove|trash|purge|destroy)$/i,
    pathPattern: /(delete|del[A-Z_]|trash|remove|popupDelete)/i,
    textPattern: /(전체삭제|선택삭제|삭제|휴지통)/i,
    reason: "삭제·휴지통 동작은 전면 금지된다",
  },
  {
    code: "PRINT_EXEC_BLOCKED",
    keyPattern: /^(print|allprint|selectprint|capture|reportprint)$/i,
    pathPattern: /(report\.colaw\.co\.kr|fn_html2canvasImg|all_print|select_print|printExecute)/i,
    textPattern: /(전체인쇄|선택인쇄|화면인쇄|캡쳐|프린트|실제\s*인쇄)/i,
    reason: "실제 인쇄·캡쳐·리포트 출력은 전면 금지된다",
  },
  {
    code: "AUTO_LOGIN_BLOCKED",
    keyPattern: /^(login|autologin|password|pwd|credential)$/i,
    pathPattern: /(\/login|logout|password|\bpwd\b)/i,
    textPattern: /(자동\s*로그인|비밀번호\s*입력|로그인)/i,
    reason: "자동 로그인 및 자격증명 입력은 전면 금지된다",
  },
];

const LOOPBACK_URL_RE = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i;

function isTruthyActionValue(val) {
  if (val === true) return true;
  if (typeof val === "number") return val > 0;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    return Boolean(s && !["false", "0", "no", "off", "none", "null", "undefined", "blocked"].includes(s));
  }
  return Boolean(val);
}

function scanObjectForForbidden(obj, prefix = "params", seen = new WeakSet()) {
  if (!obj || typeof obj !== "object") return null;
  if (seen.has(obj)) return null;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const hit = scanObjectForForbidden(obj[i], `${prefix}[${i}]`, seen);
      if (hit) return hit;
    }
    return null;
  }

  for (const [k, v] of Object.entries(obj)) {
    const normKey = String(k || "").replace(/[_\-\s]/g, "");
    const hitRule = FORBIDDEN_RULES.find((r) => r.keyPattern.test(normKey));
    if (hitRule && isTruthyActionValue(v)) {
      return { rule: hitRule, keyPath: `${prefix}.${k}` };
    }
    if (v && typeof v === "object") {
      const nested = scanObjectForForbidden(v, `${prefix}.${k}`, seen);
      if (nested) return nested;
    }
  }
  return null;
}

export function buildSafetyMeta() {
  return {
    aiDraftGuardApplied: true,
    draftPrefix: DRAFT_PREFIX,
    syntheticPreviewOnly: true,
    dryRunOnly: true,
    liveColawAccessBlocked: true,
    liveColawSaveBlocked: true,
    noDraftPrefixBlocked: true,
    dispatchBlocked: true,
    signingBlocked: true,
    filingBlocked: true,
    paymentBlocked: true,
    paidIssuanceBlocked: true,
    autoLoginBlocked: true,
    deleteBlocked: true,
    printExecBlocked: true,
    colawCoreModified: false,
  };
}

/**
 * Block any attempt to disable or bypass the mandatory [AI초안] prefix guard.
 */
export function guardNoDraftPrefixBypass(options = {}, rawInputs = {}) {
  const opt = options && typeof options === "object" ? options : {};
  const inp = rawInputs?.input && typeof rawInputs.input === "object" ? rawInputs.input : {};
  const mp = inp.meetingPrep && typeof inp.meetingPrep === "object" ? inp.meetingPrep : {};
  const bypassed =
    Boolean(opt.noDraftPrefix) ||
    Boolean(opt["no-draft-prefix"]) ||
    Boolean(opt.allowNoDraftPrefix) ||
    opt.draftPrefix === false ||
    inp.draftPrefix === false ||
    mp.draftPrefix === false;

  if (bypassed) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      "[AI초안] 가드 우회(--no-draft-prefix / noDraftPrefix / draftPrefix=false)는 금지된다",
      { code: "AI_DRAFT_GUARD_VIOLATION" },
    );
  }
  return { allowed: true };
}

/**
 * Block real colaw save attempts; only local synthetic preview & synthetic checkpoints are allowed in this scope.
 */
export function guardLiveColawSaveBlocked({ allowSave = false, save = false } = {}) {
  if (allowSave || save) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      "실제 코로 저장(--save / allowSave)은 이번 범위에서 전면 차단된다(LIVE_COLAW_SAVE_BLOCKED). 로컬 합성 미리보기 및 합성 체크포인트만 허용한다.",
      { code: "LIVE_COLAW_SAVE_BLOCKED" },
    );
  }
  return { allowed: true };
}

/**
 * Enforce loopback-only synthetic URLs so live colaw.co.kr or external origins cannot be accessed.
 */
export function guardLoopbackSyntheticUrl(urlOrOrigin, context = "로컬 합성 화면") {
  const raw = String(urlOrOrigin || "").trim();
  if (!raw || !LOOPBACK_URL_RE.test(raw)) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      `${context}: 로컬 루프백 합성 화면(127.0.0.1/localhost/[::1]) 외 접속을 차단한다(LIVE_COLAW_ACCESS_BLOCKED, url=${raw || "(비어있음)"})`,
      { code: "LIVE_COLAW_ACCESS_BLOCKED" },
    );
  }
  return raw;
}

/**
 * Require a verified session officeId matching the expected plan officeId before any browser interaction.
 */
export function guardSessionOfficeVerified(session, expectedOfficeId = "") {
  const actualOfficeId =
    session && typeof session === "object" && typeof session.officeId === "string"
      ? session.officeId.trim()
      : "";
  if (!actualOfficeId) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      "세션 사무소 식별자(session.officeId)가 확인되지 않아 화면 입력을 차단한다(SESSION_OFFICE_UNVERIFIED)",
      { code: "SESSION_OFFICE_UNVERIFIED" },
    );
  }
  guardOfficeIsolation({
    expectedOfficeId,
    actualOfficeId,
    context: "활성 세션",
  });
  return { verified: true, officeId: actualOfficeId };
}

export function guardOfficeIsolation({ expectedOfficeId = "", actualOfficeId = "", context = "주총·이사회 준비" } = {}) {
  try {
    changeGuardOfficeIsolation({ expectedOfficeId, actualOfficeId, context });
  } catch (e) {
    throw new ColawMeetingPrepError("COLAW_DENIED", e.message.replace(/^COLAW_DENIED:\s*/, ""), {
      code: "OFFICE_ISOLATION_VIOLATION",
    });
  }
}

export function guardPath(pathOrUrl, { allowSave = false } = {}) {
  const raw = String(pathOrUrl || "").trim();
  for (const rule of FORBIDDEN_RULES) {
    if (rule.pathPattern.test(raw)) {
      throw new ColawMeetingPrepError("COLAW_DENIED", `${rule.reason} (${raw})`, { code: rule.code });
    }
  }
  try {
    return changeGuardPath(raw, { allowSave });
  } catch (e) {
    throw new ColawMeetingPrepError("COLAW_DENIED", e.message.replace(/^COLAW_DENIED:\s*/, ""));
  }
}

export function guardAction({ selector = "", text = "", path = "", allowSave = false } = {}) {
  if (path) guardPath(path, { allowSave });
  const txt = String(text || "").replace(/\s+/g, " ").trim();
  if (txt && txt !== "변경등기 열람/출력") {
    for (const rule of FORBIDDEN_RULES) {
      if (rule.textPattern.test(txt)) {
        throw new ColawMeetingPrepError("COLAW_DENIED", `${rule.reason} (${txt})`, { code: rule.code });
      }
    }
  }
  try {
    changeGuardAction({ selector, text: txt, allowSave });
  } catch (e) {
    throw new ColawMeetingPrepError("COLAW_DENIED", e.message.replace(/^COLAW_DENIED:\s*/, ""));
  }
}

export function guardMeetingPrepAction({
  action = "",
  path = "",
  selector = "",
  text = "",
  params = undefined,
  allowSave = false,
} = {}) {
  guardLiveColawSaveBlocked({ allowSave });
  if (action) {
    const normAct = String(action).replace(/[_\-\s]/g, "");
    for (const rule of FORBIDDEN_RULES) {
      if (
        rule.keyPattern.test(normAct) ||
        rule.pathPattern.test(normAct) ||
        rule.pathPattern.test(String(action)) ||
        rule.textPattern.test(String(action))
      ) {
        throw new ColawMeetingPrepError("COLAW_DENIED", `${rule.reason} (action=${action})`, { code: rule.code });
      }
    }
  }
  if (params && typeof params === "object") {
    const hit = scanObjectForForbidden(params, "params");
    if (hit) {
      throw new ColawMeetingPrepError("COLAW_DENIED", `${hit.rule.reason} (${hit.keyPath})`, { code: hit.rule.code });
    }
  }
  if (path) guardPath(path, { allowSave: false });
  if (selector || text) guardAction({ selector, text, allowSave: false });
  return { allowed: true, safety: buildSafetyMeta() };
}

/**
 * Unconditionally enforce [AI초안] prefix guard on change-registration draft records.
 */
export function assertAiDraftGuard(changeRecord) {
  if (!changeRecord || typeof changeRecord !== "object") {
    throw new ColawMeetingPrepError("COLAW_DENIED", "변경등기 초안 레코드가 없어 [AI초안] 가드를 검증할 수 없다", {
      code: "AI_DRAFT_GUARD_VIOLATION",
    });
  }
  const title = String(changeRecord.foundation?.draftTitle || "").trim();
  if (changeRecord.draftPrefix !== true || !title.startsWith(`${DRAFT_PREFIX} `)) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      `[AI초안] 가드 위반: draftPrefix=true 및 '${DRAFT_PREFIX} ' 접두사가 필수다 (현재 draftPrefix=${changeRecord.draftPrefix}, title=${title || "(비어있음)"})`,
      { code: "AI_DRAFT_GUARD_VIOLATION" },
    );
  }
  return { enforced: true, draftTitle: title };
}
