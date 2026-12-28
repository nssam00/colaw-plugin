// Mortgage cancellation domain rules: target selection, amendment tracking, warnings,
// registration matter drafting, Week 1 colaw-calc F2007 linkage, and attachment checklist.
import { runPreflight as runCalcPreflight } from "../../colaw-calc/lib/preflight.mjs";
import { CANCELLATION_CAUSES, F2007_STATUTORY_RATES, SUBMIT_METHODS } from "./catalog.mjs";
import { ColawRealEstateError } from "./errors.mjs";
import { applyMandatoryDraftPrefix } from "./schema.mjs";

function formatKoreanDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ""))) return String(isoDate || "");
  const [y, m, d] = String(isoDate).split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

function formatWon(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "미상";
  return `${Number(n).toLocaleString("en-US")}원`;
}

function normalizeCompareValue(v) {
  if (v === undefined || v === null) return "";
  return String(v).trim();
}

function getEffectiveHolderName(entry) {
  return normalizeCompareValue(entry?.effectiveHolders?.[0]?.name || entry?.holders?.[0]?.name || entry?.creditor || "");
}

function getEffectiveDebtor(entry) {
  return normalizeCompareValue(entry?.effectiveDebtor || entry?.debtor || "");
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
    Boolean(normalizeCompareValue(entry.cancelledBy)) ||
    Boolean(normalizeCompareValue(entry.cancelledDate)) ||
    /\[말소\]|\(말소\)|<말소>/.test(String(entry.purpose || ""))
  );
}

