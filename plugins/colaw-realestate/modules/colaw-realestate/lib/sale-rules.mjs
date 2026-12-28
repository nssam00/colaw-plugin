// Ownership transfer (sale) domain rules (Week 8: NSM-14107):
// Registry owner vs seller/buyer/share/price/date cross-check, warnings, matter drafting,
// F1015/F1003 acquisition tax / stamp duty / housing bond linkage with colaw-calc, and attachment checklist.
import { runPreflight as runCalcPreflight } from "../../colaw-calc/lib/preflight.mjs";
import { assessAllRegions } from "../../colaw-calc/lib/region.mjs";
import { SALE_CAUSES, SALE_STATUTORY_RATES, SUBMIT_METHODS } from "./catalog.mjs";
import { ColawRealEstateError } from "./errors.mjs";
import { applyMandatoryDraftPrefix, parseShareFraction, reduceFraction } from "./schema.mjs";
import { validateRealEstateRegistryBase } from "./setup-rules.mjs";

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

function addDaysIso(isoDate, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || ""))) return "";
  const [y, m, d] = String(isoDate).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function diffDaysIso(fromIso, toIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromIso) || !/^\d{4}-\d{2}-\d{2}$/.test(toIso)) return null;
  const [y1, m1, d1] = fromIso.split("-").map(Number);
  const [y2, m2, d2] = toIso.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

function addFractions(a, b) {
  return reduceFraction(a.numBig * b.denBig + b.numBig * a.denBig, a.denBig * b.denBig);
}

function compareFractions(a, b) {
  const lhs = a.numBig * b.denBig;
  const rhs = b.numBig * a.denBig;
  if (lhs < rhs) return -1;
  if (lhs > rhs) return 1;
  return 0;
}

function ownerShareFraction(owner) {
  const sh = owner?.share;
  if (sh && typeof sh === "object") {
    if (Number.isSafeInteger(sh.numerator) && Number.isSafeInteger(sh.denominator) && sh.numerator > 0 && sh.denominator > 0) {
      return reduceFraction(BigInt(sh.numerator), BigInt(sh.denominator));
    }
    if (typeof sh.text === "string" && sh.text.trim()) {
      return parseShareFraction(sh.text, `소유자(${owner?.name || ""}) 지분`);
    }
  }
  if (typeof sh === "string" && sh.trim()) {
    return parseShareFraction(sh, `소유자(${owner?.name || ""}) 지분`);
  }
  return reduceFraction(1n, 1n);
}

function formatShareLabel(frac) {
  if (!frac) return "";
  if (frac.numBig === frac.denBig) return "단독소유";
  return `${frac.numBig.toString()}/${frac.denBig.toString()}`;
}

export function validateRegistryForSale(registry) {
  const base = validateRealEstateRegistryBase(registry);
  const { currentOwners, activeMortgages } = base;
  const activeRestrictions = Array.isArray(registry?.gapgu?.activeRestrictions) ? registry.gapgu.activeRestrictions : [];

  // Cross-check downstreamHints.week8_ownershipTransfer when present
  const hint = registry?.downstreamHints?.week8_ownershipTransfer;
  if (hint && typeof hint === "object") {
    if (hint.uniqueNumber && registry?.meta?.uniqueNumber && normStr(hint.uniqueNumber) !== normStr(registry.meta.uniqueNumber)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `downstreamHints.week8_ownershipTransfer.uniqueNumber(${hint.uniqueNumber})가 메타 고유번호(${registry.meta.uniqueNumber})와 상충한다(REGISTRY_HINT_CONFLICT)`,
        { code: "REGISTRY_HINT_CONFLICT" },
      );
    }
    if (hint.propertyKind && registry?.meta?.propertyKind && normStr(hint.propertyKind) !== normStr(registry.meta.propertyKind)) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `downstreamHints.week8_ownershipTransfer.propertyKind(${hint.propertyKind})가 메타 부동산구분(${registry.meta.propertyKind})과 상충한다(REGISTRY_HINT_CONFLICT)`,
        { code: "REGISTRY_HINT_CONFLICT" },
      );
    }
    if (Array.isArray(hint.sellers)) {
      const ownerSet = new Set(currentOwners.map((o) => normStr(o.name)).filter(Boolean));
      const hintNames = hint.sellers.map((s) => normStr(typeof s === "object" ? s?.name : s)).filter(Boolean);
      const hintSet = new Set(hintNames);
      const matches = ownerSet.size === hintSet.size && [...ownerSet].every((n) => hintSet.has(n));
      if (!matches) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `downstreamHints.week8_ownershipTransfer.sellers(${[...hintSet].join(", ")})가 갑구 소유자(${[...ownerSet].join(", ")})와 상충한다(REGISTRY_HINT_CONFLICT)`,
          { code: "REGISTRY_HINT_CONFLICT" },
        );
      }
      for (const s of hint.sellers) {
        if (!s || typeof s !== "object" || s.share === undefined || s.share === null || s.share === "") continue;
        const sName = normStr(s.name);
        const ownerFrac = base.ownerSharesMap?.get(sName);
        if (!ownerFrac) continue;
        let hintFrac;
        try {
          hintFrac = parseShareFraction(s.share, `downstreamHints.week8_ownershipTransfer.sellers(${sName}).share`);
        } catch (e) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `downstreamHints.week8_ownershipTransfer.sellers(${sName}) 지분 형식 오류: ${e.rawMessage || e.message}(REGISTRY_HINT_CONFLICT)`,
            { code: "REGISTRY_HINT_CONFLICT" },
          );
        }
        if (compareFractions(hintFrac, ownerFrac) !== 0) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `downstreamHints.week8_ownershipTransfer.sellers(${sName}) 지분(${hintFrac.text})이 갑구 소유자 지분(${ownerFrac.text})과 상충한다(REGISTRY_HINT_CONFLICT)`,
            { code: "REGISTRY_HINT_CONFLICT" },
          );
        }
      }
    }
    if (Array.isArray(hint.blockingGapguRanks)) {
      const actualRanks = new Set(activeRestrictions.map((r) => normStr(r?.rank)).filter(Boolean));
      const hintRanks = new Set(hint.blockingGapguRanks.map((r) => normStr(typeof r === "object" ? r?.rank : r)).filter(Boolean));
      const matches = actualRanks.size === hintRanks.size && [...actualRanks].every((rk) => hintRanks.has(rk));
      if (!matches) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `downstreamHints.week8_ownershipTransfer.blockingGapguRanks(${[...hintRanks].join(",")})가 실제 갑구 제한등기 순위(${[...actualRanks].join(",")})와 상충한다(REGISTRY_HINT_CONFLICT)`,
          { code: "REGISTRY_HINT_CONFLICT" },
        );
      }
    }
    if (hint.existingMortgageCount !== undefined && hint.existingMortgageCount !== null) {
      if (Number(hint.existingMortgageCount) !== activeMortgages.length) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `downstreamHints.week8_ownershipTransfer.existingMortgageCount(${hint.existingMortgageCount})가 실제 유효 근저당 건수(${activeMortgages.length})와 상충한다(REGISTRY_HINT_CONFLICT)`,
          { code: "REGISTRY_HINT_CONFLICT" },
        );
      }
    }
  }

  return base;
}

