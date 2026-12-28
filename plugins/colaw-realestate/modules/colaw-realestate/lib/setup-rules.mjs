// Mortgage setup domain rules (Week 6: NSM-14125): registry validation, party/mortgagor mapping,
// warnings, registration matter drafting, Week 1 colaw-calc F2001 linkage, and attachment checklist.
import { runPreflight as runCalcPreflight } from "../../colaw-calc/lib/preflight.mjs";
import { F2001_STATUTORY_RATES, SETUP_CAUSES, SUBMIT_METHODS } from "./catalog.mjs";
import { ColawRealEstateError } from "./errors.mjs";
import { applyMandatoryDraftPrefix, parseShareFraction, reduceFraction } from "./schema.mjs";

function trunc10(n) {
  return Math.floor(Number(n) / 10) * 10;
}

function formatKoreanDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ""))) return String(isoDate || "");
  const [y, m, d] = String(isoDate).split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

function formatWon(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "미상";
  return `${Number(n).toLocaleString("en-US")}원`;
}

function normStr(v) {
  if (v === undefined || v === null) return "";
  return String(v).trim();
}

function getEffectiveHolderName(entry) {
  return normStr(entry?.effectiveHolders?.[0]?.name || entry?.holders?.[0]?.name || entry?.creditor || "");
}

function getEffectiveDebtor(entry) {
  return normStr(entry?.effectiveDebtor || entry?.debtor || "");
}

function getEffectiveAmount(entry) {
  if (entry?.effectiveAmount !== undefined && entry?.effectiveAmount !== null) return Number(entry.effectiveAmount);
  if (entry?.maxClaimAmount !== undefined && entry?.maxClaimAmount !== null) return Number(entry.maxClaimAmount);
  if (entry?.amount !== undefined && entry?.amount !== null) return Number(entry.amount);
  return null;
}

function hasCancellationMarker(entry) {
  if (!entry || typeof entry !== "object") return false;
  return (
    entry.cancelled === true ||
    Boolean(normStr(entry.cancelledBy)) ||
    Boolean(normStr(entry.cancelledDate)) ||
    /\[말소\]|\(말소\)|<말소>/.test(String(entry.purpose || ""))
  );
}

function isNonMortgageMainEntry(entry) {
  if (!entry || typeof entry !== "object") return true;
  const rank = normStr(entry.rank);
  const purpose = normStr(entry.purpose);
  if (entry.isSubRank === true || rank.includes("-")) return true;
  if (entry.category && entry.category !== "mortgage") return true;
  if (purpose && (!/(근저당|저당권)/.test(purpose) || /말소/.test(purpose))) return true;
  return false;
}

function assertFieldAgreement(rank, field, leftVal, rightVal, reasonCode, contextLabel) {
  const hasLeft = leftVal !== null && leftVal !== undefined && String(leftVal).trim() !== "";
  const hasRight = rightVal !== null && rightVal !== undefined && String(rightVal).trim() !== "";
  if (hasLeft && hasRight && String(leftVal).trim() !== String(rightVal).trim()) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `${contextLabel} 상충: 을구 ${rank}번 ${field} 불일치(${leftVal} vs ${rightVal}) (${reasonCode})`,
      { code: reasonCode },
    );
  }
}

function isOwnershipEntry(entry) {
  if (!entry || typeof entry !== "object" || entry.isSubRank === true) return false;
  if (entry.category) {
    return entry.category === "ownership_preservation" || entry.category === "ownership_transfer";
  }
  return /소유권보존|소유권이전/.test(normStr(entry.purpose));
}

function isPartialShareTransferEntry(entry) {
  const purpose = normStr(entry?.purpose);
  if (/전원.*지분.*전부.*이전/.test(purpose)) return false;
  return /(지분.*이전|일부이전)/.test(purpose);
}

const ZERO_FRAC = reduceFraction(0n, 1n);
const ONE_FRAC = reduceFraction(1n, 1n);

function addFractions(a, b) {
  return reduceFraction(a.numBig * b.denBig + b.numBig * a.denBig, a.denBig * b.denBig);
}

function subFractions(a, b) {
  return reduceFraction(a.numBig * b.denBig - b.numBig * a.denBig, a.denBig * b.denBig);
}

function compareFractions(a, b) {
  const lhs = a.numBig * b.denBig;
  const rhs = b.numBig * a.denBig;
  if (lhs < rhs) return -1;
  if (lhs > rhs) return 1;
  return 0;
}

function fractionsEqual(a, b) {
  return Boolean(a && b && compareFractions(a, b) === 0);
}

function sumShareMap(map) {
  let total = ZERO_FRAC;
  for (const frac of map.values()) {
    total = addFractions(total, frac);
  }
  return total;
}

function formatShareMap(map) {
  return [...map.entries()].map(([k, v]) => `${k}:${v.text}`).join(", ");
}

function shareMapsEqual(left, right) {
  if (left.size !== right.size) return false;
  for (const [name, lFrac] of left.entries()) {
    const rFrac = right.get(name);
    if (!rFrac || !fractionsEqual(lFrac, rFrac)) return false;
  }
  return true;
}

