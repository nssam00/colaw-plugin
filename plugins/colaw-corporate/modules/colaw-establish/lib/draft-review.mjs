// Week 10 promoter-incorporation draft review module:
// Generates 7-document incorporation pack (foundation, articles, promoter minutes, inaugural board minutes,
// investigation report, shareholder register, registration application), verifies internal & external snapshot
// cross-consistency, enforces office/corp isolation, [AI초안] prefix, PII masking, and loopback/no-save boundaries.
import { ColawEstablishError, mask, maskString } from "./errors.mjs";
import {
  DRAFT_SAFETY_META,
  ESTABLISH_DISCLAIMER,
  guardBuiltinBrowserAction,
  isPlaceholderRrn,
  prepareEstablishDraft,
} from "./establish-draft.mjs";
import { runPreflight } from "./preflight.mjs";
import {
  buildDocumentPackFingerprint,
  buildEstablishIdempotencyKey,
  normalizeFirmKey,
  normalizeOfficeToken,
} from "./review-ledger.mjs";
import { DRAFT_PREFIX } from "./schema.mjs";

export const FORBIDDEN_REVIEW_FLAGS = Object.freeze([
  "save",
  "submit",
  "live",
  "print",
  "delete",
  "case-link",
  "client-register",
  "eform",
  "pay",
  "send",
  "login",
  "auto-save",
  "no-draft-prefix",
]);

const FORBIDDEN_REVIEW_PARAM_KEYS = new Set([
  "save",
  "autosave",
  "commit",
  "persist",
  "insert",
  "update",
  "upsert",
  "submit",
  "allowlive",
  "livecolaw",
  "live",
  "reallogin",
  "autologin",
  "login",
  "password",
  "eform",
  "efiling",
  "sign",
  "print",
  "allprint",
  "selectprint",
  "delete",
  "remove",
  "trash",
  "linkcase",
  "caselink",
  "registerclient",
  "clientregister",
  "contactclient",
  "pay",
  "paid",
  "charge",
  "wetax",
  "send",
  "sms",
  "fax",
  "mail",
  "notify",
  "pagefetch",
  "peritia",
]);

const TRAP_PATH_RE =
  /(\/establishManage\/(?:popupInsert|popupUpdate|ajaxInsert|ajaxUpdate)|ajaxLinkedCaseWithOtherService|linkedCase|establishContactClientLayer|\/clientManage\/|contactClient|client_join|popupDeleteEstablish|ajaxDeleteEstablish|delete|trash|remove|report\.colaw\.co\.kr|all_print|select_print|printExecute|eform|efiling|pay|cms|card|point|charge|wetax|sms|fax|mail|send|notify|\/login|logout)/i;

const RAW_RRN_CHECK_RE = /(?<!\d)\d{6}\s?-?\s?[1-8]\d{6}(?!\d)/;
const DIRECTOR_POSITIONS = new Set(["사내이사", "사외이사", "독립이사", "기타비상무이사"]);

export const ESTABLISH_SCOPE_BOUNDARY = Object.freeze({
  existingReused: Object.freeze([
    "NSM-14647: 1~6단계 위저드 자동입력(lib/steps.mjs, lib/ui.mjs, tools/create.mjs), 서류 목록 조회(tools/list-docs.mjs)",
    "NSM-14647: 앞단 입력 정규화·법적/세무 사전 검증(lib/preflight.mjs, lib/schema.mjs, lib/region-tax.mjs), pii-gateway 연동(lib/pii.mjs)",
    "NSM-17106: Windows 내장 브라우저 모드 누락 질문·미리보기·저장 직전 중단(lib/establish-draft.mjs)",
  ]),
  week10Added: Object.freeze([
    "7종 발기설립 초안 일체 구조화 산출물(기초사항·정관·발기인총회 의사록·창립 이사회 의사록·조사보고서·주주명부·설립등기 신청서)",
    "문서 일체 내부 8개 교차일치 검증(crossChecks) 및 외부/합성 스냅샷 변조 대조",
    "타 사무소(officeId/officeName)·타 법인(corpId/firmName) 중첩 혼입 격리 차단",
    "사무소별 격리 검토 원장(0600, 심볼릭 링크 거부) 및 재실행 멱등성·충돌 차단(est-v1-...)",
    "오프라인/로컬 합성 루프백 전용 `review` CLI 및 합성 서버 변조 검증",
  ]),
  liveScreenUnverified: true,
  liveVerificationNote:
    "이번 10주차(NSM-14127) 보완은 오프라인 Node.js와 로컬 루프백 합성 서버·표본 자료로만 검증했으며, 실제 colaw.co.kr 로그인·조회·저장·연동·결제·서명·제출·발송·실화면 확인은 수행하지 않았다.",
});

export const ESTABLISH_CLEANUP_GUIDE = Object.freeze({
  localArtifacts: Object.freeze([
    "검토 산출물(--output 지정 시 0600 파일): 검토 완료 후 `rm -f <output-file>`로 삭제한다.",
    "로컬 검토 원장(기본 `~/.local/state/orbit/colaw-establish/review-ledger-<officeId>.json`): 테스트 데이터 정리 시 `rm -f <ledger-file>`로 삭제한다.",
    "PII Gateway 세션 사용 시(선택): 작업 완료 후 해당 테스트 세션 인덱스 및 임시 vault/key 파일을 삭제한다.",
  ]),
  liveColawManualCleanup: Object.freeze([
    "플러그인은 모든 삭제 기능을 코드 레벨에서 차단하므로, 실코로에 `[AI초안]` 테스트 행이 있는 경우 사람이 직접 정리한다.",
    "1) 코로 로그인 → 서식작성 › 설립등기(`/documentManage/documentEstablishList`) 이동",
    "2) 상호가 `[AI초안]`으로 시작하는 테스트 행 열기",
    "3) 1단계 기초사항 하단 삭제(`#btn-del`) 클릭 및 확인 창 수락",
  ]),
});

const KNOWN_REGISTRY_OFFICES = [
  { sido: "경기도", gugun: "성남시", office: "수원지방법원 성남지원 등기과" },
  { sido: "경기도", gugun: "용인시", office: "수원지방법원 등기국" },
  { sido: "경기도", gugun: "수원시", office: "수원지방법원 등기국" },
  { sido: "서울특별시", gugun: "", office: "서울중앙지방법원 등기국" },
];

function inferRegistryOffice(sido, gugun, explicitRegistry = "") {
  if (explicitRegistry && String(explicitRegistry).trim()) return String(explicitRegistry).trim();
  const match = KNOWN_REGISTRY_OFFICES.find((r) => r.sido === sido && (!r.gugun || r.gugun === gugun));
  if (match) return match.office;
  return `${sido}${gugun ? ` ${gugun}` : ""} 관할등기소(실확인 필요)`;
}

function normKey(k) {
  return String(k || "").replace(/[_\-\s]/g, "").toLowerCase();
}

function isTruthyFlag(val) {
  if (val === true) return true;
  if (typeof val === "number") return val > 0;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    return Boolean(s && !["false", "0", "no", "off", "none", "null", "undefined", "never", "blocked"].includes(s));
  }
  return Boolean(val);
}

function scanForbiddenReviewParams(value, prefix = "input", seen = new WeakSet()) {
  if (!value || typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = scanForbiddenReviewParams(value[i], `${prefix}[${i}]`, seen);
      if (hit) return hit;
    }
    return null;
  }

  for (const [rawKey, rawVal] of Object.entries(value)) {
    const k = normKey(rawKey);
    const curPath = `${prefix}.${rawKey}`;
    if (FORBIDDEN_REVIEW_PARAM_KEYS.has(k) && isTruthyFlag(rawVal)) {
      return curPath;
    }
    if (k === "draftprefix" && rawVal === false) {
      return `${curPath}=false`;
    }
    if (rawVal && typeof rawVal === "object") {
      const nested = scanForbiddenReviewParams(rawVal, curPath, seen);
      if (nested) return nested;
    }
  }
  return null;
}

/**
 * Guard review requests against save/live/print/delete/eForm/payment/messaging flags,
 * nested forbidden parameters, and attempts to disable `[AI초안]`.
 */
export function guardReviewRequest(rawInput = {}, args = {}) {
  for (const flag of FORBIDDEN_REVIEW_FLAGS) {
    if (args[flag]) {
      if (flag === "no-draft-prefix") {
        throw new ColawEstablishError(
          "COLAW_DENIED",
          "`review` 초안 검토에서는 `[AI초안]` 표시를 끌 수 없다(--no-draft-prefix 차단).",
          { code: "DRAFT_PREFIX_REQUIRED" },
        );
      }
      throw new ColawEstablishError(
        "COLAW_DENIED",
        `초안 검토(` + "`review`" + `)에서 금지된 옵션이다: --${flag}`,
        { code: "REVIEW_ACTION_BLOCKED" },
      );
    }
  }

  if (rawInput && typeof rawInput === "object" && rawInput.draftPrefix === false) {
    throw new ColawEstablishError(
      "COLAW_DENIED",
      "`review` 초안 검토에서는 `[AI초안]` 표시(draftPrefix)를 끌 수 없다.",
      { code: "DRAFT_PREFIX_REQUIRED" },
    );
  }

  if (rawInput && typeof rawInput === "object") {
    const forbiddenPath = scanForbiddenReviewParams(rawInput, "input");
    if (forbiddenPath) {
      throw new ColawEstablishError(
        "COLAW_DENIED",
        `초안 검토 입력에 허용되지 않은 저장/실접속/위험 파라미터가 포함됨: ${forbiddenPath}`,
        { code: "REVIEW_ACTION_BLOCKED" },
      );
    }
  }

  guardBuiltinBrowserAction({ action: "preview", params: { draftOnly: true, stopBeforeSave: true } });
  return { allowed: true };
}

