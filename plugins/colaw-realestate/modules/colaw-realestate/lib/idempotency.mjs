// Deterministic idempotency key and office-isolated local draft checkpoint ledger for colaw-realestate.
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ColawRealEstateError } from "./errors.mjs";
import { assertNoSymlinkPath, writePrivateLocalFile } from "./fs-safe.mjs";
import { guardOfficeIsolation } from "./guard.mjs";

export const LEDGER_SCHEMA_VERSION = "1.0.0";

function sanitizeOfficeId(officeId) {
  const s = String(officeId || "").trim().replace(/[^A-Za-z0-9_-]/g, "_");
  if (!s) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", "원장 경로 결정에 officeId가 필요하다", {
      code: "OFFICE_ID_REQUIRED",
    });
  }
  return s;
}

export function buildIdempotencyKey({
  regType = "mortgage_cancel",
  officeId,
  caseRef = "",
  uniqueNumber,
  targetRanks = [],
  maxClaimAmount = null,
  debtors = [],
  creditors = [],
  obligors = [],
  causeType,
  causeDate,
  submitMethod,
  propertyCount = 1,
  bondMethod = "할인",
  bondExempt = false,
  farmerDiscount = false,
  nameChangeCount = 0,
  saleCategory = "housing",
  salePrice = null,
  officialPrice = 0,
  sellers = [],
  buyers = [],
  shareType = "전체",
  transferShare = "1/1",
  balanceDate = "",
}) {
  if (regType === "ownership_transfer_sale") {
    const sortUnique = (arr) => [...new Set((arr || []).map((v) => String((v && typeof v === "object" ? v.name : v) ?? "").trim()).filter(Boolean))].sort();
    const sortBuyerShares = (arr) =>
      (arr || [])
        .map((v) => ({
          name: String((v && typeof v === "object" ? v.name : v) ?? "").trim(),
          share: String((v && typeof v === "object" ? (typeof v.share === "object" ? v.share?.text : v.share) : "") ?? "").trim(),
        }))
        .filter((x) => x.name)
        .sort((a, b) => a.name.localeCompare(b.name));
    const payload = JSON.stringify({
      regType: "ownership_transfer_sale",
      officeId: String(officeId || "").trim(),
      caseRef: String(caseRef || "").trim(),
      uniqueNumber: String(uniqueNumber || "").trim(),
      saleCategory: String(saleCategory || "housing").trim(),
      salePrice: Number(salePrice) || 0,
      officialPrice: Number(officialPrice) || 0,
      sellers: sortUnique(sellers),
      buyers: sortBuyerShares(buyers),
      shareType: String(shareType || "전체").trim(),
      transferShare: String(transferShare || "1/1").trim(),
      causeType: String(causeType || "").trim(),
      causeDate: String(causeDate || "").trim(),
      balanceDate: String(balanceDate || "").trim(),
      submitMethod: String(submitMethod || "").trim(),
      propertyCount: Number(propertyCount) || 1,
      bondMethod: String(bondMethod || "할인").trim(),
      bondExempt: Boolean(bondExempt),
    });
    const digest = crypto.createHash("sha256").update(payload).digest("hex").slice(0, 16);
    return `reot-v1-${digest}`;
  }

  if (regType === "mortgage_setup") {
    const sortUnique = (arr) => [...new Set((arr || []).map((v) => String(v).trim()).filter(Boolean))].sort();
    const payload = JSON.stringify({
      regType: "mortgage_setup",
      officeId: String(officeId || "").trim(),
      caseRef: String(caseRef || "").trim(),
      uniqueNumber: String(uniqueNumber || "").trim(),
      maxClaimAmount: Number(maxClaimAmount) || 0,
      debtors: sortUnique(debtors),
      creditors: sortUnique(creditors),
      obligors: sortUnique(obligors),
      causeType: String(causeType || "").trim(),
      causeDate: String(causeDate || "").trim(),
      submitMethod: String(submitMethod || "").trim(),
      propertyCount: Number(propertyCount) || 1,
      bondMethod: String(bondMethod || "할인").trim(),
      bondExempt: Boolean(bondExempt),
      farmerDiscount: Boolean(farmerDiscount),
      nameChangeCount: Number(nameChangeCount) || 0,
    });
    const digest = crypto.createHash("sha256").update(payload).digest("hex").slice(0, 16);
    return `rems-v1-${digest}`;
  }

  // Week 5 mortgage_cancel hash payload preserved verbatim for backwards compatibility
  const ranks = [...new Set(targetRanks.map((r) => String(r).trim()).filter(Boolean))].sort();
  const payload = JSON.stringify({
    officeId: String(officeId || "").trim(),
    caseRef: String(caseRef || "").trim(),
    uniqueNumber: String(uniqueNumber || "").trim(),
    targetRanks: ranks,
    causeType: String(causeType || "").trim(),
    causeDate: String(causeDate || "").trim(),
    submitMethod: String(submitMethod || "").trim(),
    propertyCount: Number(propertyCount) || 1,
  });
  const digest = crypto.createHash("sha256").update(payload).digest("hex").slice(0, 16);
  return `remc-v1-${digest}`;
}

