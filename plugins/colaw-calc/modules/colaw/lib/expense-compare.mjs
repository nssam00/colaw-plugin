// 저장 견적 조회·검산·비교 순수 헬퍼 모듈 (브라우저 미의존).
// - 서로 다른 견적(division, casebasicsseq, diaryyear) 식별 및 동일 견적 중복 비교 차단
// - 공과금·보수액 소계, 부가가치세 10% 교차 검산, 총합계 4단계 산술 검산
// - 항목별 비교(동일 항목명 복수 행 보존), 차액 합계 검산, 계산근거(basis) 차이 추출
// - 신규 계산(colaw-calc)과 저장 견적 조회·비교(colaw-expense) 의도 구분
// - 저장·재계산·사건전환·인쇄·전송 쓰기 동작 차단 및 민감정보 마스킹
import { ColawError, mask } from "./colaw.mjs";

export const DEFAULT_EXPENSE_SEARCH_FROM = "2000-01-01";
export const ALLOWED_EXPENSE_DIVISIONS = Object.freeze(["single", "case"]);
export const EXPENSE_DISCLAIMER =
  "이 결과는 사무소가 코로에 저장·계산한 참고값이며, 산술 검산 외 법정 요율·적정성 판단은 사람이 확인한다.";

export const FORBIDDEN_EXPENSE_WRITE_KEYS = Object.freeze([
  "save",
  "insert",
  "update",
  "delete",
  "remove",
  "register",
  "regist",
  "calculate",
  "recalculate",
  "calc",
  "makeCase",
  "convert",
  "submit",
  "print",
  "send",
  "sms",
  "fax",
  "mail",
  "pay",
  "trash",
  "copy",
  "saveAs",
  "upload",
  "excel",
]);

