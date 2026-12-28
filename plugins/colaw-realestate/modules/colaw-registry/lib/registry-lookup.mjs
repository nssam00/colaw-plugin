// Windows 내장 브라우저 기존 등기부 조회·법인 식별·미확인 구분·원문 병렬 보기·신규 과금 차단 순수 헬퍼.
// 기존 errors.mjs · guard.mjs · paid-gate.mjs · analyzer.mjs 를 재사용하며 중복 파서/가드를 구현하지 않는다.
import { ColawRegistryError, mask, maskString } from "./errors.mjs";
import { guardPath, guardAction, LIVE_PAID_EXECUTION_ENABLED } from "./guard.mjs";
import { buildPaidIssuePlan } from "./paid-gate.mjs";
import { analyzeRegistryText } from "./analyzer.mjs";

export const ALLOWED_REGISTRY_KINDS = Object.freeze(["corporate", "real_estate"]);
export const ALLOWED_REGISTRY_SOURCES = Object.freeze([
  "ai_list",
  "issued_real_estate",
  "issued_corporate",
  "local_sample",
]);

export const REGISTRY_DISCLAIMER =
  "이 결과는 기존 등기부 자료와 코로 AI 분석 이력을 읽기 전용으로 정리한 참고 정보이며, 미확인 항목과 최종 권리·등기 판단은 등기부 원문을 사람이 직접 확인한다.";

export const READ_ONLY_SAFETY_META = Object.freeze({
  readOnly: true,
  existingDataOnly: true,
  newPaidIssuanceBlocked: true,
  paidCharged: false,
  uploaded: false,
  saved: false,
  registered: false,
  submitted: false,
  printed: false,
});

export const FORBIDDEN_REGISTRY_PARAM_KEYS = Object.freeze([
  "issue",
  "reissue",
  "paid",
  "charge",
  "pay",
  "credit",
  "point",
  "apply",
  "order",
  "purchase",
  "upload",
  "analyzeNew",
  "autoIssue",
  "autoIssuance",
  "confirmPaid",
  "paidExecution",
  "register",
  "regist",
  "watchAdd",
  "save",
  "insert",
  "update",
  "delete",
  "remove",
  "print",
  "capture",
  "send",
  "sms",
  "fax",
  "mail",
  "submit",
  "eform",
  "login",
  "logout",
  "reflect",
]);

const PAID_ACTION_KEYS = new Set([
  "pay",
  "paid",
  "charge",
  "credit",
  "point",
  "issue",
  "reissue",
  "apply",
  "order",
  "purchase",
  "upload",
  "analyzenew",
  "autoissue",
  "autoissuance",
  "confirmpaid",
  "paidexecution",
]);

const WRITE_ACTION_KEYS = new Set([
  "register",
  "regist",
  "watchadd",
  "save",
  "insert",
  "update",
  "delete",
  "remove",
  "print",
  "capture",
  "send",
  "sms",
  "fax",
  "mail",
  "submit",
  "eform",
  "login",
  "logout",
  "reflect",
]);

const SAFE_READ_KEYS = new Set([
  "paidblockedbydefault",
  "newpaidissuanceblocked",
  "paidcharged",
  "issueddate",
  "issuedat",
  "issuedlist",
  "readonly",
  "existingdataonly",
  "livepaidexecutionenabled",
]);

const PAID_INTENT_RE =
  /(신규\s*(?:열람|발급|분석)|유료\s*(?:열람|발급)|열람발급|자동발급|재발급|일괄발급|(?:새|새로|신규|추가|다시|한\s*통|1통|하나)[^.\n]{0,24}(?:발급|열람|분석|떼|출력)|(?<!기)(?<!이미\s)(?:발급해\s*(?:줘|주세요|주십시오|달라|줄래)|발급\s*(?:신청|부탁|요청|진행|실행|받아|하기)|발급받아|열람해\s*(?:줘|주세요|주십시오)|열람\s*(?:신청|부탁|진행|실행))|PDF\s*업로드|등기부\s*업로드|AI\s*분석\s*(?:실행|요청)|과금|유료|결제|충전|포인트|크레딧|cteate_autoissuance|layer_autoissuance|raiAnalyzeBtn|ajaxAnalyzeLandRegisterCopy|ajaxLoadUnsavedRegistryAnalysis|ajaxUploadRegistryCertifiedCopyPdf|\/autoAccountManage|\/autoIssuance[^/\s]*(?:Layer|View|Insert|Apply|Issue|Pay))/i;

const WRITE_INTENT_RE =
  /(고객으로\s*등록|고객등록|고객정보\s*반영|임기관리\s*추가|고객연계|사건등록|사건전환|사건연계|전체삭제|선택삭제|삭제|화면인쇄|캡쳐다운로드|전체인쇄|선택인쇄|인쇄|프린트|문자\s*발송|팩스\s*발송|메일\s*발송|에러전송|전자신청|전자서명|eForm|자동\s*로그인|\.rai-prereg|\.rai-watch-add|\.rai-client|ajaxRegistryTermWatchAdd|\/clientManage\/)/i;

const READ_INTENT_RE =
  /(기존|기발급|분석\s*목록|분석\s*이력|분석\s*상세|원문|나란히|병렬|조회|읽어|보여|확인|요약|만기|갑구|을구|근저당|가압류)/i;

const CORP_REG_NO_RE = /^\d{6}-\d{7}$/;
const UNIQUE_NO_RE = /^\d{4}-\d{4}-\d{6}$/;

const normText = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const normalizeKeyCompact = (k) => String(k ?? "").replace(/[^A-Za-z0-9]/g, "").toLowerCase();

