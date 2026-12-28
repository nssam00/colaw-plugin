// Offline preflight pipeline, 4-tab field plan builder, schema validator, and Markdown formatter.
import { getTabFieldSpecs, SELECTOR_VERIFICATION_STATUS, STEP_ORDER, WIZARD_TABS } from "./catalog.mjs";
import { ColawRealEstateError } from "./errors.mjs";
import { assertAiDraftGuard, buildSafetyMeta, guardEFormAction, guardLiveColawSaveBlocked, guardNoDraftPrefixBypass } from "./guard.mjs";
import { buildIdempotencyKey, findDuplicateInLedger, loadLedger, resolveLedgerPath } from "./idempotency.mjs";
import {
  buildAttachmentChecklist,
  buildCancellationWarnings,
  buildF2007CostLinkage,
  buildRegistrationMatter,
  selectMortgageTargets,
} from "./legal-rules.mjs";
import {
  buildSaleAttachmentChecklist,
  buildSaleCostLinkage,
  buildSaleRegistrationMatter,
  buildSaleWarnings,
  resolveSalePartiesAndShares,
  validateRegistryForSale,
} from "./sale-rules.mjs";
import {
  detectRegType,
  normalizeMortgageCancelInput,
  normalizeMortgageSetupInput,
  normalizeOwnershipTransferSaleInput,
  SCHEMA_VERSION,
} from "./schema.mjs";
import {
  buildF2001CostLinkage,
  buildSetupAttachmentChecklist,
  buildSetupRegistrationMatter,
  buildSetupWarnings,
  resolveSetupParties,
  validateRegistryForSetup,
} from "./setup-rules.mjs";

function buildTabFieldPlan(normalized, matter, selectedTargets, costCalc, attachments, warnings) {
  const values = {
    // Tab 1: property
    draftTitle: normalized.draftTitle,
    regType: normalized.regType,
    jurisdiction: matter.jurisdiction,
    propertyKind: matter.propertyKind,
    uniqueNumber: matter.uniqueNumber,
    propertyAddress: matter.propertyAddress,
    landRightRatio: matter.landRightRatio,
    submitMethod: normalized.submitMethod,
    // Tab 2: matter
    rightHolders: matter.rightHoldersLabel,
    regPurpose: matter.regPurpose,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    targetRanks: selectedTargets.map((t) => t.rank).join(", "),
    receiptDate: selectedTargets.map((t) => t.receiptDate || "미상").join(", "),
    receiptNo: selectedTargets.map((t) => t.receiptNo || "미상").join(", "),
    maxClaimAmount: String(matter.totalEffectiveMaxClaimAmount),
    debtor: matter.debtorsLabel,
    obligor: matter.obligorsLabel,
    jointCollateralNo: matter.jointCollateralNos.join(", "),
    cancelMatterText: matter.cancelMatterText,
    // Tab 3: tax
    mortgageCount: String(costCalc.input.mortgageCount),
    propertyCount: String(costCalc.input.propertyCount),
    certCount: String(costCalc.input.certCount),
    internetCert: costCalc.input.internetCert,
    // Tab 4: files
    attachDocs: attachments.map((a) => `[${a.required ? "필수" : "확인"}] ${a.label}${a.note ? ` — ${a.note}` : ""}`).join("\n"),
    reviewMemo: [
      `초안 식별자: ${normalized.draftTitle}`,
      `제출형태: ${normalized.submitMethod} / 공과금 F2007 참고 합계: ${costCalc.referenceEstimate.totalWithoutCertFee.toLocaleString("en-US")}원(등본 제외)`,
      warnings.length ? `주의 경고 ${warnings.length}건: ${warnings.map((w) => w.code).join(", ")}` : "주의 경고: 없음",
      normalized.memo ? `메모: ${normalized.memo}` : "",
    ].filter(Boolean).join("\n"),
  };

  const specsByTab = getTabFieldSpecs("mortgage_cancel");
  const tabs = {};
  for (const step of STEP_ORDER) {
    tabs[step] = {
      ...WIZARD_TABS[step],
      fields: specsByTab[step].map((spec) => ({
        ...spec,
        value: values[spec.key],
      })),
    };
  }
  return tabs;
}

