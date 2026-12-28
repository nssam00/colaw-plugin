// 사건·고객 조회 순수 헬퍼 모듈 (브라우저 미의존).
// - 동명이인·다건·미조회·단건 4분류 판별
// - 후속 조건 필터링 시 고정 고객 범위 유지 및 무단 범위 전환/전체 확장 차단
// - 빈 seq 작성 폼·비허용 탭·등록/저장/전송/인쇄 쓰기 동작 차단
// - 기존 lib/colaw.mjs 의 ColawError 및 mask 재사용 (lib/colaw.mjs 무수정)
import { ColawError, mask } from "./colaw.mjs";

export const DEFAULT_SEARCH_FROM = "2000-01-01";
export const ALLOWED_CASE_DETAIL_TABS = Object.freeze(["info", "expense", "limitday", "account"]);
export const FORBIDDEN_WRITE_KEYS = Object.freeze([
  "save",
  "register",
  "regist",
  "insert",
  "update",
  "delete",
  "remove",
  "submit",
  "print",
  "send",
  "sms",
  "fax",
  "mail",
  "pay",
  "trash",
  "merge",
  "copy",
  "upload",
]);

const FORBIDDEN_WRITE_KEY_SET = new Set(FORBIDDEN_WRITE_KEYS.map((k) => k.toLowerCase()));
const FORBIDDEN_ACTION_RE =
  /(save|register|regist|insert|update|delete|remove|submit|print|send|sms|fax|mail|pay|trash|merge|사건등록|고객등록|다른사건으로\s*저장|중복고객통합|국세청\s*전송|문자\s*발송|메일\s*발송|팩스\s*발송|화면\s*인쇄|인쇄|발송|사건부\s*자동생성|입금체크|사건이전|사건전환)/i;

const normText = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const normNameKey = (v) =>
  normText(v)
    .replace(/(\(주\)|주식회사|㈜|\(유\)|유한회사)/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();

function isPositiveSafeDecimalInt(v) {
  const s = normText(v);
  if (!/^\d+$/.test(s)) return false;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0;
}

function isNonNegativeSafeDecimalInt(v) {
  const s = normText(v);
  if (!/^\d+$/.test(s)) return false;
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 0;
}

function getClientSeq(row) {
  const raw = row?._ids?.clientseq ?? row?.clientseq ?? row?.client_seq ?? "";
  return isPositiveSafeDecimalInt(raw) ? normText(raw) : "";
}

function getClientSangho(row) {
  return normText(row?.["상호"] ?? row?.["의뢰인(상호)"] ?? row?.["의뢰인"] ?? row?.sangho ?? "");
}

function getClientRep(row) {
  return normText(row?.["대표자"] ?? row?.representative ?? "");
}

function getClientManageNo(row) {
  return normText(row?.["관리번호"] ?? row?.manageNo ?? "");
}

function getCaseClientIdentity(row) {
  const seq = getClientSeq(row);
  if (seq) return `seq:${seq}`;
  const rep = getClientRep(row);
  const mgmt = getClientManageNo(row);
  if (rep || mgmt) return `meta:${normNameKey(rep)}|${mgmt}`;
  return "";
}

function findHomonymGroups(rows, keyFn, idFn) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    const id = idFn(row);
    if (!key || !id) continue;
    if (!map.has(key)) map.set(key, { key, ids: new Set(), rows: [] });
    const entry = map.get(key);
    entry.ids.add(id);
    entry.rows.push(row);
  }
  const groups = [];
  for (const entry of map.values()) {
    if (entry.ids.size >= 2) {
      groups.push({ key: entry.key, ids: [...entry.ids], count: entry.rows.length });
    }
  }
  return groups;
}