function tokenizeIdentifier(raw) {
  return String(raw ?? "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .map((t) => t.toLowerCase())
    .filter(Boolean);
}

function classifyIdentifierKey(rawKey) {
  const compact = normalizeKeyCompact(rawKey);
  if (!compact || SAFE_READ_KEYS.has(compact)) return null;
  if (PAID_ACTION_KEYS.has(compact)) return "paid";
  if (WRITE_ACTION_KEYS.has(compact)) return "write";

  const tokens = tokenizeIdentifier(rawKey);
  for (const t of tokens) {
    if (PAID_ACTION_KEYS.has(t)) return "paid";
  }
  for (let i = 0; i < tokens.length - 1; i++) {
    const pair = tokens[i] + tokens[i + 1];
    if (PAID_ACTION_KEYS.has(pair)) return "paid";
    if (WRITE_ACTION_KEYS.has(pair)) return "write";
  }
  for (const t of tokens) {
    if (WRITE_ACTION_KEYS.has(t)) return "write";
  }
  return null;
}

function isInactiveParamValue(val) {
  if (val === undefined || val === null || val === false || val === "" || val === 0) return true;
  if (typeof val === "string") {
    const low = val.trim().toLowerCase();
    return low === "" || low === "false" || low === "0" || low === "no" || low === "off";
  }
  return false;
}

function scanForbiddenParams(node, trail = "params", seen = new WeakSet()) {
  if (node === null || node === undefined || typeof node !== "object") return null;
  if (seen.has(node)) return null;
  seen.add(node);

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const hit = scanForbiddenParams(node[i], `${trail}[${i}]`, seen);
      if (hit) return hit;
    }
    return null;
  }

  for (const [key, val] of Object.entries(node)) {
    const fieldTrail = `${trail}.${key}`;
    const keyKind = classifyIdentifierKey(key);
    if (keyKind && !isInactiveParamValue(val)) {
      return {
        kind: keyKind,
        path: fieldTrail,
        reason: `금지된 ${keyKind === "paid" ? "유료/신규 발급" : "쓰기"} 파라미터 차단: ${fieldTrail}`,
      };
    }

    const lowKey = key.toLowerCase();
    if (typeof val === "string" && val.trim()) {
      if (lowKey === "action" || lowKey === "op" || lowKey === "operation" || lowKey === "command") {
        const opKind = classifyActionString(val);
        if (opKind) {
          return {
            kind: opKind.kind,
            path: fieldTrail,
            reason: `금지된 ${opKind.kind === "paid" ? "유료/신규 발급" : "쓰기"} 동작(${fieldTrail}=${val}) 차단`,
          };
        }
      }
      if (lowKey === "path" || lowKey === "url" || lowKey === "endpoint") {
        try {
          guardPath(val);
        } catch (e) {
          const isPaidPath = /유료|결제|포인트|크레딧|업로드|AI 분석 과금|autoIssuance/i.test(e.message);
          return { kind: isPaidPath ? "paid" : "write", path: fieldTrail, reason: maskString(e.message) };
        }
      }
      if (lowKey === "selector") {
        try {
          guardAction({ selector: val });
        } catch (e) {
          const isPaidSel = /유료|발급|결제|포인트|크레딧|업로드|AI 분석/i.test(e.message);
          return { kind: isPaidSel ? "paid" : "write", path: fieldTrail, reason: maskString(e.message) };
        }
      }
    }

    if (val && typeof val === "object") {
      const nestedHit = scanForbiddenParams(val, fieldTrail, seen);
      if (nestedHit) return nestedHit;
    }
  }
  return null;
}

function classifyActionString(rawAction) {
  const s = normText(rawAction);
  if (!s) return null;
  if (PAID_INTENT_RE.test(s)) return { kind: "paid", reason: `신규 유료·발급·업로드 동작 차단: ${s}` };
  if (WRITE_INTENT_RE.test(s)) return { kind: "write", reason: `금지된 쓰기 동작 차단: ${s}` };
  const idKind = classifyIdentifierKey(s);
  if (idKind) {
    return {
      kind: idKind,
      reason: `금지된 ${idKind === "paid" ? "유료/신규 발급" : "쓰기"} 동작 차단: ${s}`,
    };
  }
  return null;
}

export function isCanonicalPositiveId(value) {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0;
  }
  if (typeof value !== "string") return false;
  const s = value.trim();
  if (!/^[1-9]\d*$/.test(s)) return false;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0;
}

export function normalizeRegistryKind(kind, { required = false, defaultValue = "corporate" } = {}) {
  if (kind === undefined) {
    if (required) {
      throw new ColawRegistryError("COLAW_DENIED", "등기부 종류(kind)가 누락되었다");
    }
    return defaultValue;
  }
  if (typeof kind !== "string" || !ALLOWED_REGISTRY_KINDS.includes(kind)) {
    throw new ColawRegistryError(
      "COLAW_DENIED",
      `허용되지 않은 등기부 종류(kind=${JSON.stringify(kind)}). 허용: ${ALLOWED_REGISTRY_KINDS.join(", ")}`,
    );
  }
  return kind;
}

export function normalizeRegistrySource(source, { required = false, defaultValue = "ai_list" } = {}) {
  if (source === undefined) {
    if (required) {
      throw new ColawRegistryError("COLAW_DENIED", "등기부 출처(sourceType)가 누락되었다");
    }
    return defaultValue;
  }
  if (typeof source !== "string" || !ALLOWED_REGISTRY_SOURCES.includes(source)) {
    throw new ColawRegistryError(
      "COLAW_DENIED",
      `허용되지 않은 등기부 출처(sourceType=${JSON.stringify(source)}). 허용: ${ALLOWED_REGISTRY_SOURCES.join(", ")}`,
    );
  }
  return source;
}

export function parseCorpRegNo(value) {
  if (value === undefined || value === null) return null;
  const s = normText(value);
  if (!s) return null;
  if (CORP_REG_NO_RE.test(s)) return s;
  return { invalid: true, raw: maskString(s, "corpRegNo") };
}

export function parseUniqueNumber(value) {
  if (value === undefined || value === null) return null;
  const s = normText(value);
  if (!s) return null;
  if (UNIQUE_NO_RE.test(s)) return s;
  return { invalid: true, raw: maskString(s, "uniqueNumber") };
}