export function resolveSalePartiesAndShares(registry, normalized, validated = null) {
  const checked = validated || validateRegistryForSale(registry);
  const { currentOwners, verifiedOwnerEntries } = checked;
  const ownerMap = new Map(currentOwners.map((o) => [normStr(o.name), o]));

  // 1. Resolve sellers against gapgu.currentOwners
  let selectedSellers = [];
  if (normalized.hasExplicitSellers && Array.isArray(normalized.sellers) && normalized.sellers.length > 0) {
    for (const s of normalized.sellers) {
      const owner = ownerMap.get(normStr(s.name));
      if (!owner) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `지정한 매도인(${s.name})이 등기부 갑구 현재 소유자(${[...ownerMap.keys()].join(", ")})와 일치하지 않는다(SELLER_NOT_CURRENT_OWNER)`,
          { code: "SELLER_NOT_CURRENT_OWNER" },
        );
      }
      const ownedFrac = checked.ownerSharesMap?.get(normStr(owner.name)) || ownerShareFraction(owner);
      let transferFrac = null;
      if (s.share) {
        if (compareFractions(s.share, ownedFrac) > 0) {
          throw new ColawRealEstateError(
            "COLAW_BAD_INPUT",
            `매도인(${s.name}) 매도 지분(${s.share.text})이 등기부 소유 지분(${ownedFrac.text})을 초과한다(SELLER_SHARE_EXCEEDS_OWNERSHIP)`,
            { code: "SELLER_SHARE_EXCEEDS_OWNERSHIP" },
          );
        }
        transferFrac = s.share;
      }
      selectedSellers.push({
        name: owner.name,
        ownedShare: ownedFrac,
        ownedShareLabel: owner.share?.text || formatShareLabel(ownedFrac),
        transferShare: transferFrac,
      });
    }

    if (currentOwners.length > 1 && selectedSellers.length < currentOwners.length) {
      if (normalized.shareType !== "일부" && !normalized.allowPartialShareTransfer) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `공유 부동산(${currentOwners.length}인)에서 일부 공유자(${selectedSellers.map((o) => o.name).join(", ")})만 매도인으로 지정되었다. shareType='일부' 또는 allowPartialShareTransfer=true 확인이 필요하다(PARTIAL_COOWNER_SELLER_UNCONFIRMED)`,
          { code: "PARTIAL_COOWNER_SELLER_UNCONFIRMED" },
        );
      }
    }
  } else {
    selectedSellers = currentOwners.map((o) => {
      const ownedFrac = checked.ownerSharesMap?.get(normStr(o.name)) || ownerShareFraction(o);
      return {
        name: o.name,
        ownedShare: ownedFrac,
        ownedShareLabel: o.share?.text || formatShareLabel(ownedFrac),
        transferShare: null,
      };
    });
  }

  // 2. Validate transfer target share against seller ownership share sum
  const targetShare = normalized.shareType === "일부"
    ? normalized.transferShare
    : reduceFraction(1n, 1n);

  let sellersOwnedSum = reduceFraction(0n, 1n);
  for (const s of selectedSellers) {
    sellersOwnedSum = addFractions(sellersOwnedSum, s.ownedShare);
  }
  if (compareFractions(targetShare, sellersOwnedSum) > 0) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      `이전 대상 지분(${targetShare.text})이 선택된 매도인 소유 지분 합계(${sellersOwnedSum.text})를 초과한다(TRANSFER_SHARE_EXCEEDS_SELLER_SHARE)`,
      { code: "TRANSFER_SHARE_EXCEEDS_SELLER_SHARE" },
    );
  }

  const allSellerSharesSpecified = selectedSellers.every((s) => Boolean(s.transferShare));
  const anySellerShareSpecified = selectedSellers.some((s) => Boolean(s.transferShare));
  if (anySellerShareSpecified && !allSellerSharesSpecified) {
    throw new ColawRealEstateError(
      "COLAW_BAD_INPUT",
      "일부 매도인의 매도 지분만 명시되었다. 전원 지분을 명시하거나 모두 생략하라(SELLER_SHARE_SUM_MISMATCH)",
      { code: "SELLER_SHARE_SUM_MISMATCH" },
    );
  }
  if (allSellerSharesSpecified) {
    let sellersTransferSum = reduceFraction(0n, 1n);
    for (const s of selectedSellers) {
      sellersTransferSum = addFractions(sellersTransferSum, s.transferShare);
    }
    if (compareFractions(sellersTransferSum, targetShare) !== 0) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `매도인 매도 지분 합계(${sellersTransferSum.text})가 이전 대상 지분(${targetShare.text})과 일치하지 않는다(SELLER_SHARE_SUM_MISMATCH)`,
        { code: "SELLER_SHARE_SUM_MISMATCH" },
      );
    }
  } else if (selectedSellers.length === 1) {
    selectedSellers[0].transferShare = targetShare;
  } else if (compareFractions(sellersOwnedSum, targetShare) === 0) {
    for (const s of selectedSellers) {
      s.transferShare = s.ownedShare;
    }
  }

  // 3. Reject seller == buyer self-transfer & validate buyer share distribution
  const sellerNameSet = new Set(selectedSellers.map((s) => normStr(s.name)));
  for (const b of normalized.buyers) {
    if (sellerNameSet.has(normStr(b.name))) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `매도인과 동일한 당사자(${b.name})가 매수인으로 지정되었다(SELLER_BUYER_SELF_TRANSFER)`,
        { code: "SELLER_BUYER_SELF_TRANSFER" },
      );
    }
  }

  const buyers = normalized.buyers.map((b) => ({ name: b.name, share: b.share }));
  if (buyers.length === 1) {
    if (!buyers[0].share) {
      buyers[0].share = targetShare;
    } else if (compareFractions(buyers[0].share, targetShare) !== 0) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `매수인(${buyers[0].name}) 취득 지분(${buyers[0].share.text})이 이전 대상 지분(${targetShare.text})과 일치하지 않는다(BUYER_SHARE_SUM_MISMATCH)`,
        { code: "BUYER_SHARE_SUM_MISMATCH" },
      );
    }
  } else {
    const specifiedCount = buyers.filter((b) => Boolean(b.share)).length;
    if (specifiedCount === 0) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `공동 매수인(${buyers.length}인)의 취득 지분이 명시되지 않아 모호하다. 각 매수인의 지분(합계 ${targetShare.text})을 명시하라(AMBIGUOUS_COBUYER_SHARES)`,
        { code: "AMBIGUOUS_COBUYER_SHARES" },
      );
    }
    if (specifiedCount < buyers.length) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `공동 매수인 일부(${specifiedCount}/${buyers.length}인)만 지분이 명시되었다. 전원 지분(합계 ${targetShare.text})을 명시하라(INCOMPLETE_BUYER_SHARES)`,
        { code: "INCOMPLETE_BUYER_SHARES" },
      );
    }
    let buyersSum = reduceFraction(0n, 1n);
    for (const b of buyers) {
      buyersSum = addFractions(buyersSum, b.share);
    }
    if (compareFractions(buyersSum, targetShare) !== 0) {
      throw new ColawRealEstateError(
        "COLAW_BAD_INPUT",
        `공동 매수인 취득 지분 합계(${buyersSum.text})가 이전 대상 지분(${targetShare.text})과 일치하지 않는다(BUYER_SHARE_SUM_MISMATCH)`,
        { code: "BUYER_SHARE_SUM_MISMATCH" },
      );
    }
  }

  // 4. Date checks: contract date >= latest seller ownership receipt date
  if (!normalized.simultaneousPriorTransfer) {
    const ownershipDates = [];
    for (const s of selectedSellers) {
      const entry = verifiedOwnerEntries?.get(normStr(s.name));
      const ownerObj = ownerMap.get(normStr(s.name));
      const d = normStr(entry?.receiptDate || ownerObj?.acquiredDate || entry?.causeDate);
      if (d) ownershipDates.push(d);
    }
    if (ownershipDates.length > 0) {
      const latestOwnershipDate = ownershipDates.sort().at(-1);
      if (normalized.causeDate < latestOwnershipDate) {
        throw new ColawRealEstateError(
          "COLAW_BAD_INPUT",
          `매매 계약일자(${normalized.causeDate})가 현 소유자 소유권 등기 접수일자(${latestOwnershipDate})보다 빠르다. 중간생략/동시이전 검토 시 simultaneousPriorTransfer=true를 지정하라(CAUSE_DATE_BEFORE_OWNERSHIP_RECEIPT)`,
          { code: "CAUSE_DATE_BEFORE_OWNERSHIP_RECEIPT" },
        );
      }
    }
  }

  const filingDeadlineBase = normalized.balanceDate || normalized.causeDate;
  const filingDeadlineDate = addDaysIso(filingDeadlineBase, 60);
  const tradeReportDeadlineDate = addDaysIso(normalized.causeDate, 30);

  const sellersFormatted = selectedSellers.map((s) => ({
    name: s.name,
    share: s.ownedShareLabel,
    ownedShareText: s.ownedShare.text,
    transferShareText: s.transferShare ? s.transferShare.text : null,
  }));
  const buyersFormatted = buyers.map((b) => ({
    name: b.name,
    share: {
      numerator: b.share.numerator,
      denominator: b.share.denominator,
      text: b.share.text,
    },
    shareLabel: formatShareLabel(b.share),
  }));

  return {
    sellers: sellersFormatted,
    sellersLabel: sellersFormatted
      .map((s) => `${s.name}(${s.transferShareText && s.transferShareText !== "1/1" ? `이전 ${s.transferShareText}` : s.share})`)
      .join(", "),
    buyers: buyersFormatted,
    buyersLabel: buyersFormatted.map((b) => `${b.name}(${b.shareLabel})`).join(", "),
    targetShare: {
      numerator: targetShare.numerator,
      denominator: targetShare.denominator,
      text: targetShare.text,
    },
    shareScope: normalized.shareType === "일부" ? "partial_share" : "whole",
    totalOwnerCount: currentOwners.length,
    filingDeadlineDate,
    tradeReportDeadlineDate,
  };
}

