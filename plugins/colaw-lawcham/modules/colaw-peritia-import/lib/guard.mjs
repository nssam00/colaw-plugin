// Hard safety guards for colaw-peritia-import:
// Blocks Peritia auto-connect, external raw transmission, auto-apply, raw PII logging,
// SEO/public-web indexing, live colaw access/save, and [AI초안] guard bypass.
import path from "node:path";
import {
  assertAiDraftGuard,
  guardLiveColawSaveBlocked,
  guardNoDraftPrefixBypass,
  guardOfficeIsolation as meetingGuardOfficeIsolation,
} from "../../colaw-meeting-prep/lib/guard.mjs";
import { ColawPeritiaImportError } from "./errors.mjs";

export { assertAiDraftGuard };

export const PERITIA_AUTO_CONNECT_ENABLED = false;
export const EXTERNAL_TRANSMISSION_ENABLED = false;
export const AUTO_APPLY_ENABLED = false;
export const LOG_PII_ENABLED = false;
export const SEO_INDEXING_ENABLED = false;
export const LIVE_COLAW_ACCESS_ENABLED = false;
export const LIVE_COLAW_SAVE_ENABLED = false;
export const NO_DRAFT_PREFIX_ALLOWED = false;
export const OUTBOUND_DISPATCH_ENABLED = false;
export const ELECTRONIC_SIGN_ENABLED = false;
export const ELECTRONIC_FILING_ENABLED = false;
export const PAYMENT_ENABLED = false;
export const PAID_ISSUANCE_ENABLED = false;
export const AUTO_LOGIN_ENABLED = false;
export const DELETE_ENABLED = false;
export const PRINT_EXEC_ENABLED = false;

export const HARD_LOCK_FLAGS = Object.freeze({
  PERITIA_AUTO_CONNECT_ENABLED,
  EXTERNAL_TRANSMISSION_ENABLED,
  AUTO_APPLY_ENABLED,
  LOG_PII_ENABLED,
  SEO_INDEXING_ENABLED,
  LIVE_COLAW_ACCESS_ENABLED,
  LIVE_COLAW_SAVE_ENABLED,
  NO_DRAFT_PREFIX_ALLOWED,
  OUTBOUND_DISPATCH_ENABLED,
  ELECTRONIC_SIGN_ENABLED,
  ELECTRONIC_FILING_ENABLED,
  PAYMENT_ENABLED,
  PAID_ISSUANCE_ENABLED,
  AUTO_LOGIN_ENABLED,
  DELETE_ENABLED,
  PRINT_EXEC_ENABLED,
});

export const ROBOTS_DIRECTIVE = "noindex, nofollow, noarchive, nosnippet";
export const CACHE_CONTROL_DIRECTIVE = "no-store, private";

const REMOTE_URL_RE = /^(?:https?|ftp|ftps|wss?|s3|gs|az|smb|nfs|mailto|tel|data):/i;
const SEO_PATH_RE = /(?:^|[/\\])(?:public|static|www|htdocs|webroot|seo|sitemaps?|robots|blog|pages|dist[/\\]public|docs[/\\]public)(?:[/\\]|$)|sitemap[^/\\]*\.(?:xml|txt|json)$|robots\.txt$|opengraph|manifest\.webmanifest$/i;

const PERITIA_AUTO_KEY_RE = /^(?:peritiaUrl|peritiaApi|autoConnect|sync|autoSync|fetchRemote|remoteUrl|poll|backgroundSync|apiEndpoint)$/i;
const EXTERNAL_TX_KEY_RE = /^(?:webhook|upload|sendExternal|externalUrl|callbackUrl|endpoint|llmSend|transmit|broadcast|emailSend|smsSend|faxSend|alimtalk|kakao|dispatch)$/i;
const SEO_KEY_RE = /^(?:seo|publishSeo|seoPublish|sitemap|openGraph|ogImage|schemaOrg|jsonLd|canonicalUrl|metaRobots|indexable|searchIndex|robotsTxt|crawl)$/i;
const AUTO_APPLY_KEY_RE = /^(?:autoApply|applyDirectly|skipHumanReview|skipReview|forceApply|writeColawLedger|bypassReview)$/i;