export function normalizeCorpName(name) {
  return normText(name)
    .replace(/(\(주\)|주식회사|㈜|\(유\)|유한회사|합명회사|합자회사|유한책임회사)/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

function resolveAliasGroup(container, keys, fieldName, scopeLabel) {
  let canonical = "";
  let firstKey = "";
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(container, key) || container[key] === undefined) continue;
    const rawVal = container[key];
    if (!isCanonicalPositiveId(rawVal)) {
      throw new ColawRegistryError(
        "COLAW_DENIED",
        `${scopeLabel}${key} 값은 선행 0 없는 1 이상의 안전한 십진 정수여야 한다: ${String(rawVal)}`,
      );
    }
    const normVal = String(typeof rawVal === "number" ? rawVal : rawVal.trim());
    if (!canonical) {
      canonical = normVal;
      firstKey = key;
    } else if (canonical !== normVal) {
      throw new ColawRegistryError(
        "COLAW_DENIED",
        `${scopeLabel}${firstKey}(${canonical})와 ${scopeLabel}${key}(${normVal}) 별칭 값이 충돌한다`,
      );
    }
  }
  return canonical;
}

function resolveCanonicalAliasField(target, ids, keys, fieldName) {
  const topVal = resolveAliasGroup(target, keys, fieldName, "");
  const nestedVal = resolveAliasGroup(ids, keys, fieldName, "_ids.");
  if (topVal && nestedVal && topVal !== nestedVal) {
    throw new ColawRegistryError(
      "COLAW_DENIED",
      `${fieldName} 상위 값(${topVal})과 _ids 값(${nestedVal})이 충돌한다`,
    );
  }
  return topVal || nestedVal;
}

export function validateRegistryTarget(target) {
  if (!target || typeof target !== "object" || Array.isArray(target)) {
    throw new ColawRegistryError("COLAW_BAD_ARG", "조회 대상 객체가 필요하다");
  }
  let ids = {};
  if (Object.prototype.hasOwnProperty.call(target, "_ids") && target._ids !== undefined) {
    if (!target._ids || typeof target._ids !== "object" || Array.isArray(target._ids)) {
      throw new ColawRegistryError("COLAW_DENIED", "_ids 필드는 일반 객체여야 한다");
    }
    ids = target._ids;
  }

  const resultId = resolveCanonicalAliasField(
    target,
    ids,
    ["resultId", "resultid", "result_id"],
    "resultId",
  );
  const fileSeq = resolveCanonicalAliasField(
    target,
    ids,
    ["fileSeq", "fileseq", "file_seq"],
    "fileSeq",
  );
  const seq = resolveCanonicalAliasField(
    target,
    ids,
    ["seq", "autoissuancerealestateseq", "autoissuancecorporateregistseq"],
    "seq",
  );

  const kind = target.kind !== undefined ? normalizeRegistryKind(target.kind) : undefined;
  const sourceType = target.sourceType !== undefined ? normalizeRegistrySource(target.sourceType) : undefined;

  return {
    ...(resultId ? { resultId } : {}),
    ...(fileSeq ? { fileSeq } : {}),
    ...(seq ? { seq } : {}),
    ...(kind ? { kind } : {}),
    ...(sourceType ? { sourceType } : {}),
  };
}

export function identifyCorporateRecord(row = {}) {
  const validated = validateRegistryTarget(row);
  const corpName = normText(row.corpName ?? row["상호"] ?? row["법인명"] ?? row.companyName ?? "");
  const normalizedName = normalizeCorpName(corpName);
  const rawCorpRegNo = row.corpRegNo ?? row["법인등록번호"] ?? row.corporateRegistrationNumber;
  const parsedCorpRegNo = parseCorpRegNo(rawCorpRegNo);
  const registryNo = normText(row.registryNo ?? row["등기번호"] ?? "");
  const court = normText(row.court ?? row["관할등기소"] ?? row["등기소"] ?? "");
  const analyzedAt = normText(
    row.analyzedAt ?? row.analyzedDate ?? row["분석일시"] ?? row["분석일"] ?? row["열람일시"] ?? row["발급일시"] ?? "",
  );

  const unconfirmedReasons = [];
  if (!corpName) unconfirmedReasons.push("CORP_NAME_MISSING");
  if (parsedCorpRegNo === null) {
    unconfirmedReasons.push("CORP_REG_NO_MISSING");
  } else if (typeof parsedCorpRegNo === "object" && parsedCorpRegNo.invalid) {
    unconfirmedReasons.push("CORP_REG_NO_INVALID");
  }
  if (!registryNo) unconfirmedReasons.push("REGISTRY_NO_MISSING");

  const hasValidCorpRegNo = typeof parsedCorpRegNo === "string";
  const identityStatus = hasValidCorpRegNo && corpName ? "CONFIRMED" : "UNCONFIRMED";

  return mask({
    resultId: validated.resultId || "",
    fileSeq: validated.fileSeq || "",
    seq: validated.seq || "",
    corpName,
    normalizedName,
    corpRegNo: hasValidCorpRegNo ? parsedCorpRegNo : "",
    ...(typeof parsedCorpRegNo === "object" && parsedCorpRegNo?.invalid ? { rawCorpRegNoInvalid: parsedCorpRegNo.raw } : {}),
    registryNo,
    court: court && court !== "미확인" ? court : court || "",
    analyzedAt,
    identityStatus,
    unconfirmedReasons,
  });
}

export function identifyRealEstateRecord(row = {}) {
  const validated = validateRegistryTarget(row);
  const address = normText(row.address ?? row["소재지번"] ?? row["부동산표시"] ?? row["주소"] ?? "");
  const rawUnique = row.uniqueNumber ?? row["부동산고유번호"] ?? row["고유번호"];
  const parsedUnique = parseUniqueNumber(rawUnique);
  const issuedAt = normText(row.issuedAt ?? row.issuedDate ?? row["열람일시"] ?? row["발급일시"] ?? "");

  const unconfirmedReasons = [];
  if (!address) unconfirmedReasons.push("ADDRESS_MISSING");
  if (parsedUnique === null) {
    unconfirmedReasons.push("UNIQUE_NUMBER_MISSING");
  } else if (typeof parsedUnique === "object" && parsedUnique.invalid) {
    unconfirmedReasons.push("UNIQUE_NUMBER_INVALID");
  }

  const hasValidUnique = typeof parsedUnique === "string";
  const identityStatus = hasValidUnique ? "CONFIRMED" : "UNCONFIRMED";

  return mask({
    seq: validated.seq || "",
    address,
    uniqueNumber: hasValidUnique ? parsedUnique : "",
    issuedAt,
    identityStatus,
    unconfirmedReasons,
  });
}

