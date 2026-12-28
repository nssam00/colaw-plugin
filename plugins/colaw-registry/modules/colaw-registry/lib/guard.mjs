// Safety guards and hard paid-issuance block for colaw-registry.
import { ColawRegistryError } from "./errors.mjs";
import { verifyPaidConfirmation } from "./paid-gate.mjs";

export const COLAW_ORIGIN = "https://colaw.co.kr";

// Paid registry view/issue execution on live colaw/iros is hard-disabled at code level.
// To protect against accidental charges during automation or tests, live paid execution cannot be triggered by CLI flags.
export const LIVE_PAID_EXECUTION_ENABLED = false;

export const ALLOW_READ_PATHS = new Set([
  "/",
  "/myPage/ajaxMyLoginInfoView",
  "/caseManage/registryAiAnalysisList",
  "/apiManage/ajaxLoadRegistryAnalysisHistory",
  "/autoIssuanceRealEstateManage/autoIssuanceRealEstateList",
  "/autoIssuanceCorporateRegistManage/autoIssuanceCorporateRegistList",
]);

export const DENY_PATH_PATTERNS = [
  {
    code: "PAID_ISSUANCE",
    pattern: /(\/autoIssuance[^/]*\/(?:[^/]*(?:Layer|View|Insert|Apply|Request|Issue|Pay|Proc|Exec|Submit|Order|Delete)|ajax[^/]*(?:Insert|Update|Delete|Regist|Issu|Pay))|\/autoAccountManage)/i,
    reason: "유료 등기부 열람·발급 실행 및 외부 계정 설정 경로 차단",
  },
  {
    code: "PAYMENT_OR_CREDIT",
    pattern: /(pay|cms|card|point|credit|charge|innopay|smscard|wetax)/i,
    reason: "결제·포인트·크레딧·충전 경로 차단",
  },
  {
    code: "CLIENT_OR_OFFICER_WRITE",
    pattern: /(\/clientManage\/|clientRegist|boardMembersInsert|reflect|customerRegist|ajaxRegistryTermWatchAdd|ajaxUploadRegistryCertifiedCopyPdf|ajaxAnalyzeLandRegisterCopy|ajax.*Insert|ajax.*Update)/i,
    reason: "고객등록·고객정보 반영·임기관리 추가·AI 분석 과금/업로드 쓰기 경로 차단",
  },
  {
    code: "CASE_CONVERT",
    pattern: /(popupCaseInfo|linkedCase|using-expense-make-case|caseInsert|caseUpdate)/i,
    reason: "사건등록·사건연계 경로 차단",
  },
  {
    code: "DELETE",
    pattern: /(delete|del[A-Z_]|trash|remove)/i,
    reason: "삭제·휴지통 동작 차단",
  },
  {
    code: "PRINT_EXEC",
    pattern: /(report\.colaw\.co\.kr|fn_html2canvasImg|print|all_print|select_print)/i,
    reason: "실제 인쇄·캡쳐·리포트 실행 차단",
  },
  {
    code: "EFORM_SIGN",
    pattern: /(eform|efiling|electronicSubmit|\bsign\b|\biros\b)/i,
    reason: "eForm·전자신청·전자서명·인터넷등기소 직접 접속 차단",
  },
  {
    code: "MESSAGING",
    pattern: /(sms|fax|mail|send|notify|icewarp|colawMail|dbexceptionlognotify)/i,
    reason: "문자·팩스·메일·알림·에러전송 발송 차단",
  },
  {
    code: "AUTH",
    pattern: /(\/login|logout|password|\bpwd\b)/i,
    reason: "자동 로그인·계정 변경 차단",
  },
];