/**
 * Allow ONLY local loopback HTTP URLs without save/danger trap paths.
 * Blocks `https://colaw.co.kr`, external origins, `file://`, and non-loopback IPs.
 */
export function guardSyntheticLoopbackUrl(urlStr) {
  let parsed;
  try {
    parsed = new URL(String(urlStr || "").trim());
  } catch {
    throw new ColawEstablishError("COLAW_DENIED", `유효하지 않은 합성 URL: ${urlStr}`, {
      code: "LIVE_ACCESS_BLOCKED",
    });
  }

  if (parsed.protocol !== "http:") {
    throw new ColawEstablishError(
      "COLAW_DENIED",
      `로컬 합성 루프백(http://127.0.0.1|localhost) 외 프로토콜 차단: ${parsed.protocol}`,
      { code: "LIVE_ACCESS_BLOCKED" },
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(host)) {
    throw new ColawEstablishError(
      "COLAW_DENIED",
      `실서비스·외부 호스트 접속 차단(로컬 루프백만 허용): ${host}`,
      { code: "LIVE_ACCESS_BLOCKED" },
    );
  }

  if (TRAP_PATH_RE.test(parsed.pathname) || TRAP_PATH_RE.test(parsed.search)) {
    throw new ColawEstablishError(
      "COLAW_DENIED",
      `합성 URL에 저장·위험 트랩 경로가 포함되어 차단한다: ${parsed.pathname}`,
      { code: "SAVE_TRAP_BLOCKED" },
    );
  }

  return parsed;
}

const SKIP_FIRM_SCAN_KEYS = new Set(["agent", "investigator", "notary", "documentSnapshots", "syntheticSnapshot"]);

function scanNestedScopeConflicts(value, expected, pathPrefix = "input", { checkFirm = true, seen = new WeakSet() } = {}) {
  if (!value || typeof value !== "object") return;
  if (seen.has(value)) return;
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      scanNestedScopeConflicts(value[i], expected, `${pathPrefix}[${i}]`, { checkFirm, seen });
    }
    return;
  }

  for (const [k, v] of Object.entries(value)) {
    const curPath = `${pathPrefix}.${k}`;
    if (k === "officeId" && v !== undefined && v !== null && String(v).trim()) {
      if (expected.officeIdNorm && normalizeOfficeToken(v) !== expected.officeIdNorm) {
        throw new ColawEstablishError(
          "COLAW_DENIED",
          `타 사무소 혼입 차단(${curPath}): 기대=${expected.officeId}, 실제=${String(v).trim()}`,
          { code: "OFFICE_ISOLATION_VIOLATION" },
        );
      }
    }
    if (k === "officeName" && v !== undefined && v !== null && String(v).trim()) {
      if (expected.officeNameNorm && normalizeOfficeToken(v) !== expected.officeNameNorm) {
        throw new ColawEstablishError(
          "COLAW_DENIED",
          `타 사무소명 혼입 차단(${curPath}): 기대=${expected.officeName}, 실제=${String(v).trim()}`,
          { code: "OFFICE_ISOLATION_VIOLATION" },
        );
      }
    }
    if (k === "corpId" && v !== undefined && v !== null && String(v).trim()) {
      if (expected.corpIdNorm && normalizeOfficeToken(v) !== expected.corpIdNorm) {
        throw new ColawEstablishError(
          "COLAW_DENIED",
          `타 법인 ID 혼입 차단(${curPath}): 기대=${expected.corpId}, 실제=${String(v).trim()}`,
          { code: "CORP_ISOLATION_VIOLATION" },
        );
      }
    }
    if (
      checkFirm &&
      (k === "firmName" || k === "corporationName" || k === "targetFirmName") &&
      v !== undefined &&
      v !== null &&
      String(v).trim()
    ) {
      if (expected.firmKey && normalizeFirmKey(v) !== expected.firmKey) {
        throw new ColawEstablishError(
          "COLAW_DENIED",
          `타 법인 상호 혼입 차단(${curPath}): 기대=${expected.firmNameRaw}, 실제=${String(v).trim()}`,
          { code: "CORP_ISOLATION_VIOLATION" },
        );
      }
    }

    if (v && typeof v === "object") {
      if (k === "documentSnapshots" || k === "syntheticSnapshot") {
        // Check officeId/officeName/corpId inside snapshots strictly; firmName differences inside snapshots
        // are reported as CROSS_FIRM_NAME_MISMATCH by compareWithExternalSnapshots.
        scanNestedScopeConflicts(v, expected, curPath, { checkFirm: false, seen });
      } else if (SKIP_FIRM_SCAN_KEYS.has(k)) {
        scanNestedScopeConflicts(v, expected, curPath, { checkFirm: false, seen });
      } else {
        scanNestedScopeConflicts(v, expected, curPath, { checkFirm, seen });
      }
    }
  }
}

/**
 * Enforce office and corporation isolation across top-level fields, CLI overrides, nested source docs, and snapshots.
 */
export function guardScopeIsolation(rawInput = {}, args = {}, { syntheticSnapshot = null, requireOfficeId = true } = {}) {
  const inputOfficeId = String(rawInput?.officeId ?? rawInput?.meta?.officeId ?? "").trim();
  const inputOfficeName = String(rawInput?.officeName ?? rawInput?.meta?.officeName ?? "").trim();
  const inputCorpId = String(rawInput?.corpId ?? rawInput?.meta?.corpId ?? "").trim();
  const inputTargetFirm = String(
    rawInput?.targetFirmName ?? rawInput?.meta?.targetFirmName ?? rawInput?.foundation?.firmName ?? "",
  ).trim();

  const officeId = String(args["office-id"] || inputOfficeId || "").trim();
  const officeName = String(args["office-name"] || inputOfficeName || "").trim();
  const corpId = String(args["corp-id"] || inputCorpId || "").trim();

  if (requireOfficeId && !officeId) {
    throw new ColawEstablishError(
      "COLAW_BAD_INPUT",
      "사무소 격리 검증을 위해 officeId(입력 JSON 또는 --office-id)가 필요하다.",
      { code: "OFFICE_ID_REQUIRED" },
    );
  }

  const expected = {
    officeId,
    officeIdNorm: normalizeOfficeToken(officeId),
    officeName,
    officeNameNorm: normalizeOfficeToken(officeName),
    corpId,
    corpIdNorm: normalizeOfficeToken(corpId),
    firmNameRaw: inputTargetFirm,
    firmKey: normalizeFirmKey(inputTargetFirm),
  };

  scanNestedScopeConflicts(rawInput, expected, "input", { checkFirm: true });
  if (syntheticSnapshot && typeof syntheticSnapshot === "object") {
    scanNestedScopeConflicts(syntheticSnapshot, expected, "syntheticSnapshot", { checkFirm: false });
  }

  return {
    officeId,
    officeName,
    corpId,
    caseRef: String(rawInput?.caseRef ?? rawInput?.meta?.caseRef ?? "").trim(),
    normalizedFirmKey: expected.firmKey,
  };
}

/**
 * Compute registration license tax, local education tax, and registration application fee.
 * Matches scripts/desktop-qa/fixtures/colaw-establish-synthetic.json expected values.
 */
export function computeEstablishTaxEstimate({ capitalTotal, heavyTax = false, submitMethod = "electronic" } = {}) {
  const cap = Number(capitalTotal);
  if (!Number.isFinite(cap) || cap <= 0) {
    return null;
  }
  const baseTax = Math.max(Math.floor(cap * 0.004), 112_500);
  const registrationLicenseTax = heavyTax ? baseTax * 3 : baseTax;
  const localEducationTax = Math.floor(registrationLicenseTax * 0.2);
  const method = String(submitMethod || "electronic").trim().toLowerCase();
  const applicationFee = method === "paper" ? 30_000 : method === "eform" ? 25_000 : 20_000;
  const totalTax = registrationLicenseTax + localEducationTax + applicationFee;

  return {
    taxBase: cap,
    baseTax,
    heavyTaxApplied: Boolean(heavyTax),
    registrationLicenseTax,
    localEducationTax,
    applicationFee,
    submitMethod: method,
    totalTax,
  };
}

function meetingSortKey(m) {
  if (!m || !m.startDate) return "";
  return `${m.startDate} ${String(m.startHour ?? "00").padStart(2, "0")}:${String(m.startMinute ?? "00").padStart(2, "0")}`;
}