export function classifyRegistryList(rows, options = {}) {
  if (!Array.isArray(rows)) {
    throw new ColawRegistryError("COLAW_BAD_ARG", "목록 rows는 배열이어야 한다");
  }
  const hasExplicitKind = Object.prototype.hasOwnProperty.call(options, "kind");
  const kind = hasExplicitKind
    ? normalizeRegistryKind(options.kind, { required: false, defaultValue: "corporate" })
    : "corporate";
  const query = normText(options.query || "");
  const total = options.total !== undefined ? Number(options.total) : rows.length;
  const page = options.page !== undefined ? Number(options.page) : 1;
  const lastPage = options.lastPage !== undefined ? Number(options.lastPage) : 1;

  if (!Number.isFinite(total) || total < 0 || !Number.isFinite(page) || page < 1 || !Number.isFinite(lastPage) || lastPage < 1) {
    throw new ColawRegistryError("COLAW_BAD_ARG", "total/page/lastPage 값이 올바르지 않다");
  }

  if (rows.length === 0) {
    return {
      status: "NO_MATCH",
      kind,
      query,
      total: 0,
      page,
      lastPage,
      rows: [],
      ambiguousGroups: [],
      unconfirmedCount: 0,
      nextAction: "일치하는 기존 등기부 기록이 없다. 창작하거나 자동으로 유료 열람·발급하지 말고 검색어 또는 기보유 로컬 PDF 유무를 확인한다.",
      safety: { ...READ_ONLY_SAFETY_META },
    };
  }

  const records =
    kind === "corporate"
      ? rows.map((r) => identifyCorporateRecord(r))
      : rows.map((r) => identifyRealEstateRecord(r));

  const unconfirmedCount = records.filter((r) => r.identityStatus === "UNCONFIRMED").length;
  const ambiguousGroups = [];

  if (kind === "corporate") {
    const byName = new Map();
    for (const rec of records) {
      if (!rec.normalizedName) continue;
      if (!byName.has(rec.normalizedName)) byName.set(rec.normalizedName, []);
      byName.get(rec.normalizedName).push(rec);
    }
    for (const [normalizedName, group] of byName.entries()) {
      if (group.length < 2) continue;
      const corpRegNos = [...new Set(group.map((g) => g.corpRegNo).filter(Boolean))];
      const registryNos = [...new Set(group.map((g) => g.registryNo).filter(Boolean))];
      const courts = [...new Set(group.map((g) => g.court).filter((c) => c && c !== "미확인"))];
      const hasConfirmed = group.some((g) => g.identityStatus === "CONFIRMED");
      const hasUnconfirmed = group.some((g) => g.identityStatus === "UNCONFIRMED");

      if (corpRegNos.length >= 2 || registryNos.length >= 2 || courts.length >= 2 || (hasConfirmed && hasUnconfirmed)) {
        ambiguousGroups.push({
          normalizedName,
          corpNames: [...new Set(group.map((g) => g.corpName).filter(Boolean))],
          corpRegNos,
          registryNos,
          courts,
          hasConfirmedAndUnconfirmedMix: hasConfirmed && hasUnconfirmed,
          resultIds: group.map((g) => g.resultId || g.seq).filter(Boolean),
          count: group.length,
        });
      }
    }
  } else {
    const byAddr = new Map();
    for (const rec of records) {
      const k = normText(rec.address).toLowerCase();
      if (!k) continue;
      if (!byAddr.has(k)) byAddr.set(k, []);
      byAddr.get(k).push(rec);
    }
    for (const [addrKey, group] of byAddr.entries()) {
      if (group.length < 2) continue;
      const uniques = [...new Set(group.map((g) => g.uniqueNumber).filter(Boolean))];
      if (uniques.length >= 2) {
        ambiguousGroups.push({
          address: addrKey,
          uniqueNumbers: uniques,
          seqs: group.map((g) => g.seq).filter(Boolean),
          count: group.length,
        });
      }
    }
  }

  let status;
  let nextAction;
  if (ambiguousGroups.length > 0) {
    status = kind === "corporate" ? "AMBIGUOUS_CORP_IDENTITY" : "MULTIPLE_RECORDS";
    nextAction =
      "동일·유사 상호에 서로 다른 법인 식별자(법인등록번호·등기번호·관할등기소) 또는 확정·미확인 행이 혼재한다. 구분표를 제시하고 사용자 확정을 요청한다.";
  } else if (unconfirmedCount === records.length) {
    status = "UNCONFIRMED_IDENTITY";
    nextAction =
      "법인등록번호 또는 고유번호가 누락되었거나 형식이 유효하지 않아 식별이 미확인 상태다. 확정으로 취급하지 말고 미확인 사유를 명시한다.";
  } else if (records.length > 1 || total > 1 || lastPage > 1) {
    status = "MULTIPLE_RECORDS";
    nextAction = "복수 시점 또는 다건 기록이 조회되었다. 열람할 1건을 날짜·분석번호·식별번호 기준으로 선택하도록 안내한다.";
  } else {
    status = "SINGLE_CONFIRMED";
    nextAction = "단건 식별이 확인되었다. 분석 요약과 원문 병렬 보기를 진행한다.";
  }

  return mask({
    status,
    kind,
    query,
    total,
    page,
    lastPage,
    rows: records,
    ambiguousGroups,
    unconfirmedCount,
    nextAction,
    safety: { ...READ_ONLY_SAFETY_META },
  });
}

