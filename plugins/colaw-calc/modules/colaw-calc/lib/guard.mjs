// Path and action safety guards for colaw-calc.
import { ColawCalcError } from "./errors.mjs";

export const COLAW_ORIGIN = "https://colaw.co.kr";

export const ALLOW_READ_PATHS = new Set([
  "/",
  "/myPage/ajaxMyLoginInfoView",
  "/caseManage/quickExpenseMainList",
  "/caseManage/popupExpenseView",
  "/bondManage/ajaxBondRateByDate",
  "/bondManage/popupBondCalculateVariousView",
  "/commonManage/popupVariousCalculateWindow",
  "/commonManage/popupVariousInterestWindow",
  "/commonManage/popupVariousServiceTaxWindow",
  "/lawsuitcostManage/lawSuitCostList",
  "/lawsuitcostManage/lawSuitCost",
  "/objectCostManage/objectCostList",
]);

// Standalone quick-expense draft insertion ONLY (requires explicit --save).
export const ALLOW_SAVE_PATHS = new Set([
  "/caseManage/popupExpenseViewInsert",
]);

export const DENY_PATH_PATTERNS = [
  { code: "CASE_CONVERT", pattern: /(using-expense-make-case|popupCaseInfo|ajaxLinkedCaseWithOtherService|linkedCase|toMakeQuickExpenseRegistCaseList)/i, reason: "사건등록·사건전환·사건연계 금지" },
  { code: "CLIENT_REGISTER", pattern: /(\/clientManage\/|contactClient|client_join|find-client|find-caseothers)/i, reason: "고객등록·고객조회연계 금지" },
  { code: "DELETE", pattern: /(delete|del[A-Z_]|trash|remove|popupExpenseViewDelete)/i, reason: "삭제·휴지통 동작 금지" },
  { code: "UPDATE_OR_SAVE_AS", pattern: /(popupExpenseViewUpdate|save_as_new_expense|save-as-expense)/i, reason: "기존 비용내역서 수정·복제 금지" },
  { code: "PRINT_EXEC", pattern: /(report\.colaw\.co\.kr|fn_html2canvasImg|print-expense|bond-print|interest-print|btn_print|printExecute|all_print|select_print)/i, reason: "실제 인쇄·캡쳐·리포트 실행 금지" },
  { code: "EFORM_SIGN", pattern: /(eform|efiling|electronicSubmit|\bsign\b|\biros\b)/i, reason: "eForm·전자신청·전자서명 금지" },
  { code: "PAYMENT", pattern: /(pay|cms|card|point|charge|wetax|innopay|smscard)/i, reason: "결제·납부·포인트 처리 금지" },
  { code: "MESSAGING", pattern: /(sms|fax|mail|send|notify|icewarp|colawMail|dbexceptionlognotify)/i, reason: "문자·팩스·메일·알림·에러전송 발송 금지" },
  { code: "AUTH", pattern: /(\/login|logout|password|\bpwd\b)/i, reason: "자동 로그인·계정 변경 금지" },
];