function meetingEndSortKey(m) {
  if (!m || !m.endDate) return "";
  return `${m.endDate} ${String(m.endHour ?? "00").padStart(2, "0")}:${String(m.endMinute ?? "00").padStart(2, "0")}`;
}

function formatMeetingLabel(m) {
  if (!m) return "";
  return `${m.startDate} ${m.startHour}:${m.startMinute} ~ ${m.endDate} ${m.endHour}:${m.endMinute}`;
}

function parsePositiveIntAmount(raw) {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? raw : NaN;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return NaN;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : NaN;
  }
  return NaN;
}

/**
 * Strictly validate promoterPayments when provided:
 * - rejects non-array, empty array (missing all promoters), non-object items, invalid amounts
 * - rejects ambiguous homonyms unless disambiguated by executiveIndex / promoterIndex
 * - rejects duplicate submissions for the same promoter, missing promoters, unknown promoters,
 *   per-promoter subscription-amount mismatches, and total capital mismatch.
 * When omitted/undefined/null, keeps backwards compatibility and reports unverified status.
 */
function validatePromoterPayments(rawInput, normalized) {
  const errors = [];
  const warnings = [];
  const hasPromoterPayments = Boolean(
    rawInput &&
      Object.prototype.hasOwnProperty.call(rawInput, "promoterPayments") &&
      rawInput.promoterPayments !== undefined &&
      rawInput.promoterPayments !== null,
  );

  if (!hasPromoterPayments) {
    warnings.push({
      code: "PROMOTER_PAYMENTS_NOT_PROVIDED",
      field: "promoterPayments",
      message:
        "발기인별 실제 납입 내역(promoterPayments)이 제공되지 않아 인수가액 기준 초안으로만 작성되었다. 실제 주금납입(잔고증명서/주금납입보관증명서) 증빙 대조가 필요하다.",
    });
    return {
      errors,
      warnings,
      paymentVerified: false,
      paymentVerificationStatus: "unverified_not_provided",
    };
  }

  const b = normalized.baseitem;
  const execs = normalized.executives || [];
  const promoters = [];
  let pIdx = 0;
  for (let eIdx = 0; eIdx < execs.length; eIdx++) {
    const e = execs[eIdx];
    if (e.sponsorRole === "발기인(청약인)아님") continue;
    const shareSum =
      Number(e.shares?.common || 0) +
      Number(e.shares?.preferred || 0) +
      Number(e.shares?.etc || 0);
    promoters.push({
      execIndex: eIdx,
      promoterIndex: pIdx,
      name: String(e.name ?? "").trim(),
      shareSum,
      expectedAmount: shareSum * Number(b.parValue || 0),
    });
    pIdx += 1;
  }

  if (!Array.isArray(rawInput.promoterPayments)) {
    errors.push({
      code: "PROMOTER_PAYMENTS_INVALID",
      field: "promoterPayments",
      message: "promoterPayments는 배열이어야 한다.",
    });
    return {
      errors,
      warnings,
      paymentVerified: false,
      paymentVerificationStatus: "verification_failed",
    };
  }

  if (rawInput.promoterPayments.length === 0) {
    for (const p of promoters) {
      errors.push({
        code: "PROMOTER_PAYMENT_MISSING",
        field: "promoterPayments",
        message: `발기인 '${p.name}'(promoterIndex=${p.promoterIndex}, 인수금액 ${p.expectedAmount}원)의 납입 내역이 누락되었다.`,
      });
    }
    return {
      errors,
      warnings,
      paymentVerified: false,
      paymentVerificationStatus: "verification_failed",
    };
  }

  const matchedPromoterIndices = new Set();
  let paidSum = 0;

  for (let i = 0; i < rawInput.promoterPayments.length; i++) {
    const pp = rawInput.promoterPayments[i];
    const itemField = `promoterPayments[${i}]`;
    if (!pp || typeof pp !== "object" || Array.isArray(pp)) {
      errors.push({
        code: "PROMOTER_PAYMENT_INVALID",
        field: itemField,
        message: `${itemField}: 납입 내역 항목은 객체여야 한다.`,
      });
      continue;
    }

    const pname = String(pp.name ?? "").trim();
    const paidAmount = parsePositiveIntAmount(pp.paidAmount);
    if (Number.isFinite(paidAmount)) {
      paidSum += paidAmount;
    }

    const hasExecIdx = pp.executiveIndex !== undefined && pp.executiveIndex !== null;
    const hasPromIdx = pp.promoterIndex !== undefined && pp.promoterIndex !== null;
    let target = null;

    if (hasExecIdx || hasPromIdx) {
      const byExec = hasExecIdx
        ? (typeof pp.executiveIndex === "number" && Number.isInteger(pp.executiveIndex)
            ? promoters.find((p) => p.execIndex === pp.executiveIndex) || null
            : null)
        : undefined;
      const byProm = hasPromIdx
        ? (typeof pp.promoterIndex === "number" && Number.isInteger(pp.promoterIndex)
            ? promoters.find((p) => p.promoterIndex === pp.promoterIndex) || null
            : null)
        : undefined;

      if (hasExecIdx && !byExec) {
        errors.push({
          code: "PROMOTER_PAYMENT_UNKNOWN_PROMOTER",
          field: itemField,
          message: `${itemField}: executiveIndex(${pp.executiveIndex})에 해당하는 발기인을 찾을 수 없다.`,
        });
        continue;
      }
      if (hasPromIdx && !byProm) {
        errors.push({
          code: "PROMOTER_PAYMENT_UNKNOWN_PROMOTER",
          field: itemField,
          message: `${itemField}: promoterIndex(${pp.promoterIndex})에 해당하는 발기인을 찾을 수 없다.`,
        });
        continue;
      }
      if (byExec && byProm && byExec.promoterIndex !== byProm.promoterIndex) {
        errors.push({
          code: "PROMOTER_PAYMENT_UNKNOWN_PROMOTER",
          field: itemField,
          message: `${itemField}: executiveIndex(${pp.executiveIndex})와 promoterIndex(${pp.promoterIndex})가 서로 다른 발기인을 가리킨다.`,
        });
        continue;
      }
      target = byProm || byExec;
      if (pname && pname !== target.name) {
        errors.push({
          code: "PROMOTER_PAYMENT_UNKNOWN_PROMOTER",
          field: itemField,
          message: `${itemField}: 지정한 발기인 이름('${pname}')과 인덱스(${target.promoterIndex}) 대상('${target.name}')이 일치하지 않는다.`,
        });
        continue;
      }
    } else {
      const matches = promoters.filter((p) => p.name === pname);
      if (matches.length === 0) {
        errors.push({
          code: "PROMOTER_PAYMENT_UNKNOWN_PROMOTER",
          field: itemField,
          message: `${itemField}: 납입 내역의 발기인('${pname}')을 임원·발기인 목록에서 찾을 수 없다.`,
        });
        continue;
      }
      if (matches.length > 1) {
        errors.push({
          code: "PROMOTER_PAYMENT_AMBIGUOUS_NAME",
          field: itemField,
          message: `${itemField}: 동명이인 발기인('${pname}')이 ${matches.length}명 존재해 이름만으로 납입 내역을 특정할 수 없다. executiveIndex 또는 promoterIndex를 지정해야 한다.`,
        });
        continue;
      }
      target = matches[0];
    }

    if (matchedPromoterIndices.has(target.promoterIndex)) {
      errors.push({
        code: "PROMOTER_PAYMENT_DUPLICATE",
        field: itemField,
        message: `${itemField}: 발기인 '${target.name}'(promoterIndex=${target.promoterIndex})의 납입 내역이 중복 제출되었다.`,
      });
    } else {
      matchedPromoterIndices.add(target.promoterIndex);
    }

    if (!Number.isFinite(paidAmount) || paidAmount !== target.expectedAmount) {
      errors.push({
        code: "PROMOTER_PAYMENT_AMOUNT_MISMATCH",
        field: itemField,
        message: `${itemField}: 발기인 '${target.name}' 납입금액(${String(pp.paidAmount ?? "")})과 인수주식가액(${target.shareSum}주 × ${b.parValue}원 = ${target.expectedAmount}원)이 불일치한다.`,
      });
    }
  }

  for (const p of promoters) {
    if (!matchedPromoterIndices.has(p.promoterIndex)) {
      errors.push({
        code: "PROMOTER_PAYMENT_MISSING",
        field: "promoterPayments",
        message: `발기인 '${p.name}'(promoterIndex=${p.promoterIndex}, 인수금액 ${p.expectedAmount}원)의 납입 내역이 누락되었다.`,
      });
    }
  }

  if (b.capitalTotal !== null && paidSum !== b.capitalTotal) {
    errors.push({
      code: "CAPITAL_AMOUNT_MISMATCH",
      field: "promoterPayments",
      message: `발기인 납입금액 합계(${paidSum})가 자본총액(${b.capitalTotal})과 일치하지 않는다.`,
    });
  }

  const ok = errors.length === 0;
  return {
    errors,
    warnings,
    paymentVerified: ok,
    paymentVerificationStatus: ok ? "verified_against_promoter_payments" : "verification_failed",
  };
}