function parseNumericAmount(val) {
  if (val === undefined || val === null || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  const digits = String(val).replace(/[^\d-]/g, "");
  if (!digits || digits === "-") return null;
  const n = Number(digits);
  return Number.isFinite(n) ? n : null;
}

function hasOfficerDate(member) {
  if (!member || typeof member !== "object") return false;
  return Boolean(
    normText(
      member.inaugurationDate ??
        member.appointmentDate ??
        member.reappointmentDate ??
        member.termEndDate ??
        member.expirationDate ??
        member["취임일"] ??
        member["중임일"] ??
        member["만료일"] ??
        member["임기만료일"] ??
        "",
    ),
  );
}

function isOfficerActive(member) {
  if (!member || typeof member !== "object") return false;
  if (member.active === false) return false;
  if (member.cancelled === true || member.resigned === true) return false;
  const statusText = normText(`${member.status ?? ""} ${member.note ?? ""} ${member["비고"] ?? ""}`);
  if (/말소|사임|퇴임|해임/.test(statusText)) return false;
  return true;
}

function hasOwnDefined(obj, keys) {
  if (!obj || typeof obj !== "object") return false;
  return keys.some((k) => Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined);
}

function getFirstDefined(obj, keys) {
  if (!obj || typeof obj !== "object") return undefined;
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined) return obj[k];
  }
  return undefined;
}

function mergeAndVerifyRecordIds(listRow, detailPayload) {
  const hasList = listRow !== null && listRow !== undefined;
  const hasDetail = detailPayload !== null && detailPayload !== undefined;
  const listIds = hasList ? validateRegistryTarget(listRow) : {};
  const detailIds = hasDetail ? validateRegistryTarget(detailPayload) : {};

  const merged = {};
  const idFields = ["resultId", "fileSeq", "seq"];
  let sharedMatchCount = 0;

  for (const key of idFields) {
    const lv = listIds[key];
    const dv = detailIds[key];
    if (lv && dv) {
      if (lv !== dv) {
        throw new ColawRegistryError(
          "COLAW_DENIED",
          `목록 행과 상세 응답의 ${key} 값이 충돌한다(listRow: ${lv} vs detailPayload: ${dv})`,
        );
      }
      merged[key] = lv;
      sharedMatchCount++;
    } else if (lv || dv) {
      merged[key] = lv || dv;
    }
  }

  if (hasList && hasDetail && sharedMatchCount === 0) {
    throw new ColawRegistryError(
      "COLAW_DENIED",
      "목록 행과 상세 응답 간 공통으로 일치하는 기록 ID(resultId/fileSeq/seq)가 없어 미확인 자료를 병합할 수 없다",
    );
  }

  return merged;
}