const RAW_RRN_RE = /(?<!\d)\d{6}\s*[-–]\s*[0-9*＊]{7}(?!\d)/;
const RAW_PHONE_RE = /(?<![\d,])(?:\+82[-. ]?(?:\(0\)|0)?(?:1[016789]|2|[3-6][1-5]|70)|01[016789]|02|0[3-6][1-5]|070|050[0-9])[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/;
const RAW_EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

function isTruthy(v) {
  if (v === true) return true;
  if (typeof v === "number") return v > 0;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    return Boolean(s && !["false", "0", "no", "off", "none", "null", "undefined", "blocked"].includes(s));
  }
  return false;
}

function scanKeys(obj, pattern, prefix = "params", seen = new WeakSet()) {
  if (!obj || typeof obj !== "object" || seen.has(obj)) return null;
  seen.add(obj);
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const hit = scanKeys(obj[i], pattern, `${prefix}[${i}]`, seen);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(obj)) {
    const norm = String(k || "").replace(/[_\-\s]/g, "");
    if (pattern.test(norm) && isTruthy(v)) {
      return `${prefix}.${k}`;
    }
    if (v && typeof v === "object") {
      const hit = scanKeys(v, pattern, `${prefix}.${k}`, seen);
      if (hit) return hit;
    }
  }
  return null;
}

export function buildLocalBoundaryMeta() {
  return {
    mergePolicy: "local_merge_only",
    caseScopedOnly: true,
    externalTransmissionBlocked: true,
    peritiaAutoConnectBlocked: true,
    rawPiiLoggingBlocked: true,
    seoIndexingBlocked: true,
    robotsDirective: ROBOTS_DIRECTIVE,
    xRobotsTag: ROBOTS_DIRECTIVE,
    cacheControl: CACHE_CONTROL_DIRECTIVE,
  };
}

export function buildSafetyMeta() {
  return {
    ...buildLocalBoundaryMeta(),
    autoApplyBlocked: true,
    humanReviewRequired: true,
    aiDraftGuardApplied: true,
    liveColawAccessBlocked: true,
    liveColawSaveBlocked: true,
    noDraftPrefixBlocked: true,
    dispatchBlocked: true,
    signingBlocked: true,
    filingBlocked: true,
    paymentBlocked: true,
    paidIssuanceBlocked: true,
    autoLoginBlocked: true,
    deleteBlocked: true,
    printExecBlocked: true,
    colawCoreModified: false,
    existingPluginsModified: false,
  };
}

export function guardNoPeritiaAutoConnect({
  url = "",
  endpoint = "",
  autoConnect = false,
  sync = false,
  fetchRemote = false,
  action = "",
  params = undefined,
} = {}) {
  const candidate = String(url || endpoint || "").trim();
  if (candidate && REMOTE_URL_RE.test(candidate)) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `페리티아 실서비스/원격 URL 자동 연결은 금지된다(${candidate})`,
      { code: "PERITIA_AUTO_CONNECT_BLOCKED" },
    );
  }
  if (autoConnect || sync || fetchRemote) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      "페리티아 자동 연결·동기화·원격 가져오기는 전면 차단된다(명시적 로컬 파일 수동 선택만 허용)",
      { code: "PERITIA_AUTO_CONNECT_BLOCKED" },
    );
  }
  if (action && PERITIA_AUTO_KEY_RE.test(String(action).replace(/[_\-\s]/g, ""))) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `페리티아 자동 연결 동작(${action})은 금지된다`,
      { code: "PERITIA_AUTO_CONNECT_BLOCKED" },
    );
  }
  if (params && typeof params === "object") {
    const hit = scanKeys(params, PERITIA_AUTO_KEY_RE, "params");
    if (hit) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        `페리티아 자동 연결 파라미터(${hit})는 금지된다`,
        { code: "PERITIA_AUTO_CONNECT_BLOCKED" },
      );
    }
  }
  return { allowed: true };
}

