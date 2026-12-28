// Hard read-only safety guards for colaw-corp-compare: zero writes, zero case creation, zero outbound dispatch.
import { ColawCorpCompareError } from "./errors.mjs";

export const COLAW_ORIGIN = "https://colaw.co.kr";

// Code-level hard locks: all mutations, case/client creation, dispatch, payment, print, and eForm are disabled.
export const WRITE_ENABLED = false;
export const CASE_CREATE_ENABLED = false;
export const CLIENT_WRITE_ENABLED = false;
export const MESSAGING_SEND_ENABLED = false;
export const PAID_ISSUANCE_ENABLED = false;
export const PRINT_EXEC_ENABLED = false;
export const EFORM_SUBMIT_ENABLED = false;

export const ALLOW_READ_PATHS = new Set([
  "/",
  "/myPage/ajaxMyLoginInfoView",
  "/clientManage/clientMainList",
  "/clientManage/clientInfo",
  "/clientManage/clientBoardMembersList",
  "/clientManage/ajaxClientBoardMembersList",
  "/caseManage/registryAiAnalysisList",
  "/autoIssuanceCorporateRegistManage/autoIssuanceCorporateRegistList",
]);

export const DENY_PATH_PATTERNS = [
  {
    code: "CASE_CREATE_OR_WRITE",
    pattern: /(popupCaseInfo|linkedCase|using-expense-make-case|caseInsert|caseUpdate|caseSave|caseRegist)/i,
    reason: "사건 등록·생성·연계·수정 경로 차단",
  },
  {
    code: "CLIENT_OR_OFFICER_WRITE",
    pattern: /(clientRegist|clientInsert|clientUpdate|autoRegist|autoRegister|renewFromRegistry|registryRenew|refreshFromRegistry|unregist.*Import|importAnalysis|boardMembers(?:Insert|Update|Save|Write|Sync|Regist|Add|Modify)|ajaxRegistryTermWatchAdd|reflect|ajax.*(?:Insert|Update|Save|Regist|Write|Sync|Renew|Send|Add))/i,
    reason: "고객등록·자동등록·등기부 갱신·임기 쓰기·반영 경로 차단",
  },
  {
    code: "WRITE_GENERIC",
    pattern: /(save|insert|update|modify|edit|changeRegist.*Save|popupChangeRegistFoundation)/i,
    reason: "쓰기·저장·수정 경로 차단(조회 전용 플러그인)",
  },
  {
    code: "DELETE",
    pattern: /(delete|del[A-Z_]|trash|remove)/i,
    reason: "삭제·휴지통 동작 차단",
  },
  {
    code: "MESSAGING_SEND",
    pattern: /(alimtalk|kakao|sms|mms|lms|fax|mail|email|send|notify|dispatch|icewarp|colawMail|boardMembersAlim|termAlim|clientSms|clientFax)/i,
    reason: "알림톡·문자·메일·팩스 발송 경로 차단",
  },
  {
    code: "PAYMENT_OR_PAID_ISSUE",
    pattern: /(pay|cms|card|point|credit|charge|innopay|smscard|wetax|autoIssu.*(?:Req|Run|Exec|Create|Insert|Save|Pay)|cteate_autoissuance|issueExec)/i,
    reason: "결제·포인트·크레딧·유료 발급 실행 경로 차단",
  },
  {
    code: "PRINT_EXEC",
    pattern: /(report\.colaw\.co\.kr|fn_html2canvasImg|print|labelPrint|label_print|noticePrint|all_print|select_print)/i,
    reason: "인쇄·라벨출력·캡쳐·리포트 실행 경로 차단",
  },
  {
    code: "EFORM_SIGN",
    pattern: /(eform|efiling|electronicSubmit|\bsign\b|\biros\b)/i,
    reason: "eForm·전자신청·전자서명·인터넷등기소 직접 접속 차단",
  },
  {
    code: "AUTH",
    pattern: /(\/login|logout|password|\bpwd\b)/i,
    reason: "자동 로그인·계정 변경 경로 차단",
  },
];

