// Path, action, tab, save, and office-isolation safety guards for colaw-change.
import { ColawChangeError } from "./errors.mjs";

export const COLAW_ORIGIN = "https://colaw.co.kr";

export const WEEK9_SAVE_BLOCKED_REASONS = Object.freeze([
  "head_office_transfer",
  "firm_name_change",
  "purpose_change",
]);

/**
 * Return true when change reasons include any Week 9 (or non-officer_change) reason.
 * Fail-closed: empty/unknown reasons also return true so only officer_change-only may save.
 */
export function hasWeek9SaveBlockedReason(recordOrReasons) {
  const rawReasons = Array.isArray(recordOrReasons)
    ? recordOrReasons
    : recordOrReasons?.changeReasons;
  if (!Array.isArray(rawReasons) || rawReasons.length === 0) {
    return true;
  }
  const normalized = [...new Set(rawReasons.map((r) => String(r ?? "").trim()).filter(Boolean))];
  if (normalized.length === 0) {
    return true;
  }
  return normalized.some((r) => r !== "officer_change");
}

/**
 * Enforce Week 9 save prohibition (both standalone and combined reasons) before opening a browser or running wizard actions.
 * Only officer_change-only drafts are eligible for explicit --save.
 */
export function guardChangeSaveAllowed(preparedRecord, { allowSave = false } = {}) {
  if (!allowSave) {
    return { allowed: false, code: "DRY_RUN" };
  }
  const changeReasons = Array.isArray(preparedRecord?.changeReasons)
    ? preparedRecord.changeReasons
    : [];
  if (hasWeek9SaveBlockedReason(preparedRecord)) {
    throw new ColawChangeError(
      "COLAW_DENIED",
      `9주차 등기사유(본점이전·상호·목적, 단독·복합 포함)는 실화면 셀렉터 미확정 및 정책상 저장이 차단되어 있다(WEEK9_SAVE_BLOCKED). 임원변경(officer_change) 단독만 --save를 허용한다. (changeReasons: ${changeReasons.join(", ") || "없음"})`,
      { code: "WEEK9_SAVE_BLOCKED", changeReasons },
    );
  }
  return { allowed: true };
}

export const ALLOWED_TABS = new Set([
  "foundation",
  "scale",
  "baseitem",
  "registration",
  "minutes",
  "tax",
]);

export const ALLOW_READ_PATHS = new Set([
  "/",
  "/myPage/ajaxMyLoginInfoView",
  "/documentManage/documentChangeRegistList",
  "/changeregistManage/popupChangeRegistFoundation",
  "/changeregistManage/popupChangeRegistScale",
  "/changeregistManage/popupChangeRegistBaseItem",
  "/changeregistManage/popupChangeRegistItem",
  "/changeregistManage/popupChangeRegistMinutes",
  "/changeregistManage/popupChangeRegistTax",
  "/changeregistManage/popupChangeRegistPrint",
  "/changeregistManage/ajaxSelectGugunCategoryList",
  "/changeregistManage/ajaxSelectRegistryOffice",
]);

// Draft save paths are strictly gated behind explicit `--save`.
export const ALLOW_SAVE_PATHS = new Set([
  "/changeregistManage/popupInsertChangeRegistFoundationInfo",
  "/changeregistManage/popupUpdateChangeRegistFoundationInfo",
  "/changeregistManage/popupInsertChangeRegistScaleInfo",
  "/changeregistManage/popupUpdateChangeRegistScaleInfo",
  "/changeregistManage/popupInsertChangeRegistBaseItem",
  "/changeregistManage/popupUpdateChangeRegistBaseItem",
  "/changeregistManage/ajaxInsertChangeRegistItem",
  "/changeregistManage/ajaxUpdateChangeRegistItem",
  "/changeregistManage/ajaxInsertChangeRegistMinutes",
  "/changeregistManage/ajaxUpdateChangeRegistMinutes",
  "/changeregistManage/ajaxInsertChangeRegistTaxAndAttachDoc",
  "/changeregistManage/ajaxUpdateChangeRegistTaxAndAttachDoc",
]);

