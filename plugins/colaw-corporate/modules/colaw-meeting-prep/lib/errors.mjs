// Error definitions, PII masking, and JSON/Markdown output formatting for colaw-meeting-prep.

export class ColawMeetingPrepError extends Error {
  constructor(code, message, details = undefined) {
    super(`${code}: ${message}`);
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

// Preserves corporate registration numbers (110111-9000001) and business numbers (120-81-90001)
// while masking natural-person RRNs, phone/fax numbers, emails, and bank account numbers.
const RRN_PATTERN = /(?<!\d)(\d{6})\s?-?\s?([1-8])\d{6}(?!\d)/g;
const PHONE_PATTERN = /(?<![\d,])(0\d{1,2})[-) .]?(\d{3,4})[- .]?(\d{4})(?!\d)/g;
const EMAIL_PATTERN = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const ACCOUNT_PATTERN = /(?<!\d)(\d{2,6})-(\d{2,6})-(\d{6,8})(?!\d)/g;

const PRESERVE_KEY = /(corpReg|corporateRegistration|businessNumber|bizNo|clientSeq|boardMemberSeq|corpKey|officeId|registryNo|idempotencyKey|meetingPrepKey)/i;
const KEY_RRN = /주민|생년|birth|resident|rrn|신분확인/i;
const KEY_PHONE = /전화|휴대|팩스|연락처|tel|phone|fax|mobile/i;
const KEY_ACCOUNT = /계좌|account|bankno/i;

function last4(s) {
  const digits = String(s).replace(/\D/g, "");
  return digits.length > 4 ? `***-${digits.slice(-4)}` : "***";
}

export function maskString(s, key = "") {
  if (typeof s !== "string" || !s) return s;
  if (PRESERVE_KEY.test(key)) return s;
  if (KEY_RRN.test(key) && /\d{4}/.test(s)) {
    return /신분확인/.test(key) ? last4(s) : "******-*******";
  }
  if (KEY_PHONE.test(key) && /\d{4}/.test(s)) {
    return s
      .split(/\s*[\/,]\s*/)
      .map((part) => (/\d{4}/.test(part) ? last4(part) : part))
      .join(" / ");
  }
  if (KEY_ACCOUNT.test(key) && /\d{4}/.test(s)) {
    return last4(s);
  }
  return s
    .replace(RRN_PATTERN, "******-*******")
    .replace(PHONE_PATTERN, (_m, _a, _b, c) => `***-****-${c}`)
    .replace(EMAIL_PATTERN, "$1***@$2")
    .replace(ACCOUNT_PATTERN, (_m, _a, _b, c) => `***-${c.slice(-4)}`);
}

export function mask(value, key = "") {
  if (Array.isArray(value)) return value.map((item) => mask(item, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mask(v, k)]));
  }
  return maskString(value, key);
}

function escCell(x) {
  if (x === null || x === undefined) return "";
  if (Array.isArray(x)) return x.map((i) => (typeof i === "object" ? JSON.stringify(i) : String(i))).join(", ");
  if (typeof x === "object") return JSON.stringify(x);
  return String(x).replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function mdTable(rows) {
  if (!rows.length) return "(없음)";
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const line = (cells) => `| ${cells.map(escCell).join(" | ")} |`;
  return [
    line(cols),
    line(cols.map(() => "---")),
    ...rows.map((r) => line(cols.map((c) => r[c]))),
  ].join("\n");
}

function renderValueSection(obj, headingPrefix = "##") {
  const parts = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      if (!v.length) {
        parts.push(`${headingPrefix} ${k}\n\n(없음)`);
      } else if (typeof v[0] === "object" && v[0] !== null) {
        parts.push(`${headingPrefix} ${k}\n\n${mdTable(v)}`);
      } else {
        parts.push(`${headingPrefix} ${k}\n\n${v.map((x) => `- ${x}`).join("\n")}`);
      }
    } else if (v && typeof v === "object") {
      const entries = Object.entries(v).filter(([, val]) => val !== undefined);
      if (entries.every(([, val]) => val === null || typeof val !== "object")) {
        parts.push(`${headingPrefix} ${k}\n\n${entries.map(([a, b]) => `- **${a}**: ${b ?? ""}`).join("\n")}`);
      } else {
        parts.push(`${headingPrefix} ${k}\n\n${renderValueSection(v, `${headingPrefix}#`)}`);
      }
    } else {
      parts.push(`- **${k}**: ${v ?? ""}`);
    }
  }
  return parts.join("\n\n");
}

