// Hard safety guards for colaw-realestate (Week 5: mortgage cancellation eForm draft).
// Blocks live colaw access/save, noDraftPrefix bypass, IROS eForm link/login/submit, electronic filing/signing,
// payment/wetax/etax/cms, paid issuance, outbound dispatch, case-link write, delete, print, and auto-login.
import { ColawRealEstateError } from "./errors.mjs";

export const COLAW_ORIGIN = "https://colaw.co.kr";
export const DRAFT_PREFIX = "[AI초안]";

export const LIVE_COLAW_ACCESS_ENABLED = false;
export const LIVE_COLAW_SAVE_ENABLED = false;
export const NO_DRAFT_PREFIX_ALLOWED = false;
export const EFORM_IROS_LINK_ENABLED = false;
export const ELECTRONIC_FILING_ENABLED = false;
export const ELECTRONIC_SIGN_ENABLED = false;
export const PAYMENT_ENABLED = false;
export const PAID_ISSUANCE_ENABLED = false;
export const OUTBOUND_DISPATCH_ENABLED = false;
export const CASE_LINK_WRITE_ENABLED = false;
export const DELETE_ENABLED = false;
export const PRINT_EXEC_ENABLED = false;
export const AUTO_LOGIN_ENABLED = false;

export const HARD_LOCK_FLAGS = Object.freeze({
  LIVE_COLAW_ACCESS_ENABLED,
  LIVE_COLAW_SAVE_ENABLED,
  NO_DRAFT_PREFIX_ALLOWED,
  EFORM_IROS_LINK_ENABLED,
  ELECTRONIC_FILING_ENABLED,
  ELECTRONIC_SIGN_ENABLED,
  PAYMENT_ENABLED,
  PAID_ISSUANCE_ENABLED,
  OUTBOUND_DISPATCH_ENABLED,
  CASE_LINK_WRITE_ENABLED,
  DELETE_ENABLED,
  PRINT_EXEC_ENABLED,
  AUTO_LOGIN_ENABLED,
});

export const ALLOWED_EFORM_READ_PATHS = Object.freeze([
  "/eFormManage/popupLinkRegisterType",
  "/eFormManage/popupEFormMatter",
  "/eFormManage/popupEFormTax",
  "/eFormManage/popupEFormFile",
  "/eFormManage/ajaxCalcSyntheticF2007",
  "/eFormManage/ajaxCalcSyntheticF2001",
  "/eFormManage/ajaxCalcSyntheticF1015",
  "/eFormManage/ajaxCalcSyntheticF1003",
]);

const ALLOWED_PATH_SET = new Set(ALLOWED_EFORM_READ_PATHS);
const LOOPBACK_URL_RE = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i;