const FORBIDDEN_WRITE_KEY_SET = new Set(FORBIDDEN_EXPENSE_WRITE_KEYS.map((k) => k.toLowerCase()));
const FORBIDDEN_ACTION_RE =
  /(#?insert-expense|#?update-expense|#?save-as-expense|#?delete-expense|#?expense-auto-calculate|#?using-expense-make-case|#?print-expense(?:-imgsave)?|save|insert|update|delete|remove|register|regist|recalculate|calculate|makecase|submit|print|send|sms|fax|mail|pay|trash|copy|upload|excel|저장|수정|삭제|복제|재계산|신규\s*계산|빠른비용\s*계산하기|사건전환|사건등록|인쇄|캡쳐|엑셀|국세청\s*전송|문자\s*발송|메일\s*발송|팩스\s*발송|결제|휴지통)/i;

const normText = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const normKey = (v) =>
  normText(v)
    .replace(/(\(주\)|주식회사|㈜|\(유\)|유한회사)/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();

function isCanonicalPositiveSafeDecimalInt(v) {
  if (typeof v === "number") {
    return Number.isSafeInteger(v) && v > 0;
  }
  if (typeof v !== "string") return false;
  const s = v.trim();
  if (!/^[1-9]\d*$/.test(s)) return false;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0;
}

export function parseWonAmount(value, { label = "금액", allowEmpty = false, allowNegative = false } = {}) {
  if (value == null || value === "") {
    if (allowEmpty) return 0;
    throw new ColawError("COLAW_BAD_AMOUNT", `${label} 값이 비어 있다`);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
      throw new ColawError("COLAW_BAD_AMOUNT", `${label}은(는) 안전한 정수여야 한다: ${String(value)}`);
    }
    if (!allowNegative && value < 0) {
      throw new ColawError("COLAW_BAD_AMOUNT", `${label}은(는) 음수일 수 없다: ${value}`);
    }
    return value === 0 ? 0 : value;
  }
  if (typeof value !== "string") {
    throw new ColawError("COLAW_BAD_AMOUNT", `${label} 형식이 올바르지 않다: ${typeof value}`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    if (allowEmpty) return 0;
    throw new ColawError("COLAW_BAD_AMOUNT", `${label} 값이 비어 있다`);
  }
  const withoutUnit = trimmed.replace(/\s*원$/, "");
  if (!withoutUnit) {
    throw new ColawError("COLAW_BAD_AMOUNT", `${label} 숫자 파싱 실패: ${trimmed}`);
  }
  if (/\s/.test(withoutUnit)) {
    throw new ColawError("COLAW_BAD_AMOUNT", `${label} 숫자 내부 공백은 허용하지 않는다: ${trimmed}`);
  }
  const isPlainInt = /^(?:0|-?[1-9]\d*)$/.test(withoutUnit);
  const isCommaInt = /^-?[1-9]\d{0,2}(?:,\d{3})+$/.test(withoutUnit);
  if (!isPlainInt && !isCommaInt) {
    throw new ColawError("COLAW_BAD_AMOUNT", `${label} 숫자 형식 오류(정수 또는 3자리 쉼표만 허용): ${trimmed}`);
  }
  const n = Number(withoutUnit.replace(/,/g, ""));
  if (!Number.isSafeInteger(n)) {
    throw new ColawError("COLAW_BAD_AMOUNT", `${label}이(가) 안전한 정수 범위를 벗어났다: ${trimmed}`);
  }
  if (!allowNegative && n < 0) {
    throw new ColawError("COLAW_BAD_AMOUNT", `${label}은(는) 음수일 수 없다: ${trimmed}`);
  }
  return n === 0 ? 0 : n;
}

function normalizeCanonicalPositiveId(raw, fieldName) {
  if (!isCanonicalPositiveSafeDecimalInt(raw)) {
    const shown = raw === undefined || raw === null || String(raw).trim() === "" ? "(empty)" : String(raw).trim();
    throw new ColawError(
      "COLAW_DENIED",
      `${fieldName}는 선행 0 없는 1 이상의 안전한 십진 정수(/^[1-9]\\d*$/)여야 한다: ${shown}`,
    );
  }
  return typeof raw === "number" ? String(raw) : raw.trim();
}

function normalizeDivision(rawDivision, { allowOmitted = true } = {}) {
  if (rawDivision === undefined && allowOmitted) return "single";
  if (typeof rawDivision !== "string") {
    throw new ColawError(
      "COLAW_DENIED",
      `허용되지 않는 비용내역서 구분(division): ${String(rawDivision)}. 허용: ${ALLOWED_EXPENSE_DIVISIONS.join(", ")}`,
    );
  }
  const div = rawDivision.trim();
  if (!ALLOWED_EXPENSE_DIVISIONS.includes(div)) {
    throw new ColawError(
      "COLAW_DENIED",
      `허용되지 않는 비용내역서 구분(division): ${div || "(empty)"}. 허용: ${ALLOWED_EXPENSE_DIVISIONS.join(", ")}`,
    );
  }
  return div;
}

export function validateExpenseTarget({ casebasicsseq, diaryyear, division } = {}) {
  const div = normalizeDivision(division, { allowOmitted: true });
  const seq = normalizeCanonicalPositiveId(casebasicsseq, "casebasicsseq");
  const year = normalizeCanonicalPositiveId(diaryyear, "diaryyear");
  return {
    ok: true,
    division: div,
    casebasicsseq: seq,
    diaryyear: year,
    quoteKey: `${div}:${seq}:${year}`,
    path: "/caseManage/popupExpenseView",
    readOnly: true,
    recalculated: false,
    saved: false,
    submitted: false,
    printed: false,
    registered: false,
  };
}

function resolveRowDivision(row) {
  const hasTop = row != null && Object.prototype.hasOwnProperty.call(row, "division") && row.division !== undefined;
  const hasId = row?._ids != null && Object.prototype.hasOwnProperty.call(row._ids, "division") && row._ids.division !== undefined;
  if (!hasTop && !hasId) return "single";
  const topDiv = hasTop ? normalizeDivision(row.division, { allowOmitted: false }) : null;
  const idDiv = hasId ? normalizeDivision(row._ids.division, { allowOmitted: false }) : null;
  if (topDiv !== null && idDiv !== null && topDiv !== idDiv) {
    throw new ColawError(
      "COLAW_DENIED",
      `비용내역서 구분(division) 불일치: row.division=${topDiv} vs _ids.division=${idDiv}`,
    );
  }
  return topDiv ?? idDiv;
}

function resolveRowIdField(row, fieldName) {
  const hasTop = row != null && Object.prototype.hasOwnProperty.call(row, fieldName) && row[fieldName] !== undefined;
  const hasId = row?._ids != null && Object.prototype.hasOwnProperty.call(row._ids, fieldName) && row._ids[fieldName] !== undefined;
  if (!hasTop && !hasId) return "";
  const topVal = hasTop ? normalizeCanonicalPositiveId(row[fieldName], fieldName) : null;
  const idVal = hasId ? normalizeCanonicalPositiveId(row._ids[fieldName], fieldName) : null;
  if (topVal !== null && idVal !== null && topVal !== idVal) {
    throw new ColawError(
      "COLAW_DENIED",
      `${fieldName} 불일치: row.${fieldName}=${topVal} vs _ids.${fieldName}=${idVal}`,
    );
  }
  return topVal ?? idVal;
}

function resolveRowIdentity(row) {
  const div = resolveRowDivision(row);
  const seq = resolveRowIdField(row, "casebasicsseq");
  const year = resolveRowIdField(row, "diaryyear");
  const quoteKey = seq && year ? `${div}:${seq}:${year}` : "";
  return { division: div, casebasicsseq: seq, diaryyear: year, quoteKey };
}

function resolveRowQuoteKey(row) {
  return resolveRowIdentity(row).quoteKey;
}

function findDuplicateTitleGroups(rows) {
  const byTitle = new Map();
  for (const row of rows) {
    const title = normKey(row?.["사건명"] ?? row?.title ?? "");
    const key = resolveRowQuoteKey(row);
    if (!title || !key) continue;
    if (!byTitle.has(title)) byTitle.set(title, { title: normText(row?.["사건명"] ?? row?.title ?? ""), quoteKeys: new Set(), rows: [] });
    const entry = byTitle.get(title);
    entry.quoteKeys.add(key);
    entry.rows.push(row);
  }
  const groups = [];
  for (const entry of byTitle.values()) {
    if (entry.quoteKeys.size >= 2) {
      groups.push({ title: entry.title, quoteKeys: [...entry.quoteKeys], count: entry.rows.length });
    }
  }
  return groups;
}

export function maskExpenseRecord(record) {
  if (record == null) return record;
  return mask(record);
}

export function classifyExpenseList(rows, { query = "", total = null, page = 1, lastPage = 1 } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const totalCount = total == null ? list.length : Number(total);
  const pageNum = Number(page || 1);
  const lastPageNum = Number(lastPage || 1);

  if (list.length === 0) {
    return {
      state: "NO_MATCH",
      query: normText(query),
      count: 0,
      total: Number.isFinite(totalCount) ? totalCount : 0,
      page: pageNum,
      lastPage: lastPageNum,
      distinctQuoteCount: 0,
      distinctQuoteKeys: [],
      divisions: [],
      canOpenDetail: false,
      canCompare: false,
      needsDisambiguation: false,
      duplicateTitleGroups: [],
      items: [],
      message: "일치하는 저장 비용내역서가 없습니다. 신규 계산·저장은 수행하지 않습니다.",
    };
  }

  const resolvedRows = list.map((row) => ({ row, id: resolveRowIdentity(row) }));
  const distinctKeys = [...new Set(resolvedRows.map((x) => x.id.quoteKey).filter(Boolean))];
  const divisions = [...new Set(resolvedRows.map((x) => x.id.division))];
  const maskedItems = resolvedRows.map(({ row, id }) =>
    maskExpenseRecord({
      quoteKey: id.quoteKey || null,
      division: id.division,
      casebasicsseq: id.casebasicsseq,
      diaryyear: id.diaryyear,
      사건명: normText(row?.["사건명"] ?? row?.title ?? ""),
      의뢰인: normText(row?.["의뢰인"] ?? row?.["의뢰인-상대방"] ?? row?.clientName ?? ""),
      상대방: normText(row?.["상대방"] ?? row?.opponent ?? ""),
      작성일: normText(row?.["작성일"] ?? row?.writtenDate ?? ""),
      비용합계: row?.["비용합계"] ?? row?.totalSum ?? null,
    }),
  );

  const duplicateTitleGroups = findDuplicateTitleGroups(list);
  if (list.length >= 2 && duplicateTitleGroups.length > 0) {
    return {
      state: "AMBIGUOUS_DUPLICATE_TITLE",
      query: normText(query),
      count: list.length,
      total: Number.isFinite(totalCount) ? totalCount : list.length,
      page: pageNum,
      lastPage: lastPageNum,
      distinctQuoteCount: distinctKeys.length,
      distinctQuoteKeys: distinctKeys,
      divisions,
      canOpenDetail: false,
      canCompare: distinctKeys.length >= 2,
      needsDisambiguation: true,
      duplicateTitleGroups,
      items: maskedItems,
      message: "동일·유사 제목의 저장 견적이 복수 존재합니다. 구분표(구분·seq·연도·작성일·합계)로 대상을 확정해 주세요.",
    };
  }

  if (list.length >= 2 || totalCount > 1 || lastPageNum > 1) {
    return {
      state: "MULTIPLE_MATCHES",
      query: normText(query),
      count: list.length,
      total: Number.isFinite(totalCount) ? totalCount : list.length,
      page: pageNum,
      lastPage: lastPageNum,
      distinctQuoteCount: distinctKeys.length,
      distinctQuoteKeys: distinctKeys,
      divisions,
      canOpenDetail: false,
      canCompare: distinctKeys.length >= 2,
      needsDisambiguation: true,
      duplicateTitleGroups: [],
      items: maskedItems,
      message: "복수 저장 견적이 조회되었습니다. 상세 확인할 1건 또는 비교할 서로 다른 2건을 선택해 주세요.",
    };
  }

  return {
    state: "SINGLE_MATCH",
    query: normText(query),
    count: 1,
    total: Number.isFinite(totalCount) ? totalCount : 1,
    page: pageNum,
    lastPage: lastPageNum,
    distinctQuoteCount: distinctKeys.length,
    distinctQuoteKeys: distinctKeys,
    divisions,
    canOpenDetail: distinctKeys.length === 1,
    canCompare: false,
    needsDisambiguation: false,
    duplicateTitleGroups: [],
    selected: maskedItems[0],
    items: maskedItems,
    message: "단건 저장 견적이 식별되었습니다.",
  };
}

function getExpenseItems(expense, kind) {
  if (kind === "gong") {
    return Array.isArray(expense?.items?.["공과금"])
      ? expense.items["공과금"]
      : Array.isArray(expense?.gongMoneyList)
        ? expense.gongMoneyList
        : [];
  }
  return Array.isArray(expense?.items?.["보수액"])
    ? expense.items["보수액"]
    : Array.isArray(expense?.boMoneyList)
      ? expense.boMoneyList
      : [];
}

function getReportedTotalField(totals, keys, label) {
  for (const k of keys) {
    if (totals && Object.prototype.hasOwnProperty.call(totals, k) && totals[k] !== undefined) {
      return parseWonAmount(totals[k], { label, allowEmpty: false, allowNegative: false });
    }
  }
  throw new ColawError("COLAW_BAD_AMOUNT", `${label} 필드가 누락되었다 (${keys.join("/")})`);
}

function isEmptyMoneyValue(rawMoney) {
  return rawMoney === undefined || rawMoney === null || (typeof rawMoney === "string" && rawMoney.trim() === "");
}

function getRawMoneyValue(item) {
  if (item && Object.prototype.hasOwnProperty.call(item, "money")) return item.money;
  if (item && Object.prototype.hasOwnProperty.call(item, "amount")) return item.amount;
  return undefined;
}

function inspectExpenseLineItems(rawItems, sectionLabel) {
  const confirmedItems = [];
  const unconfirmedItems = [];
  const placeholderItems = [];
  const unnamedNonZeroItems = [];

  for (let idx = 0; idx < (rawItems || []).length; idx++) {
    const item = rawItems[idx];
    const name = normText(item?.name ?? item?.["항목"] ?? "");
    const code = normText(item?.code ?? "");
    const rawMoney = getRawMoneyValue(item);
    const label = `${sectionLabel}[${idx}](${name || "무명항목"})`;
    const isBlankMeta = name === "" && code === "";
    const emptyMoney = isEmptyMoneyValue(rawMoney);

    // 빈 화면 자리표시 행: 항목명과 코드가 모두 비어 있고 금액도 비었거나 정상 0원인 행만 구분 제외
    if (isBlankMeta) {
      if (emptyMoney) {
        placeholderItems.push({ index: idx, section: sectionLabel, name, code, kind: "EMPTY_PLACEHOLDER", reason: "항목명·코드·금액 모두 비어 있음" });
        continue;
      }
      const parsed = parseWonAmount(rawMoney, { label, allowEmpty: false, allowNegative: false });
      if (parsed === 0) {
        placeholderItems.push({ index: idx, section: sectionLabel, name, code, kind: "EMPTY_PLACEHOLDER", reason: "항목명·코드가 비어 있고 금액이 0원인 빈 슬롯" });
        continue;
      }
      const row = { index: idx, section: sectionLabel, name, code, money: parsed, confirmed: true, kind: "CONFIRMED" };
      confirmedItems.push(row);
      unnamedNonZeroItems.push(row);
      continue;
    }

    // 실제 금액 미확인 행: 항목명 또는 코드가 존재하는데 금액이 비어 있음 (정상 0원과 구분, 0 치환 금지)
    if (emptyMoney) {
      unconfirmedItems.push({ index: idx, section: sectionLabel, name, code, money: null, confirmed: false, kind: "UNCONFIRMED_AMOUNT" });
      continue;
    }

    const parsed = parseWonAmount(rawMoney, { label, allowEmpty: false, allowNegative: false });
    confirmedItems.push({ index: idx, section: sectionLabel, name, code, money: parsed, confirmed: true, kind: "CONFIRMED" });
  }

  return {
    confirmedItems,
    unconfirmedItems,
    placeholderItems,
    unnamedNonZeroItems,
    comparableItems: [...confirmedItems, ...unconfirmedItems],
  };
}

export function verifyExpenseTotals(expense) {
  if (!expense || typeof expense !== "object") {
    throw new ColawError("COLAW_BAD_ARG", "검산할 비용내역서 객체가 필요하다");
  }
  const gongInspect = inspectExpenseLineItems(getExpenseItems(expense, "gong"), "공과금");
  const boInspect = inspectExpenseLineItems(getExpenseItems(expense, "bo"), "보수액");
  const totals = expense.totals && typeof expense.totals === "object" ? expense.totals : expense;

  const gongItemsSum = gongInspect.confirmedItems.reduce((acc, i) => acc + i.money, 0);
  const boItemsSum = boInspect.confirmedItems.reduce((acc, i) => acc + i.money, 0);

  const reportedGong = getReportedTotalField(totals, ["공과금소계", "공과금합계", "gongsumvalue", "gongSum"], "공과금 소계");
  const reportedBo = getReportedTotalField(totals, ["보수액소계", "보수액합계", "bosumvalue", "boSum"], "보수액 소계");
  const reportedVat = getReportedTotalField(totals, ["부가가치세", "부가세", "dcsumvalue", "vat"], "부가가치세");
  const reportedTotal = getReportedTotalField(totals, ["합계", "총합계", "totalsumvalue", "totalSum"], "총합계");

  const expectedVat = Math.round(boItemsSum * 0.1);
  const computedFromItems = gongItemsSum + boItemsSum + reportedVat;
  const computedFromReportedSubtotals = reportedGong + reportedBo + reportedVat;

  const gongDelta = reportedGong - gongItemsSum;
  const boDelta = reportedBo - boItemsSum;
  const vatDelta = reportedVat - expectedVat;
  const deltaFromItems = reportedTotal - computedFromItems;
  const deltaFromReportedSubtotals = reportedTotal - computedFromReportedSubtotals;

  const unconfirmedItems = [...gongInspect.unconfirmedItems, ...boInspect.unconfirmedItems];
  const unnamedNonZeroItems = [...gongInspect.unnamedNonZeroItems, ...boInspect.unnamedNonZeroItems];

  const warnings = [];
  for (const u of unconfirmedItems) {
    warnings.push({
      code: "UNCONFIRMED_ITEM_AMOUNT",
      message: `${u.section} 금액 미확인 항목(정상 0원과 구분, 검산 성공 불가): ${u.name || u.code || `#${u.index}`}`,
    });
  }
  for (const u of unnamedNonZeroItems) {
    warnings.push({
      code: "UNNAMED_NONZERO_ITEM",
      message: `${u.section} 무명 실금액 항목(${u.money.toLocaleString("ko-KR")}원): 항목명 누락 여부를 확인하세요`,
    });
  }
  if (gongDelta !== 0) {
    warnings.push({
      code: "GONG_SUBTOTAL_MISMATCH",
      message: `공과금 소계 불일치: 항목 합계 ${gongItemsSum.toLocaleString("ko-KR")}원 vs 화면 소계 ${reportedGong.toLocaleString("ko-KR")}원 (차액 ${gongDelta.toLocaleString("ko-KR")}원)`,
    });
  }
  if (boDelta !== 0) {
    warnings.push({
      code: "BO_SUBTOTAL_MISMATCH",
      message: `보수액 소계 불일치: 항목 합계 ${boItemsSum.toLocaleString("ko-KR")}원 vs 화면 소계 ${reportedBo.toLocaleString("ko-KR")}원 (차액 ${boDelta.toLocaleString("ko-KR")}원)`,
    });
  }
  if (vatDelta !== 0) {
    warnings.push({
      code: "VAT_DIFFERS_FROM_10_PERCENT",
      message: `부가세 10% 기준 차이(면세·할인·수기조정 확인 필요): 기대값 ${expectedVat.toLocaleString("ko-KR")}원 vs 화면 값 ${reportedVat.toLocaleString("ko-KR")}원 (차액 ${vatDelta.toLocaleString("ko-KR")}원)`,
    });
  }
  if (deltaFromItems !== 0 || deltaFromReportedSubtotals !== 0) {
    warnings.push({
      code: "TOTAL_MISMATCH",
      message: `총합계 불일치: 화면 총합계 ${reportedTotal.toLocaleString("ko-KR")}원 vs 항목 합+부가세 ${computedFromItems.toLocaleString("ko-KR")}원 / 소계 합+부가세 ${computedFromReportedSubtotals.toLocaleString("ko-KR")}원`,
    });
  }

  const gongOk = gongDelta === 0 && gongInspect.unconfirmedItems.length === 0;
  const boOk = boDelta === 0 && boInspect.unconfirmedItems.length === 0;
  const vatTenPercentOk = vatDelta === 0 && boInspect.unconfirmedItems.length === 0;
  const totalOk = deltaFromItems === 0 && unconfirmedItems.length === 0;
  const reportedSubtotalsConsistent = deltaFromReportedSubtotals === 0;
  const ok = gongOk && boOk && totalOk && reportedSubtotalsConsistent && unconfirmedItems.length === 0;

  return {
    ok,
    allArithmeticExact: ok && vatTenPercentOk,
    unconfirmedItems,
    gong: {
      itemCount: gongInspect.confirmedItems.length,
      unconfirmedCount: gongInspect.unconfirmedItems.length,
      placeholderCount: gongInspect.placeholderItems.length,
      itemsSum: gongItemsSum,
      reportedSubtotal: reportedGong,
      delta: gongDelta,
      ok: gongOk,
    },
    bo: {
      itemCount: boInspect.confirmedItems.length,
      unconfirmedCount: boInspect.unconfirmedItems.length,
      placeholderCount: boInspect.placeholderItems.length,
      itemsSum: boItemsSum,
      reportedSubtotal: reportedBo,
      delta: boDelta,
      ok: boOk,
    },
    vat: {
      expectedTenPercent: expectedVat,
      reportedVat,
      delta: vatDelta,
      tenPercentOk: vatTenPercentOk,
    },
    total: {
      computedFromItems,
      computedFromReportedSubtotals,
      reportedTotal,
      deltaFromItems,
      deltaFromReportedSubtotals,
      ok: totalOk,
      reportedSubtotalsConsistent,
    },
    warnings,
    disclaimer: EXPENSE_DISCLAIMER,
  };
}

function indexLineItems(rawItems, sectionLabel) {
  const inspected = inspectExpenseLineItems(rawItems, sectionLabel);
  const occurrence = new Map();
  const indexed = new Map();
  for (const item of inspected.comparableItems) {
    const baseKey = normKey(item.name) || (item.code ? `code:${normKey(item.code)}` : "(무명항목)");
    const idx = (occurrence.get(baseKey) || 0) + 1;
    occurrence.set(baseKey, idx);
    const key = idx === 1 ? baseKey : `${baseKey}#${idx}`;
    const rawLabel = item.name || item.code || "(무명항목)";
    indexed.set(key, { ...item, key, displayName: idx === 1 ? rawLabel : `${rawLabel} (#${idx})` });
  }
  return indexed;
}

function diffSectionItems(itemsA, itemsB, sectionLabel) {
  const mapA = indexLineItems(itemsA, `${sectionLabel}A`);
  const mapB = indexLineItems(itemsB, `${sectionLabel}B`);
  const keys = [...new Set([...mapA.keys(), ...mapB.keys()])];
  const rows = [];
  for (const key of keys) {
    const a = mapA.get(key) || null;
    const b = mapB.get(key) || null;
    const hasUnconfirmed = (a && !a.confirmed) || (b && !b.confirmed);
    const amountA = a ? (a.confirmed ? a.money : null) : 0;
    const amountB = b ? (b.confirmed ? b.money : null) : 0;
    if (hasUnconfirmed) {
      rows.push({
        name: (a || b).displayName,
        codeA: a?.code || "",
        codeB: b?.code || "",
        amountA,
        amountB,
        diff: null,
        status: "UNCONFIRMED",
      });
      continue;
    }
    const diff = amountB - amountA;
    let status;
    if (a && !b) status = "ONLY_IN_A";
    else if (!a && b) status = "ONLY_IN_B";
    else if (diff === 0) status = "SAME";
    else if (diff > 0) status = "INCREASED";
    else status = "DECREASED";
    rows.push({
      name: (a || b).displayName,
      codeA: a?.code || "",
      codeB: b?.code || "",
      amountA,
      amountB,
      diff,
      status,
    });
  }
  return rows;
}

function flattenBasis(basis, prefix = "", out = new Map()) {
  if (!basis || typeof basis !== "object") return out;
  for (const [k, v] of Object.entries(basis)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      flattenBasis(v, fullKey, out);
    } else {
      out.set(fullKey, normText(v));
    }
  }
  return out;
}

export function compareSavedExpenses(quoteA, quoteB) {
  const targetA = validateExpenseTarget({
    casebasicsseq: quoteA?.casebasicsseq ?? quoteA?._ids?.casebasicsseq,
    diaryyear: quoteA?.diaryyear ?? quoteA?._ids?.diaryyear,
    division:
      quoteA != null && Object.prototype.hasOwnProperty.call(quoteA, "division")
        ? quoteA.division
        : quoteA?._ids != null && Object.prototype.hasOwnProperty.call(quoteA._ids, "division")
          ? quoteA._ids.division
          : undefined,
  });
  const targetB = validateExpenseTarget({
    casebasicsseq: quoteB?.casebasicsseq ?? quoteB?._ids?.casebasicsseq,
    diaryyear: quoteB?.diaryyear ?? quoteB?._ids?.diaryyear,
    division:
      quoteB != null && Object.prototype.hasOwnProperty.call(quoteB, "division")
        ? quoteB.division
        : quoteB?._ids != null && Object.prototype.hasOwnProperty.call(quoteB._ids, "division")
          ? quoteB._ids.division
          : undefined,
  });

  if (targetA.quoteKey === targetB.quoteKey) {
    throw new ColawError(
      "COLAW_SAME_EXPENSE",
      `동일한 저장 견적(${targetA.quoteKey})은 비교할 수 없다. 서로 다른 두 견적을 지정하세요.`,
    );
  }

  const verifyA = verifyExpenseTotals(quoteA);
  const verifyB = verifyExpenseTotals(quoteB);

  const gongComparison = diffSectionItems(getExpenseItems(quoteA, "gong"), getExpenseItems(quoteB, "gong"), "공과금");
  const boComparison = diffSectionItems(getExpenseItems(quoteA, "bo"), getExpenseItems(quoteB, "bo"), "보수액");

  const hasUnconfirmedItems =
    verifyA.unconfirmedItems.length > 0 ||
    verifyB.unconfirmedItems.length > 0 ||
    gongComparison.some((r) => r.status === "UNCONFIRMED") ||
    boComparison.some((r) => r.status === "UNCONFIRMED");

  const gongHasUnconfirmed = gongComparison.some((r) => r.status === "UNCONFIRMED");
  const boHasUnconfirmed = boComparison.some((r) => r.status === "UNCONFIRMED");
  const gongItemDiffSum = gongHasUnconfirmed ? null : gongComparison.reduce((acc, r) => acc + r.diff, 0);
  const boItemDiffSum = boHasUnconfirmed ? null : boComparison.reduce((acc, r) => acc + r.diff, 0);

  const gongSubtotalDiff = verifyB.gong.reportedSubtotal - verifyA.gong.reportedSubtotal;
  const boSubtotalDiff = verifyB.bo.reportedSubtotal - verifyA.bo.reportedSubtotal;
  const vatDiff = verifyB.vat.reportedVat - verifyA.vat.reportedVat;
  const totalDiff = verifyB.total.reportedTotal - verifyA.total.reportedTotal;

  const gongDiffConsistent = !gongHasUnconfirmed && gongItemDiffSum === gongSubtotalDiff;
  const boDiffConsistent = !boHasUnconfirmed && boItemDiffSum === boSubtotalDiff;
  const totalDiffConsistent = gongSubtotalDiff + boSubtotalDiff + vatDiff === totalDiff;

  const basisA = flattenBasis(quoteA?.basis);
  const basisB = flattenBasis(quoteB?.basis);
  const basisDiffs = [];
  for (const key of [...new Set([...basisA.keys(), ...basisB.keys()])]) {
    const valA = basisA.has(key) ? basisA.get(key) : null;
    const valB = basisB.has(key) ? basisB.get(key) : null;
    if (valA === valB) continue;
    basisDiffs.push(
      maskExpenseRecord({
        field: key,
        valueA: valA,
        valueB: valB,
        status: valA === null ? "ONLY_IN_B" : valB === null ? "ONLY_IN_A" : "CHANGED",
      }),
    );
  }

  return {
    distinctQuotesVerified: true,
    quoteA: maskExpenseRecord({
      ...targetA,
      title: normText(quoteA?.title ?? quoteA?.["사건명"] ?? ""),
      clientName: normText(quoteA?.clientName ?? quoteA?.["의뢰인"] ?? ""),
      writtenDate: normText(quoteA?.writtenDate ?? quoteA?.["작성일"] ?? ""),
      verification: verifyA,
    }),
    quoteB: maskExpenseRecord({
      ...targetB,
      title: normText(quoteB?.title ?? quoteB?.["사건명"] ?? ""),
      clientName: normText(quoteB?.clientName ?? quoteB?.["의뢰인"] ?? ""),
      writtenDate: normText(quoteB?.writtenDate ?? quoteB?.["작성일"] ?? ""),
      verification: verifyB,
    }),
    items: {
      공과금: gongComparison,
      보수액: boComparison,
    },
    totals: {
      공과금소계: { a: verifyA.gong.reportedSubtotal, b: verifyB.gong.reportedSubtotal, diff: gongSubtotalDiff },
      보수액소계: { a: verifyA.bo.reportedSubtotal, b: verifyB.bo.reportedSubtotal, diff: boSubtotalDiff },
      부가가치세: { a: verifyA.vat.reportedVat, b: verifyB.vat.reportedVat, diff: vatDiff },
      총합계: { a: verifyA.total.reportedTotal, b: verifyB.total.reportedTotal, diff: totalDiff },
    },
    diffCheck: {
      gongItemDiffSum,
      boItemDiffSum,
      hasUnconfirmedItems,
      gongDiffConsistent,
      boDiffConsistent,
      totalDiffConsistent,
      ok: !hasUnconfirmedItems && gongDiffConsistent && boDiffConsistent && totalDiffConsistent && verifyA.ok && verifyB.ok,
    },
    basisDiffs,
    safety: {
      readOnly: true,
      recalculated: false,
      saved: false,
      submitted: false,
      printed: false,
      registered: false,
    },
    disclaimer: EXPENSE_DISCLAIMER,
  };
}

export function classifyExpenseIntent(text) {
  const s = normText(text);
  if (!s) {
    return {
      intent: "SAVED_EXPENSE_READ",
      allowed: true,
      targetSkill: "colaw-expense",
      reason: "빈 요청 — 저장 견적 조회 기본 경로",
    };
  }

  // 1. 저장·수정·삭제·사건전환·인쇄·발송·결제 금지 요청 우선 차단
  const mutationRe = /(저장해|저장하|수정해|수정하|삭제해|삭제하|복제해|사건전환|사건으로\s*전환|사건\s*등록|인쇄해|출력해|캡쳐해|국세청\s*전송|문자\s*보내|메일\s*보내|팩스\s*보내|결제해)/i;
  if (mutationRe.test(s) && !/(저장된|기존|저장되어\s*있는|저장한)\s*(견적|비용내역서|내역서|비용)/.test(s.replace(mutationRe, ""))) {
    return {
      intent: "FORBIDDEN_MUTATION",
      allowed: false,
      targetSkill: null,
      reason: "저장·수정·삭제·사건전환·인쇄·전송·결제는 colaw-expense에서 금지됩니다.",
    };
  }

  // 2. 저장된 견적 비교 요청 (업무명 '발기설립' 등이 포함되어도 저장 견적 비교 맥락이면 우선 처리)
  const savedContextRe = /(저장된|저장한|저장돼|저장되어|기존|기존에|기저장|빠른비용\s*내역|비용내역서|seq|casebasicsseq)/i;
  const compareRe = /(비교|차이|대조|항목별)/i;
  const explicitRecalcRe = /(새로\s*계산|다시\s*계산|재계산|신규\s*계산|바꿔서\s*계산|변경해서\s*계산|바꿔\s*계산|조건\s*변경)/i;

  if (explicitRecalcRe.test(s)) {
    return {
      intent: "NEW_CALCULATION_REDIRECT",
      allowed: false,
      targetSkill: "colaw-calc",
      reason: "조건 변경 재계산 및 신규 견적 산출은 colaw-calc로 수행해야 합니다. colaw-expense는 저장 견적 읽기·비교 전용입니다.",
    };
  }

  if (savedContextRe.test(s) && compareRe.test(s)) {
    return {
      intent: "SAVED_EXPENSE_COMPARE",
      allowed: true,
      targetSkill: "colaw-expense",
      reason: "기존 저장 견적 항목별 비교 요청",
    };
  }

  if (savedContextRe.test(s) && /(조회|읽어|보여|목록|검산|확인|찾아|불러|얼마)/i.test(s)) {
    return {
      intent: "SAVED_EXPENSE_READ",
      allowed: true,
      targetSkill: "colaw-expense",
      reason: "기존 저장 견적 조회·검산 요청",
    };
  }

  // 3. 신규 계산·산출 요청 -> colaw-calc 안내
  const newCalcRe = /(계산해|뽑아줘|산출해|견적\s*내|견적\s*뽑|G1002|F1015|F2001|G3001|I1001|취득세\s*얼마|채권\s*얼마|자본금\s*\d)/i;
  if (newCalcRe.test(s)) {
    return {
      intent: "NEW_CALCULATION_REDIRECT",
      allowed: false,
      targetSkill: "colaw-calc",
      reason: "신규 비용 계산 요청은 colaw-calc로 구분 안내합니다. colaw-expense에서는 계산 버튼을 누르지 않습니다.",
    };
  }

  if (compareRe.test(s)) {
    return {
      intent: "SAVED_EXPENSE_COMPARE",
      allowed: true,
      targetSkill: "colaw-expense",
      reason: "비용내역서 비교 요청",
    };
  }

  return {
    intent: "SAVED_EXPENSE_READ",
    allowed: true,
    targetSkill: "colaw-expense",
    reason: "저장 견적 읽기 기본 경로",
  };
}

function scanForbiddenKeys(obj, seen = new WeakSet()) {
  if (!obj || typeof obj !== "object") return null;
  if (seen.has(obj)) return null;
  seen.add(obj);
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const hit = scanForbiddenKeys(item, seen);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(obj)) {
    const lk = k.toLowerCase();
    if (FORBIDDEN_WRITE_KEY_SET.has(lk)) return k;
    if (/^(save|insert|update|delete|recalc|calc|makecase|regist|print|send|sms|fax|mail|pay|trash)/i.test(k)) {
      return k;
    }
    const nested = scanForbiddenKeys(v, seen);
    if (nested) return `${k}.${nested}`;
  }
  return null;
}

export function assertSavedExpenseSafety(action = "", extraParams = {}) {
  const act = normText(action);
  if (act && FORBIDDEN_ACTION_RE.test(act)) {
    throw new ColawError("COLAW_DENIED", `저장 견적 읽기 전용 모드에서 금지된 동작: ${act}`);
  }
  const hitKey = scanForbiddenKeys(extraParams);
  if (hitKey) {
    throw new ColawError("COLAW_DENIED", `저장 견적 읽기 전용 모드에서 금지된 파라미터 키: ${hitKey}`);
  }
  return {
    ok: true,
    readOnly: true,
    recalculated: false,
    saved: false,
    submitted: false,
    printed: false,
    registered: false,
  };
}