function isPlainObject(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function parseRegistryShare(rawShare, label, { allowImplicitSole = false } = {}) {
  if (rawShare === undefined || rawShare === null || rawShare === "") {
    if (allowImplicitSole) return ONE_FRAC;
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `갑구 지분 미확정: ${label}의 지분(share) 정보가 누락되었다(REGISTRY_OWNER_SHARE_UNDETERMINED)`,
      { code: "REGISTRY_OWNER_SHARE_UNDETERMINED" },
    );
  }

  if (typeof rawShare === "string") {
    try {
      return parseShareFraction(rawShare, label);
    } catch (e) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 상충: ${e.rawMessage || e.message}(REGISTRY_OWNER_SHARE_CONFLICT)`,
        { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
      );
    }
  }

  if (!isPlainObject(rawShare)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `갑구 지분 상충: ${label}의 지분(share) 형식이 올바르지 않다(REGISTRY_OWNER_SHARE_CONFLICT)`,
      { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
    );
  }

  const hasNum = Object.prototype.hasOwnProperty.call(rawShare, "numerator") && rawShare.numerator !== undefined && rawShare.numerator !== null;
  const hasDen = Object.prototype.hasOwnProperty.call(rawShare, "denominator") && rawShare.denominator !== undefined && rawShare.denominator !== null;
  const hasText = typeof rawShare.text === "string" && rawShare.text.trim() !== "";
  const hasRatio = Object.prototype.hasOwnProperty.call(rawShare, "ratio") && rawShare.ratio !== undefined && rawShare.ratio !== null;

  if (hasNum !== hasDen) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `갑구 지분 상충: ${label}의 numerator/denominator 중 한쪽만 존재한다(REGISTRY_OWNER_SHARE_CONFLICT)`,
      { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
    );
  }

  let fromPair = null;
  if (hasNum && hasDen) {
    try {
      fromPair = parseShareFraction({ numerator: rawShare.numerator, denominator: rawShare.denominator }, label);
    } catch (e) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 상충: ${e.rawMessage || e.message}(REGISTRY_OWNER_SHARE_CONFLICT)`,
        { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
      );
    }
  }

  let fromText = null;
  if (hasText) {
    try {
      fromText = parseShareFraction(rawShare.text, label);
    } catch (e) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 상충: ${e.rawMessage || e.message}(REGISTRY_OWNER_SHARE_CONFLICT)`,
        { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
      );
    }
  }

  if (!fromPair && !fromText) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `갑구 지분 미확정: ${label}의 지분(share) 객체에 유효한 분수/텍스트가 없다(REGISTRY_OWNER_SHARE_UNDETERMINED)`,
      { code: "REGISTRY_OWNER_SHARE_UNDETERMINED" },
    );
  }

  if (fromPair && fromText && !fractionsEqual(fromPair, fromText)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `갑구 지분 상충: ${label}의 분수(${fromPair.text})와 텍스트(${rawShare.text} → ${fromText.text})가 불일치한다(REGISTRY_OWNER_SHARE_CONFLICT)`,
      { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
    );
  }

  const resolved = fromPair || fromText;

  if (hasRatio) {
    if (typeof rawShare.ratio !== "number" || !Number.isFinite(rawShare.ratio) || rawShare.ratio <= 0 || rawShare.ratio > 1) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 상충: ${label}의 ratio(${rawShare.ratio}) 값이 올바르지 않다(REGISTRY_OWNER_SHARE_CONFLICT)`,
        { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
      );
    }
    const expectedRatio = Number(resolved.numBig) / Number(resolved.denBig);
    if (Math.abs(rawShare.ratio - expectedRatio) > 1e-6) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 상충: ${label}의 ratio(${rawShare.ratio})와 분수(${resolved.text}=${expectedRatio.toFixed(6)})가 불일치한다(REGISTRY_OWNER_SHARE_CONFLICT)`,
        { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
      );
    }
  }

  return resolved;
}

function filterOwnerHolders(holders) {
  if (!Array.isArray(holders)) return [];
  return holders.filter((h) => h && typeof h === "object" && (!h.role || /소유자|공유자/.test(String(h.role))));
}

function buildOwnerShareMap(holders, label, { allowImplicitSole = false } = {}) {
  const ownerHolders = filterOwnerHolders(holders);
  const map = new Map();
  const implicitAllowed = allowImplicitSole && ownerHolders.length === 1;
  for (let i = 0; i < ownerHolders.length; i++) {
    const h = ownerHolders[i];
    const name = normStr(h.name);
    if (!name) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 미확정: ${label}[${i}]의 소유자명이 누락되었다(REGISTRY_OWNER_SHARE_UNDETERMINED)`,
        { code: "REGISTRY_OWNER_SHARE_UNDETERMINED" },
      );
    }
    if (map.has(name)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 상충: ${label}에 권리자(${name})가 중복되었다(REGISTRY_OWNER_CONFLICT)`,
        { code: "REGISTRY_OWNER_CONFLICT" },
      );
    }
    const frac = parseRegistryShare(h.share, `${label}(${name})`, { allowImplicitSole: implicitAllowed });
    map.set(name, frac);
  }
  return map;
}

function parseSubRankOrder(rankStr) {
  const m = normStr(rankStr).match(/^(\d+)(?:-(\d+))?$/);
  if (!m) return Number.MAX_SAFE_INTEGER;
  return Number(m[2] || 0);
}

function collectValidSubAmendments(entry, gapguEntries, gapguCancelledByEntries) {
  const rankStr = normStr(entry?.rank);
  const byKey = new Map();
  const inlineAmendments = Array.isArray(entry?.amendments) ? entry.amendments : [];
  for (let i = 0; i < inlineAmendments.length; i++) {
    const a = inlineAmendments[i];
    if (!a || typeof a !== "object") continue;
    const aRank = normStr(a.rank);
    if (hasCancellationMarker(a) || (aRank && gapguCancelledByEntries.has(aRank))) continue;
    byKey.set(aRank || `inline-${i}`, a);
  }
  for (const e of gapguEntries) {
    if (!e || typeof e !== "object" || e.isSubRank !== true) continue;
    if (normStr(e.parentRank) !== rankStr) continue;
    const eRank = normStr(e.rank);
    if (hasCancellationMarker(e) || (eRank && gapguCancelledByEntries.has(eRank))) continue;
    if (!byKey.has(eRank)) {
      byKey.set(eRank, e);
    }
  }
  return [...byKey.values()].sort((a, b) => parseSubRankOrder(a.rank) - parseSubRankOrder(b.rank));
}

function isOwnerOrShareAmendment(amend) {
  const purpose = normStr(amend?.purpose);
  const category = normStr(amend?.category);
  const isDisplayOnly = /명의인표시|주소|성명|명칭/.test(purpose) && !/(지분|소유권경정|소유자경정|소유권변경|소유자변경)/.test(purpose);
  if (isDisplayOnly) return false;
  if (category === "ownership_amendment" || category === "ownership_transfer") return true;
  if (/(지분|소유권경정|소유자경정|소유권변경|소유자변경|공유자변경|공유자경정)/.test(purpose)) return true;
  return false;
}

function resolveEntryAuthoritativeShares(entry, gapguEntries, gapguCancelledByEntries) {
  const rank = normStr(entry?.rank);
  const isPartial = isPartialShareTransferEntry(entry);
  const rawHolders = filterOwnerHolders(entry?.holders);
  const effHolders = filterOwnerHolders(entry?.effectiveHolders);
  const rawMap = rawHolders.length > 0
    ? buildOwnerShareMap(rawHolders, `갑구 ${rank}번 holders`, { allowImplicitSole: !isPartial })
    : new Map();
  const effMap = effHolders.length > 0
    ? buildOwnerShareMap(effHolders, `갑구 ${rank}번 effectiveHolders`, { allowImplicitSole: !isPartial })
    : new Map();

  const subAmendments = collectValidSubAmendments(entry, gapguEntries, gapguCancelledByEntries);
  const ownerAmendments = subAmendments.filter(isOwnerOrShareAmendment);

  let authoritativeMap;
  if (ownerAmendments.length === 0) {
    if (rawMap.size > 0 && effMap.size > 0 && !shareMapsEqual(rawMap, effMap)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 상충: ${rank}번 holders(${formatShareMap(rawMap)})와 effectiveHolders(${formatShareMap(effMap)})가 불일치한다(REGISTRY_OWNER_SHARE_CONFLICT)`,
        { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
      );
    }
    authoritativeMap = rawMap.size > 0 ? rawMap : effMap;
  } else {
    const amendedMap = new Map(rawMap);
    for (const amend of ownerAmendments) {
      const amendHolders = filterOwnerHolders(amend.holders);
      if (amendHolders.length === 0) continue;
      const amendMap = buildOwnerShareMap(amendHolders, `갑구 ${normStr(amend.rank) || `${rank}-부기`} holders`, {
        allowImplicitSole: !isPartial,
      });
      const amendSum = sumShareMap(amendMap);
      if (fractionsEqual(amendSum, ONE_FRAC) && !isPartial) {
        amendedMap.clear();
        for (const [k, v] of amendMap.entries()) amendedMap.set(k, v);
      } else {
        for (const [k, v] of amendMap.entries()) amendedMap.set(k, v);
      }
    }
    if (effMap.size > 0 && amendedMap.size > 0 && !shareMapsEqual(amendedMap, effMap)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 상충: ${rank}번 부기등기 반영 지분(${formatShareMap(amendedMap)})과 effectiveHolders(${formatShareMap(effMap)})가 불일치한다(REGISTRY_OWNER_SHARE_CONFLICT)`,
        { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
      );
    }
    authoritativeMap = effMap.size > 0 ? effMap : amendedMap;
  }

  if (authoritativeMap.size === 0) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `갑구 상충: 취득 순위 ${rank}번에 소유자 권리자 정보가 없다(REGISTRY_OWNER_CONFLICT)`,
      { code: "REGISTRY_OWNER_CONFLICT" },
    );
  }

  const total = sumShareMap(authoritativeMap);
  if (!isPartial) {
    if (!fractionsEqual(total, ONE_FRAC)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 합계 오류: ${rank}번 전체 소유권 등기의 지분 합계(${total.text})가 1/1과 일치하지 않는다(REGISTRY_OWNER_SHARE_SUM_MISMATCH)`,
        { code: "REGISTRY_OWNER_SHARE_SUM_MISMATCH" },
      );
    }
  } else if (compareFractions(total, ZERO_FRAC) <= 0 || compareFractions(total, ONE_FRAC) > 0) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `갑구 지분 합계 오류: ${rank}번 일부이전 등기의 지분 합계(${total.text})가 0 < 합계 <= 1/1 범위를 벗어났다(REGISTRY_OWNER_SHARE_SUM_MISMATCH)`,
      { code: "REGISTRY_OWNER_SHARE_SUM_MISMATCH" },
    );
  }

  return {
    authoritativeMap,
    hasOwnerAmendments: ownerAmendments.length > 0,
    isPartial,
  };
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function identifyPartialTransferor(entry, runningShares) {
  const rank = normStr(entry?.rank);
  const explicitRaw = entry?.transferors ?? entry?.transferor ?? entry?.fromOwner ?? entry?.sourceOwner;
  if (explicitRaw !== undefined && explicitRaw !== null && explicitRaw !== "") {
    const arr = Array.isArray(explicitRaw) ? explicitRaw : [explicitRaw];
    const names = arr
      .map((x) => normStr(typeof x === "object" ? x?.name : x))
      .filter(Boolean);
    if (names.length !== 1) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 미확정: ${rank}번 일부이전 등기의 양도인을 단일 소유자로 확정할 수 없다(REGISTRY_OWNER_SHARE_UNDETERMINED)`,
        { code: "REGISTRY_OWNER_SHARE_UNDETERMINED" },
      );
    }
    if (!runningShares.has(names[0])) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 상충: ${rank}번 일부이전 양도인(${names[0]})이 직전 유효 소유자 목록(${[...runningShares.keys()].join(", ")})에 없다(REGISTRY_OWNER_SHARE_CONFLICT)`,
        { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
      );
    }
    return names[0];
  }

  const candidateNames = [...runningShares.keys()].sort((a, b) => b.length - a.length);
  const purpose = normStr(entry?.purpose);
  const purposeHits = candidateNames.filter((name) => new RegExp(`${escapeRegExp(name)}\\s*(?:의\\s*)?지분`).test(purpose));
  if (purposeHits.length === 1) return purposeHits[0];
  if (purposeHits.length > 1) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `갑구 지분 미확정: ${rank}번 일부이전 등기 목적에 복수 양도인 후보(${purposeHits.join(", ")})가 감지되었다(REGISTRY_OWNER_SHARE_UNDETERMINED)`,
      { code: "REGISTRY_OWNER_SHARE_UNDETERMINED" },
    );
  }

  const details = normStr(entry?.details);
  if (details) {
    const detailHits = [];
    for (const name of candidateNames) {
      const re = new RegExp(`${escapeRegExp(name)}\\s*(?:의\\s*)?지분`, "g");
      for (const m of details.matchAll(re)) {
        const prefix = details.slice(Math.max(0, (m.index || 0) - 10), m.index || 0);
        if (/(?:공유자|소유자|취득자|매수인)\s*$/.test(prefix)) continue;
        detailHits.push(name);
        break;
      }
    }
    const uniqueHits = [...new Set(detailHits)];
    if (uniqueHits.length === 1) return uniqueHits[0];
    if (uniqueHits.length > 1) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 지분 미확정: ${rank}번 일부이전 등기 내용에 복수 양도인 후보(${uniqueHits.join(", ")})가 감지되었다(REGISTRY_OWNER_SHARE_UNDETERMINED)`,
        { code: "REGISTRY_OWNER_SHARE_UNDETERMINED" },
      );
    }
  }

  if (runningShares.size === 1) {
    return [...runningShares.keys()][0];
  }

  throw new ColawRealEstateError(
    "COLAW_BAD_INPUT",
    `갑구 지분 미확정: 다수 공유자(${[...runningShares.keys()].join(", ")}) 중 ${rank}번 일부이전 등기의 양도인을 원본에서 확정할 수 없다(REGISTRY_OWNER_SHARE_UNDETERMINED)`,
    { code: "REGISTRY_OWNER_SHARE_UNDETERMINED" },
  );
}

function parseMainRankNumber(rankStr) {
  const s = normStr(rankStr);
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

function extractOwnerHolderNames(holders) {
  if (!Array.isArray(holders)) return [];
  return holders
    .filter((h) => h && typeof h === "object" && (!h.role || /소유자|공유자/.test(String(h.role))))
    .map((h) => normStr(h.name))
    .filter(Boolean);
}

function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const v of a) {
    if (!b.has(v)) return false;
  }
  return true;
}

export function validateRealEstateRegistryBase(registry) {
  // 1. Validate gapgu.entries: unique rank required & collect cancellation references
  const gapguEntries = Array.isArray(registry?.gapgu?.entries) ? registry.gapgu.entries : [];
  const gapguByRank = new Map();
  const gapguCancelledByEntries = new Set();
  for (let i = 0; i < gapguEntries.length; i++) {
    const e = gapguEntries[i];
    const rank = normStr(e?.rank);
    if (!e || typeof e !== "object" || !rank) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 원본 entries[${i}]에 순위번호(rank)가 누락되었다(INVALID_GAPGU_ENTRY)`,
        { code: "INVALID_GAPGU_ENTRY" },
      );
    }
    if (gapguByRank.has(rank)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 원본 entries에 순위 ${rank}번이 중복되었다(DUPLICATE_GAPGU_RANK)`,
        { code: "DUPLICATE_GAPGU_RANK" },
      );
    }
    gapguByRank.set(rank, e);
    if (e.category === "cancellation" && normStr(e.cancelsTargetRank)) {
      gapguCancelledByEntries.add(normStr(e.cancelsTargetRank));
    }
  }

  for (const [rank, e] of gapguByRank.entries()) {
    if (!e.isSubRank && e.category !== "cancellation" && gapguCancelledByEntries.has(rank) && !hasCancellationMarker(e)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 원본 상충: ${rank}번 등기의 말소등기가 존재하나 원본 항목이 유효 상태로 표시되어 있다(REGISTRY_GAPGU_CANCELLATION_CONFLICT)`,
        { code: "REGISTRY_GAPGU_CANCELLATION_CONFLICT" },
      );
    }
  }

  // Validate gapgu.activeRestrictions: reject cancelled entries
  const activeRestrictions = Array.isArray(registry?.gapgu?.activeRestrictions) ? registry.gapgu.activeRestrictions : [];
  for (let i = 0; i < activeRestrictions.length; i++) {
    const r = activeRestrictions[i];
    if (!r || typeof r !== "object") continue;
    const rank = normStr(r.rank);
    const orig = rank ? gapguByRank.get(rank) : null;
    if (hasCancellationMarker(r) || (rank && gapguCancelledByEntries.has(rank)) || (orig && hasCancellationMarker(orig))) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 activeRestrictions[${i}](순위 ${rank || "미상"})가 말소 상태와 상충한다(REGISTRY_GAPGU_CANCELLATION_CONFLICT)`,
        { code: "REGISTRY_GAPGU_CANCELLATION_CONFLICT" },
      );
    }
  }

  // 2. Validate eulgu.entries & activeMortgages
  const hasExplicitEntries = Array.isArray(registry?.eulgu?.entries);
  const hasExplicitActiveList = Array.isArray(registry?.eulgu?.activeMortgages);
  const eulguEntries = hasExplicitEntries ? registry.eulgu.entries : [];
  const rawActiveList = hasExplicitActiveList
    ? registry.eulgu.activeMortgages
    : eulguEntries.filter((e) => !hasCancellationMarker(e) && !isNonMortgageMainEntry(e));

  const eulguByRank = new Map();
  const cancelledByEntries = new Set();
  for (let i = 0; i < eulguEntries.length; i++) {
    const e = eulguEntries[i];
    const rank = normStr(e?.rank);
    if (!e || typeof e !== "object" || !rank) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 원본 entries[${i}]에 순위번호(rank)가 누락되었다(INVALID_EULGU_ENTRY)`,
        { code: "INVALID_EULGU_ENTRY" },
      );
    }
    if (eulguByRank.has(rank)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 원본 entries에 순위 ${rank}번이 중복되었다(DUPLICATE_EULGU_RANK)`,
        { code: "DUPLICATE_EULGU_RANK" },
      );
    }
    eulguByRank.set(rank, e);
    if (e.category === "cancellation" && normStr(e.cancelsTargetRank)) {
      cancelledByEntries.add(normStr(e.cancelsTargetRank));
    }
  }

  for (const [rank, e] of eulguByRank.entries()) {
    if (e.category === "mortgage" && !e.isSubRank && cancelledByEntries.has(rank) && !hasCancellationMarker(e)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 원본 상충: ${rank}번 근저당권 말소등기가 존재하나 원본 항목이 유효 상태로 표시되어 있다(REGISTRY_CANCELLATION_CONFLICT)`,
        { code: "REGISTRY_CANCELLATION_CONFLICT" },
      );
    }
  }

  const activeMap = new Map();
  for (let i = 0; i < rawActiveList.length; i++) {
    const m = rawActiveList[i];
    const rank = normStr(m?.rank);
    if (!m || typeof m !== "object" || !rank) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 활성 목록 activeMortgages[${i}]에 순위번호(rank)가 누락되었다(INVALID_EULGU_ENTRY)`,
        { code: "INVALID_EULGU_ENTRY" },
      );
    }
    if (activeMap.has(rank)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 활성 목록 activeMortgages에 순위 ${rank}번이 중복되었다(DUPLICATE_ACTIVE_MORTGAGE_RANK)`,
        { code: "DUPLICATE_ACTIVE_MORTGAGE_RANK" },
      );
    }
    if (hasCancellationMarker(m)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 활성 목록 activeMortgages에 이미 말소된 ${rank}번 항목이 포함되어 있다(ACTIVE_MORTGAGE_CANCELLED_CONFLICT)`,
        { code: "ACTIVE_MORTGAGE_CANCELLED_CONFLICT" },
      );
    }
    if (isNonMortgageMainEntry(m)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 활성 목록 activeMortgages에 근저당권이 아닌 항목(${rank}번)이 포함되어 있다(NON_MORTGAGE_IN_ACTIVE_LIST)`,
        { code: "NON_MORTGAGE_IN_ACTIVE_LIST" },
      );
    }
    if (hasExplicitEntries && eulguEntries.length > 0) {
      const orig = eulguByRank.get(rank);
      if (!orig) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `을구 원본과 활성 목록 상충: activeMortgages ${rank}번이 원본 entries에 없다(REGISTRY_EULGU_CONFLICT)`,
          { code: "REGISTRY_EULGU_CONFLICT" },
        );
      }
      if (hasCancellationMarker(orig) || cancelledByEntries.has(rank)) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `을구 원본과 활성 목록 상충: 원본 entries의 ${rank}번 근저당권은 이미 말소 상태다(REGISTRY_CANCELLATION_CONFLICT)`,
          { code: "REGISTRY_CANCELLATION_CONFLICT" },
        );
      }
      assertFieldAgreement(rank, "receiptDate", orig.receiptDate, m.receiptDate, "REGISTRY_EULGU_CONFLICT", "원본-활성목록");
      assertFieldAgreement(rank, "receiptNo", orig.receiptNo, m.receiptNo, "REGISTRY_EULGU_CONFLICT", "원본-활성목록");
      assertFieldAgreement(rank, "creditor", getEffectiveHolderName(orig), getEffectiveHolderName(m), "REGISTRY_EULGU_CONFLICT", "원본-활성목록");
      assertFieldAgreement(rank, "debtor", getEffectiveDebtor(orig), getEffectiveDebtor(m), "REGISTRY_EULGU_CONFLICT", "원본-활성목록");
      assertFieldAgreement(rank, "maxClaimAmount", getEffectiveAmount(orig), getEffectiveAmount(m), "REGISTRY_EULGU_CONFLICT", "원본-활성목록");
    }
    activeMap.set(rank, m);
  }

  // 3. Require at least 1 valid current owner in gapgu & cross-check against gapgu.entries
  const currentOwners = Array.isArray(registry?.gapgu?.currentOwners) ? registry.gapgu.currentOwners : [];
  if (currentOwners.length === 0) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "갑구에 현재 소유자(currentOwners)가 없어 근저당권 설정자를 확인할 수 없다(NO_CURRENT_OWNER_IN_REGISTRY)",
      { code: "NO_CURRENT_OWNER_IN_REGISTRY" },
    );
  }

  const seenOwnerNames = new Set();
  const ownerSharesMap = new Map();
  const requireExplicitOwnerShare = currentOwners.length > 1;
  for (let i = 0; i < currentOwners.length; i++) {
    const owner = currentOwners[i];
    if (!owner || typeof owner !== "object" || typeof owner.name !== "string" || !owner.name.trim()) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 currentOwners[${i}]의 소유자명(name)이 올바르지 않다(INVALID_CURRENT_OWNER)`,
        { code: "INVALID_CURRENT_OWNER" },
      );
    }
    const ownerName = owner.name.trim();
    if (seenOwnerNames.has(ownerName)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 currentOwners에 소유자(${ownerName})가 중복되었다(DUPLICATE_CURRENT_OWNER)`,
        { code: "DUPLICATE_CURRENT_OWNER" },
      );
    }
    seenOwnerNames.add(ownerName);
    const ownerShare = parseRegistryShare(owner.share, `갑구 currentOwners[${i}](${ownerName})`, {
      allowImplicitSole: !requireExplicitOwnerShare,
    });
    ownerSharesMap.set(ownerName, ownerShare);
  }

  const totalCurrentOwnerShare = sumShareMap(ownerSharesMap);
  const verifiedOwnerEntries = new Map();
  if (gapguEntries.length > 0) {
    // Identify latest valid full ownership entry & subsequent partial share transfers first
    let latestFullEntry = null;
    let latestFullRankNum = -1;
    const activePartialTransfers = [];
    for (const e of gapguEntries) {
      if (!isOwnershipEntry(e)) continue;
      if (hasCancellationMarker(e) || gapguCancelledByEntries.has(normStr(e.rank))) continue;
      const rankNum = parseMainRankNumber(e.rank);
      if (rankNum === null) continue;
      if (isPartialShareTransferEntry(e)) {
        activePartialTransfers.push({ entry: e, rankNum });
        continue;
      }
      if (rankNum > latestFullRankNum) {
        latestFullRankNum = rankNum;
        latestFullEntry = e;
      }
    }
    const laterPartialTransfers = latestFullEntry
      ? activePartialTransfers.filter((p) => p.rankNum > latestFullRankNum).sort((a, b) => a.rankNum - b.rankNum)
      : [];

    const entryShareCache = new Map();
    for (const owner of currentOwners) {
      const ownerName = owner.name.trim();
      const acquiredRank = normStr(owner.acquiredRank);
      if (!acquiredRank) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `갑구 currentOwners(${ownerName})에 취득 순위번호(acquiredRank)가 누락되었다(REGISTRY_OWNER_CONFLICT)`,
          { code: "REGISTRY_OWNER_CONFLICT" },
        );
      }
      const orig = gapguByRank.get(acquiredRank);
      if (!orig) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `갑구 상충: 현재 소유자(${ownerName})의 취득 순위 ${acquiredRank}번이 원본 gapgu.entries에 없다(REGISTRY_OWNER_CONFLICT)`,
          { code: "REGISTRY_OWNER_CONFLICT" },
        );
      }
      if (!isOwnershipEntry(orig)) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `갑구 상충: 현재 소유자(${ownerName})의 취득 순위 ${acquiredRank}번(${orig.category || orig.purpose || "미상"})은 소유권 주등기가 아니다(REGISTRY_OWNER_CONFLICT)`,
          { code: "REGISTRY_OWNER_CONFLICT" },
        );
      }
      if (hasCancellationMarker(orig) || gapguCancelledByEntries.has(acquiredRank)) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `갑구 상충: 현재 소유자(${ownerName})의 취득 순위 ${acquiredRank}번이 이미 말소 상태다(REGISTRY_OWNER_CANCELLED_CONFLICT)`,
          { code: "REGISTRY_OWNER_CANCELLED_CONFLICT" },
        );
      }

      const rawNames = extractOwnerHolderNames(orig.holders);
      const effNames = extractOwnerHolderNames(orig.effectiveHolders);
      const origSubAmendments = collectValidSubAmendments(orig, gapguEntries, gapguCancelledByEntries);
      const hasOwnerAmend = origSubAmendments.some(isOwnerOrShareAmendment);
      if (rawNames.length === 0 && effNames.length === 0) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `갑구 상충: 취득 순위 ${acquiredRank}번에 소유자 권리자 정보가 없다(REGISTRY_OWNER_CONFLICT)`,
          { code: "REGISTRY_OWNER_CONFLICT" },
        );
      }
      if (!hasOwnerAmend && rawNames.length > 0) {
        if (effNames.length > 0 && !setsEqual(new Set(rawNames), new Set(effNames))) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `갑구 상충: 취득 순위 ${acquiredRank}번 holders(${rawNames.join(", ")})와 effectiveHolders(${effNames.join(", ")})가 불일치한다(REGISTRY_OWNER_CONFLICT)`,
            { code: "REGISTRY_OWNER_CONFLICT" },
          );
        }
        if (!rawNames.includes(ownerName)) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `갑구 상충: 현재 소유자(${ownerName})가 취득 순위 ${acquiredRank}번 실제 권리자(${rawNames.join(", ")})와 일치하지 않는다(REGISTRY_OWNER_CONFLICT)`,
            { code: "REGISTRY_OWNER_CONFLICT" },
          );
        }
      }
      if (effNames.length > 0 && !effNames.includes(ownerName)) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `갑구 상충: 현재 소유자(${ownerName})가 취득 순위 ${acquiredRank}번 유효 권리자(${effNames.join(", ")})와 일치하지 않는다(REGISTRY_OWNER_CONFLICT)`,
          { code: "REGISTRY_OWNER_CONFLICT" },
        );
      }

      const origAcquiredDate = normStr(orig.receiptDate || orig.causeDate);
      const ownerAcquiredDate = normStr(owner.acquiredDate);
      if (origAcquiredDate && ownerAcquiredDate && origAcquiredDate !== ownerAcquiredDate) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `갑구 상충: 현재 소유자(${ownerName}) 취득일(${ownerAcquiredDate})이 ${acquiredRank}번 등기일(${origAcquiredDate})과 불일치한다(REGISTRY_OWNER_CONFLICT)`,
          { code: "REGISTRY_OWNER_CONFLICT" },
        );
      }

      verifiedOwnerEntries.set(ownerName, orig);
      entryShareCache.set(ownerName, { orig, acquiredRank });
    }

    if (latestFullEntry) {
      for (const owner of currentOwners) {
        const ownerRankNum = parseMainRankNumber(owner.acquiredRank);
        if (ownerRankNum !== null && ownerRankNum < latestFullRankNum) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `갑구 상충: 현재 소유자(${owner.name}) 취득 순위(${owner.acquiredRank})가 후행 전체 소유권이전 순위(${latestFullEntry.rank})보다 이전이다(REGISTRY_OWNER_CONFLICT)`,
            { code: "REGISTRY_OWNER_CONFLICT" },
          );
        }
      }

      if (laterPartialTransfers.length === 0) {
        const latestSubAmendments = collectValidSubAmendments(latestFullEntry, gapguEntries, gapguCancelledByEntries);
        const latestHasOwnerAmend = latestSubAmendments.some(isOwnerOrShareAmendment);
        const expectedNames = latestHasOwnerAmend
          ? extractOwnerHolderNames(latestFullEntry.effectiveHolders)
          : extractOwnerHolderNames(latestFullEntry.holders);
        for (const expectedName of expectedNames) {
          if (!seenOwnerNames.has(expectedName)) {
            throw new ColawRealEstateError(
              "COLAW_BAD_INPUT",
              `갑구 상충: 최신 유효 소유권(${latestFullEntry.rank}번) 권리자(${expectedName})가 currentOwners에서 누락되었다(REGISTRY_OWNER_CONFLICT)`,
              { code: "REGISTRY_OWNER_CONFLICT" },
            );
          }
        }
      }
    }

    if (!fractionsEqual(totalCurrentOwnerShare, ONE_FRAC)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `갑구 현재 소유자 전체 지분 합계(${totalCurrentOwnerShare.text})가 1/1과 일치하지 않는다(${formatShareMap(ownerSharesMap)}) (REGISTRY_OWNER_SHARE_SUM_MISMATCH)`,
        { code: "REGISTRY_OWNER_SHARE_SUM_MISMATCH" },
      );
    }

    // Per-owner authoritative share check against valid original entry (+ amendments)
    for (const owner of currentOwners) {
      const ownerName = owner.name.trim();
      const { orig, acquiredRank } = entryShareCache.get(ownerName);
      const { authoritativeMap } = resolveEntryAuthoritativeShares(
        orig,
        gapguEntries,
        gapguCancelledByEntries,
      );
      if (laterPartialTransfers.length === 0) {
        const expectedOwnerShare = authoritativeMap.get(ownerName);
        const actualOwnerShare = ownerSharesMap.get(ownerName);
        if (!expectedOwnerShare || !fractionsEqual(expectedOwnerShare, actualOwnerShare)) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `갑구 지분 상충: 현재 소유자(${ownerName}) 지분(${actualOwnerShare?.text || "미상"})이 유효 원본 ${acquiredRank}번 권리자 지분(${expectedOwnerShare?.text || "없음"})과 불일치한다(REGISTRY_OWNER_SHARE_CONFLICT)`,
            { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
          );
        }
      }
    }

    if (latestFullEntry) {

      const latestResolved = resolveEntryAuthoritativeShares(latestFullEntry, gapguEntries, gapguCancelledByEntries);
      if (laterPartialTransfers.length === 0) {
        if (!shareMapsEqual(latestResolved.authoritativeMap, ownerSharesMap)) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `갑구 지분 상충: 최신 유효 소유권(${latestFullEntry.rank}번: ${formatShareMap(latestResolved.authoritativeMap)})과 currentOwners(${formatShareMap(ownerSharesMap)})가 일치하지 않는다(REGISTRY_OWNER_SHARE_CONFLICT)`,
            { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
          );
        }
      } else {
        // Replay subsequent valid partial share transfers over latest full ownership state
        const runningShares = new Map(latestResolved.authoritativeMap);
        for (const { entry: pEntry } of laterPartialTransfers) {
          const pResolved = resolveEntryAuthoritativeShares(pEntry, gapguEntries, gapguCancelledByEntries);
          const fromName = identifyPartialTransferor(pEntry, runningShares);
          const fromOwned = runningShares.get(fromName);
          const transferTotal = sumShareMap(pResolved.authoritativeMap);
          if (compareFractions(transferTotal, fromOwned) > 0) {
            throw new ColawRealEstateError(
              "COLAW_BAD_INPUT",
              `갑구 지분 상충: ${pEntry.rank}번 일부이전 합계(${transferTotal.text})가 양도인(${fromName}) 보유 지분(${fromOwned.text})을 초과한다(REGISTRY_OWNER_SHARE_CONFLICT)`,
              { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
            );
          }
          const remaining = subFractions(fromOwned, transferTotal);
          if (remaining.numBig === 0n) {
            runningShares.delete(fromName);
          } else {
            runningShares.set(fromName, remaining);
          }
          for (const [toName, toFrac] of pResolved.authoritativeMap.entries()) {
            const cur = runningShares.get(toName) || ZERO_FRAC;
            runningShares.set(toName, addFractions(cur, toFrac));
          }
        }
        const replayedTotal = sumShareMap(runningShares);
        if (!fractionsEqual(replayedTotal, ONE_FRAC)) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `갑구 지분 합계 오류: 후속 일부이전 반영 후 지분 합계(${replayedTotal.text})가 1/1과 일치하지 않는다(REGISTRY_OWNER_SHARE_SUM_MISMATCH)`,
            { code: "REGISTRY_OWNER_SHARE_SUM_MISMATCH" },
          );
        }
        if (!shareMapsEqual(runningShares, ownerSharesMap)) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `갑구 지분 상충: 후속 일부이전 이력 반영 지분(${formatShareMap(runningShares)})과 currentOwners(${formatShareMap(ownerSharesMap)})가 일치하지 않는다(REGISTRY_OWNER_SHARE_CONFLICT)`,
            { code: "REGISTRY_OWNER_SHARE_CONFLICT" },
          );
        }
      }
    }
  } else if (!fractionsEqual(totalCurrentOwnerShare, ONE_FRAC)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `갑구 현재 소유자 전체 지분 합계(${totalCurrentOwnerShare.text})가 1/1과 일치하지 않는다(${formatShareMap(ownerSharesMap)}) (REGISTRY_OWNER_SHARE_SUM_MISMATCH)`,
      { code: "REGISTRY_OWNER_SHARE_SUM_MISMATCH" },
    );
  }

  return {
    currentOwners,
    ownerSharesMap,
    activeMortgages: [...activeMap.values()],
    verifiedOwnerEntries,
  };
}