export function classifyLookupResult(
  rows,
  { kind, query = "", total = null, page = 1, lastPage = 1 } = {},
) {
  if (kind !== "case" && kind !== "client") {
    throw new ColawError("COLAW_BAD_ARG", `지원하지 않는 조회 구분: ${kind}`);
  }
  const list = Array.isArray(rows) ? rows : [];
  const totalCount = total == null ? list.length : Number(total);
  const pageNum = Number(page || 1);
  const lastPageNum = Number(lastPage || 1);

  if (list.length === 0) {
    return {
      state: "NO_MATCH",
      kind,
      query: normText(query),
      count: 0,
      total: Number.isFinite(totalCount) ? totalCount : 0,
      page: pageNum,
      lastPage: lastPageNum,
      canOpenDetail: false,
      needsDisambiguation: false,
      homonymGroups: [],
      selected: null,
      reason: "NO_ROWS",
    };
  }

  let homonymGroups = [];
  if (kind === "client") {
    const bySangho = findHomonymGroups(
      list,
      (r) => normNameKey(getClientSangho(r)),
      (r) => getClientSeq(r),
    );
    const byRep = findHomonymGroups(
      list,
      (r) => normNameKey(getClientRep(r)),
      (r) => getClientSeq(r),
    );
    const seen = new Set();
    for (const g of [...bySangho.map((x) => ({ field: "상호", ...x })), ...byRep.map((x) => ({ field: "대표자", ...x }))]) {
      const sig = `${g.field}:${g.key}:${g.ids.join(",")}`;
      if (!seen.has(sig)) {
        seen.add(sig);
        homonymGroups.push(g);
      }
    }
  } else {
    const byClientName = findHomonymGroups(
      list,
      (r) => normNameKey(r?.["의뢰인"] ?? r?.["상호"] ?? ""),
      (r) => getCaseClientIdentity(r),
    );
    homonymGroups = byClientName.map((x) => ({ field: "의뢰인", ...x }));
  }

  if (homonymGroups.length > 0) {
    return {
      state: "HOMONYM_AMBIGUOUS",
      kind,
      query: normText(query),
      count: list.length,
      total: totalCount,
      page: pageNum,
      lastPage: lastPageNum,
      canOpenDetail: false,
      needsDisambiguation: true,
      homonymGroups,
      selected: null,
      reason: "DISTINCT_ENTITIES_SHARE_NAME",
    };
  }

  if (list.length > 1 || totalCount > 1 || lastPageNum > 1) {
    return {
      state: "MULTIPLE_MATCHES",
      kind,
      query: normText(query),
      count: list.length,
      total: totalCount,
      page: pageNum,
      lastPage: lastPageNum,
      canOpenDetail: false,
      needsDisambiguation: true,
      homonymGroups: [],
      selected: null,
      reason: list.length > 1 ? "MULTIPLE_ROWS" : "PAGED_MULTIPLE_RESULTS",
    };
  }

  return {
    state: "SINGLE_MATCH",
    kind,
    query: normText(query),
    count: 1,
    total: 1,
    page: pageNum,
    lastPage: lastPageNum,
    canOpenDetail: true,
    needsDisambiguation: false,
    homonymGroups: [],
    selected: list[0],
    reason: "EXACT_SINGLE_ROW",
  };
}

function rejectWriteKeys(obj, seen = new WeakSet()) {
  if (!obj || typeof obj !== "object") return;
  if (seen.has(obj)) return;
  seen.add(obj);
  if (Array.isArray(obj)) {
    for (const item of obj) rejectWriteKeys(item, seen);
    return;
  }
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_WRITE_KEY_SET.has(key.toLowerCase())) {
      throw new ColawError("COLAW_READONLY_VIOLATION", `읽기 전용 조회에서 금지된 키: ${key}`);
    }
    const val = obj[key];
    if (val && typeof val === "object") rejectWriteKeys(val, seen);
  }
}

function normalizeClientScope(cs) {
  if (!cs) return null;
  if (!isPositiveSafeDecimalInt(cs.clientseq)) {
    throw new ColawError("COLAW_BAD_ARG", "clientScope.clientseq 는 양의 안전한 십진 정수여야 한다");
  }
  const seq = normText(cs.clientseq);
  const refRaw = cs.ref == null || normText(cs.ref) === "" ? seq : normText(cs.ref);
  if (!isPositiveSafeDecimalInt(refRaw)) {
    throw new ColawError("COLAW_BAD_ARG", "clientScope.ref 는 양의 안전한 십진 정수여야 한다");
  }
  const reforderRaw = cs.reforder == null || normText(cs.reforder) === "" ? "0" : normText(cs.reforder);
  if (!isNonNegativeSafeDecimalInt(reforderRaw)) {
    throw new ColawError("COLAW_BAD_ARG", "clientScope.reforder 는 0 이상의 안전한 십진 정수여야 한다");
  }
  return {
    clientseq: seq,
    ref: refRaw,
    reforder: reforderRaw,
    sangho: normText(cs.sangho),
    representative: normText(cs.representative),
  };
}

export function createLookupScope(opts = {}) {
  rejectWriteKeys(opts);
  if (opts.extra && typeof opts.extra === "object") rejectWriteKeys(opts.extra);
  const kind = opts.kind || "case";
  if (kind !== "case" && kind !== "client") {
    throw new ColawError("COLAW_BAD_ARG", `지원하지 않는 범위 구분: ${kind}`);
  }
  const clientScope = normalizeClientScope(opts.clientScope);
  const query = normText(opts.query ?? clientScope?.sangho ?? "");
  const by = normText(opts.by) || (kind === "case" ? "의뢰인" : "의뢰인(상호)");
  const fromRaw = normText(opts.from);
  const from = fromRaw || (kind === "case" && (query || clientScope) ? DEFAULT_SEARCH_FROM : "");

  return {
    kind,
    clientScope,
    query,
    by,
    from,
    to: normText(opts.to),
    status: normText(opts.status),
    category: normText(opts.category),
    mandatary: normText(opts.mandatary),
    extra: opts.extra && typeof opts.extra === "object" ? { ...opts.extra } : {},
    turnCount: 1,
    scopeSwitched: false,
  };
}

