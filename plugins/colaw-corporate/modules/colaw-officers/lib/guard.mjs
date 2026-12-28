// Hard safety guards for colaw-officers: read-only connectors, zero outbound messaging, zero live writes.
import { ColawOfficersError } from "./errors.mjs";

export const COLAW_ORIGIN = "https://colaw.co.kr";

// Code-level hard locks: outbound dispatch, live officer writes, and live print execution are permanently disabled.
export const MESSAGING_SEND_ENABLED = false;
export const OFFICER_WRITE_ENABLED = false;
export const PRINT_EXEC_ENABLED = false;

export const ALLOW_READ_PATHS = new Set([
  "/",
  "/myPage/ajaxMyLoginInfoView",
  "/clientManage/clientBoardMembersList",
  "/clientManage/ajaxClientBoardMembersList",
  "/clientManage/ajaxClientBoardMembersCalendar",
  "/boardManage/boardSummary",
]);

export const DENY_PATH_PATTERNS = [
  {
    code: "MESSAGING_SEND",
    pattern: /(alimtalk|kakao|sms|mms|lms|fax|mail|email|send|notify|dispatch|icewarp|colawMail|dbexceptionlognotify|boardMembersAlim|termAlim|clientSms|clientFax)/i,
    reason: "알림톡·문자·메일·팩스 발송 및 알림 전송 경로 차단",
  },
  {
    code: "OFFICER_WRITE",
    pattern: /(autoRegist|autoRegister|unregist.*Import|importAnalysis|renewFromRegistry|registryRenew|refreshFromRegistry|boardMembers(?:Insert|Update|Save|Write|Sync|Regist|Add|Modify)|ajaxRegistryTermWatchAdd|clientRegist|clientInsert|clientUpdate|reflect|ajax.*(?:Insert|Update|Save|Regist|Write|Sync|Renew|Send|Add))/i,
    reason: "자동등록·미등록 분석 가져오기·등기부로 갱신·임기 쓰기·고객등록·반영 경로 차단",
  },
  {
    code: "DELETE",
    pattern: /(delete|del[A-Z_]|trash|remove)/i,
    reason: "삭제·휴지통 동작 차단",
  },
  {
    code: "PRINT_EXEC",
    pattern: /(report\.colaw\.co\.kr|fn_html2canvasImg|print|labelPrint|label_print|noticePrint|all_print|select_print)/i,
    reason: "인쇄·라벨출력·캡쳐·리포트 실행 경로 차단",
  },
  {
    code: "PAYMENT_OR_CREDIT",
    pattern: /(pay|cms|card|point|credit|charge|innopay|smscard|wetax|autoIssuance|autoAccountManage)/i,
    reason: "결제·포인트·크레딧·유료 발급 경로 차단",
  },
  {
    code: "EFORM_SIGN",
    pattern: /(eform|efiling|electronicSubmit|\bsign\b|\biros\b)/i,
    reason: "eForm·전자신청·전자서명·인터넷등기소 직접 접속 차단",
  },
  {
    code: "CASE_CONVERT",
    pattern: /(popupCaseInfo|linkedCase|using-expense-make-case|caseInsert|caseUpdate)/i,
    reason: "사건등록·사건연계 경로 차단",
  },
  {
    code: "AUTH",
    pattern: /(\/login|logout|password|\bpwd\b)/i,
    reason: "자동 로그인·계정 변경 경로 차단",
  },
];