export function validateRegistryForSetup(registry) {
  const base = validateRealEstateRegistryBase(registry);
  const { currentOwners, activeMortgages } = base;
  const activeMap = new Map(activeMortgages.map((m) => [normStr(m?.rank), m]));

  // 4. Cross-check downstreamHints.week6_mortgageSetup when present
  const hint = registry?.downstreamHints?.week6_mortgageSetup;
  if (hint && typeof hint === "object") {
    if (hint.uniqueNumber && registry?.meta?.uniqueNumber && normStr(hint.uniqueNumber) !== normStr(registry.meta.uniqueNumber)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `downstreamHints.week6_mortgageSetup.uniqueNumber(${hint.uniqueNumber})가 메타 고유번호(${registry.meta.uniqueNumber})와 상충한다(REGISTRY_HINT_CONFLICT)`,
        { code: "REGISTRY_HINT_CONFLICT" },
      );
    }
    if (Array.isArray(hint.obligors)) {
      const ownerSet = new Set(currentOwners.map((o) => normStr(o.name)).filter(Boolean));
      const hintSet = new Set(hint.obligors.map((n) => normStr(n)).filter(Boolean));
      const matches = ownerSet.size === hintSet.size && [...ownerSet].every((n) => hintSet.has(n));
      if (!matches) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `downstreamHints.week6_mortgageSetup.obligors(${[...hintSet].join(", ")})가 갑구 소유자(${[...ownerSet].join(", ")})와 상충한다(REGISTRY_HINT_CONFLICT)`,
          { code: "REGISTRY_HINT_CONFLICT" },
        );
      }
    }
    if (hint.priorEncumbranceCount !== undefined && hint.priorEncumbranceCount !== null) {
      const activeRestrictions = Array.isArray(registry?.gapgu?.activeRestrictions) ? registry.gapgu.activeRestrictions.length : 0;
      const expectedPrior = activeRestrictions + activeMap.size;
      if (Number(hint.priorEncumbranceCount) !== expectedPrior) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `downstreamHints.week6_mortgageSetup.priorEncumbranceCount(${hint.priorEncumbranceCount})가 실제 선순위 건수(${expectedPrior})와 상충한다(REGISTRY_HINT_CONFLICT)`,
          { code: "REGISTRY_HINT_CONFLICT" },
        );
      }
    }
  }

  return base;
}

