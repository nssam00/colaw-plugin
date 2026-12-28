// Path, action, and office-isolation safety guards for colaw-case.
import { ColawCaseError } from "./errors.mjs";

export const COLAW_ORIGIN = "https://colaw.co.kr";

export const ALLOW_READ_PATHS = new Set([
  "/",
  "/myPage/ajaxMyLoginInfoView",
  "/caseManage/caseMainList",
  "/caseManage/popupCaseInfo",
  "/caseManage/ajaxSelectSecondCategoryList",
]);

// Case draft insertion ONLY (requires explicit --save).
export const ALLOW_SAVE_PATHS = new Set([
  "/caseManage/popupCaseInfoInsert",
  "/caseManage/ajaxInsertCaseInfo",
]);

export const DENY_PATH_PATTERNS = [
  { code: "DELETE", pattern: /(delete|del[A-Z_]|trash|remove|popupCaseInfoDelete|ajaxDeleteCase)/i, reason: "삭제·휴지통 동작 금지" },
  { code: "UPDATE_OR_COPY", pattern: /(popupCaseInfoUpdate|ajaxUpdateCase|saveAsOther|save-as-case|copyCase|caseTransfer|carryOver)/i, reason: "기존 사건 수정·타사건복제·이월 금지" },
  { code: "PRINT_EXEC", pattern: /(report\.colaw\.co\.kr|fn_html2canvasImg|print-case|btn_print|printExecute|all_print|select_print|popupCasePrint)/i, reason: "실제 인쇄·캡쳐·리포트 실행 금지" },
  { code: "MESSAGING", pattern: /(sms|fax|mail|send|notify|icewarp|colawMail|dbexceptionlognotify|slipPaper|alarmSetting)/i, reason: "문자·팩스·메일·쪽지·알람·에러전송 발송 금지" },
  { code: "PAYMENT", pattern: /(pay|cms|card|point|charge|wetax|innopay|smscard|hyosungCms)/i, reason: "결제·CMS·카드·포인트·납부 처리 금지" },
  { code: "TAX_NTS", pattern: /(taxManage|cashManage|barobill|sendTaxNts|sendCashNts|taxBill|cashBill)/i, reason: "국세청 전송·세금계산서·현금영수증 처리 금지" },
  { code: "EFORM_SIGN", pattern: /(eform|efiling|electronicSubmit|\bsign\b|\biros\b)/i, reason: "eForm·전자신청·전자서명·인터넷등기소 연동 금지" },
  { code: "AUTH", pattern: /(\/login|logout|password|\bpwd\b)/i, reason: "자동 로그인·계정 변경 금지" },
  { code: "CLIENT_OR_PAID_ISSUANCE", pattern: /(\/clientManage\/|contactClient|client_join|find-client|find-caseothers|autoIssuance|aiBizAnalysis|registryAiAnalysis)/i, reason: "고객 무단등록·고객조회연계·유료발급·AI분석 금지" },
];