export function applyFollowUpFilter(scope, patch = {}, { allowClientSwitch = false } = {}) {
  if (!scope || typeof scope !== "object") {
    throw new ColawError("COLAW_BAD_ARG", "유효한 조회 범위 객체(scope)가 필요하다");
  }
  rejectWriteKeys(patch);
  if (patch.extra && typeof patch.extra === "object") rejectWriteKeys(patch.extra);

  const hasCurrentClient = Boolean(scope.clientScope || scope.query);
  const wantsClientScopeChange =
    Object.prototype.hasOwnProperty.call(patch, "clientScope") &&
    (patch.clientScope == null ||
      !scope.clientScope ||
      normText(patch.clientScope.clientseq) !== scope.clientScope.clientseq);
  const wantsQueryChange =
    Object.prototype.hasOwnProperty.call(patch, "query") &&
    normText(patch.query) !== scope.query;
  const clearingQuery =
    Object.prototype.hasOwnProperty.call(patch, "query") && normText(patch.query) === "";

  if (hasCurrentClient && (wantsClientScopeChange || wantsQueryChange || clearingQuery)) {
    if (!allowClientSwitch) {
      throw new ColawError(
        "SCOPE_CLIENT_SWITCH_BLOCKED",
        "후속 조건 필터링 중 고정 고객 범위를 비우거나 다른 고객으로 전환할 수 없다(allowClientSwitch: true 명시 필요)",
      );
    }
    const nextClientScope = Object.prototype.hasOwnProperty.call(patch, "clientScope")
      ? normalizeClientScope(patch.clientScope)
      : null;
    const nextQuery = Object.prototype.hasOwnProperty.call(patch, "query")
      ? normText(patch.query)
      : nextClientScope?.sangho ?? "";
    const nextFrom =
      normText(patch.from) ||
      (scope.kind === "case" && (nextQuery || nextClientScope) ? DEFAULT_SEARCH_FROM : "");
    return {
      kind: scope.kind,
      clientScope: nextClientScope,
      query: nextQuery,
      by: normText(patch.by) || (scope.kind === "case" ? "의뢰인" : "의뢰인(상호)"),
      from: nextFrom,
      to: normText(patch.to),
      status: normText(patch.status),
      category: normText(patch.category),
      mandatary: normText(patch.mandatary),
      extra: patch.extra && typeof patch.extra === "object" ? { ...patch.extra } : {},
      turnCount: Number(scope.turnCount || 1) + 1,
      scopeSwitched: true,
    };
  }

  if (!hasCurrentClient && (patch.clientScope != null || normText(patch.query) !== "")) {
    const nextClientScope = Object.prototype.hasOwnProperty.call(patch, "clientScope")
      ? normalizeClientScope(patch.clientScope)
      : null;
    const nextQuery = Object.prototype.hasOwnProperty.call(patch, "query")
      ? normText(patch.query)
      : nextClientScope?.sangho ?? "";
    const nextFrom = Object.prototype.hasOwnProperty.call(patch, "from")
      ? normText(patch.from)
      : scope.from || (scope.kind === "case" && (nextQuery || nextClientScope) ? DEFAULT_SEARCH_FROM : "");
    return {
      kind: scope.kind,
      clientScope: nextClientScope,
      query: nextQuery,
      by: Object.prototype.hasOwnProperty.call(patch, "by") ? normText(patch.by) || scope.by : scope.by,
      from: nextFrom,
      to: Object.prototype.hasOwnProperty.call(patch, "to") ? normText(patch.to) : scope.to,
      status: Object.prototype.hasOwnProperty.call(patch, "status") ? normText(patch.status) : scope.status,
      category: Object.prototype.hasOwnProperty.call(patch, "category") ? normText(patch.category) : scope.category,
      mandatary: Object.prototype.hasOwnProperty.call(patch, "mandatary") ? normText(patch.mandatary) : scope.mandatary,
      extra:
        patch.extra && typeof patch.extra === "object"
          ? { ...scope.extra, ...patch.extra }
          : { ...scope.extra },
      turnCount: Number(scope.turnCount || 1) + 1,
      scopeSwitched: Boolean(allowClientSwitch),
    };
  }

  return {
    kind: scope.kind,
    clientScope: scope.clientScope ? { ...scope.clientScope } : null,
    query: scope.query,
    by: Object.prototype.hasOwnProperty.call(patch, "by") ? normText(patch.by) || scope.by : scope.by,
    from: Object.prototype.hasOwnProperty.call(patch, "from") ? normText(patch.from) || scope.from : scope.from,
    to: Object.prototype.hasOwnProperty.call(patch, "to") ? normText(patch.to) : scope.to,
    status: Object.prototype.hasOwnProperty.call(patch, "status") ? normText(patch.status) : scope.status,
    category: Object.prototype.hasOwnProperty.call(patch, "category") ? normText(patch.category) : scope.category,
    mandatary: Object.prototype.hasOwnProperty.call(patch, "mandatary") ? normText(patch.mandatary) : scope.mandatary,
    extra:
      patch.extra && typeof patch.extra === "object"
        ? { ...scope.extra, ...patch.extra }
        : { ...scope.extra },
    turnCount: Number(scope.turnCount || 1) + 1,
    scopeSwitched: false,
  };
}