export function resolveSetupParties(registry, normalized, validated = null) {
  const checked = validated || validateRegistryForSetup(registry);
  const { currentOwners, verifiedOwnerEntries } = checked;
  const ownerMap = new Map(currentOwners.map((o) => [normStr(o.name), o]));

  let selectedOwners;
  let shareScope = "whole";
  if (Array.isArray(normalized.obligors) && normalized.obligors.length > 0) {
    selectedOwners = [];
    for (const name of normalized.obligors) {
      const matched = ownerMap.get(normStr(name));
      if (!matched) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `지정한 근저당권설정자(${name})가 등기부 갑구 현재 소유자(${[...ownerMap.keys()].join(", ")})와 일치하지 않는다(OBLIGOR_NOT_CURRENT_OWNER)`,
          { code: "OBLIGOR_NOT_CURRENT_OWNER" },
        );
      }
      selectedOwners.push(matched);
    }
    if (currentOwners.length > 1 && selectedOwners.length < currentOwners.length) {
      if (!normalized.allowPartialShareSetup) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `공유 부동산(${currentOwners.length}인)에서 일부 공유자(${selectedOwners.map((o) => o.name).join(", ")})만 설정자로 지정되었다. 공유자 전원 지정 또는 allowPartialShareSetup=true 확인이 필요하다(PARTIAL_COOWNER_OBLIGOR_UNCONFIRMED)`,
          { code: "PARTIAL_COOWNER_OBLIGOR_UNCONFIRMED" },
        );
      }
      shareScope = "partial_share";
    }
  } else {
    selectedOwners = currentOwners;
  }

  // Ownership receipt date check (unless simultaneous ownership transfer)
  if (!normalized.simultaneousOwnershipTransfer) {
    const ownershipDates = [];
    for (const o of selectedOwners) {
      const entry = verifiedOwnerEntries?.get(normStr(o.name));
      const d = normStr(entry?.receiptDate || o.acquiredDate || entry?.causeDate);
      if (d) ownershipDates.push(d);
    }
    if (ownershipDates.length === 0) {
      const gapguEntries = Array.isArray(registry?.gapgu?.entries) ? registry.gapgu.entries : [];
      const ownerNames = new Set(selectedOwners.map((o) => normStr(o.name)));
      for (const e of gapguEntries) {
        if (hasCancellationMarker(e)) continue;
        if (!isOwnershipEntry(e)) continue;
        const names = [
          ...extractOwnerHolderNames(e.effectiveHolders),
          ...extractOwnerHolderNames(e.holders),
        ];
        if (names.some((n) => ownerNames.has(n)) && e.receiptDate) {
          ownershipDates.push(String(e.receiptDate));
        }
      }
    }
    if (ownershipDates.length > 0) {
      const latestOwnershipDate = ownershipDates.sort().at(-1);
      if (normalized.causeDate < latestOwnershipDate) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `근저당 설정 원인일자(${normalized.causeDate})가 현 소유자 소유권 등기 접수일자(${latestOwnershipDate})보다 빠르다. 소유권이전 동시 설정이면 simultaneousOwnershipTransfer=true를 지정하라(CAUSE_DATE_BEFORE_OWNERSHIP_RECEIPT)`,
          { code: "CAUSE_DATE_BEFORE_OWNERSHIP_RECEIPT" },
        );
      }
    }
  }

  const obligors = selectedOwners.map((o) => ({
    name: o.name,
    share: o.share?.text || "단독소유",
  }));
  const obligorNameSet = new Set(obligors.map((o) => normStr(o.name)));
  const isThirdPartyMortgagor = !normalized.debtors.some((d) => obligorNameSet.has(normStr(d)));

  return {
    obligors,
    obligorsLabel: obligors.map((o) => `${o.name}(${o.share})`).join(", "),
    creditors: normalized.creditors,
    creditorsLabel: normalized.creditors.join(", "),
    debtors: normalized.debtors,
    debtorsLabel: normalized.debtors.join(", "),
    shareScope,
    isThirdPartyMortgagor,
    totalOwnerCount: currentOwners.length,
  };
}