export function resolveLedgerPath(officeId, customPath = "") {
  if (customPath && String(customPath).trim()) {
    return path.resolve(String(customPath).trim());
  }
  const safeOffice = sanitizeOfficeId(officeId);
  return path.join(os.homedir(), ".local", "state", "orbit", "colaw-realestate", `ledger-${safeOffice}.json`);
}

export async function loadLedger(ledgerPath, expectedOfficeId) {
  const target = path.resolve(String(ledgerPath || ""));
  await assertNoSymlinkPath(target, { label: "원장 파일" });

  let raw;
  try {
    raw = await fsp.readFile(target, "utf8");
  } catch (e) {
    if (e?.code === "ENOENT") {
      return {
        schemaVersion: LEDGER_SCHEMA_VERSION,
        officeId: String(expectedOfficeId || "").trim(),
        records: [],
      };
    }
    throw e;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `원장 JSON 파싱 실패: ${target}`);
  }

  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.records)) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `원장 스키마 오류: ${target}`);
  }

  guardOfficeIsolation({
    expectedOfficeId,
    actualOfficeId: parsed.officeId,
    context: "원장 헤더",
  });

  for (let i = 0; i < parsed.records.length; i++) {
    const rec = parsed.records[i];
    guardOfficeIsolation({
      expectedOfficeId,
      actualOfficeId: rec?.officeId,
      context: `원장 레코드[${i}]`,
    });
  }

  return parsed;
}

function sortUniqueStrings(arr) {
  return [...new Set((arr || []).map((v) => String((v && typeof v === "object" ? v.name : v) ?? "").trim()).filter(Boolean))].sort();
}