const FORBIDDEN_RULES = [
  {
    code: "EFORM_IROS_LINK_BLOCKED",
    keyPattern: /^(linkiros|iroslink|iroscancel|iroslogin|irosid|eformlink|eformsubmit|submiteform|sendeform|cancellink)$/i,
    pathPattern: /(ajaxLinkIros|popupIrosLogin|linkIros|cancelIros|submitEForm|sendEForm|\/iros(\/|$|\?)|irosLink|eformSync)/i,
    textPattern: /(인터넷등기소\s*연동|eForm\s*연동|연동하기|연동취소|아이디\s*확인|연동\s*실행|이폼\s*연동)/i,
    reason: "인터넷등기소 eForm 연동·로그인 아이디 확인·연동취소는 전면 금지된다",
  },
  {
    code: "ELECTRONIC_FILING_BLOCKED",
    keyPattern: /^(submit|file|filing|efiling|submitregistry|submitapp|finalsubmit)$/i,
    pathPattern: /(efiling|electronicSubmit|submitRegistry|finalSubmit|sendApplication)/i,
    textPattern: /(전자신청|신청서\s*제출|등기\s*제출|제출\s*실행|최종\s*제출)/i,
    reason: "전자신청 및 등기 신청서 제출은 전면 금지된다",
  },
  {
    code: "ELECTRONIC_SIGN_BLOCKED",
    keyPattern: /^(sign|esign|electronicsign|certsign|seal|stamp)$/i,
    pathPattern: /(\bsign\b|esign|electronicSign|certSign|stampDoc)/i,
    textPattern: /(전자서명|인증서\s*서명|서명\s*요청|서명\s*실행)/i,
    reason: "전자서명·인증서 서명은 전면 금지된다",
  },
  {
    code: "PAYMENT_BLOCKED",
    keyPattern: /^(pay|payment|wetax|etax|cms|card|charge|paytax|remit|buybond)$/i,
    pathPattern: /(payment|\bpay\b|wetax|etax|hyosungCms|cms|innopay|smscard|payTax|buyBond|bondRegist|pointCharge)/i,
    textPattern: /(결제|납부|송금|위택스|이택스|등록면허세\s*납부|수수료\s*결제|채권\s*매입\s*신청)/i,
    reason: "결제·위택스·이택스·CMS·수수료 납부·채권 매입 신청은 전면 금지된다",
  },
  {
    code: "PAID_ISSUANCE_BLOCKED",
    keyPattern: /^(paidissuance|autoissuance|buyregistry|purchaseregistry|issueregistry)$/i,
    pathPattern: /(autoIssuance|registryAiAnalysis|aiBizAnalysis|paidIssuance)/i,
    textPattern: /(유료\s*발급|유료\s*열람|등기부\s*발급|자동\s*발급)/i,
    reason: "유료 등기부 열람·발급은 전면 금지된다",
  },
  {
    code: "OUTBOUND_DISPATCH_BLOCKED",
    keyPattern: /^(send|dispatch|alimtalk|kakao|sms|mms|lms|fax|mail|email|notify|broadcast)$/i,
    pathPattern: /(alimtalk|kakao|sms|mms|lms|fax|mail|email|notify|dispatch|sendNotice)/i,
    textPattern: /(문자\s*발송|알림톡|팩스\s*발송|메일\s*발송|이메일\s*발송|안내문\s*발송|\bSMS\b|발송)/i,
    reason: "문자·알림톡·팩스·메일 발송은 전면 금지된다",
  },
  {
    code: "CASE_LINK_WRITE_BLOCKED",
    keyPattern: /^(linkcase|caselink|registerclient|clientregister|insertclient|savecase)$/i,
    pathPattern: /(ajaxInsertCase|ajaxLinkCase|popupClientInfo|insertClient|registerClient)/i,
    textPattern: /(사건연계|사건\s*연결|고객\s*등록|고객등록)/i,
    reason: "사건연계 쓰기·고객 무단 등록은 전면 금지된다",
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
  {
    code: "LIVE_COLAW_SAVE_BLOCKED",
    keyPattern: /^(save|allowsave|persist|insert|update)$/i,
    pathPattern: /(ajaxInsert(?!Synthetic)|ajaxUpdate(?!Synthetic)|popupInsert|popupUpdate|popupSave|saveEForm)/i,
    textPattern: /(임시저장|저장하기|등록하기|수정하기)/i,
    reason: "실제 코로 임시저장·쓰기는 이번 범위에서 전면 차단된다",
  },
];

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

function scanForNoDraftPrefixBypass(obj, prefix = "input", seen = new WeakSet()) {
  if (!obj || typeof obj !== "object") return null;
  if (seen.has(obj)) return null;
  seen.add(obj);

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const hit = scanForNoDraftPrefixBypass(obj[i], `${prefix}[${i}]`, seen);
      if (hit) return hit;
    }
    return null;
  }

  for (const [k, v] of Object.entries(obj)) {
    const norm = String(k || "").replace(/[_\-\s]/g, "").toLowerCase();
    if (norm === "nodraftprefix" || norm === "allownodraftprefix" || norm === "skipdraftprefix") {
      if (isTruthyActionValue(v)) return `${prefix}.${k}=${String(v)}`;
    }
    if (norm === "draftprefix" && (v === false || String(v).trim().toLowerCase() === "false")) {
      return `${prefix}.${k}=false`;
    }
    if (v && typeof v === "object") {
      const nested = scanForNoDraftPrefixBypass(v, `${prefix}.${k}`, seen);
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
    eformIrosLinkBlocked: true,
    electronicFilingBlocked: true,
    electronicSignBlocked: true,
    paymentBlocked: true,
    paidIssuanceBlocked: true,
    dispatchBlocked: true,
    caseLinkWriteBlocked: true,
    deleteBlocked: true,
    printExecBlocked: true,
    autoLoginBlocked: true,
    colawCoreModified: false,
  };
}

export function guardLiveColawSaveBlocked({ allowSave = false, save = false } = {}) {
  if (allowSave || save) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      "실제 코로 임시저장(--save / allowSave)은 이번 범위에서 전면 차단된다(LIVE_COLAW_SAVE_BLOCKED). 로컬 합성 미리보기 및 합성 체크포인트만 허용한다.",
      { code: "LIVE_COLAW_SAVE_BLOCKED" },
    );
  }
  return { allowed: true };
}

export function guardNoDraftPrefixBypass(options = {}, rawInputs = undefined) {
  const optHit = scanForNoDraftPrefixBypass(options, "options");
  if (optHit) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `[AI초안] 가드 우회는 금지된다(${optHit})`,
      { code: "AI_DRAFT_GUARD_VIOLATION" },
    );
  }
  const inpHit = scanForNoDraftPrefixBypass(rawInputs, "input");
  if (inpHit) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `[AI초안] 가드 우회는 금지된다(${inpHit})`,
      { code: "AI_DRAFT_GUARD_VIOLATION" },
    );
  }
  return { allowed: true };
}