function buildSetupTabFieldPlan(normalized, matter, parties, costCalc, attachments, warnings) {
  const values = {
    // Tab 1: property
    draftTitle: normalized.draftTitle,
    regType: normalized.regType,
    jurisdiction: matter.jurisdiction,
    propertyKind: matter.propertyKind,
    uniqueNumber: matter.uniqueNumber,
    propertyAddress: matter.propertyAddress,
    landRightRatio: matter.landRightRatio,
    submitMethod: normalized.submitMethod,
    // Tab 2: matter (mortgage setup: rightHolders=근저당권자, obligor=소유자/설정자)
    rightHolders: matter.rightHoldersLabel,
    regPurpose: matter.regPurpose,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    maxClaimAmount: String(normalized.maxClaimAmount),
    debtor: matter.debtorsLabel,
    obligor: matter.obligorsLabel,
    jointCollateralNo: normalized.existingJointCollateralNo || "",
    setupMatterText: matter.setupMatterText,
    // Tab 3: tax (F2001)
    bondMaxAmount: String(costCalc.input.bondMaxAmount),
    propertyCount: String(costCalc.input.propertyCount),
    certCount: String(costCalc.input.certCount),
    internetCert: costCalc.input.internetCert,
    farmerDiscount: costCalc.input.farmerDiscount,
    nameChangeCount: String(costCalc.input.nameChangeCount),
    buyerType: costCalc.input.buyerType,
    bondExempt: costCalc.input.bondExempt,
    bondMethod: costCalc.input.bondMethod,
    // Tab 4: files
    attachDocs: attachments.map((a) => `[${a.required ? "필수" : "확인"}] ${a.label}${a.note ? ` — ${a.note}` : ""}`).join("\n"),
    reviewMemo: [
      `초안 식별자: ${normalized.draftTitle}`,
      `제출형태: ${normalized.submitMethod} / 공과금 F2001 참고 합계(채권·등본 제외): ${costCalc.referenceEstimate.totalWithoutCertFee.toLocaleString("en-US")}원 / 국민주택채권 법정 매입액: ${costCalc.referenceEstimate.housingBondPurchaseAmount.toLocaleString("en-US")}원`,
      parties.isThirdPartyMortgagor ? "물상보증인 설정 건(채무자≠소유자)" : "본인 채무 설정 건",
      warnings.length ? `주의 경고 ${warnings.length}건: ${warnings.map((w) => w.code).join(", ")}` : "주의 경고: 없음",
      normalized.memo ? `메모: ${normalized.memo}` : "",
    ].filter(Boolean).join("\n"),
  };

  const specsByTab = getTabFieldSpecs("mortgage_setup");
  const tabs = {};
  for (const step of STEP_ORDER) {
    tabs[step] = {
      ...WIZARD_TABS[step],
      fields: specsByTab[step].map((spec) => ({
        ...spec,
        value: values[spec.key],
      })),
    };
  }
  return tabs;
}

export async function runMortgageCancelPreflight(rawInputs, options = {}) {
  guardLiveColawSaveBlocked({ allowSave: Boolean(options.allowSave), save: Boolean(options.save) });
  guardNoDraftPrefixBypass(options, rawInputs);
  guardEFormAction({ params: options, allowSave: false });

  const normalized = normalizeMortgageCancelInput(rawInputs, options);

  const selection = selectMortgageTargets(normalized.registry, {
    targetRanks: normalized.targetRanks,
    hasExplicitTargetRanks: normalized.hasExplicitTargetRanks,
    selectAllActive: normalized.selectAllActive,
    causeDate: normalized.causeDate,
  });

  const matter = buildRegistrationMatter(normalized.registry, selection.selectedTargets, {
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
  });

  const warnings = buildCancellationWarnings(normalized.registry, selection.selectedTargets, {
    propertyCount: normalized.propertyCount,
  });

  const costCalc = buildF2007CostLinkage({
    draftTitle: normalized.draftTitle,
    matter,
    selectedTargets: selection.selectedTargets,
    propertyCount: normalized.propertyCount,
    certCount: normalized.certCount,
    internetCert: normalized.internetCert,
    submitMethod: normalized.submitMethod,
  });

  const attachments = buildAttachmentChecklist(normalized.registry, selection.selectedTargets, {
    causeType: normalized.causeType,
  });

  const selectedRanks = selection.selectedTargets.map((t) => t.rank);
  const idempotencyKey = buildIdempotencyKey({
    officeId: normalized.officeId,
    caseRef: normalized.caseRef,
    uniqueNumber: normalized.uniqueNumber,
    targetRanks: selectedRanks,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    submitMethod: normalized.submitMethod,
    propertyCount: normalized.propertyCount,
  });

  const expectedLedgerIdentity = {
    officeId: normalized.officeId,
    caseRef: normalized.caseRef || "",
    uniqueNumber: normalized.uniqueNumber,
    targetRanks: selectedRanks,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    submitMethod: normalized.submitMethod,
    propertyCount: normalized.propertyCount,
  };

  const ledgerPath = options.stateless ? null : resolveLedgerPath(normalized.officeId, options.ledgerPath || "");
  let duplicateInfo = { duplicate: false, existingRecord: null };
  if (!options.stateless && ledgerPath) {
    const ledger = await loadLedger(ledgerPath, normalized.officeId);
    duplicateInfo = findDuplicateInLedger(ledger, idempotencyKey, expectedLedgerIdentity);
  }

  const tabFieldPlan = buildTabFieldPlan(normalized, matter, selection.selectedTargets, costCalc, attachments, warnings);

  const plan = {
    schemaVersion: SCHEMA_VERSION,
    plugin: "colaw-realestate",
    week: 5,
    issue: "NSM-14124",
    status: "ready_for_synthetic_preview",
    officeId: normalized.officeId,
    caseRef: normalized.caseRef,
    asOfDate: normalized.asOfDate,
    regType: normalized.regType,
    uniqueNumber: normalized.uniqueNumber,
    draftPrefix: true,
    draftTitle: normalized.draftTitle,
    idempotencyKey,
    duplicate: duplicateInfo.duplicate,
    existingRecord: duplicateInfo.existingRecord,
    ledgerPath,
    selectorVerification: SELECTOR_VERIFICATION_STATUS,
    activeMortgageCount: selection.activeMortgageCount,
    cancelledMortgages: selection.cancelledMortgages,
    selectedTargets: selection.selectedTargets,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    submitMethod: normalized.submitMethod,
    matter,
    warnings,
    costCalc,
    costCalcPayload: costCalc.payload,
    attachments,
    tabFieldPlan,
    safety: buildSafetyMeta(),
  };

  assertAiDraftGuard(plan);
  return plan;
}