function normalizeExpectedIdentity(expectedPlan) {
  if (!expectedPlan || typeof expectedPlan !== "object") return null;
  const regType = String(expectedPlan.regType || "mortgage_cancel").trim();
  const propertyCount =
    expectedPlan.propertyCount !== undefined
      ? Number(expectedPlan.propertyCount)
      : expectedPlan.costCalc?.input?.propertyCount !== undefined
        ? Number(expectedPlan.costCalc.input.propertyCount)
        : 1;

  if (regType === "ownership_transfer_sale") {
    const sellersSource = Array.isArray(expectedPlan.sellers)
      ? expectedPlan.sellers
      : Array.isArray(expectedPlan.matter?.obligors)
        ? expectedPlan.matter.obligors.map((o) => o.name)
        : [];
    const buyersSource = Array.isArray(expectedPlan.buyers)
      ? expectedPlan.buyers
      : Array.isArray(expectedPlan.matter?.rightHolders)
        ? expectedPlan.matter.rightHolders.map((h) => h.name)
        : [];
    const transferShareText = typeof expectedPlan.transferShare === "object"
      ? expectedPlan.transferShare?.text
      : expectedPlan.transferShare || expectedPlan.matter?.targetShare?.text || "1/1";
    return {
      regType,
      officeId: String(expectedPlan.officeId || "").trim(),
      caseRef: String(expectedPlan.caseRef || "").trim(),
      uniqueNumber: String(expectedPlan.uniqueNumber || "").trim(),
      saleCategory: String(expectedPlan.saleCategory || "housing").trim(),
      salePrice: Number(expectedPlan.salePrice ?? expectedPlan.matter?.salePrice ?? 0),
      officialPrice: Number(expectedPlan.officialPrice ?? expectedPlan.costCalc?.input?.officialPrice ?? 0),
      sellers: sortUniqueStrings(sellersSource),
      buyers: sortUniqueStrings(buyersSource),
      shareType: String(expectedPlan.shareType || (expectedPlan.shareScope === "partial_share" ? "일부" : "전체")).trim(),
      transferShare: String(transferShareText || "1/1").trim(),
      causeType: String(expectedPlan.causeType || "").trim(),
      causeDate: String(expectedPlan.causeDate || "").trim(),
      balanceDate: String(expectedPlan.balanceDate || expectedPlan.matter?.balanceDate || "").trim(),
      submitMethod: String(expectedPlan.submitMethod || "").trim(),
      propertyCount: Number.isFinite(propertyCount) && propertyCount > 0 ? propertyCount : 1,
    };
  }

  if (regType === "mortgage_setup") {
    const debtorsSource = Array.isArray(expectedPlan.debtors)
      ? expectedPlan.debtors
      : Array.isArray(expectedPlan.matter?.debtors)
        ? expectedPlan.matter.debtors
        : [];
    const creditorsSource = Array.isArray(expectedPlan.creditors)
      ? expectedPlan.creditors
      : Array.isArray(expectedPlan.matter?.rightHolders)
        ? expectedPlan.matter.rightHolders.map((h) => h.name)
        : [];
    const obligorsSource = Array.isArray(expectedPlan.obligors)
      ? expectedPlan.obligors
      : Array.isArray(expectedPlan.matter?.obligors)
        ? expectedPlan.matter.obligors.map((o) => o.name)
        : [];
    return {
      regType,
      officeId: String(expectedPlan.officeId || "").trim(),
      caseRef: String(expectedPlan.caseRef || "").trim(),
      uniqueNumber: String(expectedPlan.uniqueNumber || "").trim(),
      maxClaimAmount: Number(expectedPlan.maxClaimAmount ?? expectedPlan.matter?.maxClaimAmount ?? 0),
      debtors: sortUniqueStrings(debtorsSource),
      creditors: sortUniqueStrings(creditorsSource),
      obligors: sortUniqueStrings(obligorsSource),
      causeType: String(expectedPlan.causeType || "").trim(),
      causeDate: String(expectedPlan.causeDate || "").trim(),
      submitMethod: String(expectedPlan.submitMethod || "").trim(),
      propertyCount: Number.isFinite(propertyCount) && propertyCount > 0 ? propertyCount : 1,
    };
  }

  const ranksSource = Array.isArray(expectedPlan.targetRanks)
    ? expectedPlan.targetRanks
    : Array.isArray(expectedPlan.selectedTargets)
      ? expectedPlan.selectedTargets.map((t) => t.rank)
      : [];
  return {
    regType: "mortgage_cancel",
    officeId: String(expectedPlan.officeId || "").trim(),
    caseRef: String(expectedPlan.caseRef || "").trim(),
    uniqueNumber: String(expectedPlan.uniqueNumber || "").trim(),
    targetRanks: sortUniqueStrings(ranksSource),
    causeType: String(expectedPlan.causeType || "").trim(),
    causeDate: String(expectedPlan.causeDate || "").trim(),
    submitMethod: String(expectedPlan.submitMethod || "").trim(),
    propertyCount: Number.isFinite(propertyCount) && propertyCount > 0 ? propertyCount : 1,
  };
}

function assertRecordMatchesIdentity(existingRecord, expected, idempotencyKey) {
  const actualRegType = String(existingRecord?.regType || "mortgage_cancel").trim();
  const actualCaseRef = String(existingRecord?.caseRef || "").trim();
  const checks = [
    ["regType", actualRegType, expected.regType],
    ["officeId", String(existingRecord?.officeId || "").trim(), expected.officeId],
    ["caseRef", actualCaseRef, expected.caseRef],
    ["uniqueNumber", String(existingRecord?.uniqueNumber || "").trim(), expected.uniqueNumber],
    ["causeType", String(existingRecord?.causeType || "").trim(), expected.causeType],
    ["causeDate", String(existingRecord?.causeDate || "").trim(), expected.causeDate],
    ["submitMethod", String(existingRecord?.submitMethod || "").trim(), expected.submitMethod],
    ["propertyCount", String(Number(existingRecord?.propertyCount) || 1), String(expected.propertyCount)],
  ];

  if (expected.regType === "ownership_transfer_sale") {
    checks.push(
      ["saleCategory", String(existingRecord?.saleCategory || "housing").trim(), expected.saleCategory],
      ["salePrice", String(Number(existingRecord?.salePrice) || 0), String(expected.salePrice)],
      ["sellers", sortUniqueStrings(existingRecord?.sellers).join(","), expected.sellers.join(",")],
      ["buyers", sortUniqueStrings(existingRecord?.buyers).join(","), expected.buyers.join(",")],
      ["shareType", String(existingRecord?.shareType || "전체").trim(), expected.shareType],
      ["transferShare", String(existingRecord?.transferShare || "1/1").trim(), expected.transferShare],
      ["balanceDate", String(existingRecord?.balanceDate || "").trim(), expected.balanceDate],
    );
  } else if (expected.regType === "mortgage_setup") {
    checks.push(
      ["maxClaimAmount", String(Number(existingRecord?.maxClaimAmount) || 0), String(expected.maxClaimAmount)],
      ["debtors", sortUniqueStrings(existingRecord?.debtors).join(","), expected.debtors.join(",")],
      ["creditors", sortUniqueStrings(existingRecord?.creditors).join(","), expected.creditors.join(",")],
      ["obligors", sortUniqueStrings(existingRecord?.obligors).join(","), expected.obligors.join(",")],
    );
  } else {
    const actualRanks = sortUniqueStrings(existingRecord?.targetRanks);
    checks.push(["targetRanks", actualRanks.join(","), expected.targetRanks.join(",")]);
  }

  const diffs = checks
    .filter(([, act, exp]) => act !== exp)
    .map(([field, act, exp]) => `${field}: 기존=${act || "(없음)"} vs 요청=${exp || "(없음)"}`);

  if (diffs.length > 0) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `원장 사건 충돌: 동일 idempotencyKey(${idempotencyKey}) 레코드와 요청 사건 정보가 불일치한다(${diffs.join(", ")})`,
      { code: "LEDGER_CASE_CONFLICT" },
    );
  }
}