export function buildSetupWarnings(registry, normalized, parties) {
  const warnings = [];
  const baseWarnings = Array.isArray(registry?.warnings) ? registry.warnings : [];

  const commentMap = {
    ACTIVE_AUCTION: "경매개시결정 진행 중 — 근저당 설정 전 경매 취하·취소 여부 확인 필수",
    ACTIVE_SEIZURE: "유효 가압류·압류 존재 — 설정 시 선순위 압류채권자에 대항 불가, 해방·취하 확인 필요",
    ACTIVE_INJUNCTION: "유효 처분금지가처분 존재 — 가처분권자에 대항 불가, 담보 설정 중단·검토 필수",
    ACTIVE_TRUST: "신탁등기 유효 — 수탁자(신탁사) 동의 및 신탁원부 확인 없이 담보 설정 불가",
    ACTIVE_PROVISIONAL_REG: "유효 가등기 존재 — 본등기 시 후순위 근저당권 직권 말소 위험",
    ACTIVE_LEASE_OR_JEONSE: "선순위 전세권·임차권 유효 — 담보가치·배당순위 영향 확인 필요",
    CO_OWNERSHIP: "공동소유 부동산 — 공유자 전원 설정 또는 일부 지분 설정 범위 확인 필요",
    CO_OWNERSHIP_SHARE_MISMATCH: "갑구 공유지분 합계가 1과 불일치 — 등기부 원문 재확인 필수",
    STALE_CERTIFICATE: "등기부 열람일 경과 — 접수 당일 최신 등기부 재열람으로 변동사항 확인 필요",
  };

  for (const w of baseWarnings) {
    if (w.code === "ACTIVE_MORTGAGE" || w.code === "CANCELLED_ITEMS_PRESENT") continue;
    warnings.push({
      code: w.code,
      severity: w.severity,
      source: "colaw-registry",
      message: commentMap[w.code] ? `${w.message} (${commentMap[w.code]})` : w.message,
    });
  }

  const activeMortgages = Array.isArray(registry?.eulgu?.activeMortgages) ? registry.eulgu.activeMortgages : [];
  if (activeMortgages.length > 0) {
    const priorTotal = activeMortgages.reduce((s, m) => s + (Number(getEffectiveAmount(m)) || 0), 0);
    warnings.push({
      code: "PRIOR_MORTGAGES_PRESENT",
      severity: "medium",
      source: "colaw-realestate",
      message: `을구에 선순위 유효 근저당권 ${activeMortgages.length}건(합계 ${formatWon(priorTotal)})이 존재한다. 신규 설정 근저당은 후순위로 등기된다(대환 시 선순위 말소 병행 확인).`,
    });

    const reqCredSet = new Set(normalized.creditors.map(normStr));
    const reqDebtSet = new Set(normalized.debtors.map(normStr));
    const similar = activeMortgages.find((m) => {
      const mCred = getEffectiveHolderName(m);
      const mDebt = getEffectiveDebtor(m);
      const mAmt = getEffectiveAmount(m);
      return mCred && reqCredSet.has(mCred) && mDebt && reqDebtSet.has(mDebt) && mAmt === normalized.maxClaimAmount;
    });
    if (similar) {
      warnings.push({
        code: "SIMILAR_ACTIVE_MORTGAGE_EXISTS",
        severity: "high",
        source: "colaw-realestate",
        message: `을구 ${similar.rank}번에 동일 근저당권자(${getEffectiveHolderName(similar)})·채무자(${getEffectiveDebtor(similar)})·채권최고액(${formatWon(normalized.maxClaimAmount)})의 유효 근저당권이 이미 존재한다. 중복 설정 여부를 반드시 확인하라.`,
      });
    }
  }

  if (parties.isThirdPartyMortgagor) {
    warnings.push({
      code: "THIRD_PARTY_MORTGAGOR",
      severity: "medium",
      source: "colaw-realestate",
      message: `채무자(${parties.debtorsLabel})가 소유자/설정자(${parties.obligorsLabel})와 다른 물상보증인 설정 건이다. 물상보증인 의사·인감·설정계약서 서명을 별도 확인하라.`,
    });
  }

  if (parties.shareScope === "partial_share") {
    warnings.push({
      code: "PARTIAL_SHARE_MORTGAGE",
      severity: "medium",
      source: "colaw-realestate",
      message: `공유 부동산 일부 지분(${parties.obligorsLabel})에 대한 근저당권 설정이다. 등기목적 및 지분 표시를 재확인하라.`,
    });
  }

  if (normalized.jointCollateral || normalized.propertyCount > 1 || normalized.causeType === "추가설정계약") {
    warnings.push({
      code: "JOINT_COLLATERAL_CHECK",
      severity: normalized.propertyCount > 1 ? "info" : "medium",
      source: "colaw-realestate",
      message: `공동담보/추가설정 검토 대상(부동산 수 ${normalized.propertyCount}건${normalized.existingJointCollateralNo ? `, 기존 공동담보목록 ${normalized.existingJointCollateralNo}` : ""}). 공동담보목록 편입 부동산 전체를 대조하라.`,
    });
  }

  if (normalized.bondExempt || normalized.maxClaimAmount < 20_000_000) {
    warnings.push({
      code: "HOUSING_BOND_EXEMPT_NOTICE",
      severity: "info",
      source: "colaw-realestate",
      message: normalized.bondExempt
        ? "국민주택채권 매입 면제 옵션이 적용되었다. 법령상 면제 사유(근거 서류)를 확인하라."
        : `채권최고액(${formatWon(normalized.maxClaimAmount)})이 2,000만원 미만이므로 국민주택채권 매입 의무가 면제된다(0원).`,
    });
  }

  return warnings;
}

