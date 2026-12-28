// Write-mode denylist and establish-scope path/action guards for colaw-establish.
import { ColawEstablishError } from "./errors.mjs";

export const COLAW_ORIGIN = "https://colaw.co.kr";

export const ALLOW_ESTABLISH_PATHS = new Set([
  "/",
  "/myPage/ajaxMyLoginInfoView",
  "/documentManage/documentEstablishList",
  "/establishManage/popupEstablishFoundation",
  "/establishManage/popupInsertEstablishFoundationInfo",
  "/establishManage/popupUpdateEstablishFoundationInfo",
  "/establishManage/popupEstablishBaseItem",
  "/establishManage/popupInsertEstablishBaseItem",
  "/establishManage/popupUpdateEstablishBaseItem",
  "/establishManage/popupEstablishObject",
  "/establishManage/ajaxInsertEstablishObjetList",
  "/establishManage/ajaxUpdateEstablishObjetList",
  "/establishManage/popupEstablishExecutives",
  "/establishManage/popupEstablishExecutivesRegistLayer",
  "/establishManage/ajaxSelectEstablishOfficerList",
  "/establishManage/ajaxInsertEstablishOfficerLayerInfo",
  "/establishManage/ajaxUpdateEstablishOfficerLayerInfo",
  "/establishManage/popupArticlesIncorporation",
  "/establishManage/ajaxInsertEstablishContemplateDetailInfo",
  "/establishManage/ajaxUpdateEstablishContemplateDetailInfo",
  "/establishManage/ajaxInsertEstablishCheckReporterDetailInfo",
  "/establishManage/ajaxUpdateEstablishCheckReporterDetailInfo",
  "/establishManage/popupEstablishTax",
  "/establishManage/ajaxInsertEstablishTaxAndAttachDocDetailInfo",
  "/establishManage/ajaxUpdateEstablishTaxAndAttachDocDetailInfo",
  "/establishManage/popupEstablishPrint",
  "/establishManage/ajaxSelectGugunCategoryList",
  "/establishManage/ajaxSelectRegistryOffice",
]);

export const DENY_PATH_PATTERNS = [
  { code: "CASE_LINK", pattern: /ajaxLinkedCaseWithOtherService|linkedCase/i, reason: "사건연계 금지" },
  { code: "CLIENT_REGISTER", pattern: /establishContactClientLayer|\/clientManage\/|contactClient|client_join/i, reason: "고객등록·고객연계 금지" },
  { code: "DELETE", pattern: /(delete|del[A-Z_]|trash|remove|popupDeleteEstablish|ajaxDeleteEstablish)/i, reason: "삭제·휴지통 동작 금지" },
  { code: "PRINT_EXEC", pattern: /(report\.colaw\.co\.kr|all_print|select_print|printExecute)/i, reason: "실제 인쇄·리포트 실행 금지" },
  { code: "EFORM_SIGN", pattern: /(eform|efiling|electronicSubmit|\bsign\b|\biros\b)/i, reason: "eForm·전자신청·전자서명 금지" },
  { code: "PAYMENT", pattern: /(pay|cms|card|point|charge|wetax)/i, reason: "결제·세금납부·포인트 처리 금지" },
  { code: "MESSAGING", pattern: /(sms|fax|mail|send|notify|icewarp|colawMail|dbexceptionlognotify)/i, reason: "문자·팩스·메일·알림 발송 금지" },
  { code: "AUTH", pattern: /(\/login|logout|password|\bpwd\b)/i, reason: "자동 로그인·계정 변경 금지" },
];