export function findDuplicateInLedger(ledger, idempotencyKey, expectedPlan = null) {
  const records = Array.isArray(ledger?.records) ? ledger.records : [];
  const expected = normalizeExpectedIdentity(expectedPlan);
  const existingRecord = records.find((r) => r.idempotencyKey === idempotencyKey) || null;

  if (existingRecord && expected) {
    assertRecordMatchesIdentity(existingRecord, expected, idempotencyKey);
  }

  if (expected) {
    for (const rec of records) {
      if (rec.idempotencyKey === idempotencyKey) continue;
      const recRegType = String(rec?.regType || "mortgage_cancel").trim();
      if (recRegType !== expected.regType) continue; // cancel + setup coexist on same property (refinancing)

      const sameOffice = String(rec?.officeId || "").trim() === expected.officeId;
      const sameProperty = String(rec?.uniqueNumber || "").trim() === expected.uniqueNumber;
      const recCaseRef = String(rec?.caseRef || "").trim();
      if (!sameOffice || !sameProperty || recCaseRef === expected.caseRef) continue;

      if (expected.regType === "mortgage_cancel") {
        const expRankSet = new Set(expected.targetRanks);
        const overlapsRank = (rec?.targetRanks || []).some((r) => expRankSet.has(String(r).trim()));
        if (overlapsRank) {
          throw new ColawRealEstateError(
            "COLAW_DENIED",
            `원장 사건 충돌: 동일 부동산(${expected.uniqueNumber})·순위(${expected.targetRanks.join(",")})가 타 사건(${recCaseRef || "(미지정)"} vs 요청 ${expected.caseRef || "(미지정)"})으로 이미 등록되어 있다`,
            { code: "LEDGER_CASE_CONFLICT" },
          );
        }
      } else if (expected.regType === "mortgage_setup") {
        const expCredSet = new Set(expected.creditors);
        const overlapsCreditor = sortUniqueStrings(rec?.creditors).some((c) => expCredSet.has(c));
        const sameAmount = Number(rec?.maxClaimAmount) === expected.maxClaimAmount;
        const sameCauseDate = String(rec?.causeDate || "").trim() === expected.causeDate;
        if (overlapsCreditor && sameAmount && sameCauseDate) {
          throw new ColawRealEstateError(
            "COLAW_DENIED",
            `원장 사건 충돌: 동일 부동산(${expected.uniqueNumber})·근저당권자(${expected.creditors.join(",")})·채권최고액(${expected.maxClaimAmount})·원인일자(${expected.causeDate})가 타 사건(${recCaseRef || "(미지정)"} vs 요청 ${expected.caseRef || "(미지정)"})으로 이미 등록되어 있다`,
            { code: "LEDGER_CASE_CONFLICT" },
          );
        }
      } else if (expected.regType === "ownership_transfer_sale") {
        const recShareType = String(rec?.shareType || "전체").trim();
        const isWholeConflict = expected.shareType === "전체" || recShareType === "전체";
        const expSellerSet = new Set(expected.sellers);
        const expBuyerSet = new Set(expected.buyers);
        const sameCauseDate = String(rec?.causeDate || "").trim() === expected.causeDate;
        const overlapsSeller = sortUniqueStrings(rec?.sellers).some((s) => expSellerSet.has(s));
        const overlapsBuyer = sortUniqueStrings(rec?.buyers).some((b) => expBuyerSet.has(b));
        if (isWholeConflict || (sameCauseDate && (overlapsSeller || overlapsBuyer))) {
          throw new ColawRealEstateError(
            "COLAW_DENIED",
            `원장 사건 충돌: 동일 부동산(${expected.uniqueNumber})의 소유권이전(매매) 건이 타 사건(${recCaseRef || "(미지정)"} vs 요청 ${expected.caseRef || "(미지정)"})과 충돌한다(${isWholeConflict ? "전체 지분 중복" : "동일 일자·당사자 지분 중복"})`,
            { code: "LEDGER_CASE_CONFLICT" },
          );
        }
      }
    }
  }

  return {
    duplicate: Boolean(existingRecord),
    existingRecord,
  };
}