export function buildSetupRegistrationMatter(registry, normalized, parties) {
  const regPurpose = parties.shareScope === "partial_share"
    ? `${parties.obligors.map((o) => o.name).join(", ")} 지분 전부 근저당권설정`
    : "근저당권설정";
  const causeLabel = `${formatKoreanDate(normalized.causeDate)} ${normalized.causeType}`;
  const jointNote = normalized.jointCollateral || normalized.propertyCount > 1
    ? ` / 공동담보 ${normalized.propertyCount}건${normalized.existingJointCollateralNo ? `(기존 ${normalized.existingJointCollateralNo})` : ""}`
    : "";
  const guarantorNote = parties.isThirdPartyMortgagor ? " [물상보증인 설정]" : "";

  const setupMatterText = [
    `채권최고액 금${normalized.maxClaimAmount.toLocaleString("en-US")}원`,
    `채무자 ${parties.debtorsLabel}`,
    `근저당권자(등기권리자) ${parties.creditorsLabel}`,
    `근저당권설정자(등기의무자) ${parties.obligorsLabel}${guarantorNote}`,
    `등기원인 ${causeLabel}${jointNote}`,
  ].join("\n");

  return {
    regPurpose,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    causeLabel,
    jurisdiction: registry?.meta?.jurisdiction || "",
    propertyKind: registry?.meta?.propertyKind || "",
    uniqueNumber: registry?.meta?.uniqueNumber || "",
    propertyAddress: registry?.titleSection?.address || "",
    landRightRatio: registry?.titleSection?.landRightRatio || "",
    // Role mapping for mortgage SETUP (opposite of mortgage cancel):
    // rightHolders = 근저당권자(creditors), obligors = 근저당권설정자/소유자(owners)
    rightHolders: parties.creditors.map((name) => ({ name, role: "근저당권자" })),
    rightHoldersLabel: parties.creditorsLabel,
    obligors: parties.obligors,
    obligorsLabel: parties.obligorsLabel,
    debtors: parties.debtors,
    debtorsLabel: parties.debtorsLabel,
    maxClaimAmount: normalized.maxClaimAmount,
    jointCollateral: normalized.jointCollateral,
    existingJointCollateralNo: normalized.existingJointCollateralNo,
    isThirdPartyMortgagor: parties.isThirdPartyMortgagor,
    shareScope: parties.shareScope,
    setupMatterText,
  };
}