export const DENY_PATH_PATTERNS = [
  { code: "CASE_LINK", pattern: /ajaxLinkedCaseWithOtherService|linkedCase/i, reason: "사건연계 무단쓰기 금지" },
  { code: "CLIENT_OR_PAID_ISSUANCE", pattern: /(changeregistContactClientLayer|\/clientManage\/|contactClient|client_join|find-client|autoIssuance|registryAiAnalysis|aiBizAnalysis)/i, reason: "고객 무단등록·유료발급·AI분석 금지" },
  { code: "DELETE", pattern: /(delete|del[A-Z_]|trash|remove|popupDeleteChangeRegist|ajaxDeleteChangeRegist)/i, reason: "삭제·휴지통 동작 금지" },
  { code: "PRINT_EXEC", pattern: /(report\.colaw\.co\.kr|fn_html2canvasImg|all_print|select_print|printExecute)/i, reason: "실제 인쇄·캡쳐·리포트 실행 금지" },
  { code: "EFORM_SIGN", pattern: /(eFormManage|eform|efiling|electronicSubmit|\bsign\b|\biros\b)/i, reason: "eForm·전자신청·전자서명·인터넷등기소 연동 금지" },
  { code: "PAYMENT", pattern: /(pay|cms|card|point|charge|wetax|etax|innopay|smscard|hyosungCms)/i, reason: "결제·CMS·카드·포인트·납부 처리 금지" },
  { code: "TAX_NTS", pattern: /(taxManage|cashManage|barobill|sendTaxNts|sendCashNts|taxBill|cashBill)/i, reason: "국세청 전송·세금계산서·현금영수증 처리 금지" },
  { code: "MESSAGING", pattern: /(sms|fax|mail|send|notify|icewarp|colawMail|dbexceptionlognotify|slipPaper|alimtalk)/i, reason: "문자·팩스·메일·알림톡·쪽지·에러전송 발송 금지" },
  { code: "AUTH", pattern: /(\/login|logout|password|\bpwd\b)/i, reason: "자동 로그인·계정 변경 금지" },
];