function validateStrictReviewRules(rawInput, normalized, preflight) {
  const errors = [];
  if (!normalized) return errors;

  const f = normalized.foundation;
  const b = normalized.baseitem;
  const a = normalized.articles;
  const execs = normalized.executives || [];

  if (f.establishForm !== "promoter") {
    errors.push({
      code: "UNSUPPORTED_ESTABLISH_FORM",
      field: "foundation.establishForm",
      message: "10주차 초안 검토는 발기설립(promoter) 전용이다.",
    });
  }

  // Chronology checks (promoted from warning to strict error for review)
  if (a.paymentCompleteDate && a.generalMeeting?.endDate && a.paymentCompleteDate > a.generalMeeting.endDate) {
    errors.push({
      code: "DATE_ORDER_MISMATCH",
      field: "articles.paymentCompleteDate",
      message: `주금납입 완료일(${a.paymentCompleteDate})이 발기인총회 종료일(${a.generalMeeting.endDate})보다 늦다.`,
    });
  }

  if (a.boardMeeting && a.generalMeeting) {
    const gmEnd = meetingEndSortKey(a.generalMeeting);
    const bmStart = meetingSortKey(a.boardMeeting);
    if (bmStart < gmEnd) {
      errors.push({
        code: "BOARD_BEFORE_GENERAL_MEETING",
        field: "articles.boardMeeting",
        message: `창립 이사회 시작 일시(${bmStart})가 발기인총회 종료 일시(${gmEnd})보다 빠르다.`,
      });
    }
  }

  if (a.notary && a.notaryDate) {
    if (a.paymentCompleteDate && a.notaryDate > a.paymentCompleteDate) {
      errors.push({
        code: "NOTARY_DATE_ORDER_MISMATCH",
        field: "articles.notaryDate",
        message: `정관 공증일(${a.notaryDate})이 주금납입 완료일(${a.paymentCompleteDate})보다 늦다.`,
      });
    }
    if (a.generalMeeting?.endDate && a.notaryDate > a.generalMeeting.endDate) {
      errors.push({
        code: "NOTARY_DATE_ORDER_MISMATCH",
        field: "articles.notaryDate",
        message: `정관 공증일(${a.notaryDate})이 발기인총회 종료일(${a.generalMeeting.endDate})보다 늦다.`,
      });
    }
  }

  // Board governance vs boardMeeting requirement/conflict
  const directorCount = execs.filter((e) => DIRECTOR_POSITIONS.has(e.position)).length;
  const boardRequired = directorCount >= 3 || f.capitalScale !== "under10eok_max2";
  if (boardRequired && !a.boardMeeting) {
    errors.push({
      code: "BOARD_MEETING_REQUIRED",
      field: "articles.boardMeeting",
      message: `이사 ${directorCount}인(이사회 구성) 발기설립에서는 창립 이사회 의사록 일시(articles.boardMeeting)가 필수이다.`,
    });
  }
  if (!boardRequired && a.boardMeeting) {
    errors.push({
      code: "BOARD_MEETING_CONFLICT_SMALL_CORP",
      field: "articles.boardMeeting",
      message: "이사 1~2인 소규모 회사(이사회 미구성)에는 창립 이사회 의사록 일시를 지정할 수 없다.",
    });
  }

  if (rawInput?.expectedAmounts && typeof rawInput.expectedAmounts === "object") {
    const expCap = rawInput.expectedAmounts.capitalTotal;
    if (expCap !== undefined && expCap !== null && Number(expCap) !== b.capitalTotal) {
      errors.push({
        code: "CAPITAL_AMOUNT_MISMATCH",
        field: "expectedAmounts.capitalTotal",
        message: `기대 자본총액(${expCap})과 계산된 자본총액(${b.capitalTotal})이 일치하지 않는다.`,
      });
    }
  }

  // Ensure preflight had no lingering schema failure
  if (!preflight.ok) {
    // Already reported via preflight.errors
  }

  return errors;
}

function maskMemberForDoc(e, parValue, totalIssuedShares, isPlaceholder = false) {
  const shares = e.shares
    ? {
        common: Number(e.shares.common || 0),
        preferred: Number(e.shares.preferred || 0),
        etc: Number(e.shares.etc || 0),
      }
    : { common: 0, preferred: 0, etc: 0 };
  const totalShares = shares.common + shares.preferred + shares.etc;
  const amount = parValue > 0 ? totalShares * parValue : 0;
  const ratioPct = totalIssuedShares > 0 ? Number(((totalShares / totalIssuedShares) * 100).toFixed(2)) : 0;
  const idMasked = isPlaceholder
    ? "******-******* (로컬 보안 입력 예정)"
    : e.idType === "birth"
      ? maskString(e.birthDate || "", "birthDate")
      : "******-*******";

  return {
    sponsorRole: e.sponsorRole,
    position: e.position,
    name: maskString(e.name || ""),
    romanName: e.romanName || "",
    idType: e.idType || "rrn",
    idMasked,
    citizenship: e.citizenship || "내국인",
    address: maskString(e.address || ""),
    hasRepresentation: Boolean(e.hasRepresentation),
    jointRepresentation: Boolean(e.jointRepresentation),
    shares,
    totalShares,
    amount,
    ratioPct,
  };
}

function buildAttachDocsChecklist(normalized) {
  const f = normalized.foundation;
  const a = normalized.articles;
  const execs = normalized.executives || [];
  const directors = execs.filter((e) => DIRECTOR_POSITIONS.has(e.position));
  const boardConstituted = directors.length >= 3 || f.capitalScale !== "under10eok_max2";

  const defaults = [
    { name: "설립등기 신청서", count: 1 },
    { name: a.notary ? "정관 (공증필)" : "정관 (발기인 기명날인)", count: 1 },
    { name: "발기인총회 의사록", count: 1 },
    ...(boardConstituted ? [{ name: "창립 이사회 의사록", count: 1 }] : []),
    { name: "설립경과 조사보고서", count: 1 },
    { name: "주식발행사항 동의서", count: 1 },
    { name: "주주명부", count: 1 },
    { name: a.balanceCertificate ? "잔고증명서" : "주금납입보관증명서", count: 1 },
    { name: "임원 취임승낙서 (인감증명서/신분증 첨부)", count: execs.length },
    { name: "인감신고서 및 인감대지", count: Math.max(1, directors.filter((d) => d.hasRepresentation).length) },
    { name: "등록면허세 영수필확인서", count: 1 },
    ...(f.agent && !f.agent.sameAsCompany ? [{ name: "위임장", count: 1 }] : []),
  ];

  if (Array.isArray(normalized.tax?.attachDocs) && normalized.tax.attachDocs.length > 0) {
    return normalized.tax.attachDocs.map((d) => ({ name: maskString(d.name), count: Number(d.count || 1) }));
  }
  return defaults;
}

/**
 * Build the 7-document promoter-incorporation draft pack (all masked, `[AI초안]` prefixed, saved: false).
 */