export function toMarkdown(obj) {
  if (!obj || typeof obj !== "object") return String(obj ?? "");

  if (obj.plugin === "colaw-meeting-prep" && Array.isArray(obj.agendaReadiness)) {
    const lines = [
      `# 주총·이사회 준비 및 임원 변경등기 초안 연결`,
      "",
      `- **사무소(` + "`officeId`" + `)**: \`${obj.officeId}\``,
      `- **법인**: ${obj.companyName || "-"} (\`${obj.corpKey}\`, 법인등록번호: \`${obj.corpRegNo || "-"}\`)`,
      `- **기준일 / 회차 / 문서버전**: \`${obj.asOfDate}\` / 제${obj.round || "-"}회 / \`${obj.documentVersion || "-"}\``,
      `- **중복방지 키(` + "`meetingPrepKey`" + `)**: \`${obj.meetingPrepKey}\``,
      `- **초안 연결 가능 여부**: **${obj.readyForChangeDraft ? "READY" : "BLOCKED"}**`,
      "",
      "## 요약",
      `- 안건 수: ${obj.summary?.agendaCount ?? 0}건 (임원변경 ${obj.summary?.officerAgendaCount ?? 0}건 / 비임원 분리 ${obj.summary?.nonOfficerAgendaCount ?? 0}건)`,
      `- 의결기관 불일치: ${obj.summary?.organMismatchCount ?? 0}건`,
      `- 누락 입력/서류: ${obj.summary?.missingInputCount ?? 0}건 (사용자 확인 필요 ${obj.summary?.unresolvedConfirmationCount ?? 0}건)`,
      `- 차단 이슈: ${obj.summary?.blockingIssueCount ?? 0}건`,
      `- colaw-change 사전검증: ${obj.changePreflight?.ok ? "PASS" : "BLOCKED"} (${obj.changePreflight?.costPresetCode || "-"})`,
      "",
      "## 안건별 준비 상태",
      mdTable(
        obj.agendaReadiness.map((a) => ({
          안건: a.title,
          유형: a.agendaType,
          필요일정기관: a.requiredOrgan,
          지정의결기관: a.configuredOrgan || "-",
          상태: a.status,
          누락입력: (a.missingInputs || []).length,
        })),
      ),
      "",
      "## 의결기관 불일치",
      obj.organMismatches?.length
        ? mdTable(obj.organMismatches.map((m) => ({ 코드: m.code, 대상: m.target, 필요: m.requiredOrgan, 지정: m.configuredOrgan, 사유: m.message })))
        : "(없음)",
      "",
      "## 통지·결의·첨부서류 준비 상태",
      mdTable([
        ...(obj.noticeReadiness?.items || []).map((i) => ({ 구분: "통지", 코드: i.code, 항목: i.label, 상태: i.status, 사유: i.reason || "" })),
        ...(obj.resolutionReadiness?.items || []).map((i) => ({ 구분: "결의", 코드: i.code, 항목: i.label, 상태: i.status, 사유: i.reason || "" })),
        ...(obj.attachmentReadiness?.items || []).map((i) => ({ 구분: "첨부", 코드: i.code, 항목: i.label, 상태: i.status, 사유: i.reason || "" })),
      ]),
      "",
      "## 차단 이슈 및 누락 입력",
      obj.blockingIssues?.length
        ? mdTable(obj.blockingIssues.map((b) => ({ 코드: b.code, 영역: b.section || "-", 메시지: b.message })))
        : "(없음)",
      "",
      "## 안전 경계",
      `- \`[AI초안]\` 가드 적용: ${obj.safety?.aiDraftGuardApplied}`,
      `- 발송 차단: ${obj.safety?.dispatchBlocked} / 서명 차단: ${obj.safety?.signingBlocked} / 전자신청 차단: ${obj.safety?.filingBlocked} / 결제 차단: ${obj.safety?.paymentBlocked}`,
      `- 유료발급 차단: ${obj.safety?.paidIssuanceBlocked} / 인쇄 차단: ${obj.safety?.printExecBlocked} / 삭제 차단: ${obj.safety?.deleteBlocked} / 자동로그인 차단: ${obj.safety?.autoLoginBlocked}`,
    ];
    return lines.join("\n");
  }

  return renderValueSection(obj, "##");
}

export function output(result, args = {}) {
  const safe = mask(result);
  console.log(args.md ? toMarkdown(safe) : JSON.stringify(safe, null, 2));
}