export async function saveDraftCheckpoint(
  ledgerPath,
  plan,
  {
    mode = "offline-draft",
    completedSteps = [],
    nextStep = "",
    status = "in_progress",
    tabSummary = [],
    taxVerification = null,
    updateCheckpoint = true,
  } = {},
) {
  const target = resolveLedgerPath(plan.officeId, ledgerPath);
  const ledger = await loadLedger(target, plan.officeId);
  const dup = findDuplicateInLedger(ledger, plan.idempotencyKey, plan);
  const now = new Date().toISOString();

  if (dup.duplicate && !updateCheckpoint) {
    return {
      created: false,
      duplicate: true,
      action: "reused_existing",
      ledgerPath: target,
      record: dup.existingRecord,
    };
  }

  const isSetup = plan.regType === "mortgage_setup";
  const isSale = plan.regType === "ownership_transfer_sale";
  const recordPayload = {
    idempotencyKey: plan.idempotencyKey,
    officeId: plan.officeId,
    caseRef: plan.caseRef || null,
    uniqueNumber: plan.uniqueNumber,
    draftTitle: plan.draftTitle,
    regType: plan.regType,
    colawCalcCode: plan.costCalc.code,
    targetRanks: (isSetup || isSale) ? [] : plan.selectedTargets.map((t) => t.rank),
    ...(isSale
      ? {
          saleCategory: plan.saleCategory,
          salePrice: plan.salePrice,
          officialPrice: plan.officialPrice || 0,
          sellers: plan.sellers.map((s) => (typeof s === "string" ? s : s.name)),
          buyers: plan.buyers.map((b) => (typeof b === "string" ? b : b.name)),
          shareType: plan.shareType,
          transferShare: plan.transferShare?.text || "1/1",
          balanceDate: plan.balanceDate || "",
          tradeReportNo: plan.tradeReportNo || "",
          acquisitionTax: plan.costCalc.referenceEstimate.acquisitionTax,
          housingBondPurchaseAmount: plan.costCalc.referenceEstimate.housingBondPurchaseAmount,
        }
      : isSetup
        ? {
            maxClaimAmount: plan.maxClaimAmount,
            debtors: plan.debtors,
            creditors: plan.creditors,
            obligors: plan.obligors.map((o) => (typeof o === "string" ? o : o.name)),
            housingBondPurchaseAmount: plan.costCalc.referenceEstimate.housingBondPurchaseAmount,
          }
        : {
            mortgageCount: plan.costCalc.input.mortgageCount,
          }),
    causeType: plan.causeType,
    causeDate: plan.causeDate,
    submitMethod: plan.submitMethod,
    propertyCount: isSale ? (plan.costCalc.input.parcelCount ?? plan.propertyCount ?? 1) : plan.costCalc.input.propertyCount,
    referenceTaxTotal: plan.costCalc.referenceEstimate.totalWithoutCertFee,
    mode,
    status,
    savedToLiveColaw: false,
    resumeCheckpoint: {
      completedSteps: [...new Set(completedSteps)],
      nextStep: nextStep || "",
      updatedAt: now,
    },
    ...(tabSummary.length ? { tabSummary } : {}),
    ...(taxVerification ? { taxVerification } : {}),
    updatedAt: now,
    createdAt: dup.existingRecord?.createdAt || now,
  };

  if (dup.duplicate) {
    const idx = ledger.records.findIndex((r) => r.idempotencyKey === plan.idempotencyKey);
    ledger.records[idx] = recordPayload;
  } else {
    ledger.records.push(recordPayload);
  }

  ledger.officeId = plan.officeId;
  ledger.schemaVersion = LEDGER_SCHEMA_VERSION;
  await writePrivateLocalFile(target, `${JSON.stringify(ledger, null, 2)}\n`, { label: "원장 파일" });

  return {
    created: !dup.duplicate,
    duplicate: dup.duplicate,
    action: dup.duplicate ? "checkpoint_updated" : (status === "completed" ? "completed" : "checkpoint_created"),
    ledgerPath: target,
    record: recordPayload,
  };
}