export function buildEstablishDocumentPack({
  scope,
  normalized,
  taxEstimate,
  placeholderIndices = new Set(),
  paymentVerified = false,
  paymentVerificationStatus = "unverified_not_provided",
}) {
  const f = normalized.foundation;
  const b = normalized.baseitem;
  const o = normalized.object;
  const a = normalized.articles;
  const execs = normalized.executives || [];
  const registryOffice = inferRegistryOffice(f.sido, f.gugun, b.registry);

  const memberDocs = execs.map((e, i) =>
    maskMemberForDoc(e, b.parValue, b.totalIssuedShares, placeholderIndices.has(i)),
  );
  const promoters = memberDocs.filter((m) => m.sponsorRole !== "발기인(청약인)아님");
  const directors = memberDocs.filter((m) => DIRECTOR_POSITIONS.has(m.position));
  const repDirectors = directors.filter((m) => m.hasRepresentation);
  const auditors = memberDocs.filter((m) => m.position === "감사");
  const boardConstituted = directors.length >= 3 || f.capitalScale !== "under10eok_max2";
  const nonPromoterOfficers = memberDocs.filter(
    (m) => m.sponsorRole === "발기인(청약인)아님" && (DIRECTOR_POSITIONS.has(m.position) || m.position === "감사"),
  );

  const commonHeader = {
    draftOnly: true,
    saved: false,
    stopPoint: "STOP_BEFORE_SAVE",
    draftPrefix: DRAFT_PREFIX,
    officeId: scope.officeId,
    caseRef: scope.caseRef,
    corpId: scope.corpId,
    corporationName: f.corporationName,
  };

  const attachDocs = buildAttachDocsChecklist(normalized);
  const totalPromoterShares = promoters.reduce((acc, p) => acc + p.totalShares, 0);
  const totalPromoterAmount = promoters.reduce((acc, p) => acc + p.amount, 0);

  const foundationSummary = {
    ...commonHeader,
    docType: "foundation_summary",
    title: `${DRAFT_PREFIX} 주식회사 설립등기 기초사항 초안`,
    status: "drafted",
    firmStyle: f.firmStyle,
    firmName: f.firmName,
    romanName: b.romanName || "",
    sido: f.sido,
    gugun: f.gugun,
    officeAddress: b.officeAddress,
    registryOffice,
    establishForm: f.establishForm,
    capitalScale: f.capitalScale,
    auditSystem: f.auditSystem,
    executiveOfficer: f.executiveOfficer,
    representativeType: f.representativeType,
    stockIssueMethod: f.stockIssueMethod,
    publicMethod: b.publicMethod,
    parValue: b.parValue,
    totalAuthorizedShares: b.totalAuthorizedShares,
    commonShares: b.commonShares,
    preferredShares: b.preferredShares,
    etcShares: b.etcShares,
    totalIssuedShares: b.totalIssuedShares,
    capitalTotal: b.capitalTotal,
    heavyTax: Boolean(normalized.tax?.heavyTax),
    agent: f.agent.sameAsCompany
      ? { sameAsCompany: true }
      : {
          sameAsCompany: false,
          type: f.agent.type,
          name: maskString(f.agent.name || ""),
          tel: maskString(f.agent.tel || "", "tel"),
          email: maskString(f.agent.email || "", "email"),
          address: maskString(f.agent.address || ""),
        },
  };

  const articlesOfIncorporation = {
    ...commonHeader,
    docType: "articles_of_incorporation",
    title: `${DRAFT_PREFIX} 정관 초안`,
    status: "drafted",
    notaryRequired: Boolean(a.notary),
    notaryOffice: a.notary ? a.notaryOffice : "",
    notaryDate: a.notary ? a.notaryDate : "",
    articles: [
      { article: "제1조 (상호)", text: `이 회사는 ${f.corporationName}이라 한다.${b.romanName ? ` 영문으로는 ${b.romanName}로 표기한다.` : ""}` },
      { article: "제2조 (목적)", text: o.items.join(" / "), itemCount: o.items.length },
      { article: "제3조 (본점의 소재지)", text: `이 회사의 본점은 ${b.officeAddress}에 둔다.` },
      { article: "제4조 (공고방법)", text: b.publicMethod },
      { article: "제5조 (발행할 주식의 총수)", text: `총 ${b.totalAuthorizedShares.toLocaleString("ko-KR")}주` },
      { article: "제6조 (1주의 금액)", text: `${b.parValue.toLocaleString("ko-KR")}원` },
      {
        article: "제7조 (설립 시 발행하는 주식의 총수 및 자본금)",
        text: `보통주 ${b.commonShares.toLocaleString("ko-KR")}주, 우선주 ${b.preferredShares.toLocaleString("ko-KR")}주, 기타주 ${b.etcShares.toLocaleString("ko-KR")}주 (합계 ${b.totalIssuedShares.toLocaleString("ko-KR")}주, 자본금 ${(b.capitalTotal || 0).toLocaleString("ko-KR")}원)`,
      },
      { article: "제8조 (임원 및 감사제도)", text: `이사 ${directors.length}인, 감사 ${auditors.length}인 (${f.auditSystem}), 집행임원: ${f.executiveOfficer ? "도입" : "미도입"}` },
      { article: "제9조 (사업연도 및 결산기)", text: `매년 ${a.settlementMonth}월 말일 결산` },
    ],
    parValue: b.parValue,
    totalAuthorizedShares: b.totalAuthorizedShares,
    totalIssuedShares: b.totalIssuedShares,
    capitalTotal: b.capitalTotal,
    settlementMonth: a.settlementMonth,
    officeAddress: b.officeAddress,
    addendumPromoters: promoters,
  };

  const promotersMeetingMinutes = {
    ...commonHeader,
    docType: "promoters_meeting_minutes",
    title: `${DRAFT_PREFIX} 발기인총회 의사록 초안`,
    status: "drafted",
    meetingDate: a.generalMeeting.startDate,
    meetingPeriod: formatMeetingLabel(a.generalMeeting),
    officeAddress: b.officeAddress,
    parValue: b.parValue,
    totalIssuedShares: b.totalIssuedShares,
    totalAuthorizedShares: b.totalAuthorizedShares,
    capitalTotal: b.capitalTotal,
    attendees: promoters,
    agendas: [
      { no: 1, title: "제1호 의안: 정관 승인의 건", resolution: "발기인 전원 찬성으로 원안 가결" },
      { no: 2, title: "제2호 의안: 주식발행사항 및 자본금 확정의 건", resolution: `발행주식 ${b.totalIssuedShares.toLocaleString("ko-KR")}주(1주 ${b.parValue.toLocaleString("ko-KR")}원, 자본금 ${(b.capitalTotal || 0).toLocaleString("ko-KR")}원) 전원 찬성 가결` },
      { no: 3, title: "제3호 의안: 초대 이사 및 감사 선임의 건", resolution: `이사 ${directors.length}인·감사 ${auditors.length}인 선임 가결` },
      { no: 4, title: "제4호 의안: 본점 설치장소 결정의 건", resolution: `${b.officeAddress}로 결정 가결` },
    ],
    appointedOfficers: memberDocs.filter((m) => DIRECTOR_POSITIONS.has(m.position) || m.position === "감사"),
  };

  const inauguralBoardMinutes = boardConstituted
    ? {
        ...commonHeader,
        docType: "inaugural_board_minutes",
        title: `${DRAFT_PREFIX} 창립 이사회 의사록 초안`,
        status: "drafted",
        applicable: true,
        meetingDate: a.boardMeeting.startDate,
        meetingPeriod: formatMeetingLabel(a.boardMeeting),
        officeAddress: b.officeAddress,
        attendees: [...directors, ...auditors],
        representativeDirectors: repDirectors,
        agendas: [
          {
            no: 1,
            title: "제1호 의안: 대표이사 선임의 건",
            resolution: `대표권 보유 이사(${repDirectors.map((r) => r.name).join(", ")}) 선임 및 취임승낙 확인`,
          },
          { no: 2, title: "제2호 의안: 본점 상세 소재지 확정의 건", resolution: `${b.officeAddress} 확정 가결` },
        ],
      }
    : {
        ...commonHeader,
        docType: "inaugural_board_minutes",
        title: `${DRAFT_PREFIX} 창립 이사회 의사록 (해당없음)`,
        status: "not_applicable",
        applicable: false,
        reason: `이사 ${directors.length}인 소규모 회사(이사회 미구성)이므로 창립 이사회 의사록 작성 대상이 아니다.`,
        representativeDirectors: repDirectors,
      };

  const investigationReport = {
    ...commonHeader,
    docType: "investigation_report",
    title: `${DRAFT_PREFIX} 설립경과 조사보고서 초안`,
    status: "drafted",
    investigatorType: a.investigator.type,
    reporters:
      a.investigator.type === "notary"
        ? [{ name: maskString(a.investigator.notaryName || ""), role: "공증인", address: maskString(a.investigator.notaryAddress || "") }]
        : nonPromoterOfficers.map((m) => ({ name: m.name, role: m.position, sponsorRole: m.sponsorRole })),
    paymentBank: a.paymentBank,
    paymentBranch: a.paymentBranch,
    paymentCompleteDate: a.paymentCompleteDate,
    balanceCertificate: Boolean(a.balanceCertificate),
    paymentVerified: Boolean(paymentVerified),
    paymentVerificationStatus,
    totalIssuedShares: b.totalIssuedShares,
    capitalTotal: b.capitalTotal,
    findings: [
      `발행주식 총수 ${b.totalIssuedShares.toLocaleString("ko-KR")}주가 발기인 전원에게 인수됨을 확인함`,
      paymentVerified
        ? `${a.paymentBank} ${a.paymentBranch}에 ${a.paymentCompleteDate} 기준 자본금 ${(b.capitalTotal || 0).toLocaleString("ko-KR")}원 발기인별 납입 내역 대조 완료(${a.balanceCertificate ? "잔고증명서 대체 예정" : "주금납입보관증명서 예정"})`
        : `${a.paymentBank} ${a.paymentBranch} / ${a.paymentCompleteDate} 기준 자본금 ${(b.capitalTotal || 0).toLocaleString("ko-KR")}원 납입 예정·신고 기재(${a.balanceCertificate ? "잔고증명서 대체" : "주금납입보관증명서"} — 발기인별 실제 납입 내역 미제공으로 미검증, 실증빙 대조 필요)`,
    ],
  };

  const shareholderRegister = {
    ...commonHeader,
    docType: "shareholder_register",
    title: `${DRAFT_PREFIX} 주주명부 및 주식발행사항 동의서 초안`,
    status: "drafted",
    parValue: b.parValue,
    totalAuthorizedShares: b.totalAuthorizedShares,
    totalIssuedShares: totalPromoterShares,
    capitalTotal: totalPromoterAmount,
    paymentVerified: Boolean(paymentVerified),
    paymentVerificationStatus,
    shareholders: promoters,
    totals: {
      common: promoters.reduce((acc, p) => acc + p.shares.common, 0),
      preferred: promoters.reduce((acc, p) => acc + p.shares.preferred, 0),
      etc: promoters.reduce((acc, p) => acc + p.shares.etc, 0),
      totalShares: totalPromoterShares,
      totalAmount: totalPromoterAmount,
      subscribedAmount: totalPromoterAmount,
      verifiedPaidAmount: paymentVerified ? totalPromoterAmount : null,
      ratioPct: Number(promoters.reduce((acc, p) => acc + p.ratioPct, 0).toFixed(2)),
    },
  };

  const registrationApplication = {
    ...commonHeader,
    docType: "registration_application",
    title: `${DRAFT_PREFIX} 주식회사 설립등기 신청서 초안`,
    status: "drafted",
    registryOffice,
    purpose: "주식회사 설립등기",
    reason: `발기설립 (발기인총회일: ${a.generalMeeting.startDate})`,
    officeAddress: b.officeAddress,
    publicMethod: b.publicMethod,
    objectItems: o.items,
    parValue: b.parValue,
    totalAuthorizedShares: b.totalAuthorizedShares,
    totalIssuedShares: b.totalIssuedShares,
    capitalTotal: b.capitalTotal,
    settlementMonth: a.settlementMonth,
    paymentCompleteDate: a.paymentCompleteDate,
    generalMeetingDate: a.generalMeeting.startDate,
    boardMeetingDate: boardConstituted ? a.boardMeeting.startDate : null,
    officers: memberDocs.filter((m) => DIRECTOR_POSITIONS.has(m.position) || m.position === "감사"),
    representativeDirectors: repDirectors,
    tax: taxEstimate,
    attachDocs,
    applicant: foundationSummary.agent,
  };

  return mask({
    foundationSummary,
    articlesOfIncorporation,
    promotersMeetingMinutes,
    inauguralBoardMinutes,
    investigationReport,
    shareholderRegister,
    registrationApplication,
  });
}