export function calculateF2001ReferenceEstimate({
  maxClaimAmount,
  propertyCount = 1,
  certCount = 3,
  internetCert = true,
  farmerDiscount = false,
  nameChangeCount = 0,
  bondExempt = false,
  submitMethod = "이폼",
}) {
  const methodFiling = F2001_STATUTORY_RATES.filingFees[submitMethod];
  const nameChangeFiling = F2001_STATUTORY_RATES.nameChangeFilingFees[submitMethod];
  if (methodFiling === undefined) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `지원하지 않는 제출형태: ${submitMethod}`);
  }

  const rawRegTax = trunc10(
    Number(maxClaimAmount) *
    F2001_STATUTORY_RATES.registrationLicenseTaxRate *
    (farmerDiscount ? F2001_STATUTORY_RATES.farmerDiscountRate : 1),
  );
  const baseRegistrationTax = Math.max(F2001_STATUTORY_RATES.minRegistrationLicenseTax, rawRegTax);
  const nameChangeTax = nameChangeCount * F2001_STATUTORY_RATES.nameChangeTaxPerCount;
  const registrationLicenseTax = baseRegistrationTax + nameChangeTax;
  const localEducationTax = trunc10(registrationLicenseTax * F2001_STATUTORY_RATES.localEducationTaxRate);

  let housingBondPurchaseAmount = 0;
  if (!bondExempt && Number(maxClaimAmount) >= F2001_STATUTORY_RATES.housingBondMinThreshold) {
    const rawBond = Number(maxClaimAmount) * F2001_STATUTORY_RATES.housingBondRate;
    const rounded = Math.round(rawBond / F2001_STATUTORY_RATES.housingBondRoundUnit) * F2001_STATUTORY_RATES.housingBondRoundUnit;
    housingBondPurchaseAmount = Math.min(
      F2001_STATUTORY_RATES.housingBondCap,
      Math.max(F2001_STATUTORY_RATES.housingBondRoundUnit, rounded),
    );
  }

  const courtFee = propertyCount * methodFiling + nameChangeCount * nameChangeFiling;
  const certFee = certCount * (internetCert ? F2001_STATUTORY_RATES.certFeeInternet : F2001_STATUTORY_RATES.certFeeCounter);
  const totalWithoutCertFee = registrationLicenseTax + localEducationTax + courtFee;
  const totalWithCertFee = totalWithoutCertFee + certFee;
  const totalWithBondPurchaseAndCertFee = totalWithCertFee + housingBondPurchaseAmount;

  return {
    registrationLicenseTax,
    baseRegistrationTax,
    nameChangeTax,
    localEducationTax,
    housingBondPurchaseAmount,
    bondDiscountBurden: null,
    bondNotice: "국민주택채권 즉시매도 할인 본인부담금은 당일 할인율·매도단가 DB가 있는 colaw F2001 화면에서 계산한다.",
    courtFee,
    certFee,
    totalWithoutCertFee,
    totalWithCertFee,
    totalWithBondPurchaseAndCertFee,
  };
}