export const DENY_SELECTORS = [
  {
    pattern: /(alimtalk|kakao|sendAlim|btn.*alim|btn.*sms|btn.*mail|btn.*fax|btn.*send|smsTextView|clientSms|clientFax|#send-dbexceptionlognotify)/i,
    reason: "알림톡·문자·메일·팩스 발송 버튼/탭 클릭 차단",
  },
  {
    pattern: /(autoRegist|autoRegister|unregist.*Import|importAnalysis|renewFromRegistry|registryRenew|refreshFromRegistry|boardMembersInsert|boardMembersUpdate|addBoardMember|registClient|reflectClient|\.rai-watch-add|\.rai-client|\.rai-prereg)/i,
    reason: "자동등록·등기부로 갱신·임기 쓰기·고객등록 버튼 클릭 차단",
  },
  {
    pattern: /#(delete|btn-del|btn_Del|btn_delete)|\.btn-delete/i,
    reason: "삭제 버튼 클릭 차단",
  },
  {
    pattern: /(labelPrint|label_print|noticePrint|btn.*label|btn.*print|#print|#btn_print|#all_print|#select_print|#print-expense-imgsave)/i,
    reason: "만기 안내문·라벨 출력 및 인쇄 실행 버튼 클릭 차단",
  },
  {
    pattern: /#(layer_smscard_payment|btn_pay|btn_charge|btn_point)|autoIssu|cteate_autoissuance/i,
    reason: "결제·유료 발급 버튼 클릭 차단",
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
    pattern: /알림톡|카카오|문자\s*발송|메일\s*발송|팩스\s*발송|임기\s*알림톡|발송하기|보내기|\bSMS\b|\bMMS\b|\bFAX\b/i,
    reason: "알림톡·문자·메일·팩스 발송 동작 차단",
  },
  {
    pattern: /자동등록|미등록\s*분석\s*가져오기|등기부로\s*갱신|임기관리\s*추가|고객으로\s*등록|고객등록|고객정보\s*반영|임기\s*저장|임기\s*수정/,
    reason: "자동등록·등기부 갱신·임기 쓰기·고객등록 동작 차단",
  },
  {
    pattern: /전체삭제|선택삭제|삭제/,
    reason: "삭제 동작 차단",
  },
  {
    pattern: /라벨\s*출력|안내문\s*출력|화면인쇄|전체인쇄|선택인쇄|열람인쇄|캡쳐다운로드|프린트/,
    reason: "인쇄·라벨출력 실행 동작 차단",
  },
  {
    pattern: /결제|충전|포인트차감|크레딧차감|납부|유료|발급신청|자동발급/,
    reason: "결제·유료 발급 동작 차단",
  },
  {
    pattern: /전자신청|전자서명|eForm/i,
    reason: "eForm·전자신청·전자서명 동작 차단",
  },
];

function normalizeColawPath(pathOrUrl) {
  if (typeof pathOrUrl !== "string" || !pathOrUrl.trim()) {
    throw new ColawOfficersError("COLAW_DENIED", "빈 경로는 허용하지 않는다");
  }
  const raw = pathOrUrl.trim();
  if (raw.startsWith("//")) {
    throw new ColawOfficersError("COLAW_DENIED", `프로토콜 상대 URL 금지: ${raw}`);
  }
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new ColawOfficersError("COLAW_DENIED", `잘못된 URL: ${raw}`);
    }
    if (parsed.origin !== COLAW_ORIGIN) {
      throw new ColawOfficersError("COLAW_DENIED", `허용되지 않은 도메인(${parsed.origin}): ${raw}`);
    }
    return parsed.pathname;
  }
  if (!raw.startsWith("/")) {
    throw new ColawOfficersError("COLAW_DENIED", `상대 경로(/로 시작) 또는 ${COLAW_ORIGIN} 경로만 허용: ${raw}`);
  }
  return raw.split("?")[0].split("#")[0];
}

export function guardPath(pathOrUrl) {
  const bare = normalizeColawPath(pathOrUrl);
  for (const rule of DENY_PATH_PATTERNS) {
    if (rule.pattern.test(pathOrUrl) || rule.pattern.test(bare)) {
      throw new ColawOfficersError("COLAW_DENIED", `${rule.reason}: ${bare}`, { ruleCode: rule.code });
    }
  }
  if (ALLOW_READ_PATHS.has(bare)) {
    return bare;
  }
  throw new ColawOfficersError("COLAW_DENIED", `colaw-officers 읽기 전용 허용 스코프 밖 경로: ${bare}`);
}

export function guardAction({ selector = "", text = "", path = "" } = {}) {
  if (path) guardPath(path);
  const sel = String(selector || "").trim();
  const txt = String(text || "").replace(/\s+/g, " ").trim();

  if (sel) {
    for (const rule of DENY_SELECTORS) {
      if (rule.pattern.test(sel)) {
        throw new ColawOfficersError("COLAW_DENIED", `${rule.reason} (${sel})`);
      }
    }
  }
  if (txt) {
    for (const rule of DENY_TEXT_PATTERNS) {
      if (rule.pattern.test(txt)) {
        throw new ColawOfficersError("COLAW_DENIED", `${rule.reason} (${txt})`);
      }
    }
  }
}

export function guardNoOutboundDispatch(channel = "unknown") {
  if (!MESSAGING_SEND_ENABLED) {
    throw new ColawOfficersError(
      "COLAW_DENIED",
      `알림톡·문자·메일·팩스 외부 발송은 코드 레벨에서 전면 차단되어 있다(channel=${channel}, MESSAGING_SEND_ENABLED=false). 안내문 초안만 생성한다.`,
      { channel, messagingSendEnabled: false },
    );
  }
}

export function guardNoLiveWrite(actionName = "write") {
  if (!OFFICER_WRITE_ENABLED || !PRINT_EXEC_ENABLED) {
    throw new ColawOfficersError(
      "COLAW_DENIED",
      `코로 실데이터 쓰기·갱신·인쇄 실행(${actionName})은 코드 레벨에서 전면 차단되어 있다(OFFICER_WRITE_ENABLED=false).`,
      { actionName, officerWriteEnabled: OFFICER_WRITE_ENABLED, printExecEnabled: PRINT_EXEC_ENABLED },
    );
  }
}