export async function runMortgageSetupPreflight(rawInputs, options = {}) {
  guardLiveColawSaveBlocked({ allowSave: Boolean(options.allowSave), save: Boolean(options.save) });
  guardNoDraftPrefixBypass(options, rawInputs);
  guardEFormAction({ params: options, allowSave: false });

  const normalized = normalizeMortgageSetupInput(rawInputs, { ...options, regType: "mortgage_setup" });
  const validated = validateRegistryForSetup(normalized.registry);
  const parties = resolveSetupParties(normalized.registry, normalized, validated);
  const matter = buildSetupRegistrationMatter(normalized.registry, normalized, parties);
  const warnings = buildSetupWarnings(normalized.registry, normalized, parties);
  const costCalc = buildF2001CostLinkage({
    draftTitle: normalized.draftTitle,
    matter,
    normalized,
  });
  const attachments = buildSetupAttachmentChecklist(normalized.registry, normalized, parties, costCalc);

  const idempotencyKey = buildIdempotencyKey({
    regType: "mortgage_setup",
    officeId: normalized.officeId,
    caseRef: normalized.caseRef,
    uniqueNumber: normalized.uniqueNumber,
    maxClaimAmount: normalized.maxClaimAmount,
    debtors: parties.debtors,
    creditors: parties.creditors,
    obligors: parties.obligors.map((o) => o.name),
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    submitMethod: normalized.submitMethod,
    propertyCount: normalized.propertyCount,
    bondMethod: normalized.bondMethod,
    bondExempt: normalized.bondExempt,
    farmerDiscount: normalized.farmerDiscount,
    nameChangeCount: normalized.nameChangeCount,
  });

  const expectedLedgerIdentity = {
    regType: "mortgage_setup",
    officeId: normalized.officeId,
    caseRef: normalized.caseRef || "",
    uniqueNumber: normalized.uniqueNumber,
    maxClaimAmount: normalized.maxClaimAmount,
    debtors: parties.debtors,
    creditors: parties.creditors,
    obligors: parties.obligors.map((o) => o.name),
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    submitMethod: normalized.submitMethod,
    propertyCount: normalized.propertyCount,
  };

  const ledgerPath = options.stateless ? null : resolveLedgerPath(normalized.officeId, options.ledgerPath || "");
  let duplicateInfo = { duplicate: false, existingRecord: null };
  if (!options.stateless && ledgerPath) {
    const ledger = await loadLedger(ledgerPath, normalized.officeId);
    duplicateInfo = findDuplicateInLedger(ledger, idempotencyKey, expectedLedgerIdentity);
  }

  const tabFieldPlan = buildSetupTabFieldPlan(normalized, matter, parties, costCalc, attachments, warnings);

  const plan = {
    schemaVersion: SCHEMA_VERSION,
    plugin: "colaw-realestate",
    week: 6,
    issue: "NSM-14125",
    status: "ready_for_synthetic_preview",
    officeId: normalized.officeId,
    caseRef: normalized.caseRef,
    asOfDate: normalized.asOfDate,
    regType: "mortgage_setup",
    uniqueNumber: normalized.uniqueNumber,
    draftPrefix: true,
    draftTitle: normalized.draftTitle,
    idempotencyKey,
    duplicate: duplicateInfo.duplicate,
    existingRecord: duplicateInfo.existingRecord,
    ledgerPath,
    selectorVerification: SELECTOR_VERIFICATION_STATUS,
    maxClaimAmount: normalized.maxClaimAmount,
    debtors: parties.debtors,
    creditors: parties.creditors,
    obligors: parties.obligors,
    isThirdPartyMortgagor: parties.isThirdPartyMortgagor,
    shareScope: parties.shareScope,
    priorMortgageCount: validated.activeMortgages.length,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    submitMethod: normalized.submitMethod,
    jointCollateral: normalized.jointCollateral,
    existingJointCollateralNo: normalized.existingJointCollateralNo,
    farmerDiscount: normalized.farmerDiscount,
    nameChangeCount: normalized.nameChangeCount,
    buyerType: normalized.buyerType,
    bondExempt: normalized.bondExempt,
    bondMethod: normalized.bondMethod,
    matter,
    warnings,
    costCalc,
    costCalcPayload: costCalc.payload,
    attachments,
    tabFieldPlan,
    safety: buildSafetyMeta(),
  };

  assertAiDraftGuard(plan);
  return plan;
}