export const DENY_SELECTORS = [
  { pattern: /(autoIssu|cteate_autoissuance|layer_autoissuance|btn.*issu|btn.*view.*paid|btn.*apply|btn.*order|btn.*request)/i, reason: "유료 열람·발급 실행 버튼 클릭 차단" },
  { pattern: /#(layer_smscard_payment|btn_pay|btn_charge|btn_point)/i, reason: "결제·포인트·크레딧 버튼 클릭 차단" },
  { pattern: /(raiAnalyzeBtn|\.rai-prereg|\.rai-watch-add|\.rai-client|registClient|addBoardMember|reflectClient|btn.*client.*regist|btn.*member.*add)/i, reason: "AI 분석 업로드·고객등록·임기관리 추가·반영 버튼 클릭 차단" },
  { pattern: /#(using-expense-make-case|find-client|find-caseothers)/i, reason: "사건연계·고객연계 버튼 클릭 차단" },
  { pattern: /#(delete|btn-del|btn_Del|btn_delete)/i, reason: "삭제 버튼 클릭 차단" },
  { pattern: /#(print|btn_print|all_print|select_print|print-expense-imgsave)/i, reason: "인쇄·캡쳐 버튼 클릭 차단" },
  { pattern: /#send-dbexceptionlognotify\b/i, reason: "에러전송 버튼 클릭 차단" },
  { pattern: /#(pwd|colawCaptchaAnswer)\b/i, reason: "로그인 입력 요소 접근 차단" },
];

export const DENY_TEXT_PATTERNS = [
  { pattern: /유료|발급신청|자동발급|열람발급|발급하기|일괄발급|열람하기\(유료\)/, reason: "유료 열람·발급 동작 기본 차단" },
  { pattern: /결제|충전|포인트차감|크레딧차감|납부|SMS카드결제/, reason: "결제·포인트·크레딧 동작 차단" },
  { pattern: /고객으로\s*등록|고객등록|고객정보\s*반영|임기관리\s*추가|고객연계/, reason: "고객등록·임기관리 쓰기 동작 차단" },
  { pattern: /사건등록|사건전환|사건연계/, reason: "사건등록·사건연계 동작 차단" },
  { pattern: /전체삭제|선택삭제|삭제/, reason: "삭제 동작 차단" },
  { pattern: /화면인쇄|캡쳐다운로드|전체인쇄|선택인쇄|열람인쇄|프린트/, reason: "실제 인쇄·캡쳐 실행 차단" },
  { pattern: /전자신청|전자서명|eForm/i, reason: "eForm·전자신청·전자서명 차단" },
  { pattern: /문자|팩스|메일|에러전송|\bSMS\b/i, reason: "문자·팩스·메일·에러전송 차단" },
];

function normalizeColawPath(pathOrUrl) {
  if (typeof pathOrUrl !== "string" || !pathOrUrl.trim()) {
    throw new ColawRegistryError("COLAW_DENIED", "빈 경로는 허용하지 않는다");
  }
  const raw = pathOrUrl.trim();
  if (raw.startsWith("//")) {
    throw new ColawRegistryError("COLAW_DENIED", `프로토콜 상대 URL 금지: ${raw}`);
  }
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new ColawRegistryError("COLAW_DENIED", `잘못된 URL: ${raw}`);
    }
    if (parsed.origin !== COLAW_ORIGIN) {
      throw new ColawRegistryError("COLAW_DENIED", `허용되지 않은 도메인(${parsed.origin}): ${raw}`);
    }
    return parsed.pathname;
  }
  if (!raw.startsWith("/")) {
    throw new ColawRegistryError("COLAW_DENIED", `상대 경로(/로 시작) 또는 ${COLAW_ORIGIN} 경로만 허용: ${raw}`);
  }
  return raw.split("?")[0].split("#")[0];
}

export function guardPath(pathOrUrl) {
  const bare = normalizeColawPath(pathOrUrl);
  for (const rule of DENY_PATH_PATTERNS) {
    if (rule.pattern.test(pathOrUrl) || rule.pattern.test(bare)) {
      throw new ColawRegistryError("COLAW_DENIED", `${rule.reason}: ${bare}`);
    }
  }
  if (ALLOW_READ_PATHS.has(bare)) {
    return bare;
  }
  throw new ColawRegistryError("COLAW_DENIED", `colaw-registry 읽기 전용 허용 스코프 밖 경로: ${bare}`);
}

export function guardAction({ selector = "", text = "", path = "" } = {}) {
  if (path) guardPath(path);
  const sel = String(selector || "").trim();
  const txt = String(text || "").replace(/\s+/g, " ").trim();

  if (sel) {
    for (const rule of DENY_SELECTORS) {
      if (rule.pattern.test(sel)) {
        throw new ColawRegistryError("COLAW_DENIED", `${rule.reason} (${sel})`);
      }
    }
  }
  if (txt) {
    for (const rule of DENY_TEXT_PATTERNS) {
      if (rule.pattern.test(txt)) {
        throw new ColawRegistryError("COLAW_DENIED", `${rule.reason} (${txt})`);
      }
    }
  }
}

export function guardPaidExecution({ kind, mode, target, confirmPaid = false, confirmToken = "" } = {}) {
  // Step 1: Verify explicit user confirmation and SHA-256 token.
  verifyPaidConfirmation({ kind, mode, target, confirmPaid, confirmToken });

  // Step 2: Code-level safety hard lock prevents accidental live charges.
  if (!LIVE_PAID_EXECUTION_ENABLED) {
    throw new ColawRegistryError(
      "COLAW_DENIED",
      "사용자 확인 토큰 검증은 통과했으나, 안전 원칙상 유료 등기부 열람·발급 자동 실행은 코드 레벨에서 기본 차단되어 있다(LIVE_PAID_EXECUTION_ENABLED=false). 코로 또는 인터넷등기소에서 사용자가 직접 실행하거나 별도 승인을 거쳐야 한다.",
    );
  }
}