export const DENY_SELECTORS = [
  { pattern: /(^|[\s,>+~])#all_print\b/i, reason: "전체인쇄 버튼(#all_print) 클릭 금지" },
  { pattern: /(^|[\s,>+~])#select_print\b/i, reason: "선택인쇄 버튼(#select_print) 클릭 금지" },
  { pattern: /#(btn-del|btn_Del|delete-change|delete-changeregist|select_officer_delete|del_attachdoc)\b/i, reason: "삭제 버튼 클릭 금지" },
  { pattern: /\.(delete-dynamic-tr|del-row|regist-case|case_client_join)\b/i, reason: "삭제·사건연계·고객등록 버튼 클릭 금지" },
  { pattern: /#(send-dbexceptionlognotify|pwd|colawCaptchaAnswer|btn-eform|btn-nts-send|btn-sms|btn-fax|btn-mail|layer_smscard_payment)\b/i, reason: "차단된 외부연동·전송·결제·로그인 요소 금지" },
  { pattern: /#(find-client|ai-biz-analysis|sangho_search|changeregist_form_upload|changeregist_form_upload_run|btn_reverse)\b/i, reason: "고객조회·업로드·복원 요소 금지" },
];

export const DENY_TEXT_PATTERNS = [
  { pattern: /사건연계/, reason: "사건연계 무단쓰기 금지" },
  { pattern: /고객등록|고객연계|AI사업자등록증분석|자동발급/, reason: "고객 무단등록·유료발급·AI분석 금지" },
  { pattern: /전체삭제|선택삭제|삭제/, reason: "삭제 동작 금지" },
  { pattern: /전체인쇄|선택인쇄|화면인쇄|캡쳐|프린트/, reason: "실제 인쇄·캡쳐 실행 금지" },
  { pattern: /전자신청|전자서명|eForm|인터넷등기소/i, reason: "eForm·전자신청·전자서명·인터넷등기소 연동 금지" },
  { pattern: /결제|납부|SMS카드결제/, reason: "결제·납부 금지" },
  { pattern: /국세청|세금계산서|현금영수증/, reason: "국세청·세무 증빙 처리 금지" },
  { pattern: /문자|팩스|메일|알림톡|쪽지|에러전송|\bSMS\b/i, reason: "문자·팩스·메일·알림톡·에러전송 금지" },
  { pattern: /로그인/, reason: "자동 로그인 동작 금지" },
];

const SAVE_BUTTON_SELECTORS = /^#(btn-ins|btn-upt|btn-save|save-change|insert-change|btn_Ins|btn_Upt)$/i;
const SAVE_BUTTON_TEXT = /^(저장|임시저장|신규저장|등록)$/;

function normalizeColawPath(pathOrUrl) {
  if (typeof pathOrUrl !== "string" || !pathOrUrl.trim()) {
    throw new ColawChangeError("COLAW_DENIED", "빈 경로는 허용하지 않는다");
  }
  const raw = pathOrUrl.trim();
  if (raw.startsWith("//")) {
    throw new ColawChangeError("COLAW_DENIED", `프로토콜 상대 URL 금지: ${raw}`);
  }
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new ColawChangeError("COLAW_DENIED", `잘못된 URL: ${raw}`);
    }
    if (parsed.origin !== COLAW_ORIGIN) {
      throw new ColawChangeError("COLAW_DENIED", `허용되지 않은 도메인(${parsed.origin}): ${raw}`);
    }
    return parsed.pathname;
  }
  if (!raw.startsWith("/")) {
    throw new ColawChangeError("COLAW_DENIED", `상대 경로(/로 시작) 또는 ${COLAW_ORIGIN} 경로만 허용: ${raw}`);
  }
  return raw.split("?")[0].split("#")[0];
}

/**
 * Verify a colaw path/URL against deny rules and read/save allowlists.
 */
export function guardPath(pathOrUrl, { allowSave = false } = {}) {
  const bare = normalizeColawPath(pathOrUrl);
  for (const rule of DENY_PATH_PATTERNS) {
    if (rule.pattern.test(pathOrUrl) || rule.pattern.test(bare)) {
      throw new ColawChangeError("COLAW_DENIED", `${rule.reason}: ${bare}`);
    }
  }
  if (ALLOW_READ_PATHS.has(bare)) {
    return bare;
  }
  if (ALLOW_SAVE_PATHS.has(bare)) {
    if (!allowSave) {
      throw new ColawChangeError("COLAW_DENIED", `초안 저장(--save) 미지정 상태에서 저장 경로 차단: ${bare}`);
    }
    return bare;
  }
  throw new ColawChangeError("COLAW_DENIED", `colaw-change 허용 스코프 밖 경로: ${bare}`);
}

/**
 * Verify a UI selector, button text, and optional path against safety guards.
 */
export function guardAction({ selector = "", text = "", path = "", allowSave = false } = {}) {
  if (path) guardPath(path, { allowSave });
  const sel = String(selector || "").trim();
  const txt = String(text || "").replace(/\s+/g, " ").trim();

  if (sel && SAVE_BUTTON_SELECTORS.test(sel) && !allowSave) {
    throw new ColawChangeError("COLAW_DENIED", `기본 검증 모드(--save 미지정)에서는 저장 버튼(${sel})을 클릭할 수 없다`);
  }
  if (txt && SAVE_BUTTON_TEXT.test(txt) && !allowSave) {
    throw new ColawChangeError("COLAW_DENIED", `기본 검증 모드(--save 미지정)에서는 저장 동작(${txt})을 실행할 수 없다`);
  }

  if (sel) {
    for (const rule of DENY_SELECTORS) {
      if (rule.pattern.test(sel)) {
        throw new ColawChangeError("COLAW_DENIED", `${rule.reason} (${sel})`);
      }
    }
  }

  // "변경등기 열람/출력" opens the generated document list modal without triggering actual printing.
  if (txt && txt !== "변경등기 열람/출력") {
    for (const rule of DENY_TEXT_PATTERNS) {
      if (rule.pattern.test(txt)) {
        throw new ColawChangeError("COLAW_DENIED", `${rule.reason} (${txt})`);
      }
    }
  }
}

/**
 * Ensure the requested wizard tab is within the 6 allowed tabs.
 */
export function guardTab(tabId) {
  if (!ALLOWED_TABS.has(tabId)) {
    throw new ColawChangeError("COLAW_DENIED", `허용되지 않은 변경등기 탭: ${tabId}`);
  }
  return tabId;
}

function normalizeOfficeToken(v) {
  return String(v ?? "")
    .replace(/\s+/g, "")
    .toUpperCase()
    .trim();
}

/**
 * Fail closed if expectedOfficeId and actualOfficeId do not match.
 */
export function guardOfficeIsolation({ expectedOfficeId = "", actualOfficeId = "", context = "변경등기 초안" } = {}) {
  const exp = normalizeOfficeToken(expectedOfficeId);
  const act = normalizeOfficeToken(actualOfficeId);
  if (exp && act && exp !== act) {
    throw new ColawChangeError(
      "COLAW_DENIED",
      `사무소 격리 위반(${context}): 기대=${expectedOfficeId}, 실제=${actualOfficeId}`,
    );
  }
}