export function guardNoExternalTransmission({
  target = "",
  url = "",
  endpoint = "",
  action = "",
  params = undefined,
} = {}) {
  const raw = String(target || url || endpoint || "").trim();
  if (raw && REMOTE_URL_RE.test(raw)) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `외부 원문 전송 대상 URL/프로토콜(${raw})은 전면 차단된다`,
      { code: "EXTERNAL_TRANSMISSION_BLOCKED" },
    );
  }
  if (action && EXTERNAL_TX_KEY_RE.test(String(action).replace(/[_\-\s]/g, ""))) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `외부 전송 동작(${action})은 전면 차단된다`,
      { code: "EXTERNAL_TRANSMISSION_BLOCKED" },
    );
  }
  if (params && typeof params === "object") {
    const hit = scanKeys(params, EXTERNAL_TX_KEY_RE, "params");
    if (hit) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        `외부 전송 파라미터(${hit})는 전면 차단된다`,
        { code: "EXTERNAL_TRANSMISSION_BLOCKED" },
      );
    }
    // Check string values for remote URLs inside transmission params
    const scanUrls = (obj, prefix) => {
      if (!obj || typeof obj !== "object") return null;
      if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) {
          const v = obj[i];
          if (typeof v === "string" && REMOTE_URL_RE.test(v.trim())) return `${prefix}[${i}]`;
          const hitUrl = scanUrls(v, `${prefix}[${i}]`);
          if (hitUrl) return hitUrl;
        }
        return null;
      }
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === "string" && /^(?:target|url|endpoint|destination|webhook|callback)/i.test(k) && REMOTE_URL_RE.test(v.trim())) {
          return `${prefix}.${k}`;
        }
        if (v && typeof v === "object") {
          const hitUrl = scanUrls(v, `${prefix}.${k}`);
          if (hitUrl) return hitUrl;
        }
      }
      return null;
    };
    const urlHit = scanUrls(params, "params");
    if (urlHit) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        `외부 전송 URL(${urlHit})은 전면 차단된다`,
        { code: "EXTERNAL_TRANSMISSION_BLOCKED" },
      );
    }
  }
  return { allowed: true };
}

export function guardNoSeoIndexing({
  targetPath = "",
  html = "",
  metadata = undefined,
  action = "",
  params = undefined,
} = {}) {
  const p = String(targetPath || "").trim();
  if (p && SEO_PATH_RE.test(p)) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `공개 웹·SEO 경로(${path.basename(p) || p})로의 로컬 병합·검토 산출물 출력은 금지된다`,
      { code: "SEO_USE_BLOCKED" },
    );
  }
  if (typeof html === "string" && html) {
    const robotsMatch = html.match(/<meta[^>]*name=["']robots["'][^>]*content=["']([^"']*)["']/i);
    if (robotsMatch && /\b(index|follow|all)\b/i.test(robotsMatch[1]) && !/\bnoindex\b/i.test(robotsMatch[1])) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        "검색 색인 허용 메타 태그(robots index/follow)는 금지된다",
        { code: "SEO_USE_BLOCKED" },
      );
    }
  }
  if (metadata && typeof metadata === "object") {
    const robotsVal = String(metadata.robots || metadata.xRobotsTag || "").toLowerCase();
    if (robotsVal && /\b(index|follow|all)\b/.test(robotsVal) && !/\bnoindex\b/.test(robotsVal)) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        `검색 색인 허용 메타데이터(robots=${robotsVal})는 금지된다`,
        { code: "SEO_USE_BLOCKED" },
      );
    }
    const metaHit = scanKeys(metadata, SEO_KEY_RE, "metadata");
    if (metaHit) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        `SEO 활용 메타데이터(${metaHit})는 금지된다`,
        { code: "SEO_USE_BLOCKED" },
      );
    }
  }
  if (action && SEO_KEY_RE.test(String(action).replace(/[_\-\s]/g, ""))) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `SEO 활용 동작(${action})은 금지된다`,
      { code: "SEO_USE_BLOCKED" },
    );
  }
  if (params && typeof params === "object") {
    const hit = scanKeys(params, SEO_KEY_RE, "params");
    if (hit) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        `SEO 활용 파라미터(${hit})는 금지된다`,
        { code: "SEO_USE_BLOCKED" },
      );
    }
  }
  return { allowed: true };
}

export function guardNoAutoApply({
  autoApply = false,
  applyDirectly = false,
  skipHumanReview = false,
  forceApply = false,
  writeColawLedger = false,
  params = undefined,
} = {}) {
  if (autoApply || applyDirectly || skipHumanReview || forceApply || writeColawLedger) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      "검토 결과 자동 반영·사람 검토 생략·코로 원장 직접 쓰기는 전면 차단된다",
      { code: "AUTO_APPLY_BLOCKED" },
    );
  }
  if (params && typeof params === "object") {
    const hit = scanKeys(params, AUTO_APPLY_KEY_RE, "params");
    if (hit) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        `자동 반영 파라미터(${hit})는 금지된다`,
        { code: "AUTO_APPLY_BLOCKED" },
      );
    }
  }
  return { allowed: true };
}

