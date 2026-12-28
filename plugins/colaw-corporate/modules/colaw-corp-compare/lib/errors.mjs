// Error definitions, smart PII masking, and JSON/Markdown output formatting for colaw-corp-compare.

export class ColawCorpCompareError extends Error {
  constructor(code, message, details = undefined) {
    super(`${code}: ${message}`);
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

const RRN_FULL_PATTERN = /(?<!\d)(\d{6})\s?-\s?([1-8])\d{6}(?!\d)/g;
const RRN_PARTIAL_PATTERN = /(?<!\d)(\d{6})\s?-\s?([1-8])\*{5,6}(?!\d)/g;
const RRN_COMPACT_PATTERN = /(?<!\d)(\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))([1-8]\d{6})(?!\d)/g;
const PHONE_PATTERN = /(?<![\d,])(0\d{1,2})[-) .]?(\d{3,4})[- .]?(\d{4})(?![\d,])/g;
const EMAIL_PATTERN = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const ACCOUNT_PATTERN = /(?<!\d)(\d{2,6})-(\d{2,6})-(\d{2,8})(?:-(\d{1,4}))?(?!\d)/g;

const KEY_RRN = /주민|생년|birth|registrationnumber|resident|rrn|신분확인/i;
const KEY_PHONE = /전화|휴대|팩스|연락처|tel|phone|fax/i;
const KEY_ACCOUNT = /계좌|accountno|accountnumber|bankaccount/i;
const PRESERVE_ID_KEYS = /^(corpRegNo|corporateRegistrationNumber|businessNumber|bizNo|corpKey|officeId|targetOfficeId|targetCorpKey|expectedOfficeId|foundOfficeId|idempotencyKey|previousIdempotencyKey|runId|registryNo|clientSeq|client_seq|boardMemberSeq|schemaVersion|법인등록번호|사업자등록번호|등기번호|고객번호|고유번호)$/i;
const OFFICIAL_ID_PREFIX_RE = /(?:법인등록번호|사업자등록번호|등록번호|등기번호|고객번호|고유번호)\s*[:：]?\s*(?:제\s*)?$/;

function last4(s) {
  const digits = String(s).replace(/\D/g, "");
  return digits.length > 4 ? `***-${digits.slice(-4)}` : "***";
}

function maskFreeTextRrn(str) {
  const replaceIfNotOfficialId = (match, _g1, _g2, offset, full) => {
    const before = full.slice(Math.max(0, offset - 28), offset);
    if (OFFICIAL_ID_PREFIX_RE.test(before)) {
      return match;
    }
    return "******-*******";
  };

  return str
    .replace(RRN_FULL_PATTERN, replaceIfNotOfficialId)
    .replace(RRN_PARTIAL_PATTERN, replaceIfNotOfficialId)
    .replace(RRN_COMPACT_PATTERN, replaceIfNotOfficialId);
}

function maskAccountNumber(s) {
  const digits = String(s).replace(/\D/g, "");
  if (digits.length < 8) return s;
  return `***-****-${digits.slice(-4)}`;
}

export function maskString(s, key = "") {
  if (typeof s !== "string" || !s) return s;
  if (PRESERVE_ID_KEYS.test(key)) {
    return s;
  }
  if (KEY_RRN.test(key) && /\d{4}/.test(s)) {
    return /신분확인/.test(key) ? last4(s) : "******-*******";
  }
  if (KEY_PHONE.test(key) && /\d{4}/.test(s)) {
    return s
      .split(/\s*[\/,]\s*/)
      .map((part) => (/\d{4}/.test(part) ? last4(part) : part))
      .join(" / ");
  }
  if (KEY_ACCOUNT.test(key) && s.replace(/\D/g, "").length >= 6) {
    return maskAccountNumber(s);
  }
  return maskFreeTextRrn(s)
    .replace(PHONE_PATTERN, (_m, _a, _b, c) => `***-****-${c}`)
    .replace(EMAIL_PATTERN, "$1***@$2")
    .replace(ACCOUNT_PATTERN, (match, g1, g2, g3, g4, offset, full) => {
      const before = full.slice(Math.max(0, offset - 28), offset);
      if (OFFICIAL_ID_PREFIX_RE.test(before)) return match;
      // Preserve Korean business registration numbers (3-2-5 = 10 digits) unless preceded by bank/account context
      const isBizRegShape = !g4 && g1.length === 3 && g2.length === 2 && g3.length === 5;
      const digits = `${g1}${g2}${g3}${g4 || ""}`;
      if (isBizRegShape && !/(?:계좌|은행|입금|통장|account|bank)/i.test(before)) return match;
      if (digits.length >= 10) return `***-****-${digits.slice(-4)}`;
      return match;
    });
}