export function buildSaleWarnings(registry, normalized, parties, regions) {
  const warnings = [];
  const baseWarnings = Array.isArray(registry?.warnings) ? registry.warnings : [];

  const commentMap = {
    ACTIVE_AUCTION: "경매개시결정 진행 중 — 잔금·소유권이전 전 경매 취하·취소 확인 필수",
    ACTIVE_SEIZURE: "유효 가압류·압류 존재 — 매수인 대항 불가 위험, 잔금일 취하·해방 확인 필수",
    ACTIVE_INJUNCTION: "유효 처분금지가처분 존재 — 매수인 소유권 상실 위험, 거래 중단·법무사 검토 필수",
    ACTIVE_TRUST: "신탁등기 유효 — 수탁자(신탁사) 처분 권한 및 신탁원부 확인 필수",
    ACTIVE_PROVISIONAL_REG: "유효 가등기 존재 — 본등기 시 소유권 말소 위험",
    ACTIVE_LEASE_OR_JEONSE: "선순위 전세권·임차권 유효 — 보증금 승계 또는 말소·명도 확인 필수",
    CO_OWNERSHIP: "공동소유 부동산 — 공유자 전원 매도 동의 또는 일부 지분 이전 여부 확인 필요",
    CO_OWNERSHIP_SHARE_MISMATCH: "갑구 공유지분 합계가 1과 불일치 — 등기부 원문 재확인 필수",
    STALE_CERTIFICATE: "등기부 열람일 경과 — 잔금·접수 당일 최신 등기부 재열람으로 권리변동 확인 필수",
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
    const total = activeMortgages.reduce((s, m) => s + (Number(m?.effectiveAmount ?? m?.amount) || 0), 0);
    const planText = normalized.mortgagePayoffAtClosing
      ? "잔금일 동시 말소 예정"
      : normalized.mortgageAssumption
        ? "채무인수 예정"
        : "말소/채무인수 여부 미지정(확인 필요)";
    warnings.push({
      code: "EXISTING_MORTGAGES_AT_SALE",
      severity: normalized.mortgagePayoffAtClosing || normalized.mortgageAssumption ? "medium" : "high",
      source: "colaw-realestate",
      message: `을구에 유효 근저당권 ${activeMortgages.length}건(채권최고액 합계 ${formatWon(total)})이 존재한다. ${planText}.`,
    });
  }

  if (!normalized.tradeReportNo) {
    warnings.push({
      code: "MISSING_TRADE_REPORT_NO",
      severity: "medium",
      source: "colaw-realestate",
      message: `부동산거래신고 관리번호가 미입력이다(계약일 기준 신고기한 ${parties.tradeReportDeadlineDate}). 신고필증 번호를 확인하라.`,
    });
  }

  if (normalized.saleCategory === "housing" && !normalized.bondExempt && normalized.officialPrice === 0) {
    warnings.push({
      code: "MISSING_OFFICIAL_PRICE_FOR_BOND",
      severity: "medium",
      source: "colaw-realestate",
      message: "주택공시가격(officialPrice)이 0원으로 입력되어 국민주택채권 참고 매입액이 0원으로 계산되었다. 공시가격을 확인하라.",
    });
  }
  if (
    normalized.saleCategory === "non_housing" &&
    !normalized.bondExempt &&
    normalized.buildingOfficialPrice === 0 &&
    normalized.landOfficialPrice === 0
  ) {
    warnings.push({
      code: "MISSING_OFFICIAL_PRICE_FOR_BOND",
      severity: "medium",
      source: "colaw-realestate",
      message: "건물·토지 시가표준액이 모두 0원으로 입력되어 국민주택채권 참고 매입액이 0원으로 계산되었다. 시가표준액을 확인하라.",
    });
  }

  if (parties.shareScope === "partial_share") {
    warnings.push({
      code: "PARTIAL_SHARE_TRANSFER",
      severity: "medium",
      source: "colaw-realestate",
      message: `지분 일부(${parties.targetShare.text}) 이전 건이다. 취득세 세율 구간은 전체 환산 가액 기준으로 판정하며, 공시가격도 전체/이전분을 구분해 확인하라.`,
    });
  }

  if (normalized.saleCategory === "housing" && normalized.buyerType === "법인") {
    warnings.push({
      code: "CORPORATE_HOUSING_ACQUISITION_NOTICE",
      severity: "high",
      source: "colaw-realestate",
      message: "법인 주택 매매는 중과세율(12%) 대상 여부와 F1017(법인취득 매매-주택) 전용 화면 확인이 필요하다.",
    });
  }

  if (
    normalized.saleCategory === "housing" &&
    !normalized.heavyTaxExempt &&
    (Number(normalized.houseCount) >= 3 || (normalized.regulatedArea && Number(normalized.houseCount) >= 2))
  ) {
    warnings.push({
      code: "MULTI_HOUSE_HEAVY_TAX_NOTICE",
      severity: "high",
      source: "colaw-realestate",
      message: `다주택(${normalized.houseCount}주택${normalized.regulatedArea ? ", 조정대상지역" : ""}) 중과세율 대상이다. 중과 제외 사유 해당 여부를 세무/법무사 검토하라.`,
    });
  }

  if (regions?.regulatedArea?.needsConfirmation) {
    warnings.push({
      code: "REGULATED_AREA_CHECK",
      severity: "info",
      source: "colaw-calc/region",
      message: regions.regulatedArea.reason,
    });
  }

  const daysToFiling = diffDaysIso(normalized.asOfDate, parties.filingDeadlineDate);
  if (daysToFiling !== null && daysToFiling < 0) {
    warnings.push({
      code: "FILING_DEADLINE_OVERDUE",
      severity: "high",
      source: "colaw-realestate",
      message: `등기신청 기한(${parties.filingDeadlineDate}, 잔금/계약일+60일)이 기준일(${normalized.asOfDate})보다 ${Math.abs(daysToFiling)}일 경과했다. 과태료 여부를 확인하라.`,
    });
  } else if (daysToFiling !== null && daysToFiling <= 15) {
    warnings.push({
      code: "FILING_DEADLINE_NOTICE",
      severity: "medium",
      source: "colaw-realestate",
      message: `등기신청 기한(${parties.filingDeadlineDate})까지 ${daysToFiling}일 남았다.`,
    });
  }

  if (!normalized.tradeReportDate && !normalized.tradeReportNo) {
    const daysToReport = diffDaysIso(normalized.asOfDate, parties.tradeReportDeadlineDate);
    if (daysToReport !== null && daysToReport <= 10) {
      warnings.push({
        code: "TRADE_REPORT_DEADLINE_WARNING",
        severity: daysToReport < 0 ? "high" : "medium",
        source: "colaw-realestate",
        message: `부동산거래신고 기한(${parties.tradeReportDeadlineDate}, 계약일+30일) ${daysToReport < 0 ? `${Math.abs(daysToReport)}일 경과` : `${daysToReport}일 남음`}.`,
      });
    }
  }

  return warnings;
}