function buildSaleTabFieldPlan(normalized, matter, parties, costCalc, attachments, warnings) {
  const values = {
    // Tab 1: property
    draftTitle: normalized.draftTitle,
    regType: normalized.regType,
    jurisdiction: matter.jurisdiction,
    propertyKind: matter.propertyKind,
    uniqueNumber: matter.uniqueNumber,
    propertyAddress: matter.propertyAddress,
    landRightRatio: matter.landRightRatio,
    submitMethod: normalized.submitMethod,
    // Tab 2: matter (ownership transfer sale: rightHolders=매수인, obligor=매도인)
    rightHolders: matter.rightHoldersLabel,
    regPurpose: matter.regPurpose,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    balanceDate: normalized.balanceDate || "",
    tradeReportNo: normalized.tradeReportNo || "",
    tradeReportDate: normalized.tradeReportDate || "",
    salePrice: String(normalized.salePrice),
    obligor: matter.obligorsLabel,
    shareSummary: `${normalized.shareType} (${parties.targetShare.text}) → ${parties.buyersLabel}`,
    saleMatterText: matter.saleMatterText,
    // Tab 3: tax (F1015 / F1003)
    saleCategory: normalized.saleCategory,
    salePriceTax: String(normalized.salePrice),
    officialPrice: String(normalized.officialPrice || 0),
    fullOfficialPrice: String(normalized.fullOfficialPrice || normalized.officialPrice || 0),
    buildingOfficialPrice: String(normalized.buildingOfficialPrice || 0),
    landOfficialPrice: String(normalized.landOfficialPrice || 0),
    propertyCount: String(normalized.propertyCount),
    certCount: String(normalized.certCount),
    internetCert: normalized.internetCert,
    bondLocation: normalized.bondLocation,
    regulatedArea: normalized.regulatedArea,
    houseCount: normalized.houseCount,
    houseType: normalized.houseType,
    propertyType: normalized.propertyType,
    under85: normalized.under85,
    heavyTaxExempt: normalized.heavyTaxExempt,
    shareType: normalized.shareType,
    shareNumerator: String(normalized.shareNumerator),
    shareDenominator: String(normalized.shareDenominator),
    buyerType: normalized.buyerType,
    bondExempt: normalized.bondExempt,
    bondMethod: normalized.bondMethod,
    // Tab 4: files
    attachDocs: attachments.map((a) => `[${a.required ? "필수" : "확인"}] ${a.label}${a.note ? ` — ${a.note}` : ""}`).join("\n"),
    reviewMemo: [
      `초안 식별자: ${normalized.draftTitle}`,
      `제출형태: ${normalized.submitMethod} / ${costCalc.code} 공과금 참고 합계(채권·등본 제외): ${costCalc.referenceEstimate.totalWithoutCertFee.toLocaleString("en-US")}원 / 국민주택채권 법정 매입액: ${costCalc.referenceEstimate.housingBondPurchaseAmount.toLocaleString("en-US")}원`,
      `등기신청 기한: ${parties.filingDeadlineDate} / 거래신고 기한: ${parties.tradeReportDeadlineDate}`,
      warnings.length ? `주의 경고 ${warnings.length}건: ${warnings.map((w) => w.code).join(", ")}` : "주의 경고: 없음",
      normalized.memo ? `메모: ${normalized.memo}` : "",
    ].filter(Boolean).join("\n"),
  };

  const specsByTab = getTabFieldSpecs("ownership_transfer_sale");
  const tabs = {};
  for (const step of STEP_ORDER) {
    tabs[step] = {
      ...WIZARD_TABS[step],
      fields: specsByTab[step].map((spec) => ({
        ...spec,
        value: values[spec.key],
      })),
    };
  }
  return tabs;
}