export const DENY_SELECTORS = [
  { pattern: /#using-expense-make-case\b/i, reason: "사건등록 버튼(#using-expense-make-case) 클릭 금지" },
  { pattern: /#(find-client|find-client-charge|find-caseothers)\b/i, reason: "고객/거래처 연계 검색 버튼 클릭 금지" },
  { pattern: /#(delete-expense|update-expense|save-as-expense|select_lawsuitcost_delete|btn-del|btn_Del)\b/i, reason: "삭제·수정·복제 버튼 클릭 금지" },
  { pattern: /#(print-expense|print-expense-imgsave|bond-print|interest-print|print|btn_print|all_print|select_print)\b/i, reason: "인쇄·캡쳐 버튼 클릭 금지" },
  { pattern: /#layer_smscard_payment\b/i, reason: "SMS카드결제 버튼 클릭 금지" },
  { pattern: /#send-dbexceptionlognotify\b/i, reason: "에러전송 버튼 클릭 금지" },
  { pattern: /\.bond-result-expense-reflect\b/i, reason: "채권결과 비용내역서 반영 버튼 클릭 금지" },
  { pattern: /#(pwd|colawCaptchaAnswer)\b/i, reason: "로그인 입력 요소 접근 금지" },
];

export const DENY_TEXT_PATTERNS = [
  { pattern: /사건등록|사건전환|사건연계/, reason: "사건등록·사건연계 동작 금지" },
  { pattern: /고객등록|고객연계/, reason: "고객등록·고객연계 동작 금지" },
  { pattern: /전체삭제|선택삭제|삭제/, reason: "삭제 동작 금지" },
  { pattern: /화면인쇄|캡쳐다운로드|전체인쇄|선택인쇄|열람인쇄|프린트/, reason: "실제 인쇄·캡쳐 실행 금지" },
  { pattern: /전자신청|전자서명|eForm/i, reason: "eForm·전자신청·전자서명 금지" },
  { pattern: /SMS카드결제|결제|납부/, reason: "결제·납부 금지" },
  { pattern: /계좌통지문자|입금독촉문자|문자|팩스|메일|에러전송|\bSMS\b/i, reason: "문자·팩스·메일·에러전송 금지" },
];

const SAVE_BUTTON_SELECTORS = /^#insert-expense$/i;
const SAVE_BUTTON_TEXT = /^저장$/;

function normalizeColawPath(pathOrUrl) {
  if (typeof pathOrUrl !== "string" || !pathOrUrl.trim()) {
    throw new ColawCalcError("COLAW_DENIED", "빈 경로는 허용하지 않는다");
  }
  const raw = pathOrUrl.trim();
  if (raw.startsWith("//")) {
    throw new ColawCalcError("COLAW_DENIED", `프로토콜 상대 URL 금지: ${raw}`);
  }
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new ColawCalcError("COLAW_DENIED", `잘못된 URL: ${raw}`);
    }
    if (parsed.origin !== COLAW_ORIGIN) {
      throw new ColawCalcError("COLAW_DENIED", `허용되지 않은 도메인(${parsed.origin}): ${raw}`);
    }
    return parsed.pathname;
  }
  if (!raw.startsWith("/")) {
    throw new ColawCalcError("COLAW_DENIED", `상대 경로(/로 시작) 또는 ${COLAW_ORIGIN} 경로만 허용: ${raw}`);
  }
  return raw.split("?")[0].split("#")[0];
}

export function guardPath(pathOrUrl, { allowSave = false } = {}) {
  const bare = normalizeColawPath(pathOrUrl);
  for (const rule of DENY_PATH_PATTERNS) {
    if (rule.pattern.test(pathOrUrl) || rule.pattern.test(bare)) {
      throw new ColawCalcError("COLAW_DENIED", `${rule.reason}: ${bare}`);
    }
  }
  if (ALLOW_READ_PATHS.has(bare)) {
    return bare;
  }
  if (ALLOW_SAVE_PATHS.has(bare)) {
    if (!allowSave) {
      throw new ColawCalcError("COLAW_DENIED", `초안 저장(--save) 미지정 상태에서 저장 경로 차단: ${bare}`);
    }
    return bare;
  }
  throw new ColawCalcError("COLAW_DENIED", `colaw-calc 허용 스코프 밖 경로: ${bare}`);
}

export function guardAction({ selector = "", text = "", path = "", allowSave = false } = {}) {
  if (path) guardPath(path, { allowSave });
  const sel = String(selector || "").trim();
  const txt = String(text || "").replace(/\s+/g, " ").trim();

  if (sel && SAVE_BUTTON_SELECTORS.test(sel) && !allowSave) {
    throw new ColawCalcError("COLAW_DENIED", `기본 계산 모드(--save 미지정)에서는 저장 버튼(${sel})을 클릭할 수 없다`);
  }
  if (txt && SAVE_BUTTON_TEXT.test(txt) && !allowSave) {
    throw new ColawCalcError("COLAW_DENIED", `기본 계산 모드(--save 미지정)에서는 저장 동작(${txt})을 실행할 수 없다`);
  }

  if (sel) {
    for (const rule of DENY_SELECTORS) {
      if (rule.pattern.test(sel)) {
        throw new ColawCalcError("COLAW_DENIED", `${rule.reason} (${sel})`);
      }
    }
  }

  if (txt) {
    for (const rule of DENY_TEXT_PATTERNS) {
      if (rule.pattern.test(txt)) {
        throw new ColawCalcError("COLAW_DENIED", `${rule.reason} (${txt})`);
      }
    }
  }
}