export function mask(value, key = "") {
  if (Array.isArray(value)) return value.map((item) => mask(item, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mask(v, k)]));
  }
  return maskString(value, key);
}

function formatCell(val) {
  if (val == null) return "";
  if (Array.isArray(val)) return val.map((x) => (typeof x === "object" && x !== null ? JSON.stringify(x) : String(x))).join(", ");
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

function mdTable(rows, columns = null) {
  const cols = columns || [...new Set(rows.flatMap((r) => Object.keys(r)))];
  if (!cols.length) return "(없음)";
  const esc = (x) => formatCell(x).replace(/\|/g, "\\|").replace(/\n/g, " ");
  const line = (cells) => `| ${cells.map(esc).join(" | ")} |`;
  return [
    line(cols),
    line(cols.map(() => "---")),
    ...rows.map((r) => line(cols.map((c) => r[c]))),
  ].join("\n");
}

function renderSpecializedReport(doc) {
  const parts = [];
  parts.push(`# 법인별 임원·주주·정관 대조표 (${doc.companyName || doc.corpKey})`);
  parts.push([
    `- officeId: \`${doc.officeId}\``,
    `- corpKey: \`${doc.corpKey}\``,
    `- 법인등록번호: ${doc.corpRegNo || "(미확인)"}`,
    `- 사업자등록번호: ${doc.businessNumber || "(미확인)"}`,
    `- 기준일(asOfDate): ${doc.asOfDate}`,
    `- 대상 월(targetMonth): ${doc.targetMonth}`,
    `- 회차(round): ${doc.round || "(미지정)"}`,
    `- idempotencyKey: \`${doc.idempotencyKey}\``,
    `- 문서 버전: v${doc.deduplication?.documentVersion ?? 1} (${doc.deduplication?.status || "unknown"})`,
  ].join("\n"));

  const s = doc.summary || {};
  parts.push(`## 요약\n\n` + mdTable([{
    전체필드: s.totalFields ?? 0,
    일치: s.matchedCount ?? 0,
    단일출처: s.singleSourceCount ?? 0,
    불일치: s.mismatchCount ?? 0,
    누락: s.missingCount ?? 0,
    사용자확인필요: s.userConfirmationRequiredCount ?? 0,
    임원만료경과: s.expiredCount ?? 0,
    당월만기: s.dueThisMonthCount ?? 0,
    "30일이내": s.due30dCount ?? 0,
    격리차단타법인: s.blockedForeignCount ?? 0,
    과태료최고위험: s.highestFineRiskLevel || "none",
    회의준비가능: s.readyForMeetingPrep ? "예" : "보류(확인 필요)",
  }]));

  if (doc.sourceRegistry) {
    const srcRows = Object.entries(doc.sourceRegistry).map(([key, info]) => ({
      출처: key,
      제공여부: info.present ? "제공" : "미제공",
      원본확인: info.verifiedOriginal ? "원본" : "미확인/없음",
      기준일: info.asOfDate || "-",
      경과일: info.staleDays != null ? `${info.staleDays}일` : "-",
      설명: info.sourceLabel || "-",
    }));
    parts.push(`## 출처 및 기준일 현황\n\n${mdTable(srcRows)}`);
  }

  if (doc.isolation) {
    const iso = doc.isolation;
    const lines = [
      `- 사무소 격리: ${iso.officeIsolated ? "유지" : "미확인"} (\`${iso.targetOfficeId}\`)`,
      `- 선택 법인: ${doc.companyName || doc.corpKey} (\`${iso.targetCorpKey}\`)`,
      `- 같은 사무소 내 다른 법인: ${iso.otherCorporationsInOffice?.length ? iso.otherCorporationsInOffice.map((c) => `${c.companyName || c.corpKey}(${c.corpRegNo || "번호미확인"})`).join(", ") : "(없음)"}`,
      `- 차단·격리된 타 법인 행: ${iso.blockedForeignCount ?? 0}건`,
    ];
    parts.push(`## 법인 격리 상태\n\n${lines.join("\n")}`);
  }

  if (Array.isArray(doc.warnings) && doc.warnings.length) {
    parts.push(`## 경고 및 불일치 요약\n\n${mdTable(doc.warnings, ["severity", "code", "message"])}`);
  }

  if (Array.isArray(doc.fieldMatrix)) {
    const fmRows = doc.fieldMatrix.map((f) => ({
      구분: f.section,
      필드: f.label,
      현재값: f.currentValue ?? "(없음)",
      기준일: f.asOfDate || "-",
      출처: (f.sources || []).join(", ") || "(원본 없음)",
      상태: f.status,
      사용자확인: f.userConfirmationRequired ? "필요" : "-",
      비고: f.detail || "",
    }));
    parts.push(`## 필드별 대조표\n\n${fmRows.length ? mdTable(fmRows) : "(없음)"}`);
  }

  if (Array.isArray(doc.officerExpiryList)) {
    const offRows = doc.officerExpiryList.map((o) => ({
      직위: o.position,
      성명: o.name,
      취임일: o.appointedDate || "-",
      중임일: o.reappointedDate || "-",
      코로만료일: o.colawExpiryDate || "-",
      등기부법정만료일: o.registryExpiryDate || "-",
      유효만료일: o.effectiveExpiryDate || "-",
      상태버킷: o.expiryBucket,
      등기기한: o.registrationDeadline || "-",
      연체일: o.overdueDays ?? 0,
      과태료위험: o.fineRisk?.level || "none",
      충돌: (o.conflicts || []).map((c) => c.code).join(", ") || "-",
    }));
    parts.push(`## 임원 만료 목록\n\n${offRows.length ? mdTable(offRows) : "(없음)"}`);
  }

  if (Array.isArray(doc.beforeAfterTable)) {
    const baRows = doc.beforeAfterTable.map((b) => ({
      구분: b.section,
      항목: b.label,
      변경전: b.beforeValue ?? "(원본 없음)",
      변경전출처: b.beforeSource || "(없음)",
      변경전기준일: b.beforeAsOfDate || "-",
      변경후: b.afterValue ?? "(미지정)",
      효력일: b.effectiveDate || "-",
      상태: b.diffStatus,
      의결기관: b.requiredOrgan || "-",
      사용자확인: b.userConfirmationRequired ? "필요" : "-",
    }));
    parts.push(`## 변경 전후 대조표\n\n${baRows.length ? mdTable(baRows) : "(제안된 변경안 없음)"}`);
  }

  if (Array.isArray(doc.userConfirmations)) {
    const ucRows = doc.userConfirmations.map((u) => ({
      ID: u.id,
      구분: u.section,
      코드: u.code,
      심각도: u.severity,
      항목: u.label,
      확인요청: u.prompt,
    }));
    parts.push(`## 사용자 확인 필요 목록\n\n${ucRows.length ? mdTable(ucRows) : "(없음)"}`);
  }

  if (doc.safety) {
    parts.push(`## 안전 경계\n\n${Object.entries(doc.safety).map(([k, v]) => `- ${k}: \`${v}\``).join("\n")}`);
  }

  return parts.join("\n\n");
}

export function toMarkdown(obj, depth = 2) {
  if (obj && obj.plugin === "colaw-corp-compare" && Array.isArray(obj.fieldMatrix)) {
    return renderSpecializedReport(obj);
  }
  const parts = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (v == null) continue;
    if (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length) continue;
    if (Array.isArray(v)) {
      if (!v.length) {
        parts.push(`${"#".repeat(depth)} ${k}\n\n(없음)`);
      } else if (typeof v[0] === "object" && v[0] !== null) {
        parts.push(`${"#".repeat(depth)} ${k}\n\n${mdTable(v)}`);
      } else {
        parts.push(`${"#".repeat(depth)} ${k}\n\n${v.map((x) => `- ${x}`).join("\n")}`);
      }
    } else if (typeof v === "object") {
      if (Object.values(v).every((x) => x == null || typeof x !== "object")) {
        const lines = Object.entries(v)
          .filter(([, val]) => val !== undefined)
          .map(([a, b]) => `- ${a}: ${b}`);
        parts.push(`${"#".repeat(depth)} ${k}\n\n${lines.join("\n")}`);
      } else {
        parts.push(`${"#".repeat(depth)} ${k}\n\n${toMarkdown(v, depth + 1)}`);
      }
    } else {
      const b = `- ${k}: ${v}`;
      if (parts.length && parts[parts.length - 1].startsWith("- ")) {
        parts[parts.length - 1] += `\n${b}`;
      } else {
        parts.push(b);
      }
    }
  }
  return parts.join("\n\n");
}

export function output(result, args = {}) {
  const safe = mask(result);
  console.log(args.md ? toMarkdown(safe) : JSON.stringify(safe, null, 2));
}