export async function runOwnershipTransferSalePreflight(rawInputs, options = {}) {
  guardLiveColawSaveBlocked({ allowSave: Boolean(options.allowSave), save: Boolean(options.save) });
  guardNoDraftPrefixBypass(options, rawInputs);
  guardEFormAction({ params: options, allowSave: false });

  const normalized = normalizeOwnershipTransferSaleInput(rawInputs, { ...options, regType: "ownership_transfer_sale" });
  const validated = validateRegistryForSale(normalized.registry);
  const parties = resolveSalePartiesAndShares(normalized.registry, normalized, validated);
  const matter = buildSaleRegistrationMatter(normalized.registry, normalized, parties);
  const warnings = buildSaleWarnings(normalized.registry, normalized, parties, normalized.regions);
  const costCalc = buildSaleCostLinkage({
    draftTitle: normalized.draftTitle,
    matter,
    normalized,
    parties,
    regions: normalized.regions,
  });
  const attachments = buildSaleAttachmentChecklist(normalized.registry, normalized, parties, costCalc);

  const idempotencyKey = buildIdempotencyKey({
    regType: "ownership_transfer_sale",
    officeId: normalized.officeId,
    caseRef: normalized.caseRef,
    uniqueNumber: normalized.uniqueNumber,
    saleCategory: normalized.saleCategory,
    salePrice: normalized.salePrice,
    officialPrice: normalized.officialPrice,
    sellers: parties.sellers.map((s) => s.name),
    buyers: parties.buyers,
    shareType: normalized.shareType,
    transferShare: parties.targetShare.text,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    balanceDate: normalized.balanceDate,
    submitMethod: normalized.submitMethod,
    propertyCount: normalized.propertyCount,
    bondMethod: normalized.bondMethod,
    bondExempt: normalized.bondExempt,
  });

  const expectedLedgerIdentity = {
    regType: "ownership_transfer_sale",
    officeId: normalized.officeId,
    caseRef: normalized.caseRef || "",
    uniqueNumber: normalized.uniqueNumber,
    saleCategory: normalized.saleCategory,
    salePrice: normalized.salePrice,
    officialPrice: normalized.officialPrice,
    sellers: parties.sellers.map((s) => s.name),
    buyers: parties.buyers.map((b) => b.name),
    shareType: normalized.shareType,
    transferShare: parties.targetShare.text,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    balanceDate: normalized.balanceDate || "",
    submitMethod: normalized.submitMethod,
    propertyCount: normalized.propertyCount,
  };

  const ledgerPath = options.stateless ? null : resolveLedgerPath(normalized.officeId, options.ledgerPath || "");
  let duplicateInfo = { duplicate: false, existingRecord: null };
  if (!options.stateless && ledgerPath) {
    const ledger = await loadLedger(ledgerPath, normalized.officeId);
    duplicateInfo = findDuplicateInLedger(ledger, idempotencyKey, expectedLedgerIdentity);
  }

  const tabFieldPlan = buildSaleTabFieldPlan(normalized, matter, parties, costCalc, attachments, warnings);

  const plan = {
    schemaVersion: SCHEMA_VERSION,
    plugin: "colaw-realestate",
    week: 8,
    issue: "NSM-14107",
    status: "ready_for_synthetic_preview",
    officeId: normalized.officeId,
    caseRef: normalized.caseRef,
    asOfDate: normalized.asOfDate,
    regType: "ownership_transfer_sale",
    saleCategory: normalized.saleCategory,
    colawCalcCode: costCalc.code,
    uniqueNumber: normalized.uniqueNumber,
    draftPrefix: true,
    draftTitle: normalized.draftTitle,
    idempotencyKey,
    duplicate: duplicateInfo.duplicate,
    existingRecord: duplicateInfo.existingRecord,
    ledgerPath,
    selectorVerification: SELECTOR_VERIFICATION_STATUS,
    salePrice: normalized.salePrice,
    officialPrice: normalized.officialPrice,
    fullOfficialPrice: normalized.fullOfficialPrice,
    buildingOfficialPrice: normalized.buildingOfficialPrice,
    landOfficialPrice: normalized.landOfficialPrice,
    sellers: parties.sellers,
    buyers: parties.buyers,
    shareType: normalized.shareType,
    shareScope: parties.shareScope,
    transferShare: parties.targetShare,
    existingMortgageCount: validated.activeMortgages.length,
    causeType: normalized.causeType,
    causeDate: normalized.causeDate,
    balanceDate: normalized.balanceDate,
    tradeReportNo: normalized.tradeReportNo,
    tradeReportDate: normalized.tradeReportDate,
    filingDeadlineDate: parties.filingDeadlineDate,
    tradeReportDeadlineDate: parties.tradeReportDeadlineDate,
    submitMethod: normalized.submitMethod,
    propertyCount: normalized.propertyCount,
    buyerType: normalized.buyerType,
    bondLocation: normalized.bondLocation,
    regulatedArea: normalized.regulatedArea,
    houseCount: normalized.houseCount,
    houseType: normalized.houseType,
    propertyType: normalized.propertyType,
    under85: normalized.under85,
    heavyTaxExempt: normalized.heavyTaxExempt,
    bondExempt: normalized.bondExempt,
    bondMethod: normalized.bondMethod,
    matter,
    warnings,
    costCalc,
    costCalcPayload: costCalc.payload,
    attachments,
    tabFieldPlan,
    safety: buildSafetyMeta(),
  };

  assertAiDraftGuard(plan);
  return plan;
}

export async function runRealEstatePreflight(rawInputs, options = {}) {
  const regType = detectRegType(rawInputs, options);
  if (regType === "ownership_transfer_sale") {
    return runOwnershipTransferSalePreflight(rawInputs, { ...options, regType });
  }
  if (regType === "mortgage_setup") {
    return runMortgageSetupPreflight(rawInputs, { ...options, regType });
  }
  return runMortgageCancelPreflight(rawInputs, { ...options, regType });
}

