// Risk warning generator, downstream Week 4-9 structured JSON schema v1.0.0, and batch summary for colaw-registry.
import { ColawRegistryError } from "./errors.mjs";
import { detectRegistryKind, parseCorporateRegistry, parseRealEstateRegistry } from "./parser.mjs";

export const SCHEMA_VERSION = "1.0.0";

const SEVERITY_ORDER = { critical: 4, high: 3, medium: 2, info: 1, low: 0 };

function pickRiskLevel(warnings) {
  let maxScore = 0;
  let maxLevel = "low";
  for (const w of warnings) {
    const score = SEVERITY_ORDER[w.severity] || 0;
    if (score > maxScore) {
      maxScore = score;
      maxLevel = w.severity === "info" ? "low" : w.severity;
    }
  }
  return maxLevel;
}

function diffDays(fromIso, toIso) {
  if (!fromIso || !toIso) return null;
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

function buildRealEstateWarnings(parsed, asOfDate) {
  const warnings = [];
  const gapgu = parsed.gapgu.entries;
  const eulgu = parsed.eulgu.entries;

  const activeAuctions = gapgu.filter((e) => !e.cancelled && e.category === "auction");
  if (activeAuctions.length) {
    warnings.push({
      code: "ACTIVE_AUCTION",
      severity: "critical",
      section: "gapgu",
      ranks: activeAuctions.map((e) => e.rank),
      message: `유효한 경매개시결정 ${activeAuctions.length}건(순위 ${activeAuctions.map((e) => e.rank).join(", ")})이 존재한다. 매매·담보 설정 진행 전 경매 취하/취소 여부를 반드시 확인한다.`,
    });
  }

  const activeSeizures = gapgu.filter((e) => !e.cancelled && (e.category === "seizure" || e.category === "tax_seizure"));
  if (activeSeizures.length) {
    const total = activeSeizures.reduce((s, e) => s + (e.effectiveAmount || 0), 0);
    warnings.push({
      code: "ACTIVE_SEIZURE",
      severity: "critical",
      section: "gapgu",
      ranks: activeSeizures.map((e) => e.rank),
      totalAmount: total || null,
      message: `유효한 가압류·압류 ${activeSeizures.length}건(순위 ${activeSeizures.map((e) => e.rank).join(", ")}${total ? `, 청구합계 ${total.toLocaleString("en-US")}원` : ""})이 존재한다. 소유권이전·담보 설정 전 해방공탁/취하·해제 확인 필수.`,
    });
  }

  const activeInjunctions = gapgu.filter((e) => !e.cancelled && e.category === "injunction");
  if (activeInjunctions.length) {
    warnings.push({
      code: "ACTIVE_INJUNCTION",
      severity: "critical",
      section: "gapgu",
      ranks: activeInjunctions.map((e) => e.rank),
      message: `유효한 처분금지가처분 등 ${activeInjunctions.length}건(순위 ${activeInjunctions.map((e) => e.rank).join(", ")})이 존재한다. 가처분권자에 대항할 수 없으므로 거래 중단·검토 필요.`,
    });
  }

  const activeTrusts = gapgu.filter((e) => !e.cancelled && e.category === "trust");
  if (activeTrusts.length) {
    warnings.push({
      code: "ACTIVE_TRUST",
      severity: "high",
      section: "gapgu",
      ranks: activeTrusts.map((e) => e.rank),
      message: `유효한 신탁등기 ${activeTrusts.length}건(순위 ${activeTrusts.map((e) => e.rank).join(", ")})이 존재한다. 수탁자(신탁사) 동의 및 신탁원부 확인 없이 처분·담보 설정 불가.`,
    });
  }

  const activeProvisionals = gapgu.filter((e) => !e.cancelled && e.category === "provisional_registration");
  if (activeProvisionals.length) {
    warnings.push({
      code: "ACTIVE_PROVISIONAL_REG",
      severity: "high",
      section: "gapgu",
      ranks: activeProvisionals.map((e) => e.rank),
      message: `유효한 가등기 ${activeProvisionals.length}건(순위 ${activeProvisionals.map((e) => e.rank).join(", ")})이 존재한다. 본등기 시 후순위 권리가 직권 말소될 위험이 있다.`,
    });
  }

  const activeMortgages = parsed.eulgu.activeMortgages;
  if (activeMortgages.length) {
    const total = parsed.eulgu.activeMortgageTotalAmount;
    warnings.push({
      code: "ACTIVE_MORTGAGE",
      severity: "medium",
      section: "eulgu",
      ranks: activeMortgages.map((e) => e.rank),
      totalAmount: total || null,
      message: `말소되지 않은 유효 근저당권 ${activeMortgages.length}건(순위 ${activeMortgages.map((e) => e.rank).join(", ")}, 유효 채권최고액 합계 ${total.toLocaleString("en-US")}원)이 존재한다. 5주차 근저당 말소 또는 승계·감액 여부를 확인한다.`,
    });
  }

  const activeLeases = parsed.eulgu.activeLeases;
  if (activeLeases.length) {
    const hasLeaseOrder = activeLeases.some((e) => /임차권등기명령/.test(`${e.purpose} ${e.cause || ""}`));
    warnings.push({
      code: "ACTIVE_LEASE_OR_JEONSE",
      severity: hasLeaseOrder ? "high" : "medium",
      section: "eulgu",
      ranks: activeLeases.map((e) => e.rank),
      message: `유효한 전세권·임차권 ${activeLeases.length}건(순위 ${activeLeases.map((e) => e.rank).join(", ")}${hasLeaseOrder ? ", 임차권등기명령 포함" : ""})이 존재한다.`,
    });
  }

  const owners = parsed.gapgu.currentOwners;
  if (owners.length > 1) {
    const shareSum = owners.reduce((acc, o) => acc + (o.share?.ratio || 0), 0);
    warnings.push({
      code: "CO_OWNERSHIP",
      severity: "info",
      section: "gapgu",
      message: `공동소유(${owners.length}인) 부동산이다. 전원 인감·매도용 인감 또는 지분 처분 여부를 확인한다.`,
    });
    if (Math.abs(shareSum - 1) > 0.001) {
      warnings.push({
        code: "CO_OWNERSHIP_SHARE_MISMATCH",
        severity: "high",
        section: "gapgu",
        message: `공동소유 지분 합계(${shareSum.toFixed(4)})가 1과 일치하지 않는다. 갑구 원문 지분 이력을 재확인한다.`,
      });
    }
  }

  if (parsed.cancelledEntries.length) {
    warnings.push({
      code: "CANCELLED_ITEMS_PRESENT",
      severity: "info",
      section: "all",
      count: parsed.cancelledEntries.length,
      message: `말소 완료된 등기 ${parsed.cancelledEntries.length}건(순위 ${parsed.cancelledEntries.map((e) => e.rank).join(", ")})을 감지해 유효 권리 합산에서 제외했다.`,
    });
  }

  if (parsed.meta.issuedAt) {
    const ageDays = diffDays(parsed.meta.issuedAt, asOfDate);
    if (ageDays !== null && ageDays > 7) {
      warnings.push({
        code: "STALE_CERTIFICATE",
        severity: "medium",
        section: "meta",
        message: `등기부 열람·발급일(${parsed.meta.issuedAt})로부터 ${ageDays}일이 경과했다. 접수 당일 재열람으로 변동사항을 확인한다.`,
      });
    }
  }

  return warnings;
}

function buildCorporateWarnings(parsed, asOfDate) {
  const warnings = [];
  const activeOfficers = parsed.officers.filter((o) => o.active);
  const expired = activeOfficers.filter((o) => o.expiryStatus === "expired");
  const expiringSoon = activeOfficers.filter((o) => o.expiryStatus === "expiring_soon");

  if (expired.length) {
    warnings.push({
      code: "CORP_OFFICER_EXPIRED",
      severity: "critical",
      section: "officers",
      names: expired.map((o) => `${o.position} ${o.name}`),
      message: `임기 만료 경과 임원 ${expired.length}명(${expired.map((o) => `${o.position} ${o.name} [만료추정 ${o.estimatedExpiryDate}]`).join(", ")})이 확인되었다. 상법상 등기해태 과태료 위험이 있으므로 즉시 중임·퇴임 등기(4·7주차)를 검토한다.`,
    });
  }

  if (expiringSoon.length) {
    warnings.push({
      code: "CORP_OFFICER_EXPIRING_SOON",
      severity: "high",
      section: "officers",
      names: expiringSoon.map((o) => `${o.position} ${o.name}`),
      message: `90일 이내 임기 만료 예정 임원 ${expiringSoon.length}명(${expiringSoon.map((o) => `${o.position} ${o.name} [D-${o.daysUntilExpiry}]`).join(", ")})이 있다.`,
    });
  }

  if (parsed.company.capital != null && parsed.company.capital >= 1000000000) {
    const directors = activeOfficers.filter((o) => /이사/.test(o.position) && !/감사/.test(o.position));
    const auditors = activeOfficers.filter((o) => o.position === "감사");
    warnings.push({
      code: "CORP_CAPITAL_1B_GOVERNANCE",
      severity: directors.length < 3 || auditors.length < 1 ? "high" : "info",
      section: "company",
      message: `자본금 10억 원 이상(${parsed.company.capital.toLocaleString("en-US")}원) 법인이다(현행 이사 ${directors.length}명, 감사 ${auditors.length}명). 상법상 이사 3인 이상·감사 1인 이상(감사위원회 제외) 및 공증 요건을 확인한다.`,
    });
  }

  if (parsed.company.dissolution) {
    warnings.push({
      code: "CORP_DISSOLUTION_OR_LIQUIDATION",
      severity: "critical",
      section: "company",
      message: `해산·청산·파산 관련 등기 기록(${parsed.company.dissolution})이 존재한다.`,
    });
  }

  if (parsed.meta.issuedAt) {
    const ageDays = diffDays(parsed.meta.issuedAt, asOfDate);
    if (ageDays !== null && ageDays > 7) {
      warnings.push({
        code: "STALE_CERTIFICATE",
        severity: "medium",
        section: "meta",
        message: `법인등기부 열람·발급일(${parsed.meta.issuedAt})로부터 ${ageDays}일이 경과했다.`,
      });
    }
  }

  return warnings;
}

function buildDownstreamHints(parsed) {
  if (parsed.kind === "real_estate") {
    const activeMortgages = parsed.eulgu.activeMortgages;
    const owners = parsed.gapgu.currentOwners;
    return {
      week5_mortgageCancel: {
        ready: activeMortgages.length > 0,
        targets: activeMortgages.map((m) => ({
          rank: m.rank,
          receiptDate: m.receiptDate,
          receiptNo: m.receiptNo,
          creditor: m.effectiveHolders?.[0]?.name || null,
          maxClaimAmount: m.effectiveAmount,
          jointCollateralNo: m.jointCollateralNo,
        })),
      },
      week6_mortgageSetup: {
        uniqueNumber: parsed.meta.uniqueNumber,
        address: parsed.titleSection.address,
        obligors: owners.map((o) => o.name),
        priorEncumbranceCount: parsed.gapgu.activeRestrictions.length + activeMortgages.length,
      },
      week8_ownershipTransfer: {
        uniqueNumber: parsed.meta.uniqueNumber,
        propertyKind: parsed.meta.propertyKind,
        address: parsed.titleSection.address,
        sellers: owners.map((o) => ({ name: o.name, share: o.share?.text || null })),
        blockingGapguRanks: parsed.gapgu.activeRestrictions.map((r) => ({ rank: r.rank, purpose: r.purpose })),
        existingMortgageCount: activeMortgages.length,
      },
    };
  }

  const activeOfficers = parsed.officers.filter((o) => o.active);
  return {
    week4_officerExpiry: {
      companyName: parsed.company.name,
      corpRegNo: parsed.meta.corpRegNo,
      expiredCount: activeOfficers.filter((o) => o.expiryStatus === "expired").length,
      expiringSoonCount: activeOfficers.filter((o) => o.expiryStatus === "expiring_soon").length,
      targets: activeOfficers
        .filter((o) => o.expiryStatus === "expired" || o.expiryStatus === "expiring_soon")
        .map((o) => ({
          position: o.position,
          name: o.name,
          estimatedExpiryDate: o.estimatedExpiryDate,
          daysUntilExpiry: o.daysUntilExpiry,
          expiryStatus: o.expiryStatus,
        })),
    },
    week7_officerChange: {
      companyName: parsed.company.name,
      corpRegNo: parsed.meta.corpRegNo,
      capital: parsed.company.capital,
      activeOfficers: activeOfficers.map((o) => ({
        position: o.position,
        name: o.name,
        appointedDate: o.appointedDate,
        reappointedDate: o.reappointedDate,
        estimatedExpiryDate: o.estimatedExpiryDate,
      })),
    },
    week9_corpChange: {
      companyName: parsed.company.name,
      corpRegNo: parsed.meta.corpRegNo,
      headOffice: parsed.company.headOffice,
      purposesCount: parsed.company.purposes.length,
      activeBranchCount: parsed.company.branches.filter((b) => b.active).length,
    },
  };
}

export function analyzeRegistryText(
  rawText,
  { source = "inline", kind = null, asOfDate = new Date().toISOString().slice(0, 10), includeCancelled = true, rawTextOutput = false } = {},
) {
  const text = String(rawText || "");
  if (!text.trim()) {
    throw new ColawRegistryError("COLAW_BAD_INPUT", "분석할 등기부 텍스트가 비어 있다");
  }

  const resolvedKind = kind || detectRegistryKind(text);
  if (resolvedKind !== "real_estate" && resolvedKind !== "corporate") {
    throw new ColawRegistryError("COLAW_BAD_ARG", `--kind 는 real_estate 또는 corporate 여야 한다: ${resolvedKind}`);
  }

  const parsed =
    resolvedKind === "real_estate"
      ? parseRealEstateRegistry(text)
      : parseCorporateRegistry(text, { asOfDate });

  const warnings =
    resolvedKind === "real_estate"
      ? buildRealEstateWarnings(parsed, asOfDate)
      : buildCorporateWarnings(parsed, asOfDate);

  const riskLevel = pickRiskLevel(warnings);
  const downstreamHints = buildDownstreamHints(parsed);

  const summary =
    resolvedKind === "real_estate"
      ? {
          propertyKind: parsed.meta.propertyKind,
          uniqueNumber: parsed.meta.uniqueNumber,
          address: parsed.titleSection.address,
          ownerCount: parsed.gapgu.currentOwners.length,
          owners: parsed.gapgu.currentOwners.map((o) => `${o.name}(${o.share?.text || "단독"})`).join(", "),
          activeGapguRestrictionCount: parsed.gapgu.activeRestrictions.length,
          activeMortgageCount: parsed.eulgu.activeMortgages.length,
          activeMortgageTotalAmount: parsed.eulgu.activeMortgageTotalAmount,
          activeLeaseCount: parsed.eulgu.activeLeases.length,
          cancelledCount: parsed.cancelledEntries.length,
          riskLevel,
          warningCount: warnings.length,
        }
      : {
          companyName: parsed.company.name,
          corpRegNo: parsed.meta.corpRegNo,
          capital: parsed.company.capital,
          activeOfficerCount: parsed.officers.filter((o) => o.active).length,
          expiredOfficerCount: parsed.officers.filter((o) => o.expiryStatus === "expired").length,
          expiringSoonOfficerCount: parsed.officers.filter((o) => o.expiryStatus === "expiring_soon").length,
          riskLevel,
          warningCount: warnings.length,
        };

  if (!includeCancelled && resolvedKind === "real_estate") {
    parsed.gapgu.entries = parsed.gapgu.entries.filter((e) => !e.cancelled);
    parsed.eulgu.entries = parsed.eulgu.entries.filter((e) => !e.cancelled);
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    source,
    analyzedAsOf: asOfDate,
    kind: resolvedKind,
    riskLevel,
    summary,
    warnings,
    ...parsed,
    downstreamHints,
    ...(rawTextOutput ? { rawText: text } : {}),
  };
}

export function validateAnalysisSchema(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object") {
    throw new ColawRegistryError("COLAW_BAD_INPUT", "검증 대상 JSON이 객체가 아니다");
  }
  if (doc.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion 불일치: 기대 ${SCHEMA_VERSION}, 실제 ${doc.schemaVersion}`);
  }
  if (doc.kind !== "real_estate" && doc.kind !== "corporate") {
    errors.push(`kind 오류: ${doc.kind}`);
  }
  if (!["critical", "high", "medium", "low"].includes(doc.riskLevel)) {
    errors.push(`riskLevel 오류: ${doc.riskLevel}`);
  }
  if (!Array.isArray(doc.warnings)) {
    errors.push("warnings 배열 누락");
  }
  if (!doc.summary || typeof doc.summary !== "object") {
    errors.push("summary 객체 누락");
  }
  if (!doc.downstreamHints || typeof doc.downstreamHints !== "object") {
    errors.push("downstreamHints 객체 누락");
  }
  if (doc.kind === "real_estate") {
    if (!doc.gapgu || !doc.eulgu || !doc.titleSection) {
      errors.push("부동산 등기부 필수 섹션(titleSection/gapgu/eulgu) 누락");
    }
  } else if (doc.kind === "corporate") {
    if (!doc.company || !Array.isArray(doc.officers)) {
      errors.push("법인 등기부 필수 섹션(company/officers) 누락");
    }
  }

  if (errors.length) {
    throw new ColawRegistryError("COLAW_BAD_INPUT", `정형 스키마 검증 실패: ${errors.join("; ")}`);
  }

  return {
    valid: true,
    schemaVersion: doc.schemaVersion,
    kind: doc.kind,
    riskLevel: doc.riskLevel,
    warningCount: doc.warnings.length,
  };
}

export function summarizeBatch(analyses) {
  const rows = analyses.map((a, idx) => ({
    index: idx + 1,
    source: a.source,
    kind: a.kind === "real_estate" ? "부동산" : "법인",
    target:
      a.kind === "real_estate"
        ? a.titleSection?.address || a.meta?.uniqueNumber || "-"
        : a.company?.name || a.meta?.corpRegNo || "-",
    riskLevel: a.riskLevel,
    keySummary:
      a.kind === "real_estate"
        ? `소유 ${a.summary.owners || "-"} / 갑구제한 ${a.summary.activeGapguRestrictionCount}건 / 유효근저당 ${a.summary.activeMortgageCount}건(${(a.summary.activeMortgageTotalAmount || 0).toLocaleString("en-US")}원) / 말소제외 ${a.summary.cancelledCount}건`
        : `자본금 ${(a.summary.capital || 0).toLocaleString("en-US")}원 / 현행임원 ${a.summary.activeOfficerCount}명 (만료경과 ${a.summary.expiredOfficerCount}, 임박 ${a.summary.expiringSoonOfficerCount})`,
    warnings: a.warnings.filter((w) => w.severity !== "info").map((w) => w.code).join(", ") || "없음",
  }));

  const totals = {
    count: analyses.length,
    realEstateCount: analyses.filter((a) => a.kind === "real_estate").length,
    corporateCount: analyses.filter((a) => a.kind === "corporate").length,
    riskCounts: {
      critical: analyses.filter((a) => a.riskLevel === "critical").length,
      high: analyses.filter((a) => a.riskLevel === "high").length,
      medium: analyses.filter((a) => a.riskLevel === "medium").length,
      low: analyses.filter((a) => a.riskLevel === "low").length,
    },
    totalActiveMortgageAmount: analyses
      .filter((a) => a.kind === "real_estate")
      .reduce((acc, a) => acc + (a.eulgu?.activeMortgageTotalAmount || 0), 0),
    totalExpiredOfficers: analyses
      .filter((a) => a.kind === "corporate")
      .reduce((acc, a) => acc + (a.summary?.expiredOfficerCount || 0), 0),
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    totals,
    rows,
    items: analyses,
  };
}