export function buildSaleRegistrationMatter(registry, normalized, parties) {
  const isPartial = parties.shareScope === "partial_share";
  const regPurpose = isPartial
    ? `${parties.sellers.map((s) => s.name).join(", ")} 지분 전부(${parties.targetShare.text}) 이전`
    : "소유권이전";
  const causeLabel = `${formatKoreanDate(normalized.causeDate)} ${normalized.causeType}`;
  const salePriceLine = `거래가액 금${normalized.salePrice.toLocaleString("en-US")}원${normalized.tradeReportNo ? ` (거래신고번호 ${normalized.tradeReportNo})` : ""}`;
  const balanceLine = normalized.balanceDate ? `잔금일자 ${formatKoreanDate(normalized.balanceDate)}` : "잔금일자 미입력";

  const saleMatterText = [
    `등기의 목적 ${regPurpose}`,
    `등기원인 ${causeLabel}`,
    salePriceLine,
    balanceLine,
    `등기권리자(매수인) ${parties.buyersLabel}`,
    `등기의무자(매도인) ${parties.sellersLabel}`,
  ].join("\n");

  return {
    regPurpose,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    causeLabel,
    balanceDate: normalized.balanceDate || "",
    tradeReportNo: normalized.tradeReportNo || "",
    tradeReportDate: normalized.tradeReportDate || "",
    jurisdiction: registry?.meta?.jurisdiction || "",
    propertyKind: registry?.meta?.propertyKind || "",
    uniqueNumber: registry?.meta?.uniqueNumber || "",
    propertyAddress: registry?.titleSection?.address || "",
    landRightRatio: registry?.titleSection?.landRightRatio || "",
    // Role mapping for ownership transfer (sale):
    // rightHolders = 매수인(buyers), obligors = 매도인(sellers)
    rightHolders: parties.buyers.map((b) => ({ name: b.name, role: "매수인", share: b.share })),
    rightHoldersLabel: parties.buyersLabel,
    obligors: parties.sellers.map((s) => ({ name: s.name, role: "매도인", share: s.share })),
    obligorsLabel: parties.sellersLabel,
    salePrice: normalized.salePrice,
    targetShare: parties.targetShare,
    shareScope: parties.shareScope,
    filingDeadlineDate: parties.filingDeadlineDate,
    tradeReportDeadlineDate: parties.tradeReportDeadlineDate,
    saleMatterText,
  };
}