export function validateDraftPlan(doc) {
  const errs = [];
  if (!doc || typeof doc !== "object") {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", "검증 대상 JSON이 객체가 아니다");
  }
  if (doc.schemaVersion !== SCHEMA_VERSION) {
    errs.push(`schemaVersion 불일치: 기대 ${SCHEMA_VERSION}, 실제 ${doc.schemaVersion}`);
  }
  if (doc.regType !== "mortgage_cancel" && doc.regType !== "mortgage_setup" && doc.regType !== "ownership_transfer_sale") {
    errs.push(`regType 오류: ${doc.regType}`);
  }
  if (!doc.officeId) errs.push("officeId 누락");
  if (!doc.uniqueNumber) errs.push("uniqueNumber 누락");

  if (doc.regType === "ownership_transfer_sale") {
    if (!Number.isInteger(doc.salePrice) || doc.salePrice <= 0) {
      errs.push("salePrice 누락 또는 비양수");
    }
    if (!Array.isArray(doc.sellers) || doc.sellers.length === 0) errs.push("sellers 누락 또는 비어 있음");
    if (!Array.isArray(doc.buyers) || doc.buyers.length === 0) errs.push("buyers 누락 또는 비어 있음");
    if (!doc.costCalc?.payload || !["F1015", "F1003"].includes(doc.costCalc.code)) {
      errs.push("F1015/F1003 취득세·채권 연계 누락");
    }
  } else if (doc.regType === "mortgage_setup") {
    if (!Number.isInteger(doc.maxClaimAmount) || doc.maxClaimAmount <= 0) {
      errs.push("maxClaimAmount 누락 또는 비양수");
    }
    if (!Array.isArray(doc.debtors) || doc.debtors.length === 0) errs.push("debtors 누락 또는 비어 있음");
    if (!Array.isArray(doc.creditors) || doc.creditors.length === 0) errs.push("creditors 누락 또는 비어 있음");
    if (!Array.isArray(doc.obligors) || doc.obligors.length === 0) errs.push("obligors 누락 또는 비어 있음");
    if (!doc.costCalc?.payload || doc.costCalc.code !== "F2001") {
      errs.push("F2001 공과금 연계 누락");
    }
  } else {
    if (!Array.isArray(doc.selectedTargets) || doc.selectedTargets.length === 0) {
      errs.push("selectedTargets 누락 또는 비어 있음");
    }
    if (!doc.costCalc?.payload || doc.costCalc.code !== "F2007") {
      errs.push("F2007 공과금 연계 누락");
    }
  }

  if (!doc.tabFieldPlan || !STEP_ORDER.every((s) => Boolean(doc.tabFieldPlan[s]))) {
    errs.push("4탭 입력 계획(property/matter/tax/files) 누락");
  }

  assertAiDraftGuard(doc);

  if (errs.length > 0) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `초안 계획 검증 실패: ${errs.join("; ")}`);
  }

  return {
    valid: true,
    schemaVersion: doc.schemaVersion,
    regType: doc.regType,
    idempotencyKey: doc.idempotencyKey,
    draftTitle: doc.draftTitle,
    ...(doc.regType === "ownership_transfer_sale"
      ? {
          saleCategory: doc.saleCategory,
          salePrice: doc.salePrice,
          sellers: doc.sellers.map((s) => (typeof s === "string" ? s : s.name)),
          buyers: doc.buyers.map((b) => (typeof b === "string" ? b : b.name)),
          transferShare: doc.transferShare?.text || "1/1",
        }
      : doc.regType === "mortgage_setup"
        ? {
            maxClaimAmount: doc.maxClaimAmount,
            debtors: doc.debtors,
            creditors: doc.creditors,
            obligors: doc.obligors.map((o) => (typeof o === "string" ? o : o.name)),
          }
        : {
            targetRanks: doc.selectedTargets.map((t) => t.rank),
          }),
    colawCalcCode: doc.costCalc.code,
  };
}

