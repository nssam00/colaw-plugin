// Error definitions, PII masking, local-vault secret redaction, and safe output formatting for colaw-peritia-import.

export class ColawPeritiaImportError extends Error {
  constructor(code, message, details = undefined) {
    super(`${code}: ${message}`);
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

const RRN_PATTERN = /(?<!\d)(\d{6})\s?[-–]?\s?([0-9*＊]{7})(?!\d)/g;
const PHONE_PATTERN = /(?<![\d,])((?:\+82[-. ]?(?:\(0\)|0)?(?:1[016789]|2|[3-6][1-5]|70)|01[016789]|02|0[3-6][1-5]|070|050[0-9])[-) .]?(\d{3,4})[- .]?(\d{4}))(?!\d)/g;
const EMAIL_PATTERN = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const ACCOUNT_PATTERN = /(?<!\d)(\d{2,6})-(\d{2,6})-(\d{6,8})(?!\d)/g;

// Preserves non-personal structural identifiers (tokens, hashes, officeId, corpKey, caseRef)
const PRESERVE_KEY = /^(corpKey|officeId|caseRef|case_ref|expectedCaseRef|payloadSha256|payload_sha256|actualSha256|expectedSha256|factTableFingerprint|fact_table_fingerprint|meetingPrepKey|idempotencyKey|changeIdempotencyKey|compareIdempotencyKey|schema|schemaVersion|schema_version|minCompatibleVersion|min_compatible_version|token|doc_ref|docRef|id|basisId|legal_basis_id)$/i;
const KEY_RRN = /주민|생년|birth|resident|rrn|jumin/i;
const KEY_PHONE = /전화|휴대|팩스|연락처|tel|phone|fax|mobile/i;
const KEY_ACCOUNT = /계좌|account|bankno/i;

const SHA_HEX_RE = /^(?:sha256:)?[0-9a-f]{32,128}$/i;

export const REDACTED_MARKER = "[REDACTED_LOCAL_ONLY]";

function last4(s) {
  const digits = String(s).replace(/\D/g, "");
  return digits.length > 4 ? `***-${digits.slice(-4)}` : "***";
}

/**
 * Extract all identifying secrets from a local case vault so they can be
 * (1) verified absent from imported Peritia packages (pii_secret_leak), and
 * (2) verified absent from stdout logs, audit ledgers, and non-local outputs.
 */
export function collectVaultSecrets(localVault) {
  if (!localVault || typeof localVault !== "object") return [];
  const out = new Set();
  const add = (val) => {
    if (typeof val !== "string") return;
    const trimmed = val.trim();
    if ([...trimmed].length >= 2) out.add(trimmed);
  };

  if (localVault.caseId) add(String(localVault.caseId));
  if (localVault.company && typeof localVault.company === "object") {
    for (const [k, v] of Object.entries(localVault.company)) {
      if (["token", "officeId", "corpKey", "registry_office"].includes(k)) continue;
      if (typeof v === "string") add(v);
    }
    // Also guard against un-suffixed company name leakage if "(합성)" is present
    if (typeof localVault.company.name === "string") {
      const stripped = localVault.company.name.replace(/\(합성\)/g, "").trim();
      if ([...stripped].length >= 3) add(stripped);
    }
  }
  if (localVault.officers && typeof localVault.officers === "object") {
    for (const entry of Object.values(localVault.officers)) {
      if (!entry || typeof entry !== "object") continue;
      for (const [k, v] of Object.entries(entry)) {
        if (["token", "role", "roles", "position", "officeId", "corpKey"].includes(k)) continue;
        if (typeof v === "string") add(v);
      }
    }
  }
  if (localVault.caseMeta && typeof localVault.caseMeta === "object") {
    for (const [k, v] of Object.entries(localVault.caseMeta)) {
      if (["officeId", "corpKey", "caseRef", "expectedCaseRef"].includes(k)) continue;
      if (typeof v === "string") add(v);
    }
  }
  // Sort longest first so partial replacements never leave dangling fragments.
  return [...out].sort((a, b) => b.length - a.length);
}

export function maskString(s, key = "") {
  if (typeof s !== "string" || !s) return s;
  if (PRESERVE_KEY.test(key)) return s;
  if (SHA_HEX_RE.test(s.trim())) return s;
  if (KEY_RRN.test(key) && /\d{4}/.test(s)) {
    return "******-*******";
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
    .replace(PHONE_PATTERN, (_m, _all, _mid, tail) => `***-****-${tail}`)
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

export function redactSecrets(value, secrets = []) {
  const list = Array.isArray(secrets)
    ? secrets.filter((s) => typeof s === "string" && [...s.trim()].length >= 2)
    : [];
  if (list.length === 0) return value;

  const walk = (v) => {
    if (typeof v === "string") {
      let cur = v;
      for (const sec of list) {
        if (cur.includes(sec)) {
          cur = cur.split(sec).join(REDACTED_MARKER);
        }
      }
      return cur;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const out = {};
      for (const [k, child] of Object.entries(v)) {
        out[k] = walk(child);
      }
      return out;
    }
    return v;
  };
  return walk(value);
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

  if (obj.plugin === "colaw-peritia-import" && obj.command === "validate") {
    const lines = [
      `# 페리티아 교환 패키지 검증 결과`,
      "",
      `- **스키마**: \`${obj.schema || "-"}\` (\`${obj.schemaVersion || "-"}\`, 최소호환: \`${obj.minCompatibleVersion || "-"}\`)`,
      `- **사건 참조(` + "`case_ref`" + `)**: \`${obj.caseRef || "-"}\``,
      `- **유효 여부**: **${obj.valid ? "VALID" : "BLOCKED"}** (가져오기 가능: ${obj.importable ? "Y" : "N"}, 자동 반영 차단: **${obj.autoApplyBlocked ? "BLOCKED" : "NO"}**)`,
      `- **체크섬(` + "`payload_sha256`" + `)**: ${obj.checksumValid ? "MATCH" : "MISMATCH"}`,
      `- **전체 검토 상태**: \`${obj.overallStatus || "-"}\` / 초안 준비 완료: \`${obj.readyForDrafting}\` / 근거 보류: \`${obj.basisHoldCount ?? 0}\`건`,
      "",
      "## 위반(차단) 목록",
      obj.violations?.length
        ? mdTable(obj.violations.map((v) => ({ 코드: v.code, 경로: v.path || "-", 상세: v.detail })))
        : "(없음)",
      "",
      "## 경고(자동 반영 보류·차단) 목록",
      obj.warnings?.length
        ? mdTable(obj.warnings.map((w) => ({ 코드: w.code, 상세: w.detail })))
        : "(없음)",
    ];
    return lines.join("\n");
  }

  if (obj.plugin === "colaw-peritia-import" && obj.command === "reconcile") {
    const lines = [
      `# 페리티아 검토 결과 선택 가져오기 · 로컬 초안 대조`,
      "",
      `- **사건 참조(` + "`case_ref`" + `)**: \`${obj.caseRef || "-"}\``,
      `- **사무소 / 법인**: \`${obj.officeId || "-"}\` / \`${obj.corpKey || "-"}\``,
      `- **사람 검토 상태**: \`${obj.humanReview?.status || "-"}\` (자동 반영: **${obj.summary?.autoApplied ? "YES" : "NO"}**, 원본 초안 수정: **${obj.summary?.draftMutated ? "YES" : "NO"}**)`,
      `- **로컬 병합 요약**: 치환 \`${obj.localMergeSummary?.resolvedCount ?? 0}\`건 / 미해결 \`${obj.localMergeSummary?.unresolvedPlaceholders?.length ?? 0}\`건`,
      `- **대조 요약**: 일치 \`${obj.summary?.matchedCount ?? 0}\` / 불일치 \`${obj.summary?.mismatchCount ?? 0}\` / 로컬 누락 \`${obj.summary?.missingInLocalCount ?? 0}\` / 보류·차단 \`${obj.summary?.blockedItemCount ?? 0}\``,
      "",
      "## 임원 토큰 대조",
      obj.reconciliation?.officerDiffs?.length
        ? mdTable(obj.reconciliation.officerDiffs.map((o) => ({ 토큰: o.token, 직위: (o.peritiaRoles || []).join("/"), 중임대상: o.reappointTarget, 페리티아만료일: o.peritiaExpiryOn || "-", 로컬만료일: o.localExpiryOn || "-", 상태: o.status })))
        : "(없음)",
      "",
      "## 14종 문서 대조",
      obj.reconciliation?.documentDiffs?.length
        ? mdTable(obj.reconciliation.documentDiffs.map((d) => ({ 코드: d.docKind, 페리티아상태: d.peritiaStatus, 로컬상태: d.localStatus, 대조결과: d.status, 사람확인: d.humanReviewRequired ? "필요" : "-", 비고: d.note || "" })))
        : "(없음)",
      "",
      "## 안전 경계",
      `- \`mergePolicy\`: \`${obj.safety?.mergePolicy}\` / \`externalTransmissionBlocked\`: \`${obj.safety?.externalTransmissionBlocked}\` / \`rawPiiLoggingBlocked\`: \`${obj.safety?.rawPiiLoggingBlocked}\` / \`seoIndexingBlocked\`: \`${obj.safety?.seoIndexingBlocked}\``,
      `- \`robotsDirective\`: \`${obj.safety?.robotsDirective}\``,
    ];
    return lines.join("\n");
  }

  return renderValueSection(obj, "##");
}

export function output(result, args = {}, { vaultSecrets = [] } = {}) {
  const safe = redactSecrets(mask(result), vaultSecrets);
  console.log(args.md ? toMarkdown(safe) : JSON.stringify(safe, null, 2));
}