export const DENY_SELECTORS = [
  { pattern: /(^|[\s,>+~])#all_print\b/i, reason: "전체인쇄 버튼(#all_print) 클릭 금지" },
  { pattern: /(^|[\s,>+~])#select_print\b/i, reason: "선택인쇄 버튼(#select_print) 클릭 금지" },
  { pattern: /#(btn-del|btn_Del|delete-establish|delete-establish-2|select_officer_delete|del_attachdoc|del_branch)\b/i, reason: "삭제 버튼 클릭 금지" },
  { pattern: /\.(delete-dynamic-tr|del-row|del-reporter|regist-case|case_client_join)\b/i, reason: "삭제·사건연계·고객등록 버튼 클릭 금지" },
  { pattern: /#(send-dbexceptionlognotify|pwd|sangho_search|establish_form_upload|establish_form_upload_run|btn_reverse)\b/i, reason: "차단된 외부연동·업로드·로그인·복원 요소 금지" },
];

export const DENY_TEXT_PATTERNS = [
  { pattern: /사건연계/, reason: "사건연계 동작 금지" },
  { pattern: /고객등록|고객연계/, reason: "고객등록·고객연계 동작 금지" },
  { pattern: /전체삭제|선택삭제|삭제/, reason: "삭제 동작 금지" },
  { pattern: /전체인쇄|선택인쇄/, reason: "실제 인쇄 실행 금지" },
  { pattern: /전자신청|전자서명|eForm/i, reason: "eForm·전자신청·전자서명 금지" },
  { pattern: /결제|납부/, reason: "결제·납부 금지" },
  { pattern: /문자|팩스|메일|에러전송/, reason: "문자·팩스·메일·에러전송 금지" },
];

export const ALLOWED_TABS = new Set([
  "foundation",
  "baseitem",
  "object",
  "executives",
  "articlesincorporation",
  "tax",
]);

function normalizeColawPath(pathOrUrl) {
  if (typeof pathOrUrl !== "string" || !pathOrUrl.trim()) {
    throw new ColawEstablishError("COLAW_DENIED", `빈 경로는 허용하지 않는다`);
  }
  const raw = pathOrUrl.trim();
  if (raw.startsWith("//")) {
    throw new ColawEstablishError("COLAW_DENIED", `프로토콜 상대 URL 금지: ${raw}`);
  }
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    let parsed;
    try {
      parsed = new URL(raw);
    } catch {
      throw new ColawEstablishError("COLAW_DENIED", `잘못된 URL: ${raw}`);
    }
    if (parsed.origin !== COLAW_ORIGIN) {
      throw new ColawEstablishError("COLAW_DENIED", `허용되지 않은 도메인(${parsed.origin}): ${raw}`);
    }
    return parsed.pathname;
  }
  if (!raw.startsWith("/")) {
    throw new ColawEstablishError("COLAW_DENIED", `상대 경로(/로 시작) 또는 ${COLAW_ORIGIN} 경로만 허용: ${raw}`);
  }
  return raw.split("?")[0].split("#")[0];
}

export function guardPath(pathOrUrl) {
  const bare = normalizeColawPath(pathOrUrl);
  for (const rule of DENY_PATH_PATTERNS) {
    if (rule.pattern.test(pathOrUrl) || rule.pattern.test(bare)) {
      throw new ColawEstablishError("COLAW_DENIED", `${rule.reason}: ${bare}`);
    }
  }
  if (!ALLOW_ESTABLISH_PATHS.has(bare)) {
    throw new ColawEstablishError("COLAW_DENIED", `설립등기 허용 스코프 밖 경로: ${bare}`);
  }
  return bare;
}

export function guardAction({ selector = "", text = "", path = "" } = {}) {
  if (path) guardPath(path);
  const sel = String(selector || "").trim();
  const txt = String(text || "").replace(/\s+/g, " ").trim();

  if (sel) {
    for (const rule of DENY_SELECTORS) {
      if (rule.pattern.test(sel)) {
        throw new ColawEstablishError("COLAW_DENIED", `${rule.reason} (${sel})`);
      }
    }
  }

  // "설립등기 열람/출력" (#print_all)은 생성 서류 목록 확인 팝업 열기만 하므로 허용한다.
  if (txt && txt !== "설립등기 열람/출력") {
    for (const rule of DENY_TEXT_PATTERNS) {
      if (rule.pattern.test(txt)) {
        throw new ColawEstablishError("COLAW_DENIED", `${rule.reason} (${txt})`);
      }
    }
  }
}

export function guardTab(tabId) {
  if (!ALLOWED_TABS.has(tabId)) {
    throw new ColawEstablishError("COLAW_DENIED", `허용되지 않은 설립등기 탭: ${tabId}`);
  }
  return tabId;
}