export const DENY_SELECTORS = [
  { pattern: /#(delete-case|btn-del|btn_Del|select_case_delete)\b/i, reason: "사건 삭제 버튼 클릭 금지" },
  { pattern: /#(update-case|save-as-case|btn-save-as-other)\b/i, reason: "기존 사건 수정·타사건복제 버튼 클릭 금지" },
  { pattern: /#(print-case|btn_print|all_print|select_print)\b/i, reason: "실제 인쇄 버튼 클릭 금지" },
  { pattern: /#(send-dbexceptionlognotify|btn-alarm|btn-sms|btn-fax|btn-mail)\b/i, reason: "문자·팩스·메일·알람·에러전송 버튼 클릭 금지" },
  { pattern: /#layer_smscard_payment\b/i, reason: "SMS카드결제 버튼 클릭 금지" },
  { pattern: /(#(find-client|find-client-charge|find-caseothers|ai-biz-analysis)\b|\.case_client_join\b)/i, reason: "고객등록·연계·AI분석 버튼 클릭 금지" },
  { pattern: /#(pwd|colawCaptchaAnswer)\b/i, reason: "로그인 입력 요소 접근 금지" },
  { pattern: /#(btn-eform|btn-nts-send)\b/i, reason: "eForm·국세청 전송 버튼 클릭 금지" },
];

export const DENY_TEXT_PATTERNS = [
  { pattern: /삭제|전체삭제|선택삭제/, reason: "삭제 동작 금지" },
  { pattern: /다른\s*사건으로\s*저장|타사건복제|사건이전/, reason: "타사건복제·수정·이월 금지" },
  { pattern: /인쇄|화면인쇄|캡쳐|프린트/, reason: "실제 인쇄·캡쳐 실행 금지" },
  { pattern: /문자|팩스|메일|알람설정|쪽지|에러전송|\bSMS\b/i, reason: "문자·팩스·메일·알람·에러전송 금지" },
  { pattern: /결제|납부|SMS카드결제/, reason: "결제·납부 금지" },
  { pattern: /국세청|세금계산서|현금영수증/, reason: "국세청·세무 증빙 처리 금지" },
  { pattern: /전자신청|전자서명|eForm/i, reason: "eForm·전자신청·전자서명 금지" },
  { pattern: /고객등록|고객연계|AI사업자등록증분석|자동발급/, reason: "고객 무단등록·유료발급·AI분석 금지" },
  { pattern: /로그인/, reason: "자동 로그인 동작 금지" },
];

const SAVE_BUTTON_SELECTORS = /^#(insert-case|save-case|btn-case-save)$/i;
const SAVE_BUTTON_TEXT = /^(저장|신규저장|사건저장|등록)$/;

function normalizeColawPath(pathOrUrl) {
  if (typeof pathOrUrl !== "string" || !pathOrUrl.trim()) {
    throw new ColawCaseError("COLAW_DENIED", "빈 경로는 허용하지 않는다");
  }
  const raw = pathOrUrl.trim();
  if (raw.startsWith("//")) {
    throw new ColawCaseError("COLAW_DENIED", `프로토콜 상대 URL 금지: ${raw}`);
  }
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new ColawCaseError("COLAW_DENIED", `잘못된 URL: ${raw}`);
    }
    if (parsed.origin !== COLAW_ORIGIN) {
      throw new ColawCaseError("COLAW_DENIED", `허용되지 않은 도메인(${parsed.origin}): ${raw}`);
    }
    return parsed.pathname;
  }
  if (!raw.startsWith("/")) {
    throw new ColawCaseError("COLAW_DENIED", `상대 경로(/로 시작) 또는 ${COLAW_ORIGIN} 경로만 허용: ${raw}`);
  }
  return raw.split("?")[0].split("#")[0];
}

export function guardPath(pathOrUrl, { allowSave = false } = {}) {
  const bare = normalizeColawPath(pathOrUrl);
  for (const rule of DENY_PATH_PATTERNS) {
    if (rule.pattern.test(pathOrUrl) || rule.pattern.test(bare)) {
      throw new ColawCaseError("COLAW_DENIED", `${rule.reason}: ${bare}`);
    }
  }
  if (ALLOW_READ_PATHS.has(bare)) {
    return bare;
  }
  if (ALLOW_SAVE_PATHS.has(bare)) {
    if (!allowSave) {
      throw new ColawCaseError("COLAW_DENIED", `초안 저장(--save) 미지정 상태에서 저장 경로 차단: ${bare}`);
    }
    return bare;
  }
  throw new ColawCaseError("COLAW_DENIED", `colaw-case 허용 스코프 밖 경로: ${bare}`);
}

export function guardAction({ selector = "", text = "", path = "", allowSave = false } = {}) {
  if (path) guardPath(path, { allowSave });
  const sel = String(selector || "").trim();
  const txt = String(text || "").replace(/\s+/g, " ").trim();

  if (sel && SAVE_BUTTON_SELECTORS.test(sel) && !allowSave) {
    throw new ColawCaseError("COLAW_DENIED", `기본 검증 모드(--save 미지정)에서는 저장 버튼(${sel})을 클릭할 수 없다`);
  }
  if (txt && SAVE_BUTTON_TEXT.test(txt) && !allowSave) {
    throw new ColawCaseError("COLAW_DENIED", `기본 검증 모드(--save 미지정)에서는 저장 동작(${txt})을 실행할 수 없다`);
  }

  if (sel) {
    for (const rule of DENY_SELECTORS) {
      if (rule.pattern.test(sel)) {
        throw new ColawCaseError("COLAW_DENIED", `${rule.reason} (${sel})`);
      }
    }
  }

  if (txt) {
    for (const rule of DENY_TEXT_PATTERNS) {
      if (rule.pattern.test(txt)) {
        throw new ColawCaseError("COLAW_DENIED", `${rule.reason} (${txt})`);
      }
    }
  }
}

function normalizeOfficeToken(v) {
  return String(v ?? "")
    .replace(/\s+/g, "")
    .toUpperCase()
    .trim();
}

export function guardOfficeIsolation({ expectedOfficeId = "", actualOfficeId = "", context = "사건 등록" } = {}) {
  const exp = normalizeOfficeToken(expectedOfficeId);
  const act = normalizeOfficeToken(actualOfficeId);
  if (exp && act && exp !== act) {
    throw new ColawCaseError(
      "COLAW_DENIED",
      `사무소 격리 위반(${context}): 기대=${expectedOfficeId}, 실제=${actualOfficeId}`,
    );
  }
}