function roundBondAmount(raw) {
  const r = Number(raw);
  if (!Number.isFinite(r) || r <= 0) return 0;
  const unit = SALE_STATUTORY_RATES.housingBondRoundUnit;
  const rounded = Math.round(r / unit) * unit;
  return rounded > 0 ? rounded : unit;
}

function lookupBondRate(tiers, tierValue, bondLocation) {
  if (!Number.isFinite(tierValue) || tierValue <= 0) return 0;
  const loc = bondLocation === "other" ? "other" : "metro";
  for (const t of tiers) {
    if (tierValue >= t.min && tierValue < t.max) return t[loc];
  }
  return tiers.at(-1)?.[loc] || 0;
}

function calculateStampDuty(salePrice, isHousing) {
  if (isHousing && salePrice <= 100_000_000) return 0;
  for (const tier of SALE_STATUTORY_RATES.stampDutyTiers) {
    if (salePrice <= tier.maxPrice) return tier.amount;
  }
  return 350_000;
}

export function calculateSaleReferenceEstimate({
  saleCategory = "housing",
  salePrice,
  officialPrice = 0,
  fullOfficialPrice = 0,
  buildingOfficialPrice = 0,
  landOfficialPrice = 0,
  propertyCount = 1,
  certCount = 3,
  internetCert = true,
  bondLocation = "metro",
  regulatedArea = false,
  houseCount = "1",
  houseType = "공동",
  propertyType = "비주택",
  under85 = true,
  heavyTaxExempt = false,
  shareType = "전체",
  shareNumerator = 1,
  shareDenominator = 1,
  buyerType = "개인",
  bondExempt = false,
  submitMethod = "이폼",
}) {
  const methodFiling = SALE_STATUTORY_RATES.filingFees[submitMethod];
  if (methodFiling === undefined) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `지원하지 않는 제출형태: ${submitMethod}`);
  }

  const price = Number(salePrice);
  const propCnt = Math.max(1, Number(propertyCount) || 1);
  const certCnt = Math.max(0, Number(certCount) || 0);
  const isHousing = saleCategory === "housing";

  let acqRate = 0;
  let eduRate = 0;
  let ruralRate = 0;
  let housingBondPurchaseAmount = 0;
  let tierPrice = price;

  if (isHousing) {
    if (shareType === "일부" && Number(shareNumerator) > 0 && Number(shareDenominator) > Number(shareNumerator)) {
      tierPrice = Math.round((price * Number(shareDenominator)) / Number(shareNumerator));
    }
    const hc = Number(String(houseCount).replace(/\D/g, "") || "1");
    const isCorpHeavy = buyerType === "법인" && !heavyTaxExempt;
    const isHeavy12 = isCorpHeavy || (!heavyTaxExempt && ((regulatedArea && hc >= 3) || (!regulatedArea && hc >= 4)));
    const isHeavy8 = !isHeavy12 && !heavyTaxExempt && ((regulatedArea && hc === 2) || (!regulatedArea && hc === 3));

    if (isHeavy12) {
      acqRate = 0.12;
      eduRate = 0.004;
      ruralRate = 0.01;
    } else if (isHeavy8) {
      acqRate = 0.08;
      eduRate = 0.004;
      ruralRate = 0.006;
    } else {
      if (tierPrice <= 600_000_000) {
        acqRate = 0.01;
      } else if (tierPrice <= 900_000_000) {
        acqRate = Math.round(((tierPrice * 2) / 300_000_000 - 3) * 100) / 10000;
      } else {
        acqRate = 0.03;
      }
      eduRate = acqRate * 0.1;
      ruralRate = under85 ? 0 : 0.002;
    }

    if (houseType === "고급") {
      acqRate = Math.round((acqRate + 0.08) * 10000) / 10000;
      eduRate = 0.004;
      ruralRate = Math.round((acqRate - 0.02) * 0.1 * 10000) / 10000;
    }

    if (!bondExempt && Number(officialPrice) > 0) {
      const bondTierVal = Number(fullOfficialPrice) > 0 ? Number(fullOfficialPrice) : Number(officialPrice);
      const bondRate = lookupBondRate(SALE_STATUTORY_RATES.housingBondTiers.housing, bondTierVal, bondLocation);
      housingBondPurchaseAmount = roundBondAmount(Number(officialPrice) * bondRate);
    }
  } else {
    const rates = SALE_STATUTORY_RATES.nonHousingTaxRates[propertyType] || SALE_STATUTORY_RATES.nonHousingTaxRates["비주택"];
    acqRate = rates.acq;
    eduRate = rates.edu;
    ruralRate = rates.rural;

    if (!bondExempt) {
      const bVal = Number(buildingOfficialPrice) || 0;
      const lVal = Number(landOfficialPrice) || 0;
      const bRate = lookupBondRate(SALE_STATUTORY_RATES.housingBondTiers.nonHousingBuilding, bVal, bondLocation);
      const lRate = lookupBondRate(SALE_STATUTORY_RATES.housingBondTiers.land, lVal, bondLocation);
      const bBond = bVal > 0 ? roundBondAmount(bVal * bRate) : 0;
      const lBond = lVal > 0 ? roundBondAmount(lVal * lRate) : 0;
      housingBondPurchaseAmount = bBond + lBond;
    }
  }

  const acquisitionTax = trunc10(price * acqRate);
  const localEducationTax = trunc10(price * eduRate);
  const ruralSpecialTax = trunc10(price * ruralRate);
  const stampDuty = calculateStampDuty(price, isHousing);
  const courtFee = propCnt * methodFiling;
  const certFee = certCnt * (internetCert ? SALE_STATUTORY_RATES.certFeeInternet : SALE_STATUTORY_RATES.certFeeCounter);
  const totalWithoutCertFee = acquisitionTax + localEducationTax + ruralSpecialTax + stampDuty + courtFee;
  const totalWithCertFee = totalWithoutCertFee + certFee;
  const totalWithBondPurchaseAndCertFee = totalWithCertFee + housingBondPurchaseAmount;

  return {
    code: isHousing ? "F1015" : "F1003",
    tierPrice,
    acquisitionTaxRate: acqRate,
    localEducationTaxRate: eduRate,
    ruralSpecialTaxRate: ruralRate,
    acquisitionTax,
    localEducationTax,
    ruralSpecialTax,
    stampDuty,
    housingBondPurchaseAmount,
    bondDiscountBurden: null,
    bondNotice: `국민주택채권 즉시매도 할인 본인부담금은 당일 할인율·매도단가 DB가 있는 colaw ${isHousing ? "F1015" : "F1003"} 화면에서 계산한다.`,
    courtFee,
    certFee,
    totalWithoutCertFee,
    totalWithCertFee,
    totalWithBondPurchaseAndCertFee,
  };
}