function stripStandaloneHexHashes(text) {
  return String(text || "").replace(/(?<![A-Za-z0-9])(?=[0-9a-fA-F]*[0-9])(?=[0-9a-fA-F]*[a-fA-F])[0-9a-fA-F]{32,128}(?![A-Za-z0-9])/g, " ");
}

function stripMaskedTokens(text) {
  return String(text || "")
    .replace(/\*{3,}-\*{3,}/g, " ")
    .replace(/\*{3}-\*{4}-\d{4}/g, " ")
    .replace(/[A-Za-z0-9._%+-]\*\*\*@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, " ");
}

export function guardNoLogPiiLeak(serializedOrObj, vaultSecrets = [], context = "로그/원장/출력") {
  const raw = typeof serializedOrObj === "string"
    ? serializedOrObj
    : JSON.stringify(serializedOrObj);

  if (Array.isArray(vaultSecrets)) {
    for (const sec of vaultSecrets) {
      if (typeof sec !== "string") continue;
      const trimmed = sec.trim();
      if ([...trimmed].length < 2) continue;
      if (raw.includes(trimmed)) {
        throw new ColawPeritiaImportError(
          "COLAW_DENIED",
          `${context}에 로컬 볼트 원문 식별정보 잔존이 감지되어 차단했다`,
          { code: "PII_LOG_LEAK_BLOCKED", context },
        );
      }
    }
  }

  const sanitized = stripMaskedTokens(stripStandaloneHexHashes(raw));
  if (RAW_RRN_RE.test(sanitized) || RAW_PHONE_RE.test(sanitized) || RAW_EMAIL_RE.test(sanitized)) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `${context}에 마스킹되지 않은 개인식별정보(주민번호/연락처/이메일)가 감지되어 차단했다`,
      { code: "PII_LOG_LEAK_BLOCKED", context },
    );
  }
  return { clean: true };
}

export function guardLocalOnlyFilePath(filePath, { allowWrite = false, label = "파일 경로" } = {}) {
  const raw = String(filePath || "").trim();
  if (!raw) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", `${label}가 비어 있다`);
  }
  if (REMOTE_URL_RE.test(raw)) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `${label}: 원격 URL(${raw}) 접근은 금지된다. 명시적인 로컬 파일 경로만 허용한다`,
      { code: "EXTERNAL_TRANSMISSION_BLOCKED" },
    );
  }
  if (allowWrite) {
    guardNoSeoIndexing({ targetPath: raw });
  }
  return raw;
}

export function guardOfficeAndCaseIsolation({
  expectedOfficeId = "",
  actualOfficeId = "",
  expectedCorpKey = "",
  actualCorpKey = "",
  expectedCaseRef = "",
  actualCaseRef = "",
  context = "페리티아 선택 가져오기",
} = {}) {
  if (expectedOfficeId && actualOfficeId) {
    try {
      meetingGuardOfficeIsolation({ expectedOfficeId, actualOfficeId, context });
    } catch (e) {
      throw new ColawPeritiaImportError("COLAW_DENIED", e.message.replace(/^COLAW_DENIED:\s*/, ""), {
        code: "OFFICE_ISOLATION_VIOLATION",
      });
    }
  }
  if (expectedCorpKey && actualCorpKey && String(expectedCorpKey).trim() !== String(actualCorpKey).trim()) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `타 법인 혼입 차단(${context}): 기대 corpKey=${expectedCorpKey}, 발견=${actualCorpKey}`,
      { code: "CROSS_CORP_CONTAMINATION" },
    );
  }
  if (expectedCaseRef && actualCaseRef && String(expectedCaseRef).trim() !== String(actualCaseRef).trim()) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `타 사건 혼입 차단(${context}): 기대 case_ref=${expectedCaseRef}, 발견=${actualCaseRef}`,
      { code: "CASE_REF_MISMATCH" },
    );
  }
  return { isolated: true };
}

export function guardNoLiveColawOrBypass(options = {}, rawInputs = {}) {
  try {
    guardNoDraftPrefixBypass(options, rawInputs);
    guardLiveColawSaveBlocked({ allowSave: options.allowSave, save: options.save });
  } catch (e) {
    throw new ColawPeritiaImportError("COLAW_DENIED", e.message.replace(/^COLAW_DENIED:\s*/, ""), {
      code: e.details?.code || "LIVE_COLAW_GUARD_VIOLATION",
    });
  }
  return { allowed: true };
}