function isNonMortgageEntry(entry) {
  if (!entry || typeof entry !== "object") return true;
  const rank = String(entry.rank || "").trim();
  const purpose = String(entry.purpose || "").trim();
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

export function selectMortgageTargets(registry, { targetRanks, hasExplicitTargetRanks = false, selectAllActive = false, causeDate = "" } = {}) {
  const hasExplicitEntries = Array.isArray(registry?.eulgu?.entries);
  const hasExplicitActiveList = Array.isArray(registry?.eulgu?.activeMortgages);
  const eulguEntries = hasExplicitEntries ? registry.eulgu.entries : [];
  const rawActiveList = hasExplicitActiveList
    ? registry.eulgu.activeMortgages
    : eulguEntries.filter((e) => !hasCancellationMarker(e) && !isNonMortgageEntry(e));
  const hintSection = registry?.downstreamHints?.week5_mortgageCancel;
  const hintTargets = Array.isArray(hintSection?.targets) ? hintSection.targets : [];

  // 1. Validate eulgu.entries: require valid unique rank & collect cancellation references
  const entryByRank = new Map();
  const cancelledByEntries = new Set();
  for (let i = 0; i < eulguEntries.length; i++) {
    const e = eulguEntries[i];
    const rank = normalizeCompareValue(e?.rank);
    if (!e || typeof e !== "object" || !rank) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 원본 entries[${i}]에 순위번호(rank)가 누락되었다(INVALID_EULGU_ENTRY)`,
        { code: "INVALID_EULGU_ENTRY" },
      );
    }
    if (entryByRank.has(rank)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 원본 entries에 순위 ${rank}번이 중복되었다(DUPLICATE_EULGU_RANK)`,
        { code: "DUPLICATE_EULGU_RANK" },
      );
    }
    entryByRank.set(rank, e);

    if (e.category === "cancellation" && normalizeCompareValue(e.cancelsTargetRank)) {
      cancelledByEntries.add(normalizeCompareValue(e.cancelsTargetRank));
    }
  }

  // Check self-contradiction inside eulgu.entries (cancellation entry marks rank cancelled while mortgage says active)
  for (const [rank, e] of entryByRank.entries()) {
    if (e.category === "mortgage" && !e.isSubRank && cancelledByEntries.has(rank) && !hasCancellationMarker(e)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 원본 상충: ${rank}번 근저당권 말소등기가 존재하나 원본 항목이 유효 상태로 표시되어 있다(REGISTRY_CANCELLATION_CONFLICT)`,
        { code: "REGISTRY_CANCELLATION_CONFLICT" },
      );
    }
  }

  // 2. Validate activeMortgages: no missing rank, no duplicates, no cancelled items, no non-mortgage items
  const activeMap = new Map();
  for (let i = 0; i < rawActiveList.length; i++) {
    const m = rawActiveList[i];
    const rank = normalizeCompareValue(m?.rank);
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
    if (isNonMortgageEntry(m)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구 활성 목록 activeMortgages에 근저당권이 아닌 항목(${rank}번, ${m.category || m.purpose || "미상"})이 포함되어 있다(NON_MORTGAGE_IN_ACTIVE_LIST)`,
        { code: "NON_MORTGAGE_IN_ACTIVE_LIST" },
      );
    }

    // Cross-check active mortgage against raw eulgu.entries when entries are present
    if (hasExplicitEntries && eulguEntries.length > 0) {
      const orig = entryByRank.get(rank);
      if (!orig) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `을구 원본과 활성 목록 상충: activeMortgages ${rank}번이 원본 entries에 없다(REGISTRY_EULGU_CONFLICT)`,
          { code: "REGISTRY_EULGU_CONFLICT" },
        );
      }
      if (isNonMortgageEntry(orig)) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `을구 원본과 활성 목록 상충: ${rank}번 원본 항목(${orig.category || orig.purpose || "미상"})은 유효 근저당 주등기가 아니다(NON_MORTGAGE_IN_ACTIVE_LIST)`,
          { code: "NON_MORTGAGE_IN_ACTIVE_LIST" },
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
      assertFieldAgreement(rank, "jointCollateralNo", orig.jointCollateralNo, m.jointCollateralNo, "REGISTRY_EULGU_CONFLICT", "원본-활성목록");
    }

    activeMap.set(rank, m);
  }

  // Reverse check: active main mortgage in eulgu.entries must not be silently dropped from explicit activeMortgages
  if (hasExplicitEntries && hasExplicitActiveList) {
    for (const [rank, e] of entryByRank.entries()) {
      if (!isNonMortgageEntry(e) && !hasCancellationMarker(e) && !cancelledByEntries.has(rank) && !activeMap.has(rank)) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `을구 원본과 활성 목록 상충: 원본 entries의 유효 근저당 ${rank}번이 activeMortgages에서 누락되었다(REGISTRY_EULGU_CONFLICT)`,
          { code: "REGISTRY_EULGU_CONFLICT" },
        );
      }
    }
  }

  // 3. Validate downstreamHints.week5_mortgageCancel consistency
  const hintByRank = new Map();
  if (hintSection && typeof hintSection === "object") {
    if (typeof hintSection.ready === "boolean" && hintSection.ready !== (activeMap.size > 0)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `downstreamHints.week5_mortgageCancel.ready(${hintSection.ready})가 유효 근저당 건수(${activeMap.size})와 상충한다(REGISTRY_HINT_CONFLICT)`,
        { code: "REGISTRY_HINT_CONFLICT" },
      );
    }
    if (Array.isArray(hintSection.targets)) {
      for (let i = 0; i < hintTargets.length; i++) {
        const h = hintTargets[i];
        const rank = normalizeCompareValue(h?.rank);
        if (!h || typeof h !== "object" || !rank) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `downstreamHints.week5_mortgageCancel.targets[${i}]에 순위번호(rank)가 누락되었다(REGISTRY_HINT_CONFLICT)`,
            { code: "REGISTRY_HINT_CONFLICT" },
          );
        }
        if (hintByRank.has(rank)) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `downstreamHints.week5_mortgageCancel.targets에 순위 ${rank}번이 중복되었다(DUPLICATE_HINT_TARGET_RANK)`,
            { code: "DUPLICATE_HINT_TARGET_RANK" },
          );
        }
        hintByRank.set(rank, h);

        const active = activeMap.get(rank);
        if (!active) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `downstreamHints와 활성 목록 상충: 힌트 ${rank}번이 유효 근저당 목록에 없다(REGISTRY_HINT_CONFLICT)`,
            { code: "REGISTRY_HINT_CONFLICT" },
          );
        }
        assertFieldAgreement(rank, "receiptDate", active.receiptDate, h.receiptDate, "REGISTRY_HINT_CONFLICT", "활성목록-힌트");
        assertFieldAgreement(rank, "receiptNo", active.receiptNo, h.receiptNo, "REGISTRY_HINT_CONFLICT", "활성목록-힌트");
        assertFieldAgreement(rank, "creditor", getEffectiveHolderName(active), getEffectiveHolderName(h), "REGISTRY_HINT_CONFLICT", "활성목록-힌트");
        assertFieldAgreement(rank, "maxClaimAmount", getEffectiveAmount(active), h.maxClaimAmount, "REGISTRY_HINT_CONFLICT", "활성목록-힌트");
        assertFieldAgreement(rank, "jointCollateralNo", active.jointCollateralNo, h.jointCollateralNo, "REGISTRY_HINT_CONFLICT", "활성목록-힌트");
      }
      for (const rank of activeMap.keys()) {
        if (!hintByRank.has(rank)) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `downstreamHints와 활성 목록 상충: 유효 근저당 ${rank}번이 힌트 targets에서 누락되었다(REGISTRY_HINT_CONFLICT)`,
            { code: "REGISTRY_HINT_CONFLICT" },
          );
        }
      }
    }
  }

  const allMortgageMap = new Map();
  for (const [rank, e] of entryByRank.entries()) {
    if (e?.category === "mortgage" && !e.isSubRank) {
      allMortgageMap.set(rank, e);
    }
  }
  for (const [rank, m] of activeMap.entries()) {
    if (!allMortgageMap.has(rank)) {
      allMortgageMap.set(rank, m);
    }
  }

  const activeList = [...activeMap.values()];
  if (activeList.length === 0) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "을구에 말소 가능한 유효 근저당권이 없다(NO_ACTIVE_MORTGAGE_TARGET)",
      { code: "NO_ACTIVE_MORTGAGE_TARGET" },
    );
  }

  // Explicit empty array [] must NEVER auto-select all mortgages
  if (hasExplicitTargetRanks && Array.isArray(targetRanks) && targetRanks.length === 0) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "말소 대상 순위(targetRanks)가 빈 배열로 지정되었다. 명시적 순위 선택이 필요하다(EMPTY_TARGET_SELECTION)",
      { code: "EMPTY_TARGET_SELECTION" },
    );
  }

  let chosenRanks;
  if (Array.isArray(targetRanks) && targetRanks.length > 0) {
    chosenRanks = [...new Set(targetRanks.map((r) => String(r).trim()).filter(Boolean))];
  } else if (selectAllActive) {
    chosenRanks = activeList.map((m) => String(m.rank));
  } else if (activeList.length === 1) {
    chosenRanks = [String(activeList[0].rank)];
  } else {
    const candidates = activeList.map((m) => ({
      rank: String(m.rank),
      creditor: m.effectiveHolders?.[0]?.name || m.holders?.[0]?.name || null,
      maxClaimAmount: m.effectiveAmount ?? m.amount ?? null,
      receiptDate: m.receiptDate || null,
      receiptNo: m.receiptNo || null,
      jointCollateralNo: m.jointCollateralNo || null,
    }));
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `유효 근저당권이 ${activeList.length}건으로 복수다. targetRanks로 말소할 순위를 명시하거나 selectAllActive=true를 지정하라(AMBIGUOUS_MORTGAGE_TARGET)`,
      { code: "AMBIGUOUS_MORTGAGE_TARGET", candidates },
    );
  }

  const selectedTargets = [];
  for (const rank of chosenRanks) {
    const active = activeMap.get(rank);
    if (!active) {
      const knownMortgage = allMortgageMap.get(rank);
      if (knownMortgage && (hasCancellationMarker(knownMortgage) || cancelledByEntries.has(rank))) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `을구 ${rank}번 근저당권은 이미 말소된 등기다(TARGET_ALREADY_CANCELLED${knownMortgage.cancelledDate ? `, 말소접수 ${knownMortgage.cancelledDate}` : ""})`,
          { code: "TARGET_ALREADY_CANCELLED" },
        );
      }
      const otherEntry = entryByRank.get(rank);
      if (otherEntry && isNonMortgageEntry(otherEntry)) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `을구 ${rank}번(${otherEntry.purpose || otherEntry.category || "기타"})은 근저당권 주등기가 아니다(TARGET_NOT_MORTGAGE)`,
          { code: "TARGET_NOT_MORTGAGE" },
        );
      }
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `을구에 ${rank}번 근저당권이 존재하지 않는다(TARGET_RANK_NOT_FOUND)`,
        { code: "TARGET_RANK_NOT_FOUND" },
      );
    }

    const hintMatch = hintByRank.get(rank) || null;
    const receiptDate = active.receiptDate || hintMatch?.receiptDate || null;
    if (causeDate && receiptDate && causeDate < receiptDate) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `말소 원인일자(${causeDate})가 을구 ${rank}번 근저당권 접수일자(${receiptDate})보다 빠르다(CAUSE_DATE_BEFORE_MORTGAGE_RECEIPT)`,
        { code: "CAUSE_DATE_BEFORE_MORTGAGE_RECEIPT" },
      );
    }

    const amendments = Array.isArray(active.amendments) ? active.amendments : [];
    const creditor =
      active.effectiveHolders?.[0]?.name ||
      hintMatch?.creditor ||
      active.holders?.[0]?.name ||
      null;
    const effectiveAmount = active.effectiveAmount ?? hintMatch?.maxClaimAmount ?? active.amount ?? null;
    const originalAmount = active.amount ?? null;
    const debtor = active.effectiveDebtor || active.debtor || null;
    const receiptNo = active.receiptNo || hintMatch?.receiptNo || null;
    const jointCollateralNo = active.jointCollateralNo || hintMatch?.jointCollateralNo || null;

    const subRegistrationExtinguishNotes = amendments.map((a) =>
      `부기등기 ${a.rank}번(${a.purpose}${a.amount != null ? `, 변경 채권최고액 ${formatWon(a.amount)}` : ""})은 주등기 ${rank}번 말소 시 직권 말소 대상`,
    );

    selectedTargets.push({
      rank,
      purpose: active.purpose || "근저당권설정",
      receiptDate,
      receiptNo,
      creditor,
      debtor,
      originalAmount,
      maxClaimAmount: effectiveAmount,
      jointCollateralNo,
      amendments,
      subRegistrationExtinguishNotes,
      matchesDownstreamHint: Boolean(hintMatch),
    });
  }

  const cancelledMortgages = [...allMortgageMap.values()]
    .filter((m) => hasCancellationMarker(m) || cancelledByEntries.has(normalizeCompareValue(m.rank)))
    .map((m) => ({
      rank: String(m.rank),
      cancelledBy: m.cancelledBy || null,
      cancelledDate: m.cancelledDate || null,
      cancelReason: m.cancelReason || null,
    }));

  return {
    activeMortgageCount: activeList.length,
    cancelledMortgages,
    selectedTargets,
  };
}