export function buildSaleCostLinkage({ draftTitle, matter, normalized, parties, regions }) {
  if (!SUBMIT_METHODS[normalized.submitMethod]) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `지원하지 않는 제출형태: ${normalized.submitMethod}`);
  }

  const isHousing = normalized.saleCategory === "housing";
  const code = isHousing ? "F1015" : "F1003";

  const referenceEstimate = calculateSaleReferenceEstimate({
    saleCategory: normalized.saleCategory,
    salePrice: normalized.salePrice,
    officialPrice: normalized.officialPrice,
    fullOfficialPrice: normalized.fullOfficialPrice,
    buildingOfficialPrice: normalized.buildingOfficialPrice,
    landOfficialPrice: normalized.landOfficialPrice,
    propertyCount: normalized.propertyCount,
    certCount: normalized.certCount,
    internetCert: normalized.internetCert,
    bondLocation: normalized.bondLocation,
    regulatedArea: normalized.regulatedArea,
    houseCount: normalized.houseCount,
    houseType: normalized.houseType,
    propertyType: normalized.propertyType,
    under85: normalized.under85,
    heavyTaxExempt: normalized.heavyTaxExempt,
    shareType: normalized.shareType,
    shareNumerator: normalized.shareNumerator,
    shareDenominator: normalized.shareDenominator,
    buyerType: normalized.buyerType,
    bondExempt: normalized.bondExempt,
    submitMethod: normalized.submitMethod,
  });

  const buyerBase = parties.buyers?.[0]?.name || "매수인";
  const address = matter.propertyAddress || "";
  const costInput = isHousing
    ? {
        address,
        bondLocation: normalized.bondLocation,
        regulatedArea: normalized.regulatedArea,
        houseCount: normalized.houseCount,
        houseType: normalized.houseType,
        under85: normalized.under85,
        parcelCount: normalized.propertyCount,
        certCount: normalized.certCount,
        internetCert: normalized.internetCert,
        heavyTaxExempt: normalized.heavyTaxExempt,
        shareType: normalized.shareType,
        ...(normalized.shareType === "일부"
          ? {
              shareNumerator: normalized.shareNumerator,
              shareDenominator: normalized.shareDenominator,
              fullOfficialPrice: normalized.fullOfficialPrice,
            }
          : {}),
        salePrice: normalized.salePrice,
        officialPrice: normalized.officialPrice,
        buyerType: normalized.buyerType,
        bondExempt: normalized.bondExempt,
        bondMethod: normalized.bondMethod,
        submitMethod: normalized.submitMethod,
        confirmDoc: normalized.confirmDoc,
        tradeReport: normalized.tradeReport,
      }
    : {
        address,
        propertyType: normalized.propertyType,
        bondLocation: normalized.bondLocation,
        salePrice: normalized.salePrice,
        under85: normalized.under85,
        buildingCount: normalized.buildingCount,
        isStrata: normalized.registry?.meta?.propertyKind === "집합건물",
        landCount: normalized.landCount,
        certCount: normalized.certCount,
        internetCert: normalized.internetCert,
        buildingOfficialPrice: normalized.buildingOfficialPrice,
        landOfficialPrice: normalized.landOfficialPrice,
        buyerType: normalized.buyerType,
        bondExempt: normalized.bondExempt,
        bondMethod: normalized.bondMethod,
        submitMethod: normalized.submitMethod,
        confirmDoc: normalized.confirmDoc,
        tradeReport: normalized.tradeReport,
      };

  const costCalcPayload = {
    code,
    draftPrefix: true,
    input: costInput,
    draft: {
      caseName: applyMandatoryDraftPrefix(draftTitle, "소유권이전(매매)"),
      clientName: applyMandatoryDraftPrefix(buyerBase, "매수인"),
      otherName: matter.obligorsLabel,
      propertyMark: address || matter.uniqueNumber,
      courtOrOffice: matter.jurisdiction,
    },
  };

  // Cross-validate directly against Week 1 colaw-calc F1015 / F1003 preflight (read-only)
  const calcPreflight = runCalcPreflight(costCalcPayload, { draftPrefixOverride: true });

  return {
    code,
    notice: `취득세·지방교육세·농어촌특별세·인지세·국민주택채권(할인 본인부담금 포함)·등기신청수수료 최종값은 colaw 화면(${code}) 계산 기준이다.`,
    input: costCalcPayload.input,
    payload: costCalcPayload,
    referenceEstimate,
    regions: regions || (address ? assessAllRegions({ address }) : null),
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

export function buildSaleAttachmentChecklist(registry, normalized, parties, costCalc) {
  const causeMeta = SALE_CAUSES[normalized.causeType];
  const warnings = Array.isArray(registry?.warnings) ? registry.warnings : [];
  const hasTrust = warnings.some((w) => w.code === "ACTIVE_TRUST");
  const hasAuctionOrSeizure = warnings.some((w) =>
    ["ACTIVE_AUCTION", "ACTIVE_SEIZURE", "ACTIVE_INJUNCTION"].includes(w.code),
  );
  const activeMortgages = Array.isArray(registry?.eulgu?.activeMortgages) ? registry.eulgu.activeMortgages : [];

  const items = [
    {
      key: "sale_contract",
      label: causeMeta.docLabel,
      required: true,
      note: `${normalized.causeType} 계약서 원본 (거래가액 ${formatWon(normalized.salePrice)})`,
    },
    {
      key: "trade_report_cert",
      label: "부동산거래계약신고필증",
      required: true,
      note: normalized.tradeReportNo
        ? `신고번호 ${normalized.tradeReportNo}`
        : `계약일로부터 30일 이내 신고(${parties.tradeReportDeadlineDate})`,
    },
    {
      key: "reg_certificate",
      label: "등기필정보(매도인 소유권 취득 시 발급분)",
      required: true,
      note: "분실 시 확인서면 등 대체 절차 검토",
    },
    {
      key: "seller_docs",
      label: "매도인(등기의무자) 매도용 인감증명서 및 주민등록초본",
      required: true,
      note: "발행일 3개월 이내, 매수인 인적사항 기재 확인 (법인 매도 시 법인인감·법인등기사항증명서)",
    },
    {
      key: "buyer_docs",
      label: normalized.buyerType === "법인"
        ? "매수인(법인) 법인등기사항증명서·사업자등록증"
        : "매수인(등기권리자) 주민등록등(초)본",
      required: true,
      note: "주소이력·성명 대조",
    },
    {
      key: "building_land_ledger",
      label: "건축물대장 및 토지대장(또는 대지권등록부)",
      required: true,
      note: "부동산 표시·면적·시가표준액 대조",
    },
    {
      key: "power_of_attorney",
      label: "위임장(매도인·매수인)",
      required: true,
      note: "법무사 대리 신청 시",
    },
    {
      key: "acquisition_tax_receipt",
      label: "취득세(지방교육세·농특세 포함) 영수필확인서",
      required: true,
      note: `참고 합계 ${formatWon(costCalc.referenceEstimate.acquisitionTax + costCalc.referenceEstimate.localEducationTax + costCalc.referenceEstimate.ruralSpecialTax)} — 사람이 위택스/이택스에서 직접 신고·납부`,
    },
    {
      key: "court_fee_receipt",
      label: "등기신청수수료 영수필확인서",
      required: true,
      note: `${normalized.submitMethod} ${formatWon(costCalc.referenceEstimate.courtFee)} — 사람이 인터넷등기소에서 직접 납부`,
    },
  ];

  if (costCalc.referenceEstimate.stampDuty > 0) {
    items.push({
      key: "stamp_duty_receipt",
      label: `수입인지 납부영수증 (${formatWon(costCalc.referenceEstimate.stampDuty)})`,
      required: true,
      note: "전자수입인지 사람이 직접 납부",
    });
  }
  if (costCalc.referenceEstimate.housingBondPurchaseAmount > 0) {
    items.push({
      key: "housing_bond_receipt",
      label: `국민주택채권 매입필증 (법정 매입액 ${formatWon(costCalc.referenceEstimate.housingBondPurchaseAmount)})`,
      required: true,
      note: `매입방식: ${normalized.bondMethod} (할인 본인부담금은 colaw ${costCalc.code} 계산 후 사람이 직접 매입)`,
    });
  }
  if (activeMortgages.length > 0) {
    items.push({
      key: "existing_mortgage_doc",
      label: normalized.mortgageAssumption
        ? "채무인수계약서 및 근저당권자 동의서"
        : "기존 근저당권 해지증서·말소 서류(잔금일 동시 말소)",
      required: true,
      note: `유효 근저당 ${activeMortgages.length}건 동시 처리 확인`,
    });
  }
  if (normalized.saleCategory === "non_housing" && normalized.propertyType === "농지") {
    items.push({
      key: "farmland_cert",
      label: "농지취득자격증명원",
      required: true,
      note: "농지 소유권이전 매매 필수 첨부",
    });
  }
  if (normalized.buyerType === "외국인") {
    items.push({
      key: "foreigner_report",
      label: "외국인 부동산등기용 등록번호 증명서·토지취득신고필증",
      required: true,
      note: "외국인 매수인 필수",
    });
  }
  if (normalized.buyerType === "법인" && normalized.saleCategory === "housing") {
    items.push({
      key: "corp_housing_tax_review",
      label: "법인 주택 취득 중과세 검토서",
      required: true,
      note: "법인 주택 취득 중과 예외 여부 확인",
    });
  }
  if (parties.shareScope === "partial_share" || (Array.isArray(registry?.gapgu?.currentOwners) && registry.gapgu.currentOwners.length > 1)) {
    items.push({
      key: "coowner_share_check",
      label: "공유지분 확인서 및 매도 지분 대조표",
      required: true,
      note: `이전 지분 ${parties.targetShare.text} / 매수인 ${parties.buyersLabel}`,
    });
  }
  if (hasTrust) {
    items.push({
      key: "trust_transfer_docs",
      label: "신탁원부 및 수탁자 처분 권한 증빙(신탁해지/처분동의서)",
      required: true,
      note: "신탁등기 유효 부동산 매매 필수",
    });
  }
  if (hasAuctionOrSeizure) {
    items.push({
      key: "prior_restriction_release",
      label: "선순위 경매·가압류·가처분 취하/해제 증명서류",
      required: false,
      note: "선순위 처분제한 존재 — 해제 여부 확인 필수",
    });
  }

  return items;
}