function formatSetupPreflightMarkdown(plan) {
  const r = plan.costCalc.referenceEstimate;
  const lines = [
    `# 근저당 설정 eForm 초안 검토 — ${plan.draftTitle}`,
    "",
    `- **상태**: \`${plan.status}\` (로컬 합성·오프라인 검증, 실서비스 저장·연동·제출 차단)`,
    `- **사무소 / 사건 / 고유번호**: \`${plan.officeId}\` / \`${plan.caseRef || "-"}\` / \`${plan.uniqueNumber}\``,
    `- **중복 방지 키**: \`${plan.idempotencyKey}\` (${plan.duplicate ? "기존 초안 있음" : "신규"})`,
    `- **관할등기소 / 부동산**: ${plan.matter.jurisdiction || "-"} / ${plan.matter.propertyAddress || "-"}`,
    `- **등기권리자(근저당권자)**: ${plan.matter.rightHoldersLabel}`,
    `- **등기의무자(소유자/설정자)**: ${plan.matter.obligorsLabel}${plan.isThirdPartyMortgagor ? " **(물상보증인)**" : ""}`,
    `- **채무자**: ${plan.matter.debtorsLabel}`,
    `- **채권최고액**: ${plan.maxClaimAmount.toLocaleString("en-US")}원`,
    `- **등기목적 / 원인**: ${plan.matter.regPurpose} / ${plan.matter.causeLabel}`,
    `- **제출형태 / 선순위 유효 근저당**: ${plan.submitMethod} / ${plan.priorMortgageCount}건`,
    `- **선택자 검증 상태**: \`${plan.selectorVerification}\``,
    "",
    "## 등기할사항 문안",
    "",
    "```text",
    plan.matter.setupMatterText,
    "```",
    "",
    "## 공과금·채권 연계 (`colaw-calc` `F2001`)",
    "",
    `> ${plan.costCalc.notice}`,
    "",
    `- **과세표준(채권최고액) / 부동산 수 / 등본**: ${plan.maxClaimAmount.toLocaleString("en-US")}원 / ${plan.costCalc.input.propertyCount}건 / ${plan.costCalc.input.certCount}통`,
    `- **등록면허세**: ${r.registrationLicenseTax.toLocaleString("en-US")}원${r.nameChangeTax ? ` (설정 ${r.baseRegistrationTax.toLocaleString("en-US")}원 + 표시변경 ${r.nameChangeTax.toLocaleString("en-US")}원)` : ""}`,
    `- **지방교육세**: ${r.localEducationTax.toLocaleString("en-US")}원`,
    `- **등기신청수수료(${plan.submitMethod})**: ${r.courtFee.toLocaleString("en-US")}원`,
    `- **등기 공과금 합계(채권·등본 제외)**: **${r.totalWithoutCertFee.toLocaleString("en-US")}원**`,
    `- **국민주택채권 법정 매입액(${plan.bondMethod})**: **${r.housingBondPurchaseAmount.toLocaleString("en-US")}원** (${r.bondNotice})`,
    `- **참고 등본 수수료**: ${r.certFee.toLocaleString("en-US")}원 (등본 포함 합계 ${r.totalWithCertFee.toLocaleString("en-US")}원, 채권 매입액 포함 시 ${r.totalWithBondPurchaseAndCertFee.toLocaleString("en-US")}원)`,
    "",
    "## 첨부서면 체크리스트",
    "",
  ];

  for (const a of plan.attachments) {
    lines.push(`- [${a.required ? "x" : " "}] **${a.label}**${a.note ? ` — ${a.note}` : ""}`);
  }

  if (plan.warnings.length > 0) {
    lines.push("", "## 위험·실무 경고", "");
    for (const w of plan.warnings) {
      lines.push(`- **[${w.severity}] \`${w.code}\`**: ${w.message}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

function formatSalePreflightMarkdown(plan) {
  const r = plan.costCalc.referenceEstimate;
  const lines = [
    `# 소유권이전(매매) eForm 초안 검토 — ${plan.draftTitle}`,
    "",
    `- **상태**: \`${plan.status}\` (로컬 합성·오프라인 검증, 실서비스 저장·연동·제출 차단)`,
    `- **사무소 / 사건 / 고유번호**: \`${plan.officeId}\` / \`${plan.caseRef || "-"}\` / \`${plan.uniqueNumber}\``,
    `- **중복 방지 키**: \`${plan.idempotencyKey}\` (${plan.duplicate ? "기존 초안 있음" : "신규"})`,
    `- **관할등기소 / 부동산**: ${plan.matter.jurisdiction || "-"} / ${plan.matter.propertyAddress || "-"}`,
    `- **등기권리자(매수인)**: ${plan.matter.rightHoldersLabel}`,
    `- **등기의무자(매도인)**: ${plan.matter.obligorsLabel}`,
    `- **이전 지분**: ${plan.shareType} (${plan.transferShare?.text || "1/1"})`,
    `- **거래가액(매매대금)**: ${plan.salePrice.toLocaleString("en-US")}원`,
    `- **등기목적 / 원인**: ${plan.matter.regPurpose} / ${plan.matter.causeLabel}`,
    `- **잔금일 / 거래신고번호 / 신고일**: ${plan.balanceDate || "-"} / ${plan.tradeReportNo || "(미입력)"} / ${plan.tradeReportDate || "-"}`,
    `- **등기신청 기한 / 거래신고 기한**: ${plan.filingDeadlineDate} / ${plan.tradeReportDeadlineDate}`,
    `- **제출형태 / 계산코드 / 기존 유효 근저당**: ${plan.submitMethod} / \`${plan.colawCalcCode}\` / ${plan.existingMortgageCount}건`,
    `- **선택자 검증 상태**: \`${plan.selectorVerification}\``,
    "",
    "## 등기할사항 문안",
    "",
    "```text",
    plan.matter.saleMatterText,
    "```",
    "",
    `## 취득세·채권 연계 (\`colaw-calc\` \`${plan.costCalc.code}\`)`,
    "",
    `> ${plan.costCalc.notice}`,
    "",
    `- **취득세 (${(r.acquisitionTaxRate * 100).toFixed(2)}%)**: ${r.acquisitionTax.toLocaleString("en-US")}원`,
    `- **지방교육세 (${(r.localEducationTaxRate * 100).toFixed(2)}%)**: ${r.localEducationTax.toLocaleString("en-US")}원`,
    `- **농어촌특별세 (${(r.ruralSpecialTaxRate * 100).toFixed(2)}%)**: ${r.ruralSpecialTax.toLocaleString("en-US")}원`,
    `- **수입인지(인지세)**: ${r.stampDuty.toLocaleString("en-US")}원`,
    `- **등기신청수수료(${plan.submitMethod})**: ${r.courtFee.toLocaleString("en-US")}원`,
    `- **공과금 합계(채권·등본 제외)**: **${r.totalWithoutCertFee.toLocaleString("en-US")}원**`,
    `- **국민주택채권 법정 매입액(${plan.bondMethod})**: **${r.housingBondPurchaseAmount.toLocaleString("en-US")}원** (${r.bondNotice})`,
    `- **참고 등본 수수료**: ${r.certFee.toLocaleString("en-US")}원 (등본 포함 합계 ${r.totalWithCertFee.toLocaleString("en-US")}원, 채권 매입액 포함 시 ${r.totalWithBondPurchaseAndCertFee.toLocaleString("en-US")}원)`,
    "",
    "## 첨부서면 체크리스트",
    "",
  ];

  for (const a of plan.attachments) {
    lines.push(`- [${a.required ? "x" : " "}] **${a.label}**${a.note ? ` — ${a.note}` : ""}`);
  }

  if (plan.warnings.length > 0) {
    lines.push("", "## 위험·실무 경고", "");
    for (const w of plan.warnings) {
      lines.push(`- **[${w.severity}] \`${w.code}\`**: ${w.message}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

export function formatPreflightMarkdown(plan) {
  if (plan?.regType === "ownership_transfer_sale") {
    return formatSalePreflightMarkdown(plan);
  }
  if (plan?.regType === "mortgage_setup") {
    return formatSetupPreflightMarkdown(plan);
  }
  const lines = [
    `# 근저당 말소 eForm 초안 검토 — ${plan.draftTitle}`,
    "",
    `- **상태**: \`${plan.status}\` (로컬 합성·오프라인 검증, 실서비스 저장·연동·제출 차단)`,
    `- **사무소 / 고유번호**: \`${plan.officeId}\` / \`${plan.uniqueNumber}\``,
    `- **중복 방지 키**: \`${plan.idempotencyKey}\` (${plan.duplicate ? "기존 초안 있음" : "신규"})`,
    `- **관할등기소 / 부동산**: ${plan.matter.jurisdiction || "-"} / ${plan.matter.propertyAddress || "-"}`,
    `- **등기권리자(소유자)**: ${plan.matter.rightHoldersLabel}`,
    `- **등기목적 / 원인**: ${plan.matter.regPurpose} / ${plan.matter.causeLabel}`,
    `- **제출형태**: ${plan.submitMethod}`,
    `- **선택자 검증 상태**: \`${plan.selectorVerification}\``,
    "",
    "## 말소 대상 근저당권",
    "",
    "| 순위 | 접수일 | 접수번호 | 근저당권자 | 채무자 | 유효 채권최고액 | 공동담보 | 부기등기 |",
    "|---|---|---|---|---|---:|---|---|",
  ];

  for (const t of plan.selectedTargets) {
    const amend = t.amendments.length ? t.amendments.map((a) => `${a.rank}(${a.purpose})`).join(", ") : "-";
    lines.push(
      `| ${t.rank} | ${t.receiptDate || "-"} | ${t.receiptNo || "-"} | ${t.creditor || "-"} | ${t.debtor || "-"} | ${(t.maxClaimAmount || 0).toLocaleString("en-US")}원 | ${t.jointCollateralNo || "-"} | ${amend} |`,
    );
  }

  lines.push(
    "",
    "## 등기할사항 문안",
    "",
    "```text",
    plan.matter.cancelMatterText,
    "```",
    "",
    "## 공과금 연계 (`colaw-calc` `F2007`)",
    "",
    `> ${plan.costCalc.notice}`,
    "",
    `- **말소 건수 / 부동산 수 / 등본**: ${plan.costCalc.input.mortgageCount}건 / ${plan.costCalc.input.propertyCount}건 / ${plan.costCalc.input.certCount}통`,
    `- **등록면허세**: ${plan.costCalc.referenceEstimate.registrationLicenseTax.toLocaleString("en-US")}원`,
    `- **지방교육세**: ${plan.costCalc.referenceEstimate.localEducationTax.toLocaleString("en-US")}원`,
    `- **등기신청수수료(${plan.submitMethod})**: ${plan.costCalc.referenceEstimate.courtFee.toLocaleString("en-US")}원`,
    `- **등기 공과금 합계(등본 제외)**: **${plan.costCalc.referenceEstimate.totalWithoutCertFee.toLocaleString("en-US")}원**`,
    `- **참고 등본 수수료**: ${plan.costCalc.referenceEstimate.certFee.toLocaleString("en-US")}원 (포함 합계 ${plan.costCalc.referenceEstimate.totalWithCertFee.toLocaleString("en-US")}원)`,
    "",
    "## 첨부서면 체크리스트",
    "",
  );

  for (const a of plan.attachments) {
    lines.push(`- [${a.required ? "x" : " "}] **${a.label}**${a.note ? ` — ${a.note}` : ""}`);
  }

  if (plan.warnings.length > 0) {
    lines.push("", "## 위험·실무 경고", "");
    for (const w of plan.warnings) {
      lines.push(`- **[${w.severity}] \`${w.code}\`**: ${w.message}`);
    }
  }

  return `${lines.join("\n")}\n`;
}