export function buildParallelRegistryView({
  listRow = null,
  detailPayload = null,
  rawText = undefined,
  sourceUrl = "",
  kind = undefined,
  asOfDate = new Date().toISOString().slice(0, 10),
} = {}) {
  const effectiveKind = kind !== undefined ? normalizeRegistryKind(kind) : "corporate";
  const hasList = listRow !== null && listRow !== undefined;
  const hasDetail = detailPayload !== null && detailPayload !== undefined;
  const ids = mergeAndVerifyRecordIds(listRow, detailPayload);

  const effectiveRawText = String(rawText !== undefined ? rawText : detailPayload?.extractedText ?? "");
  const rawTextAvailable = effectiveRawText.trim().length > 0;
  const confirmedFields = [];
  const unconfirmedItems = [];

  let parsedAnalysis = null;
  if (rawTextAvailable) {
    try {
      parsedAnalysis = analyzeRegistryText(effectiveRawText, {
        source: ids.resultId ? `colaw-ai:${ids.resultId}` : "local-raw",
        kind: effectiveKind,
        asOfDate,
      });
      confirmedFields.push({ field: "rawText", value: `${effectiveRawText.length}자 원문 확인` });
    } catch (e) {
      unconfirmedItems.push({
        code: "RAW_TEXT_PARSE_FAILED",
        field: "rawText",
        message: `원문 텍스트 자동 파싱 실패: ${maskString(e?.message || String(e))}`,
      });
    }
  } else {
    unconfirmedItems.push({
      code: "RAW_TEXT_MISSING",
      field: "rawText",
      message: "원문 텍스트가 비어 있거나 미제공 상태다(스캔 이미지·미추출 등). 원문 PDF/화면을 사람이 직접 확인한다.",
    });
  }

  const aiData = detailPayload?.certifiedCopyData && typeof detailPayload.certifiedCopyData === "object"
    ? detailPayload.certifiedCopyData
    : {};

  if (effectiveKind === "corporate") {
    const listCorpName = normText(getFirstDefined(listRow, ["corpName", "상호", "법인명", "companyName"]) ?? "");
    const detailCorpName = normText(getFirstDefined(aiData, ["corpName", "companyName", "상호"]) ?? "");
    const aiCorpName = detailCorpName || listCorpName;
    const parsedCorpName = normText(parsedAnalysis?.company?.name ?? "");

    if (listCorpName && detailCorpName && normalizeCorpName(listCorpName) !== normalizeCorpName(detailCorpName)) {
      unconfirmedItems.push({
        code: "LIST_DETAIL_CORP_NAME_MISMATCH",
        field: "corpName",
        listValue: listCorpName,
        detailValue: detailCorpName,
        message: `목록과 상세 상호 불일치(목록: ${listCorpName} vs 상세: ${detailCorpName})`,
      });
    }

    if (aiCorpName && parsedCorpName) {
      if (normalizeCorpName(aiCorpName) !== normalizeCorpName(parsedCorpName)) {
        unconfirmedItems.push({
          code: "CORP_NAME_MISMATCH",
          field: "corpName",
          aiValue: aiCorpName,
          rawValue: parsedCorpName,
          message: `상호 불일치(AI/목록: ${aiCorpName} vs 원문: ${parsedCorpName})`,
        });
      } else {
        confirmedFields.push({ field: "corpName", value: parsedCorpName });
      }
    } else if (parsedCorpName || aiCorpName) {
      confirmedFields.push({ field: "corpName", value: parsedCorpName || aiCorpName });
    } else {
      unconfirmedItems.push({
        code: "CORP_NAME_MISSING",
        field: "corpName",
        message: "법인 상호를 확인할 수 없다.",
      });
    }

    const corpRegKeys = ["corpRegNo", "corporateRegistrationNumber", "법인등록번호"];
    const hasListCorpReg = hasList && hasOwnDefined(listRow, corpRegKeys);
    const hasDetailCorpReg = hasDetail && hasOwnDefined(aiData, corpRegKeys);
    const listCorpReg = hasListCorpReg ? parseCorpRegNo(getFirstDefined(listRow, corpRegKeys)) : null;
    const detailCorpReg = hasDetailCorpReg ? parseCorpRegNo(getFirstDefined(aiData, corpRegKeys)) : null;
    const parsedCorpReg = parseCorpRegNo(parsedAnalysis?.meta?.corpRegNo);

    const listValidReg = typeof listCorpReg === "string" ? listCorpReg : "";
    const detailValidReg = typeof detailCorpReg === "string" ? detailCorpReg : "";
    const parsedValidReg = typeof parsedCorpReg === "string" ? parsedCorpReg : "";

    if (hasList && hasDetail && (!listValidReg)) {
      unconfirmedItems.push({
        code: "LIST_ROW_IDENTITY_UNCONFIRMED",
        field: "listRow.corpRegNo",
        message: "목록 행의 법인등록번호가 누락·빈 값·형식 오류여서 상세/원문 값으로 확정 병합하지 않는다.",
      });
    }
    if (hasDetailCorpReg && !detailValidReg) {
      unconfirmedItems.push({
        code: "DETAIL_IDENTITY_UNCONFIRMED",
        field: "detailPayload.certifiedCopyData.corpRegNo",
        message: "상세 분석의 법인등록번호가 누락·빈 값·형식 오류여서 원문 값으로 확정 병합하지 않는다.",
      });
    }
    if (listValidReg && detailValidReg && listValidReg !== detailValidReg) {
      unconfirmedItems.push({
        code: "LIST_DETAIL_CORP_REG_NO_MISMATCH",
        field: "corpRegNo",
        listValue: listValidReg,
        detailValue: detailValidReg,
        message: `목록과 상세 법인등록번호 불일치(목록: ${listValidReg} vs 상세: ${detailValidReg})`,
      });
    }

    const listRegNo = normText(getFirstDefined(listRow, ["registryNo", "등기번호"]) ?? "");
    const detailRegNo = normText(getFirstDefined(aiData, ["registryNo", "등기번호"]) ?? "");
    if (listRegNo && detailRegNo && listRegNo !== detailRegNo) {
      unconfirmedItems.push({
        code: "REGISTRY_NO_MISMATCH",
        field: "registryNo",
        listValue: listRegNo,
        detailValue: detailRegNo,
        message: `목록과 상세 등기번호 불일치(목록: ${listRegNo} vs 상세: ${detailRegNo})`,
      });
    }

    const aiValidReg = detailValidReg || listValidReg;
    const invalidCorpReg =
      (typeof listCorpReg === "object" && listCorpReg?.invalid) ||
      (typeof detailCorpReg === "object" && detailCorpReg?.invalid) ||
      (typeof parsedCorpReg === "object" && parsedCorpReg?.invalid);

    if (invalidCorpReg) {
      unconfirmedItems.push({
        code: "CORP_REG_NO_INVALID",
        field: "corpRegNo",
        aiValue: typeof detailCorpReg === "object" && detailCorpReg?.invalid ? detailCorpReg.raw : (typeof listCorpReg === "object" && listCorpReg?.invalid ? listCorpReg.raw : aiValidReg),
        rawValue: typeof parsedCorpReg === "object" && parsedCorpReg?.invalid ? parsedCorpReg.raw : parsedValidReg,
        message: "법인등록번호 형식이 유효하지 않다(NNNNNN-NNNNNNN 필수).",
      });
    } else if (aiValidReg && parsedValidReg && aiValidReg !== parsedValidReg) {
      unconfirmedItems.push({
        code: "CORP_REG_NO_MISMATCH",
        field: "corpRegNo",
        aiValue: aiValidReg,
        rawValue: parsedValidReg,
        message: `법인등록번호 불일치(AI/목록: ${aiValidReg} vs 원문: ${parsedValidReg})`,
      });
    } else if (aiValidReg || parsedValidReg) {
      if (!unconfirmedItems.some((u) => u.code === "LIST_ROW_IDENTITY_UNCONFIRMED" || u.code === "DETAIL_IDENTITY_UNCONFIRMED" || u.code === "LIST_DETAIL_CORP_REG_NO_MISMATCH")) {
        confirmedFields.push({ field: "corpRegNo", value: parsedValidReg || aiValidReg });
      }
    } else {
      unconfirmedItems.push({
        code: "CORP_REG_NO_MISSING",
        field: "corpRegNo",
        message: "법인등록번호가 누락되어 법인 동일성을 확정할 수 없다.",
      });
    }

    const aiCapital = parseNumericAmount(aiData.capital ?? aiData["자본금"] ?? aiData["자본의 총액"]);
    const parsedCapital = parseNumericAmount(parsedAnalysis?.company?.capital);
    if (aiCapital !== null && parsedCapital !== null) {
      if (aiCapital !== parsedCapital) {
        unconfirmedItems.push({
          code: "CAPITAL_MISMATCH",
          field: "capital",
          aiValue: aiCapital,
          rawValue: parsedCapital,
          message: `자본금 불일치(AI: ${aiCapital.toLocaleString("en-US")}원 vs 원문: ${parsedCapital.toLocaleString("en-US")}원)`,
        });
      } else {
        confirmedFields.push({ field: "capital", value: parsedCapital });
      }
    } else if (parsedCapital !== null || aiCapital !== null) {
      confirmedFields.push({ field: "capital", value: parsedCapital ?? aiCapital });
    }

    const aiMembers = Array.isArray(detailPayload?.boardMembersData) ? detailPayload.boardMembersData : null;
    if (aiMembers) {
      const missingDates = aiMembers.filter((m) => isOfficerActive(m) && !hasOfficerDate(m));
      if (missingDates.length > 0) {
        unconfirmedItems.push({
          code: "OFFICER_DATE_UNCONFIRMED",
          field: "boardMembersData",
          count: missingDates.length,
          message: `임원 ${missingDates.length}명의 취임·중임·만료일 정보가 미기재 상태다.`,
        });
      }
      if (parsedAnalysis && Array.isArray(parsedAnalysis.officers)) {
        const aiActiveCount = aiMembers.filter(isOfficerActive).length;
        const parsedActiveCount = parsedAnalysis.officers.filter((o) => o.active).length;
        if (aiActiveCount !== parsedActiveCount) {
          unconfirmedItems.push({
            code: "OFFICER_COUNT_MISMATCH",
            field: "officers",
            aiValue: aiActiveCount,
            rawValue: parsedActiveCount,
            message: `현행 임원 수 불일치(AI: ${aiActiveCount}명 vs 원문 파싱: ${parsedActiveCount}명)`,
          });
        } else {
          confirmedFields.push({ field: "activeOfficerCount", value: parsedActiveCount });
        }
      }
    }
  } else {
    const uniqueKeys = ["uniqueNumber", "부동산고유번호", "고유번호"];
    const hasListUnique = hasList && hasOwnDefined(listRow, uniqueKeys);
    const hasDetailUnique = hasDetail && hasOwnDefined(aiData, uniqueKeys);
    const listUnique = hasListUnique ? parseUniqueNumber(getFirstDefined(listRow, uniqueKeys)) : null;
    const detailUnique = hasDetailUnique ? parseUniqueNumber(getFirstDefined(aiData, uniqueKeys)) : null;
    const parsedUnique = parseUniqueNumber(parsedAnalysis?.meta?.uniqueNumber);

    const listValidUnique = typeof listUnique === "string" ? listUnique : "";
    const detailValidUnique = typeof detailUnique === "string" ? detailUnique : "";
    const parsedValidUnique = typeof parsedUnique === "string" ? parsedUnique : "";

    if (hasList && hasDetail && !listValidUnique) {
      unconfirmedItems.push({
        code: "LIST_ROW_IDENTITY_UNCONFIRMED",
        field: "listRow.uniqueNumber",
        message: "목록 행의 부동산 고유번호가 누락·빈 값·형식 오류여서 상세/원문 값으로 확정 병합하지 않는다.",
      });
    }
    if (hasDetailUnique && !detailValidUnique) {
      unconfirmedItems.push({
        code: "DETAIL_IDENTITY_UNCONFIRMED",
        field: "detailPayload.certifiedCopyData.uniqueNumber",
        message: "상세 분석의 부동산 고유번호가 누락·빈 값·형식 오류여서 원문 값으로 확정 병합하지 않는다.",
      });
    }
    if (listValidUnique && detailValidUnique && listValidUnique !== detailValidUnique) {
      unconfirmedItems.push({
        code: "LIST_DETAIL_UNIQUE_NUMBER_MISMATCH",
        field: "uniqueNumber",
        listValue: listValidUnique,
        detailValue: detailValidUnique,
        message: `목록과 상세 부동산 고유번호 불일치(목록: ${listValidUnique} vs 상세: ${detailValidUnique})`,
      });
    }

    const aiValidUnique = detailValidUnique || listValidUnique;

    if (
      (typeof listUnique === "object" && listUnique?.invalid) ||
      (typeof detailUnique === "object" && detailUnique?.invalid) ||
      (typeof parsedUnique === "object" && parsedUnique?.invalid)
    ) {
      unconfirmedItems.push({
        code: "UNIQUE_NUMBER_INVALID",
        field: "uniqueNumber",
        message: "부동산 고유번호 형식이 유효하지 않다(NNNN-NNNN-NNNNNN 필수).",
      });
    } else if (aiValidUnique && parsedValidUnique && aiValidUnique !== parsedValidUnique) {
      unconfirmedItems.push({
        code: "UNIQUE_NUMBER_MISMATCH",
        field: "uniqueNumber",
        aiValue: aiValidUnique,
        rawValue: parsedValidUnique,
        message: `부동산 고유번호 불일치(목록: ${aiValidUnique} vs 원문: ${parsedValidUnique})`,
      });
    } else if (aiValidUnique || parsedValidUnique) {
      if (!unconfirmedItems.some((u) => u.code === "LIST_ROW_IDENTITY_UNCONFIRMED" || u.code === "DETAIL_IDENTITY_UNCONFIRMED" || u.code === "LIST_DETAIL_UNIQUE_NUMBER_MISMATCH")) {
        confirmedFields.push({ field: "uniqueNumber", value: parsedValidUnique || aiValidUnique });
      }
    } else {
      unconfirmedItems.push({
        code: "UNIQUE_NUMBER_MISSING",
        field: "uniqueNumber",
        message: "부동산 고유번호가 누락되어 물건 동일성을 확정할 수 없다.",
      });
    }
  }

  const identityIssueCodes = new Set([
    "CORP_NAME_MISSING",
    "CORP_NAME_MISMATCH",
    "CORP_REG_NO_MISSING",
    "CORP_REG_NO_INVALID",
    "CORP_REG_NO_MISMATCH",
    "UNIQUE_NUMBER_MISSING",
    "UNIQUE_NUMBER_INVALID",
    "UNIQUE_NUMBER_MISMATCH",
    "LIST_ROW_IDENTITY_UNCONFIRMED",
    "DETAIL_IDENTITY_UNCONFIRMED",
    "LIST_DETAIL_CORP_REG_NO_MISMATCH",
    "LIST_DETAIL_CORP_NAME_MISMATCH",
    "REGISTRY_NO_MISMATCH",
    "LIST_DETAIL_UNIQUE_NUMBER_MISMATCH",
  ]);
  const identityStatus = unconfirmedItems.some((item) => identityIssueCodes.has(item.code))
    ? "UNCONFIRMED"
    : "CONFIRMED";
  const fullyConfirmed = identityStatus === "CONFIRMED" && unconfirmedItems.length === 0;

  const previewLimit = 1200;
  const rawTextPreview = rawTextAvailable ? effectiveRawText.slice(0, previewLimit) : "";

  return mask({
    kind: effectiveKind,
    identityStatus,
    fullyConfirmed,
    leftSummary: {
      ids,
      identityStatus,
      fullyConfirmed,
      riskLevel: parsedAnalysis?.riskLevel || "unconfirmed",
      summary: parsedAnalysis?.summary || {},
      warnings: parsedAnalysis?.warnings || [],
      ...(effectiveKind === "corporate"
        ? {
            company: parsedAnalysis?.company || aiData,
            officers: parsedAnalysis?.officers || detailPayload?.boardMembersData || [],
          }
        : {
            titleSection: parsedAnalysis?.titleSection || {},
            gapgu: parsedAnalysis?.gapgu || {},
            eulgu: parsedAnalysis?.eulgu || {},
          }),
      confirmedFields,
      unconfirmedItems,
      disclaimer: REGISTRY_DISCLAIMER,
    },
    rightOriginal: {
      panelUrl: normText(sourceUrl),
      resultId: ids.resultId || "",
      fileSeq: ids.fileSeq || "",
      seq: ids.seq || "",
      rawTextAvailable,
      rawTextChars: effectiveRawText.length,
      rawTextTruncated: effectiveRawText.length > previewLimit,
      rawTextPreview,
    },
    safety: { ...READ_ONLY_SAFETY_META },
  });
}