export function buildF2001CostLinkage({ draftTitle, matter, normalized }) {
  const referenceEstimate = calculateF2001ReferenceEstimate({
    maxClaimAmount: normalized.maxClaimAmount,
    propertyCount: normalized.propertyCount,
    certCount: normalized.certCount,
    internetCert: normalized.internetCert,
    farmerDiscount: normalized.farmerDiscount,
    nameChangeCount: normalized.nameChangeCount,
    bondExempt: normalized.bondExempt,
    submitMethod: normalized.submitMethod,
  });

  if (!SUBMIT_METHODS[normalized.submitMethod]) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `지원하지 않는 제출형태: ${normalized.submitMethod}`);
  }

  const creditorBase = matter.rightHolders?.[0]?.name || "근저당권자";
  const costCalcPayload = {
    code: "F2001",
    draftPrefix: true,
    input: {
      bondMaxAmount: normalized.maxClaimAmount,
      propertyCount: normalized.propertyCount,
      certCount: normalized.certCount,
      internetCert: normalized.internetCert,
      farmerDiscount: normalized.farmerDiscount,
      nameChangeCount: normalized.nameChangeCount,
      buyerType: normalized.buyerType,
      bondExempt: normalized.bondExempt,
      bondMethod: normalized.bondMethod,
      submitMethod: normalized.submitMethod,
    },
    draft: {
      caseName: applyMandatoryDraftPrefix(draftTitle, "근저당권설정"),
      clientName: applyMandatoryDraftPrefix(creditorBase, "근저당권자"),
      otherName: matter.obligorsLabel,
      propertyMark: matter.propertyAddress || matter.uniqueNumber,
      courtOrOffice: matter.jurisdiction,
    },
  };

  // Cross-validate directly against Week 1 colaw-calc F2001 preflight (read-only)
  const calcPreflight = runCalcPreflight(costCalcPayload, { draftPrefixOverride: true });

  return {
    code: "F2001",
    notice: "등록면허세·지방교육세·국민주택채권(할인 본인부담금 포함)·등기신청수수료 최종값은 colaw 화면(F2001) 계산 기준이다.",
    input: costCalcPayload.input,
    payload: costCalcPayload,
    referenceEstimate,
    colawCalcPreflight: {
      ok: calcPreflight.ok,
      code: calcPreflight.code,
      name: calcPreflight.name,
      mode: calcPreflight.mode,
      draftPrefix: calcPreflight.draftPrefix,
      draft: calcPreflight.draft,
      normalizedInput: calcPreflight.normalizedInput,
      fieldOpCount: calcPreflight.fieldOps.length,
    },
  };
}

export function buildSetupAttachmentChecklist(registry, normalized, parties, costCalc) {
  const causeMeta = SETUP_CAUSES[normalized.causeType];
  const warnings = Array.isArray(registry?.warnings) ? registry.warnings : [];
  const hasTrust = warnings.some((w) => w.code === "ACTIVE_TRUST");
  const hasAuctionOrSeizure = warnings.some((w) =>
    ["ACTIVE_AUCTION", "ACTIVE_SEIZURE", "ACTIVE_INJUNCTION"].includes(w.code),
  );
  const hasCorporateCreditor = normalized.creditors.some((c) =>
    /(은행|주식회사|캐피탈|보험|금고|신협|농협|수협|저축)/.test(String(c || "")),
  );

  const items = [
    { key: "setup_contract", label: causeMeta.docLabel, required: true, note: `${normalized.causeType} 체결 원본` },
    { key: "reg_certificate", label: "등기필정보(소유권 취득 시 발급분)", required: true, note: "분실 시 확인서면 등 대체 절차 검토" },
    {
      key: "obligor_docs",
      label: "등기의무자(소유자/설정자) 인감증명서 및 주민등록초본",
      required: true,
      note: "발행일 3개월 이내 (법인 소유 시 법인인감·법인등기사항증명서)",
    },
    {
      key: "creditor_docs",
      label: hasCorporateCreditor
        ? "등기권리자(근저당권자 금융기관·법인) 법인등기사항증명서"
        : "등기권리자(근저당권자) 주민등록초본",
      required: true,
      note: "권리자 실재·상호·주소 확인",
    },
    { key: "power_of_attorney", label: "위임장(등기의무자·등기권리자)", required: true, note: "법무사 대리 신청 시" },
    { key: "reg_tax_receipt", label: "등록면허세 영수필확인서", required: true, note: "사람이 위택스/이택스에서 직접 신고·납부" },
    { key: "court_fee_receipt", label: "등기신청수수료 영수필확인서", required: true, note: "사람이 인터넷등기소에서 직접 납부" },
  ];

  if (costCalc.referenceEstimate.housingBondPurchaseAmount > 0) {
    items.push({
      key: "housing_bond_receipt",
      label: `국민주택채권 매입필증 (법정 매입액 ${costCalc.referenceEstimate.housingBondPurchaseAmount.toLocaleString("en-US")}원)`,
      required: true,
      note: `매입방식: ${normalized.bondMethod} (할인 본인부담금은 colaw F2001 계산 후 사람이 직접 매입)`,
    });
  }
  if (parties.isThirdPartyMortgagor) {
    items.push({
      key: "third_party_mortgagor_consent",
      label: "물상보증인 확인 및 채무자 인적사항 증빙",
      required: true,
      note: "채무자와 설정자 불일치 건 — 설정자 담보제공 의사 확인 필수",
    });
  }
  if (normalized.jointCollateral || normalized.propertyCount > 1 || normalized.causeType === "추가설정계약") {
    items.push({
      key: "joint_collateral_list",
      label: "공동담보목록",
      required: true,
      note: `공동담보 ${normalized.propertyCount}건${normalized.existingJointCollateralNo ? ` (기존 ${normalized.existingJointCollateralNo})` : ""} 대조`,
    });
  }
  if (normalized.farmerDiscount) {
    items.push({
      key: "farmer_cert",
      label: "농업인 융자 감면 확인서(농업경영체등록확인서 등)",
      required: true,
      note: "등록면허세 50% 감면 근거 서류",
    });
  }
  if (normalized.nameChangeCount > 0) {
    items.push({
      key: "name_change_proof",
      label: "등기명의인 표시변경 증명서면(초본·법인등기부 등)",
      required: true,
      note: `표시변경 ${normalized.nameChangeCount}건 병행`,
    });
  }
  if (hasTrust) {
    items.push({
      key: "trust_consent",
      label: "신탁원부 및 수탁자 동의서",
      required: true,
      note: "신탁등기 유효 부동산 담보 설정 필수",
    });
  }
  if (hasAuctionOrSeizure) {
    items.push({
      key: "prior_restriction_review",
      label: "선순위 경매·가압류·가처분 취하/해제 확인서",
      required: false,
      note: "선순위 처분제한 존재 — 담보권 실행 위험 검토",
    });
  }

  return items;
}