/**
 * Verify 8 internal cross-consistency invariants across the 7-document pack.
 */
export function verifyDocumentPackConsistency(documentPack, normalized, taxEstimate) {
  const fsDoc = documentPack.foundationSummary;
  const aiDoc = documentPack.articlesOfIncorporation;
  const pmDoc = documentPack.promotersMeetingMinutes;
  const bmDoc = documentPack.inauguralBoardMinutes;
  const irDoc = documentPack.investigationReport;
  const srDoc = documentPack.shareholderRegister;
  const raDoc = documentPack.registrationApplication;

  const docs = [fsDoc, aiDoc, pmDoc, bmDoc, irDoc, srDoc, raDoc];
  const crossChecks = [];
  const errors = [];

  const pushCheck = (id, label, ok, errorCode, detail) => {
    crossChecks.push({ id, label, ok, detail });
    if (!ok) {
      errors.push({ code: errorCode, field: id, message: detail });
    }
  };

  // 1. [AI초안] prefix on every document
  const missingPrefixDocs = docs
    .filter((d) => !String(d.title || "").startsWith(DRAFT_PREFIX) || !String(d.corporationName || "").startsWith(DRAFT_PREFIX))
    .map((d) => d.docType);
  pushCheck(
    "draft_prefix_all_docs",
    "전 문서 [AI초안] 표기",
    missingPrefixDocs.length === 0,
    "CROSS_DRAFT_PREFIX_MISSING",
    missingPrefixDocs.length === 0
      ? "7종 초안 문서 전체에 [AI초안] 접두사가 포함됨"
      : `[AI초안] 접두사 누락 문서: ${missingPrefixDocs.join(", ")}`,
  );

  // 2. Firm name & office address sync
  const corpSet = new Set(docs.map((d) => d.corporationName));
  const addrDocs = [fsDoc, aiDoc, pmDoc, raDoc, ...(bmDoc.applicable ? [bmDoc] : [])];
  const addrSet = new Set(addrDocs.map((d) => d.officeAddress));
  pushCheck(
    "firm_name_and_address_sync",
    "상호·본점 주소 문서 간 일치",
    corpSet.size === 1 && addrSet.size === 1,
    "CROSS_FIRM_NAME_MISMATCH",
    corpSet.size === 1 && addrSet.size === 1
      ? `상호(${fsDoc.corporationName}) 및 본점 주소 일치`
      : `상호 종류=${corpSet.size}, 본점 주소 종류=${addrSet.size}`,
  );

  // 3. Shares & capital sync across all relevant docs
  const sharesMatch =
    new Set([fsDoc.parValue, aiDoc.parValue, pmDoc.parValue, srDoc.parValue, raDoc.parValue]).size === 1 &&
    new Set([
      fsDoc.totalIssuedShares,
      aiDoc.totalIssuedShares,
      pmDoc.totalIssuedShares,
      irDoc.totalIssuedShares,
      srDoc.totalIssuedShares,
      raDoc.totalIssuedShares,
    ]).size === 1 &&
    new Set([
      fsDoc.totalAuthorizedShares,
      aiDoc.totalAuthorizedShares,
      pmDoc.totalAuthorizedShares,
      srDoc.totalAuthorizedShares,
      raDoc.totalAuthorizedShares,
    ]).size === 1 &&
    new Set([
      fsDoc.capitalTotal,
      aiDoc.capitalTotal,
      pmDoc.capitalTotal,
      irDoc.capitalTotal,
      srDoc.capitalTotal,
      raDoc.capitalTotal,
    ]).size === 1;
  pushCheck(
    "shares_and_capital_sync",
    "액면가·발행주식·수권주식·자본총액 일치",
    sharesMatch,
    "CROSS_SHARES_MISMATCH",
    sharesMatch
      ? `액면가 ${fsDoc.parValue}원 / 발행 ${fsDoc.totalIssuedShares}주 / 수권 ${fsDoc.totalAuthorizedShares}주 / 자본총액 ${fsDoc.capitalTotal}원 일치`
      : "문서 간 주식수 또는 자본총액 불일치",
  );

  // 4. Promoter subscription / payment sum == capitalTotal
  const isPaymentVerified = Boolean(srDoc.paymentVerified);
  const paymentSumOk =
    srDoc.totals.totalShares === fsDoc.totalIssuedShares &&
    srDoc.totals.totalAmount === fsDoc.capitalTotal;
  pushCheck(
    "promoter_payment_sum_sync",
    isPaymentVerified
      ? "주주명부 발기인 인수주식·인수가액 및 발기인별 납입 내역 일치"
      : "주주명부 발기인 인수주식·인수가액 합계 일치 (발기인별 납입 내역 미제공·미검증)",
    paymentSumOk,
    "CROSS_AMOUNT_MISMATCH",
    paymentSumOk
      ? isPaymentVerified
        ? `합계 ${srDoc.totals.totalShares}주 / 인수가액·납입액 ${srDoc.totals.totalAmount}원 발기인 전원 1:1 대조 일치`
        : `인수주식 ${srDoc.totals.totalShares}주 / 인수가액 ${srDoc.totals.totalAmount}원 일치 (발기인별 실제 납입 내역 미제공 — 납입 검증 미실시)`
      : `주주명부 합계(${srDoc.totals.totalShares}주/${srDoc.totals.totalAmount}원) != 기초사항(${fsDoc.totalIssuedShares}주/${fsDoc.capitalTotal}원)`,
  );

  // 5. Officers & investigator sync
  const pmOfficerKeys = pmDoc.appointedOfficers.map((o) => `${o.position}:${o.name}`).sort().join(",");
  const raOfficerKeys = raDoc.officers.map((o) => `${o.position}:${o.name}`).sort().join(",");
  const bmRepKeys = bmDoc.representativeDirectors.map((r) => r.name).sort().join(",");
  const raRepKeys = raDoc.representativeDirectors.map((r) => r.name).sort().join(",");
  const reporterOk = Array.isArray(irDoc.reporters) && irDoc.reporters.length > 0;
  const officerSyncOk = pmOfficerKeys === raOfficerKeys && bmRepKeys === raRepKeys && reporterOk;
  pushCheck(
    "officers_and_investigator_sync",
    "임원·대표이사·조사보고자 일치",
    officerSyncOk,
    "CROSS_OFFICER_MISMATCH",
    officerSyncOk
      ? `등기임원(${pmDoc.appointedOfficers.length}명)·대표권(${raDoc.representativeDirectors.length}명)·조사보고자(${irDoc.reporters.length}명) 일치`
      : "의사록·이사회·조사보고서·신청서 간 임원/대표이사/조사보고자 불일치",
  );

  // 6. Dates chronology sync
  const a = normalized.articles;
  const notaryOk = !a.notary || (a.notaryDate <= a.paymentCompleteDate && a.notaryDate <= a.generalMeeting.endDate);
  const payOk = a.paymentCompleteDate <= a.generalMeeting.endDate;
  const boardOk = !bmDoc.applicable || meetingSortKey(a.boardMeeting) >= meetingEndSortKey(a.generalMeeting);
  const datesOk = notaryOk && payOk && boardOk && irDoc.paymentCompleteDate === raDoc.paymentCompleteDate && pmDoc.meetingDate === raDoc.generalMeetingDate;
  pushCheck(
    "dates_chronology_sync",
    "공증일·납입일·발기인총회일·이사회일 순서 및 일치",
    datesOk,
    "CROSS_DATE_MISMATCH",
    datesOk
      ? `납입 ${a.paymentCompleteDate} <= 총회 ${a.generalMeeting.startDate}${bmDoc.applicable ? ` <= 이사회 ${a.boardMeeting.startDate}` : ""}`
      : "문서 간 일자 불일치 또는 법정 선후 순서 역전",
  );

  // 7. Tax & attachments sync
  const taxOk =
    Boolean(raDoc.tax) &&
    Boolean(fsDoc.heavyTax) === Boolean(taxEstimate.heavyTaxApplied) &&
    Number(raDoc.tax.totalTax) === Number(taxEstimate.totalTax) &&
    Array.isArray(raDoc.attachDocs) &&
    raDoc.attachDocs.length >= 8;
  pushCheck(
    "tax_and_attachments_sync",
    "과밀중과·세액·첨부서면 체크리스트 일치",
    taxOk,
    "CROSS_TAX_MISMATCH",
    taxOk
      ? `중과=${taxEstimate.heavyTaxApplied}, 합계=${taxEstimate.totalTax}원, 첨부서면 ${raDoc.attachDocs.length}종`
      : "과밀중과 판별·세액 또는 첨부서면 구성 불일치",
  );

  // 8. PII masked across all docs
  const serializedPack = JSON.stringify(documentPack);
  const hasRawRrn = RAW_RRN_CHECK_RE.test(serializedPack);
  pushCheck(
    "pii_masked_all_docs",
    "전체 초안 문서 개인정보 마스킹",
    !hasRawRrn,
    "PII_LEAK_DETECTED",
    hasRawRrn ? "초안 문서 직렬화에서 원문 주민등록번호 패턴이 감지됨" : "원문 주민등록번호 패턴 0건",
  );

  return { crossChecks, errors };
}