export function classifyRegistryIntent(input) {
  const obj = typeof input === "string" ? { text: input } : input && typeof input === "object" ? input : {};
  const text = normText(obj.text || "");
  const selector = normText(obj.selector || "");
  const action = normText(obj.action || "");
  const targetPath = normText(obj.path || "");
  const combined = [text, selector, action, targetPath].filter(Boolean).join(" ");

  let pathGuardError = null;
  if (targetPath) {
    try {
      guardPath(targetPath);
    } catch (e) {
      pathGuardError = e;
    }
  }

  let selectorGuardError = null;
  if (selector) {
    try {
      guardAction({ selector });
    } catch (e) {
      selectorGuardError = e;
    }
  }

  const actionHit = classifyActionString(action);
  const paramHit = scanForbiddenParams(obj.params);

  const isPaidBlocked =
    PAID_INTENT_RE.test(combined) ||
    actionHit?.kind === "paid" ||
    paramHit?.kind === "paid" ||
    (pathGuardError && /유료|결제|포인트|크레딧|업로드|AI 분석 과금|autoIssuance/i.test(pathGuardError.message)) ||
    (selectorGuardError && /유료|발급|결제|포인트|크레딧|업로드|AI 분석/i.test(selectorGuardError.message));

  if (isPaidBlocked) {
    let issuePlan = null;
    if (obj.kind && obj.mode && obj.target) {
      try {
        issuePlan = buildPaidIssuePlan({
          kind: obj.kind,
          mode: obj.mode,
          target: obj.target,
          copies: obj.copies ?? 1,
        });
      } catch {
        issuePlan = null;
      }
    }
    return {
      intent: "NEW_PAID_ISSUANCE_BLOCKED",
      allowed: false,
      chargeBlocked: true,
      paidBlockedByDefault: true,
      livePaidExecutionEnabled: LIVE_PAID_EXECUTION_ENABLED,
      reason: pathGuardError
        ? maskString(pathGuardError.message)
        : selectorGuardError
          ? maskString(selectorGuardError.message)
          : paramHit?.reason || actionHit?.reason || "신규 유료 등기부 열람·발급·업로드 분석·결제는 기본 차단된다.",
      ...(issuePlan ? { issuePlan } : {}),
    };
  }

  const isWriteBlocked =
    WRITE_INTENT_RE.test(combined) ||
    actionHit?.kind === "write" ||
    paramHit?.kind === "write" ||
    Boolean(pathGuardError) ||
    Boolean(selectorGuardError);

  if (isWriteBlocked) {
    return {
      intent: "FORBIDDEN_WRITE_BLOCKED",
      allowed: false,
      chargeBlocked: false,
      paidBlockedByDefault: true,
      livePaidExecutionEnabled: LIVE_PAID_EXECUTION_ENABLED,
      reason: pathGuardError
        ? maskString(pathGuardError.message)
        : selectorGuardError
          ? maskString(selectorGuardError.message)
          : paramHit?.reason || actionHit?.reason || "고객등록·임기관리 추가·사건연계·삭제·인쇄·전송·자동 로그인은 차단된다.",
    };
  }

  if (READ_INTENT_RE.test(combined) || targetPath) {
    return {
      intent: "EXISTING_REGISTRY_READ",
      allowed: true,
      chargeBlocked: false,
      paidBlockedByDefault: true,
      livePaidExecutionEnabled: LIVE_PAID_EXECUTION_ENABLED,
      reason: "기존 등기부 자료·AI 분석 이력 읽기 전용 조회 허용",
    };
  }

  return {
    intent: "EXISTING_REGISTRY_READ",
    allowed: true,
    chargeBlocked: false,
    paidBlockedByDefault: true,
    livePaidExecutionEnabled: LIVE_PAID_EXECUTION_ENABLED,
    reason: "읽기 전용 기본 경로",
  };
}

export function assertRegistryReadOnlySafety({ path = "", selector = "", text = "", action = "", params = {} } = {}) {
  if (path) guardPath(path);
  if (selector || text) guardAction({ selector, text });

  const textStr = normText(text);
  if (textStr) {
    if (PAID_INTENT_RE.test(textStr)) {
      throw new ColawRegistryError("COLAW_DENIED", `신규 유료 열람·발급 요청 차단: ${textStr}`);
    }
    if (WRITE_INTENT_RE.test(textStr)) {
      throw new ColawRegistryError("COLAW_DENIED", `금지된 쓰기 요청 차단: ${textStr}`);
    }
  }

  const actionHit = classifyActionString(action);
  if (actionHit) {
    throw new ColawRegistryError("COLAW_DENIED", actionHit.reason);
  }

  const paramHit = scanForbiddenParams(params);
  if (paramHit) {
    throw new ColawRegistryError("COLAW_DENIED", paramHit.reason);
  }

  return { ...READ_ONLY_SAFETY_META };
}

export function maskRegistryView(value) {
  return mask(value);
}