export function buildCancellationWarnings(registry, selectedTargets, { propertyCount = 1 } = {}) {
  const warnings = [];
  const baseWarnings = Array.isArray(registry?.warnings) ? registry.warnings : [];

  const commentMap = {
    ACTIVE_AUCTION: "경매개시결정 진행 중 — 말소 전 경매 취하·취소 및 배당절차 영향 확인 필수",
    ACTIVE_SEIZURE: "유효 가압류·압류 존재 — 말소 후 후순위 권리관계 및 해방 여부 확인 필요",
    ACTIVE_INJUNCTION: "유효 처분금지가처분 존재 — 소송 및 처분 제한 범위 확인 필수",
    ACTIVE_TRUST: "신탁등기 유효 — 수탁자 동의 및 신탁원부 확인 필수",
    ACTIVE_LEASE_OR_JEONSE: "전세권·임차권 유효 — 임차권등기명령 등 선·후순위 영향 확인 필요",
    CO_OWNERSHIP: "공동소유 부동산 — 등기권리자(공유자) 전원 또는 신청인 자격 확인 필요",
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

  const jointTargets = selectedTargets.filter((t) => Boolean(t.jointCollateralNo));
  if (jointTargets.length > 0) {
    warnings.push({
      code: "JOINT_COLLATERAL_CHECK",
      severity: propertyCount > 1 ? "info" : "medium",
      source: "colaw-realestate",
      message: `공동담보목록(${jointTargets.map((t) => `${t.rank}번:${t.jointCollateralNo}`).join(", ")})이 기재되어 있다. 현재 부동산 수(${propertyCount}건)와 전체/일부 말소 범위를 반드시 대조하라.`,
    });
  }

  for (const t of selectedTargets) {
    if (t.amendments.length > 0) {
      warnings.push({
        code: "AMENDED_MORTGAGE_SUB_EXTINGUISH",
        severity: "info",
        source: "colaw-realestate",
        message: `을구 ${t.rank}번 근저당권에 유효 부기등기 ${t.amendments.length}건(${t.amendments.map((a) => a.rank).join(", ")})이 있다. 변경 채권최고액(${formatWon(t.maxClaimAmount)}) 반영 및 직권말소 대상 확인 완료.`,
      });
    }
  }

  return warnings;
}

export function buildRegistrationMatter(registry, selectedTargets, { causeType, causeDate }) {
  const owners = Array.isArray(registry?.gapgu?.currentOwners) ? registry.gapgu.currentOwners : [];
  const rightHolders = owners.map((o) => ({
    name: o.name,
    share: o.share?.text || "단독소유",
  }));
  const rightHoldersLabel = rightHolders.map((o) => `${o.name}(${o.share})`).join(", ") || "미확인(갑구 확인 필요)";
  const obligors = [...new Set(selectedTargets.map((t) => t.creditor).filter(Boolean))];
  const debtors = [...new Set(selectedTargets.map((t) => t.debtor).filter(Boolean))];

  const rankLabel = selectedTargets.map((t) => `${t.rank}번`).join(", ");
  const regPurpose = `${rankLabel}근저당권말소`;
  const causeLabel = `${formatKoreanDate(causeDate)} ${causeType}`;
  const matterLines = selectedTargets.map((t) => {
    const rDate = t.receiptDate ? formatKoreanDate(t.receiptDate) : "접수일자 미상";
    const rNo = t.receiptNo ? `제${t.receiptNo}호` : "접수번호 미상";
    const amt = formatWon(t.maxClaimAmount);
    const base = `${rDate} 접수 ${rNo}로 마친 을구 ${t.rank}번 근저당권설정등기(채권최고액 ${amt}, 근저당권자 ${t.creditor || "미상"}) 말소`;
    return t.subRegistrationExtinguishNotes.length
      ? `${base} [직권말소: ${t.amendments.map((a) => `${a.rank}번`).join(", ")}]`
      : base;
  });

  return {
    regPurpose,
    causeType,
    causeDate,
    causeLabel,
    jurisdiction: registry?.meta?.jurisdiction || "",
    propertyKind: registry?.meta?.propertyKind || "",
    uniqueNumber: registry?.meta?.uniqueNumber || "",
    propertyAddress: registry?.titleSection?.address || "",
    landRightRatio: registry?.titleSection?.landRightRatio || "",
    rightHolders,
    rightHoldersLabel,
    obligors,
    obligorsLabel: obligors.join(", ") || "미확인",
    debtors,
    debtorsLabel: debtors.join(", ") || "미확인",
    jointCollateralNos: [...new Set(selectedTargets.map((t) => t.jointCollateralNo).filter(Boolean))],
    cancelMatterText: matterLines.join("\n"),
    matterLines,
    totalEffectiveMaxClaimAmount: selectedTargets.reduce((sum, t) => sum + (Number(t.maxClaimAmount) || 0), 0),
  };
}

export function buildF2007CostLinkage({
  draftTitle,
  matter,
  selectedTargets,
  propertyCount = 1,
  certCount = 3,
  internetCert = true,
  submitMethod = "이폼",
}) {
  const mortgageCount = selectedTargets.length;
  const methodMeta = SUBMIT_METHODS[submitMethod];
  if (!methodMeta) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `지원하지 않는 제출형태: ${submitMethod}`);
  }

  const units = mortgageCount * propertyCount;
  const registrationLicenseTax = units * F2007_STATUTORY_RATES.registrationLicenseTaxPerUnit;
  const localEducationTax = Math.floor(registrationLicenseTax * F2007_STATUTORY_RATES.localEducationTaxRate);
  const courtFee = units * methodMeta.filingFeePerUnit;
  const certFee = certCount * (internetCert ? F2007_STATUTORY_RATES.certFeeInternet : F2007_STATUTORY_RATES.certFeeCounter);
  const totalWithoutCertFee = registrationLicenseTax + localEducationTax + courtFee;
  const totalWithCertFee = totalWithoutCertFee + certFee;

  const clientBase = matter.rightHolders?.[0]?.name || "의뢰인";
  const costCalcPayload = {
    code: "F2007",
    draftPrefix: true,
    input: {
      mortgageCount,
      propertyCount,
      certCount,
      internetCert,
      submitMethod,
    },
    draft: {
      caseName: applyMandatoryDraftPrefix(draftTitle, "근저당권말소"),
      clientName: applyMandatoryDraftPrefix(clientBase, "근저당말소"),
      otherName: matter.obligorsLabel,
      propertyMark: matter.propertyAddress || matter.uniqueNumber,
      courtOrOffice: matter.jurisdiction,
    },
  };

  // Cross-validate directly against Week 1 colaw-calc preflight (read-only)
  const calcPreflight = runCalcPreflight(costCalcPayload, { draftPrefixOverride: true });

  return {
    code: "F2007",
    notice: "최종 공과금은 colaw 화면(F2007) 계산 기준이며, 아래 금액은 법정 요율 기반 참고 검산값이다.",
    input: costCalcPayload.input,
    payload: costCalcPayload,
    referenceEstimate: {
      units,
      registrationLicenseTax,
      localEducationTax,
      courtFee,
      certFee,
      totalWithoutCertFee,
      totalWithCertFee,
    },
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

export function buildAttachmentChecklist(registry, selectedTargets, { causeType }) {
  const causeMeta = CANCELLATION_CAUSES[causeType];
  const hasJoint = selectedTargets.some((t) => Boolean(t.jointCollateralNo));
  const hasTrust = (registry?.warnings || []).some((w) => w.code === "ACTIVE_TRUST");
  const hasAuction = (registry?.warnings || []).some((w) => w.code === "ACTIVE_AUCTION");
  const hasCorporateCreditor = selectedTargets.some((t) => /(은행|주식회사|캐피탈|보험|금고|신협|농협|수협|저축)/.test(String(t.creditor || "")));

  const items = [
    { key: "cause_doc", label: causeMeta.docLabel, required: true, note: `${causeType} 사실 증명` },
    { key: "reg_certificate", label: "등기필정보(또는 근저당권설정계약서)", required: true, note: "분실 시 확인서면 등 대체 절차 검토" },
    {
      key: "obligor_cert",
      label: hasCorporateCreditor ? "등기의무자(금융기관·법인) 인감증명서 또는 법인등기사항증명서" : "등기의무자 인감증명서 및 주민등록초본",
      required: true,
      note: "발행일 3개월 이내",
    },
    { key: "power_of_attorney", label: "위임장(등기의무자·등기권리자)", required: true, note: "법무사 대리 신청 시" },
    { key: "reg_tax_receipt", label: "등록면허세 영수필확인서", required: true, note: "사람이 위택스/이택스에서 직접 신고·납부" },
    { key: "court_fee_receipt", label: "등기신청수수료 영수필확인서", required: true, note: "사람이 인터넷등기소에서 직접 납부" },
  ];

  if (hasJoint) {
    items.push({
      key: "joint_collateral_list",
      label: "공동담보목록 확인 자료",
      required: true,
      note: "공동담보 전체/일부 말소 대상 필지·호수 대조",
    });
  }
  if (hasTrust) {
    items.push({
      key: "trust_consent",
      label: "신탁원부 및 수탁자 동의서",
      required: true,
      note: "신탁등기 유효 부동산 확인 필수",
    });
  }
  if (hasAuction) {
    items.push({
      key: "auction_withdrawal",
      label: "경매개시결정 취하·취소 확인서",
      required: false,
      note: "경매 진행 중 부동산 — 말소 실익·배당 영향 확인",
    });
  }

  return items;
}