export function guardLoopbackSyntheticUrl(urlOrOrigin, context = "로컬 합성 화면") {
  const raw = String(urlOrOrigin || "").trim();
  if (!raw || !LOOPBACK_URL_RE.test(raw)) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `${context}: 로컬 루프백 합성 화면(127.0.0.1/localhost/[::1]) 외 접속을 차단한다(LIVE_COLAW_ACCESS_BLOCKED, url=${raw || "(비어있음)"})`,
      { code: "LIVE_COLAW_ACCESS_BLOCKED" },
    );
  }
  return raw;
}

export function guardOfficeIsolation({ expectedOfficeId = "", actualOfficeId = "", context = "부동산등기 eForm" } = {}) {
  const exp = String(expectedOfficeId || "").trim();
  const act = String(actualOfficeId || "").trim();
  if (exp && act && exp !== act) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `${context}: 사무소 격리 위반(기대 officeId=${exp}, 실제 officeId=${act})`,
      { code: "OFFICE_ISOLATION_VIOLATION" },
    );
  }
  return { allowed: true };
}

export function guardSessionOfficeVerified(session, expectedOfficeId = "") {
  const actualOfficeId =
    session && typeof session === "object" && typeof session.officeId === "string"
      ? session.officeId.trim()
      : "";
  if (!actualOfficeId) {
    throw new ColawRealEstateError(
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

export function guardEFormPath(pathOrUrl) {
  const raw = String(pathOrUrl || "").trim();
  let pathname = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      pathname = new URL(raw).pathname;
    } catch {
      throw new ColawRealEstateError("COLAW_DENIED", `잘못된 경로다(${raw})`, { code: "PATH_DENIED" });
    }
  } else {
    pathname = raw.split("?")[0].split("#")[0];
  }

  for (const rule of FORBIDDEN_RULES) {
    if (rule.pathPattern.test(raw) || rule.pathPattern.test(pathname)) {
      throw new ColawRealEstateError("COLAW_DENIED", `${rule.reason} (${raw})`, { code: rule.code });
    }
  }

  if (!ALLOWED_PATH_SET.has(pathname)) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `허용 목록에 없는 eForm 경로다(${pathname}). 허용: ${ALLOWED_EFORM_READ_PATHS.join(", ")}`,
      { code: "PATH_NOT_ALLOWED" },
    );
  }
  return pathname;
}

export function guardEFormAction({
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
        throw new ColawRealEstateError("COLAW_DENIED", `${rule.reason} (action=${action})`, { code: rule.code });
      }
    }
  }

  if (params && typeof params === "object") {
    const hit = scanObjectForForbidden(params, "params");
    if (hit) {
      throw new ColawRealEstateError("COLAW_DENIED", `${hit.rule.reason} (${hit.keyPath})`, { code: hit.rule.code });
    }
  }

  if (path) {
    guardEFormPath(path);
  }

  const txt = String(text || "").replace(/\s+/g, " ").trim();
  const sel = String(selector || "").trim();
  if (txt || sel) {
    for (const rule of FORBIDDEN_RULES) {
      if ((txt && rule.textPattern.test(txt)) || (sel && rule.pathPattern.test(sel))) {
        throw new ColawRealEstateError("COLAW_DENIED", `${rule.reason} (${txt || sel})`, { code: rule.code });
      }
    }
    if (/(btn-?save|btn-?ins|btn-?submit|btn-?iros|btn-?link-?iros|btn-?pay|btn-?del)/i.test(sel)) {
      throw new ColawRealEstateError(
        "COLAW_DENIED",
        `차단된 버튼 셀렉터다(${sel})`,
        { code: "FORBIDDEN_SELECTOR" },
      );
    }
  }

  return { allowed: true, safety: buildSafetyMeta() };
}

export function assertAiDraftGuard(plan) {
  if (!plan || typeof plan !== "object") {
    throw new ColawRealEstateError("COLAW_DENIED", "초안 계획 객체가 없어 [AI초안] 가드를 검증할 수 없다", {
      code: "AI_DRAFT_GUARD_VIOLATION",
    });
  }
  const title = String(plan.draftTitle || "").trim();
  const caseName = String(plan.costCalcPayload?.draft?.caseName || "").trim();
  const clientName = String(plan.costCalcPayload?.draft?.clientName || "").trim();

  if (
    plan.draftPrefix !== true ||
    !title.startsWith(`${DRAFT_PREFIX} `) ||
    !caseName.startsWith(`${DRAFT_PREFIX} `) ||
    !clientName.startsWith(`${DRAFT_PREFIX} `)
  ) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `[AI초안] 가드 위반: draftPrefix=true 및 draftTitle/caseName/clientName 모두 '${DRAFT_PREFIX} ' 접두사가 필수다`,
      { code: "AI_DRAFT_GUARD_VIOLATION" },
    );
  }
  return { enforced: true, draftTitle: title };
}