export const DENY_SELECTORS = [
  {
    pattern: /(#btn-ins|#btn-upt|#btn-save|#btnSave|btn.*save|btn.*regist|btn.*insert|btn.*update)/i,
    reason: "저장·등록·수정 버튼 클릭 차단",
  },
  {
    pattern: /(popupCaseInfo|btn.*case.*create|caseInsert|caseRegist|using-expense-make-case)/i,
    reason: "사건 등록·생성 버튼 클릭 차단",
  },
  {
    pattern: /(autoRegist|autoRegister|renewFromRegistry|registryRenew|refreshFromRegistry|boardMembersInsert|boardMembersUpdate|registClient|reflectClient|\.rai-watch-add|\.rai-client|\.rai-prereg)/i,
    reason: "고객등록·자동등록·임기 쓰기 버튼 클릭 차단",
  },
  {
    pattern: /#(delete|btn-del|btn_Del|btn_delete)|\.btn-delete/i,
    reason: "삭제 버튼 클릭 차단",
  },
  {
    pattern: /(alimtalk|kakao|sendAlim|btn.*alim|btn.*sms|btn.*mail|btn.*fax|btn.*send|smsTextView|clientSms|clientFax)/i,
    reason: "알림톡·문자·메일·팩스 발송 버튼 클릭 차단",
  },
  {
    pattern: /#(layer_smscard_payment|btn_pay|btn_charge|btn_point)|cteate_autoissuance|btn.*issue/i,
    reason: "결제·유료 발급 버튼 클릭 차단",
  },
  {
    pattern: /(labelPrint|label_print|noticePrint|btn.*label|btn.*print|#print|#btn_print|#all_print|#select_print)/i,
    reason: "인쇄·라벨출력 버튼 클릭 차단",
  },
  {
    pattern: /(eform|efiling|electronicSubmit|btn.*sign)/i,
    reason: "eForm·전자신청·전자서명 버튼 클릭 차단",
  },
  {
    pattern: /#(pwd|colawCaptchaAnswer)\b/i,
    reason: "로그인 입력 요소 접근 차단",
  },
];

export const DENY_TEXT_PATTERNS = [
  {
    pattern: /저장|임시저장|수정\s*완료|등록하기|사건\s*등록|사건\s*생성|고객\s*등록|고객으로\s*등록|고객정보\s*반영|자동등록|등기부로\s*갱신|임기\s*저장|임기\s*수정|임기관리\s*추가/,
    reason: "저장·사건등록·고객등록·임기쓰기 동작 차단",
  },
  {
    pattern: /전체삭제|선택삭제|삭제/,
    reason: "삭제 동작 차단",
  },
  {
    pattern: /알림톡|카카오|문자\s*발송|메일\s*발송|팩스\s*발송|발송하기|보내기|\bSMS\b|\bMMS\b|\bFAX\b/i,
    reason: "알림톡·문자·메일·팩스 발송 동작 차단",
  },
  {
    pattern: /결제|충전|포인트차감|크레딧차감|납부|유료|발급신청|자동발급|유료\s*열람/,
    reason: "결제·유료 발급 동작 차단",
  },
  {
    pattern: /라벨\s*출력|안내문\s*출력|화면인쇄|전체인쇄|선택인쇄|열람인쇄|캡쳐다운로드|프린트/,
    reason: "인쇄·라벨출력 실행 동작 차단",
  },
  {
    pattern: /전자신청|전자서명|eForm/i,
    reason: "eForm·전자신청·전자서명 동작 차단",
  },
  {
    pattern: /자동\s*로그인|로그인\s*시도/,
    reason: "자동 로그인 동작 차단",
  },
];

function normalizeColawPath(pathOrUrl) {
  if (typeof pathOrUrl !== "string" || !pathOrUrl.trim()) {
    throw new ColawCorpCompareError("COLAW_DENIED", "빈 경로는 허용하지 않는다");
  }
  const raw = pathOrUrl.trim();
  if (raw.startsWith("//")) {
    throw new ColawCorpCompareError("COLAW_DENIED", `프로토콜 상대 URL 금지: ${raw}`);
  }
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new ColawCorpCompareError("COLAW_DENIED", `잘못된 URL: ${raw}`);
    }
    if (parsed.origin !== COLAW_ORIGIN) {
      throw new ColawCorpCompareError("COLAW_DENIED", `허용되지 않은 도메인(${parsed.origin}): ${raw}`);
    }
    return parsed.pathname;
  }
  if (!raw.startsWith("/")) {
    throw new ColawCorpCompareError("COLAW_DENIED", `상대 경로(/로 시작) 또는 ${COLAW_ORIGIN} 경로만 허용: ${raw}`);
  }
  return raw.split("?")[0].split("#")[0];
}

export function guardPath(pathOrUrl) {
  const bare = normalizeColawPath(pathOrUrl);
  for (const rule of DENY_PATH_PATTERNS) {
    if (rule.pattern.test(pathOrUrl) || rule.pattern.test(bare)) {
      throw new ColawCorpCompareError("COLAW_DENIED", `${rule.reason}: ${bare}`, { ruleCode: rule.code });
    }
  }
  if (ALLOW_READ_PATHS.has(bare)) {
    return bare;
  }
  throw new ColawCorpCompareError("COLAW_DENIED", `colaw-corp-compare 읽기 전용 허용 스코프 밖 경로: ${bare}`);
}

export function guardAction({ selector = "", text = "", path = "" } = {}) {
  if (path) guardPath(path);
  const sel = String(selector || "").trim();
  const txt = String(text || "").replace(/\s+/g, " ").trim();

  if (sel) {
    for (const rule of DENY_SELECTORS) {
      if (rule.pattern.test(sel)) {
        throw new ColawCorpCompareError("COLAW_DENIED", `${rule.reason} (${sel})`);
      }
    }
  }
  if (txt) {
    for (const rule of DENY_TEXT_PATTERNS) {
      if (rule.pattern.test(txt)) {
        throw new ColawCorpCompareError("COLAW_DENIED", `${rule.reason} (${txt})`);
      }
    }
  }
}

export function guardReadOnlyOnly(actionName = "write") {
  if (
    !WRITE_ENABLED ||
    !CASE_CREATE_ENABLED ||
    !CLIENT_WRITE_ENABLED ||
    !MESSAGING_SEND_ENABLED ||
    !PAID_ISSUANCE_ENABLED ||
    !PRINT_EXEC_ENABLED ||
    !EFORM_SUBMIT_ENABLED
  ) {
    throw new ColawCorpCompareError(
      "COLAW_DENIED",
      `colaw-corp-compare는 조회·대조 전용 플러그인이다. 쓰기·사건생성·발송·결제·인쇄·eForm 동작(${actionName})은 코드 레벨에서 전면 차단되어 있다.`,
      {
        actionName,
        writeEnabled: WRITE_ENABLED,
        caseCreateEnabled: CASE_CREATE_ENABLED,
        clientWriteEnabled: CLIENT_WRITE_ENABLED,
        messagingSendEnabled: MESSAGING_SEND_ENABLED,
        paidIssuanceEnabled: PAID_ISSUANCE_ENABLED,
        printExecEnabled: PRINT_EXEC_ENABLED,
        eformSubmitEnabled: EFORM_SUBMIT_ENABLED,
      },
    );
  }
}