export function formatScopeSummary(scope) {
  if (!scope) return "현재 범위: 없음";
  const parts = [];
  const label = scope.by || (scope.kind === "case" ? "의뢰인" : "의뢰인(상호)");
  if (scope.clientScope) {
    const namePart = scope.clientScope.sangho || scope.query || "-";
    parts.push(`${label}=${namePart} (clientseq=${scope.clientScope.clientseq})`);
  } else if (scope.query) {
    parts.push(`${label}=${scope.query}`);
  }
  if (scope.kind === "case" && (scope.from || scope.to)) {
    parts.push(`기간=${scope.from || "전체"}~${scope.to || "전체"}`);
  }
  if (scope.category) parts.push(`대분류=${scope.category}`);
  if (scope.status) parts.push(`진행상태=${scope.status}`);
  if (scope.mandatary) parts.push(`수임자=${scope.mandatary}`);
  for (const [k, v] of Object.entries(scope.extra || {})) {
    if (normText(v)) parts.push(`${k}=${normText(v)}`);
  }
  return `현재 범위: ${parts.length ? parts.join(" · ") : "전체"}`;
}

export function validateDetailTarget({ kind, seq, year, tabs } = {}) {
  if (kind !== "case" && kind !== "client") {
    throw new ColawError("COLAW_BAD_ARG", `지원하지 않는 상세 구분: ${kind}`);
  }
  const seqStr = normText(seq);
  if (!isPositiveSafeDecimalInt(seqStr)) {
    throw new ColawError("COLAW_DENIED", `유효하지 않은 ${kind} seq: '${seqStr}' (빈 seq 또는 0 작성 폼 차단)`);
  }

  if (kind === "client") {
    return { kind: "client", seq: seqStr, path: "/clientManage/clientInfo" };
  }

  const yearStr = normText(year);
  if (!isPositiveSafeDecimalInt(yearStr)) {
    throw new ColawError("COLAW_DENIED", `유효하지 않은 diaryyear: '${yearStr}' (양의 안전한 십진 정수 필수)`);
  }

  const requestedTabs = Array.isArray(tabs)
    ? tabs.map((t) => normText(t)).filter(Boolean)
    : tabs
      ? String(tabs).split(",").map((t) => normText(t)).filter(Boolean)
      : ["info", "expense", "limitday"];
  if (!requestedTabs.length) {
    throw new ColawError("COLAW_BAD_ARG", "조회할 상세 탭이 비어 있다");
  }
  for (const t of requestedTabs) {
    if (!ALLOWED_CASE_DETAIL_TABS.includes(t)) {
      throw new ColawError("COLAW_DENIED", `허용되지 않은 사건 상세 탭: ${t}`);
    }
  }
  return {
    kind: "case",
    seq: seqStr,
    year: yearStr,
    tabs: requestedTabs,
    path: "/caseManage/popupCaseInfo",
  };
}

export function assertReadOnlySafety(report) {
  if (!report || typeof report !== "object") {
    throw new ColawError("COLAW_READONLY_VIOLATION", "안전 플래그 보고 객체가 필요하다");
  }
  for (const flag of ["registered", "saved", "submitted", "printed"]) {
    if (report[flag] !== false) {
      throw new ColawError("COLAW_READONLY_VIOLATION", `읽기 전용 위반: ${flag}=${String(report[flag])}`);
    }
  }
  if (typeof report.action === "string" && FORBIDDEN_ACTION_RE.test(report.action)) {
    throw new ColawError("COLAW_READONLY_VIOLATION", `금지된 쓰기·전송·등록 동작 감지: ${report.action}`);
  }
  return true;
}

export function maskLookupRecord(record) {
  return mask(record);
}