/**
 * Compare generated documentPack and taxEstimate against external or synthetic loopback snapshots.
 */
export function compareWithExternalSnapshots(documentPack, taxEstimate, snapshots = []) {
  const errors = [];
  const compared = [];
  if (!Array.isArray(snapshots) || snapshots.length === 0) return { compared, errors };

  const fsDoc = documentPack.foundationSummary;
  const raDoc = documentPack.registrationApplication;
  const pmDoc = documentPack.promotersMeetingMinutes;
  const irDoc = documentPack.investigationReport;
  const bmDoc = documentPack.inauguralBoardMinutes;

  for (let i = 0; i < snapshots.length; i++) {
    const snap = snapshots[i];
    if (!snap || typeof snap !== "object") continue;
    const label = String(snap.source || snap.docType || `snapshot[${i}]`);
    const snapErrors = [];

    const checkEq = (code, field, exp, act) => {
      if (act === undefined || act === null || act === "") return;
      if (String(exp ?? "") !== String(act)) {
        snapErrors.push({ code, field: `${label}.${field}`, message: `[${label}] ${field} 불일치: 기대=${exp} vs 스냅샷=${act}` });
      }
    };

    if (snap.corporationName !== undefined) {
      const actCorp = String(snap.corporationName || "");
      if (!actCorp.startsWith(DRAFT_PREFIX)) {
        snapErrors.push({
          code: "CROSS_DRAFT_PREFIX_MISSING",
          field: `${label}.corporationName`,
          message: `[${label}] 상호에 [AI초안] 접두사가 누락되었다: ${actCorp}`,
        });
      } else {
        checkEq("CROSS_FIRM_NAME_MISMATCH", "corporationName", fsDoc.corporationName, actCorp);
      }
    }
    if (snap.firmName !== undefined) {
      if (normalizeFirmKey(snap.firmName) !== normalizeFirmKey(fsDoc.firmName)) {
        snapErrors.push({
          code: "CROSS_FIRM_NAME_MISMATCH",
          field: `${label}.firmName`,
          message: `[${label}] 상호 불일치: 기대=${fsDoc.firmName} vs 스냅샷=${snap.firmName}`,
        });
      }
    }
    if (snap.officeAddress !== undefined) checkEq("CROSS_FIRM_NAME_MISMATCH", "officeAddress", fsDoc.officeAddress, snap.officeAddress);
    if (snap.parValue !== undefined) checkEq("CROSS_AMOUNT_MISMATCH", "parValue", fsDoc.parValue, snap.parValue);
    if (snap.capitalTotal !== undefined) checkEq("CROSS_AMOUNT_MISMATCH", "capitalTotal", fsDoc.capitalTotal, snap.capitalTotal);
    if (snap.totalIssuedShares !== undefined) checkEq("CROSS_SHARES_MISMATCH", "totalIssuedShares", fsDoc.totalIssuedShares, snap.totalIssuedShares);
    if (snap.totalAuthorizedShares !== undefined) checkEq("CROSS_SHARES_MISMATCH", "totalAuthorizedShares", fsDoc.totalAuthorizedShares, snap.totalAuthorizedShares);
    if (snap.promoterShareSum !== undefined) checkEq("CROSS_SHARES_MISMATCH", "promoterShareSum", fsDoc.totalIssuedShares, snap.promoterShareSum);
    if (snap.paymentCompleteDate !== undefined) checkEq("CROSS_DATE_MISMATCH", "paymentCompleteDate", irDoc.paymentCompleteDate, snap.paymentCompleteDate);
    if (snap.generalMeetingDate !== undefined) checkEq("CROSS_DATE_MISMATCH", "generalMeetingDate", pmDoc.meetingDate, snap.generalMeetingDate);
    if (snap.boardMeetingDate !== undefined && bmDoc.applicable) {
      checkEq("CROSS_DATE_MISMATCH", "boardMeetingDate", bmDoc.meetingDate, snap.boardMeetingDate);
    }

    if (snap.tax && typeof snap.tax === "object" && taxEstimate) {
      checkEq("CROSS_TAX_MISMATCH", "tax.heavyTax", taxEstimate.heavyTaxApplied, snap.tax.heavyTaxApplied ?? snap.tax.heavyTax);
      checkEq("CROSS_TAX_MISMATCH", "tax.registrationLicenseTax", taxEstimate.registrationLicenseTax, snap.tax.registrationLicenseTax);
      checkEq("CROSS_TAX_MISMATCH", "tax.localEducationTax", taxEstimate.localEducationTax, snap.tax.localEducationTax);
      checkEq("CROSS_TAX_MISMATCH", "tax.applicationFee", taxEstimate.applicationFee, snap.tax.applicationFee);
      checkEq("CROSS_TAX_MISMATCH", "tax.totalTax", taxEstimate.totalTax, snap.tax.totalTax);
    }

    if (Array.isArray(snap.officerNames)) {
      const expOfficers = raDoc.officers.map((o) => o.name).sort().join(",");
      const actOfficers = snap.officerNames.map((n) => String(n).trim()).sort().join(",");
      if (expOfficers !== actOfficers) {
        snapErrors.push({
          code: "CROSS_OFFICER_MISMATCH",
          field: `${label}.officerNames`,
          message: `[${label}] 임원 명단 불일치: 기대=[${expOfficers}] vs 스냅샷=[${actOfficers}]`,
        });
      }
    }

    if (snap.saved === true) {
      snapErrors.push({
        code: "SNAPSHOT_SAVE_FLAG_VIOLATION",
        field: `${label}.saved`,
        message: `[${label}] 스냅샷에 saved=true 가 감지되었다(저장 금지 위반).`,
      });
    }

    compared.push({ source: label, ok: snapErrors.length === 0, errorCount: snapErrors.length });
    errors.push(...snapErrors);
  }

  return { compared, errors };
}

function assertNoRawPiiInSerialized(obj) {
  const s = JSON.stringify(obj);
  if (RAW_RRN_CHECK_RE.test(s)) {
    throw new ColawEstablishError(
      "COLAW_DENIED",
      "초안 검토 출력물에 원문 주민등록번호 패턴이 남아 있어 반환을 차단한다.",
      { code: "PII_LEAK_DETECTED" },
    );
  }
}

function buildReviewMarkdown({ status, scope, summary, documentPack, crossChecks, taxEstimate, errors, warnings, ledgerResult }) {
  const lines = [];
  lines.push(`## 발기설립 초안 일체 검토 (\`${status}\` · \`STOP_BEFORE_SAVE\`)`);
  lines.push("");
  lines.push("| 항목 | 값 |");
  lines.push("|---|---|");
  lines.push(`| 사무소 / 사건 | ${scope?.officeId || "-"} / ${scope?.caseRef || "-"} |`);
  lines.push(`| 상호 | ${maskString(summary?.corporationName || "-")} |`);
  lines.push(`| 본점 / 과밀중과 | ${summary?.sido || "-"} ${summary?.gugun || ""} / ${summary?.heavyTax ? "3배 중과(true)" : "일반과세(false)"} |`);
  lines.push(`| 자본금 / 발행 / 수권 | ${summary?.capitalTotal != null ? `${summary.capitalTotal.toLocaleString("ko-KR")}원` : "-"} / ${summary?.totalIssuedShares ?? "-"}주 / ${summary?.totalAuthorizedShares ?? "-"}주 |`);
  if (taxEstimate) {
    lines.push(`| 예상 공과금 합계 | ${taxEstimate.totalTax.toLocaleString("ko-KR")}원 (등록면허세 ${taxEstimate.registrationLicenseTax.toLocaleString("ko-KR")} + 교육세 ${taxEstimate.localEducationTax.toLocaleString("ko-KR")} + 수수료 ${taxEstimate.applicationFee.toLocaleString("ko-KR")}) |`);
  }
  lines.push(`| 오류 / 경고 | ${errors.length}건 / ${warnings.length}건 |`);
  if (ledgerResult) {
    lines.push(`| 원장 처리 | ${ledgerResult.action} (중복=${ledgerResult.duplicate}, runCount=${ledgerResult.record?.runCount ?? 1}) |`);
  }

  if (documentPack) {
    lines.push("");
    lines.push("### 7종 초안 서류 일체");
    lines.push("| 서류 | 상태 | 제목 |");
    lines.push("|---|---|---|");
    for (const doc of Object.values(documentPack)) {
      lines.push(`| \`${doc.docType}\` | ${doc.status} | ${maskString(doc.title)} |`);
    }
  }

  if (crossChecks.length > 0) {
    lines.push("");
    lines.push("### 상호 일치 검증 (`crossChecks`)");
    lines.push("| 검증 항목 | 결과 | 상세 |");
    lines.push("|---|---|---|");
    for (const ck of crossChecks) {
      lines.push(`| ${ck.label} | ${ck.ok ? "PASS" : "FAIL"} | ${maskString(ck.detail)} |`);
    }
  }

  if (errors.length > 0) {
    lines.push("");
    lines.push("### 차단 오류");
    for (const e of errors) {
      lines.push(`- \`${e.code}\` (${e.field || "root"}): ${maskString(e.message)}`);
    }
  }

  lines.push("");
  lines.push("### 범위 및 실화면 미검증 경계");
  lines.push(`- ${ESTABLISH_SCOPE_BOUNDARY.liveVerificationNote}`);
  return lines.join("\n");
}

/**
 * Execute full Week 10 offline/synthetic promoter-incorporation draft review.
 * Throws COLAW_DENIED on guard/isolation violations; returns structured blocked result on input/cross-check errors.
 */
export function reviewEstablishDraft(
  rawInput = {},
  {
    args = {},
    allowPlaceholderPii = false,
    syntheticSnapshot = null,
    externalSnapshots = [],
    submitMethod = "electronic",
  } = {},
) {
  // 1. Hard safety guards (no save/live/print/delete/eForm/pay/send, mandatory [AI초안])
  guardReviewRequest(rawInput, args);

  // 2. Office & corporation isolation guard (throws COLAW_DENIED on mismatch)
  const scope = guardScopeIsolation(rawInput, args, { syntheticSnapshot, requireOfficeId: true });

  // 3. Clone input strictly in-memory; handle optional placeholder PII for synthetic validation
  const workingInput = structuredClone(rawInput);
  const placeholderIndices = new Set();
  if (allowPlaceholderPii && Array.isArray(workingInput.executives)) {
    workingInput.executives.forEach((ex, idx) => {
      if (!ex || typeof ex !== "object") return;
      const idType = ex.idType ? String(ex.idType).trim() : "rrn";
      const val = String(ex.rrn ?? "").trim();
      if (idType === "rrn" && (!val || isPlaceholderRrn(val))) {
        ex.rrn = "900101-1000000";
        placeholderIndices.add(idx);
      }
    });
  }

  // 4. Reuse existing #14647/#17106 preflight & wizard preview helpers
  const preparedDraft = prepareEstablishDraft(workingInput, {
    draftPrefixOverride: true,
    allowPlaceholderPii: false,
  });
  const pf = runPreflight(workingInput, { draftPrefixOverride: true });

  const errors = [];
  const warnings = [...(pf.warnings || [])];
  if (placeholderIndices.size > 0) {
    warnings.push({
      code: "PII_LOCAL_ENTRY_REQUIRED",
      field: "executives",
      message: `임원 ${placeholderIndices.size}명의 주민등록번호는 자리표시값으로 검토했으며 실무 입력 전 로컬 보안 입력이 필요하다.`,
    });
  }

  if (preparedDraft.status === "NEEDS_INPUT") {
    for (const mf of preparedDraft.missing.missingFields) {
      errors.push({
        code: "MISSING_REQUIRED_INPUT",
        field: mf.field,
        message: mf.question,
      });
    }
  }
  for (const pe of pf.errors || []) {
    errors.push(pe);
  }

  const strictErrors = pf.normalized ? validateStrictReviewRules(rawInput, pf.normalized, pf) : [];
  errors.push(...strictErrors);

  let paymentVerified = false;
  let paymentVerificationStatus = "unverified_not_provided";
  if (pf.normalized) {
    const payCheck = validatePromoterPayments(rawInput, pf.normalized);
    errors.push(...payCheck.errors);
    warnings.push(...payCheck.warnings);
    paymentVerified = payCheck.paymentVerified;
    paymentVerificationStatus = payCheck.paymentVerificationStatus;
  }

  const taxEstimate = pf.normalized
    ? computeEstablishTaxEstimate({
        capitalTotal: pf.normalized.baseitem.capitalTotal,
        heavyTax: Boolean(pf.normalized.tax?.heavyTax),
        submitMethod: rawInput?.submitMethod || submitMethod,
      })
    : null;

  let documentPack = null;
  let crossChecks = [];
  let snapshotComparison = [];
  let idempotencyKey = "";
  let packFingerprint = "";

  if (pf.normalized && errors.length === 0) {
    documentPack = buildEstablishDocumentPack({
      scope,
      normalized: pf.normalized,
      taxEstimate,
      placeholderIndices,
      paymentVerified,
      paymentVerificationStatus,
    });
    const internal = verifyDocumentPackConsistency(documentPack, pf.normalized, taxEstimate);
    crossChecks = internal.crossChecks;
    errors.push(...internal.errors);

    const allSnapshots = [
      ...(Array.isArray(rawInput?.documentSnapshots) ? rawInput.documentSnapshots : []),
      ...(Array.isArray(externalSnapshots) ? externalSnapshots : []),
      ...(syntheticSnapshot
        ? Array.isArray(syntheticSnapshot.documents)
          ? [syntheticSnapshot, ...syntheticSnapshot.documents]
          : [syntheticSnapshot]
        : []),
    ];
    const ext = compareWithExternalSnapshots(documentPack, taxEstimate, allSnapshots);
    snapshotComparison = ext.compared;
    errors.push(...ext.errors);

    idempotencyKey = buildEstablishIdempotencyKey({
      officeId: scope.officeId,
      caseRef: scope.caseRef,
      normalized: pf.normalized,
      establishInput: pf.establishInput,
    });
    packFingerprint = buildDocumentPackFingerprint(documentPack);
  }

  const ok = errors.length === 0;
  const status = ok ? "READY_FOR_REVIEW" : "BLOCKED";
  const summary = {
    corporationName: pf.summary?.corporationName || "",
    sido: pf.summary?.sido || "",
    gugun: pf.summary?.gugun || "",
    capitalTotal: pf.summary?.capitalTotal ?? null,
    totalIssuedShares: pf.summary?.totalIssuedShares ?? 0,
    totalAuthorizedShares: pf.summary?.totalAuthorizedShares ?? 0,
    heavyTax: Boolean(pf.summary?.heavyTax),
    totalTax: taxEstimate?.totalTax ?? null,
    paymentVerified,
    paymentVerificationStatus,
    documentCount: documentPack ? Object.keys(documentPack).length : 0,
    crossCheckCount: crossChecks.length,
    errorCount: errors.length,
    warningCount: warnings.length,
    stopPoint: "STOP_BEFORE_SAVE",
  };

  const result = mask({
    status,
    ok,
    ...(ok ? {} : { error: "COLAW_BAD_INPUT" }),
    stopPoint: "STOP_BEFORE_SAVE",
    scope,
    summary,
    ...(idempotencyKey ? { idempotencyKey } : {}),
    ...(packFingerprint ? { packFingerprint } : {}),
    taxEstimate,
    taxAssessment: pf.taxAssessment,
    guidance: pf.guidance,
    wizardPlan: preparedDraft.wizardPlan,
    documentPack,
    crossChecks,
    snapshotComparison,
    errors,
    warnings,
    fixes: pf.fixes || [],
    safetyMeta: {
      ...DRAFT_SAFETY_META,
      liveColawAccessed: false,
      pageFetchUsed: false,
      peritiaUsed: false,
    },
    scopeBoundary: ESTABLISH_SCOPE_BOUNDARY,
    cleanupGuide: ESTABLISH_CLEANUP_GUIDE,
    disclaimer: ESTABLISH_DISCLAIMER,
    markdownSummary: buildReviewMarkdown({
      status,
      scope,
      summary,
      documentPack,
      crossChecks,
      taxEstimate,
      errors,
      warnings,
      ledgerResult: null,
    }),
  });

  assertNoRawPiiInSerialized(result);
  return result;
}
