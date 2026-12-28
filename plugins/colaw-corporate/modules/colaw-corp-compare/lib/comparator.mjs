// Core corporation comparison engine: colaw client + colaw-registry + colaw-officers + shareholders + articles + proposed changes.
// Read-only, office/corp isolated, fail-closed on missing originals (never guesses shareholders/articles).
import { createHash } from "node:crypto";
import { ColawCorpCompareError } from "./errors.mjs";
import {
  flattenColawClientDetail,
  recordBelongsToCorporation,
  selectCorporation,
} from "./corp-selector.mjs";
import {
  assessFineRisk,
  calculateRegistrationDeadline,
  calculateStatutoryExpiry,
  classifyExpiryBucket,
  deriveRequiredOrgan,
  diffDaysIso,
  isAuditorPosition,
  isCeoPosition,
  isDirectorPosition,
  makeCorpKey,
  normalizeAction,
  normalizeBusinessNo,
  normalizeCompanyName,
  normalizeCorpRegNo,
  normalizeDateIso,
  normalizeName,
  normalizePosition,
  officerMatchKey,
  organsCompatible,
} from "./legal-rules.mjs";

const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");

export const SCHEMA_VERSION = "1.0.0";
export const PLUGIN_NAME = "colaw-corp-compare";
export const DEFAULT_STATE_DIR = path.join(os.homedir(), ".local/state/orbit/colaw-corp-compare");
export const STALE_REGISTRY_DAYS = 7;
export const STALE_SHAREHOLDER_DAYS = 180;

const BUCKET_PRIORITY = {
  expired: 1,
  due_this_month: 2,
  due_30d: 3,
  missing_data: 4,
  due_60d: 5,
  due_90d: 6,
  normal: 7,
  inactive: 8,
};

const SEVERITY_ORDER = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

function normalizeAmount(val) {
  if (val == null || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  const digits = String(val).replace(/[^\d]/g, "");
  return digits ? Number(digits) : null;
}

function normalizeShareCount(val) {
  return normalizeAmount(val);
}

function normalizeStringArray(val) {
  if (!val) return null;
  if (Array.isArray(val)) {
    return val.map((x) => String(x || "").trim()).filter(Boolean);
  }
  return [String(val).trim()].filter(Boolean);
}

function canonicalString(val) {
  if (val == null) return "";
  if (Array.isArray(val)) return val.map((x) => String(x || "").replace(/\s+/g, "").toLowerCase()).sort().join("|");
  if (typeof val === "boolean") return val ? "true" : "false";
  if (typeof val === "number") return String(val);
  return String(val).replace(/\s+/g, "").trim().toLowerCase();
}

function valuesEqual(a, b, { mode = "string" } = {}) {
  if (mode === "companyName") {
    return normalizeCompanyName(a) === normalizeCompanyName(b);
  }
  if (mode === "number") {
    return normalizeAmount(a) === normalizeAmount(b);
  }
  if (mode === "corpRegNo") {
    return normalizeCorpRegNo(a) === normalizeCorpRegNo(b);
  }
  if (mode === "businessNumber") {
    return normalizeBusinessNo(a) === normalizeBusinessNo(b);
  }
  if (mode === "date") {
    return normalizeDateIso(a) === normalizeDateIso(b);
  }
  if (mode === "address") {
    return String(a || "").replace(/[\s,]/g, "").toLowerCase() === String(b || "").replace(/[\s,]/g, "").toLowerCase();
  }
  if (mode === "array") {
    const arrA = normalizeStringArray(a) || [];
    const arrB = normalizeStringArray(b) || [];
    if (arrA.length !== arrB.length) return false;
    const setB = new Set(arrB.map((x) => x.replace(/\s+/g, "").toLowerCase()));
    return arrA.every((x) => setB.has(x.replace(/\s+/g, "").toLowerCase()));
  }
  return canonicalString(a) === canonicalString(b);
}

function isEmptyValue(val) {
  if (val == null) return true;
  if (typeof val === "string") return val.trim() === "";
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

const META_OR_IDENTITY_KEYS = new Set([
  "effectiveDate",
  "configuredOrgan",
  "officeId",
  "targetOfficeId",
  "corpKey",
  "corpRegNo",
  "corporateRegistrationNumber",
  "corpRegNumber",
  "businessNumber",
  "bizNo",
  "clientSeq",
  "clientseq",
  "companyName",
  "corpName",
  "sangho",
  "법인등록번호",
  "사업자등록번호",
  "상호",
  "asOfDate",
  "sourceLabel",
  "round",
]);

function extractExplicitIdentityFields(obj = {}, { includeName = true } = {}) {
  if (!obj || typeof obj !== "object") return {};
  const out = {
    corpKey: obj.corpKey ? String(obj.corpKey).trim() : null,
    corpRegNo: obj.corpRegNo || obj.corporateRegistrationNumber || obj.corpRegNumber || obj["법인등록번호"] || null,
    businessNumber: obj.businessNumber || obj.bizNo || obj["사업자등록번호"] || null,
    clientSeq: obj.clientSeq ?? obj.clientseq ?? obj._ids?.clientseq ?? null,
    companyName: includeName ? (obj.companyName || obj.corpName || obj.sangho || obj["상호"] || obj["의뢰인"] || null) : null,
  };
  if (out.clientSeq != null && String(out.clientSeq).trim() === "0") out.clientSeq = null;
  return out;
}

function hasAnyIdentityField(identity = {}) {
  return Boolean(
    normalizeCorpRegNo(identity.corpRegNo) ||
    normalizeBusinessNo(identity.businessNumber) ||
    (identity.clientSeq != null && String(identity.clientSeq).trim()) ||
    (identity.corpKey && String(identity.corpKey).trim()) ||
    (identity.companyName && String(identity.companyName).trim()),
  );
}

function assertSingleSourceMatchesTarget(
  sourceIdentity,
  targetIdentity,
  sourceName,
  { violation = "CROSS_CORP_SOURCE_MISMATCH", multiCorpOffice = false, requirePresent = false } = {},
) {
  const sReg = normalizeCorpRegNo(sourceIdentity?.corpRegNo);
  const sBiz = normalizeBusinessNo(sourceIdentity?.businessNumber);
  const sSeqRaw = sourceIdentity?.clientSeq;
  const sSeq = sSeqRaw != null && String(sSeqRaw).trim() && String(sSeqRaw).trim() !== "0" ? String(sSeqRaw).trim() : null;
  const sName = sourceIdentity?.companyName ? String(sourceIdentity.companyName).trim() : null;
  const explicitKey = sourceIdentity?.corpKey ? String(sourceIdentity.corpKey).trim() : null;
  const sKey = makeCorpKey({ corpKey: explicitKey, corpRegNo: sReg, businessNumber: sBiz, companyName: sName });

  const hasStrongId = Boolean(sReg || sBiz || sSeq || (explicitKey && !explicitKey.startsWith("corp-name:")));
  const hasAnyId = Boolean(hasStrongId || explicitKey || sName);

  if (!hasAnyId) {
    if (requirePresent || multiCorpOffice) {
      throw new ColawCorpCompareError(
        "COLAW_DENIED",
        `복수 법인 사무소에서 식별자 없는 단일 출처(${sourceName})는 소속이 불확실해 병합을 차단한다`,
        { violation: "UNIDENTIFIED_SOURCE_IN_MULTI_CORP_OFFICE", source: sourceName },
      );
    }
    return;
  }

  // Check ALL present strong identifiers; any conflict fails closed.
  if (targetIdentity.corpRegNo && sReg && targetIdentity.corpRegNo !== sReg) {
    throw new ColawCorpCompareError(
      "COLAW_DENIED",
      `단일 법인 출처(${sourceName})의 법인등록번호가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.corpRegNo}, 발견=${sReg})`,
      { violation, source: sourceName, expected: targetIdentity.corpRegNo, found: sReg },
    );
  }
  if (targetIdentity.businessNumber && sBiz && targetIdentity.businessNumber !== sBiz) {
    throw new ColawCorpCompareError(
      "COLAW_DENIED",
      `단일 법인 출처(${sourceName})의 사업자등록번호가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.businessNumber}, 발견=${sBiz})`,
      { violation, source: sourceName, expected: targetIdentity.businessNumber, found: sBiz },
    );
  }
  if (targetIdentity.clientSeq && sSeq && String(targetIdentity.clientSeq).trim() !== sSeq) {
    throw new ColawCorpCompareError(
      "COLAW_DENIED",
      `단일 법인 출처(${sourceName})의 clientSeq가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.clientSeq}, 발견=${sSeq})`,
      { violation, source: sourceName, expected: targetIdentity.clientSeq, found: sSeq },
    );
  }
  if (explicitKey) {
    if (explicitKey.startsWith("corp:") && targetIdentity.corpRegNo && explicitKey !== `corp:${targetIdentity.corpRegNo.replace(/\D/g, "")}`) {
      throw new ColawCorpCompareError(
        "COLAW_DENIED",
        `단일 법인 출처(${sourceName})의 corpKey가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.corpKey}, 발견=${explicitKey})`,
        { violation, source: sourceName, expected: targetIdentity.corpKey, found: explicitKey },
      );
    }
    if (explicitKey.startsWith("biz:") && targetIdentity.businessNumber && explicitKey !== `biz:${targetIdentity.businessNumber.replace(/\D/g, "")}`) {
      throw new ColawCorpCompareError(
        "COLAW_DENIED",
        `단일 법인 출처(${sourceName})의 corpKey가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.corpKey}, 발견=${explicitKey})`,
        { violation, source: sourceName, expected: targetIdentity.corpKey, found: explicitKey },
      );
    }
    if (targetIdentity.corpKey && explicitKey !== targetIdentity.corpKey) {
      const sameCorpReg = targetIdentity.corpRegNo && sReg && targetIdentity.corpRegNo === sReg;
      if (!sameCorpReg) {
        if (explicitKey.startsWith("corp:") || explicitKey.startsWith("biz:")) {
          throw new ColawCorpCompareError(
            "COLAW_DENIED",
            `단일 법인 출처(${sourceName})의 corpKey가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.corpKey}, 발견=${explicitKey})`,
            { violation, source: sourceName, expected: targetIdentity.corpKey, found: explicitKey },
          );
        }
        if (explicitKey.startsWith("corp-name:") && targetIdentity.companyName) {
          if (normalizeCompanyName(explicitKey.slice("corp-name:".length)) !== normalizeCompanyName(targetIdentity.companyName)) {
            throw new ColawCorpCompareError(
              "COLAW_DENIED",
              `단일 법인 출처(${sourceName})의 corpKey 상호가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.companyName}, 발견=${explicitKey})`,
              { violation, source: sourceName, expected: targetIdentity.companyName, found: explicitKey },
            );
          }
        } else if (!explicitKey.startsWith("corp-name:")) {
          throw new ColawCorpCompareError(
            "COLAW_DENIED",
            `단일 법인 출처(${sourceName})의 corpKey가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.corpKey}, 발견=${explicitKey})`,
            { violation, source: sourceName, expected: targetIdentity.corpKey, found: explicitKey },
          );
        }
      }
    }
  }
  if (targetIdentity.corpKey && sKey && targetIdentity.corpKey.startsWith("corp:") && sKey.startsWith("corp:") && targetIdentity.corpKey !== sKey) {
    throw new ColawCorpCompareError(
      "COLAW_DENIED",
      `단일 법인 출처(${sourceName})의 corpKey가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.corpKey}, 발견=${sKey})`,
      { violation, source: sourceName, expected: targetIdentity.corpKey, found: sKey },
    );
  }

  // If no strong identifier was provided, strictly compare companyName regardless of whether target has corpRegNo!
  if (!hasStrongId && sName) {
    if (!targetIdentity.companyName) {
      throw new ColawCorpCompareError(
        "COLAW_DENIED",
        `단일 법인 출처(${sourceName})에 강한 식별자가 없고 대상 상호도 없어 동일 법인 여부를 검증할 수 없다`,
        { violation: "UNVERIFIED_SOURCE_IDENTITY", source: sourceName, found: sName },
      );
    }
    if (normalizeCompanyName(targetIdentity.companyName) !== normalizeCompanyName(sName)) {
      throw new ColawCorpCompareError(
        "COLAW_DENIED",
        `단일 법인 출처(${sourceName})의 상호가 선택 법인과 불일치해 혼입 차단한다(선택=${targetIdentity.companyName}, 발견=${sName})`,
        { violation, source: sourceName, expected: targetIdentity.companyName, found: sName },
      );
    }
  }

  // If source has a strong ID that target lacks entirely (e.g. corpRegNo on source only) in multi-corp office, verify compatibility
  if (multiCorpOffice && sReg && !targetIdentity.corpRegNo) {
    throw new ColawCorpCompareError(
      "COLAW_DENIED",
      `복수 법인 사무소에서 출처(${sourceName})의 법인등록번호(${sReg})가 대상과 대조 불가해 차단한다`,
      { violation: "UNVERIFIED_SOURCE_IDENTITY", source: sourceName, found: sReg },
    );
  }
}

function adaptColawClient(colawInput, targetIdentity, asOfDate, { multiCorpOffice = false } = {}) {
  if (!colawInput) {
    return { present: false, verifiedOriginal: false, asOfDate: null, sourceLabel: "미제공", data: {}, blockedForeignRecords: [] };
  }

  const blockedForeignRecords = [];
  const normalizeClientRow = (row, fallbackAsOf = null) => ({
    clientSeq: String(row.clientSeq ?? row.clientseq ?? row._ids?.clientseq ?? "").trim() || null,
    companyName: String(row.companyName || row.corpName || row.sangho || row["상호"] || row["의뢰인"] || "").trim() || null,
    corpRegNo: normalizeCorpRegNo(row.corpRegNo || row.corporateRegistrationNumber || row["법인등록번호"]),
    businessNumber: normalizeBusinessNo(row.businessNumber || row.bizNo || row["사업자등록번호"]),
    headOffice: String(row.headOffice || row.address || row.addr || row["주소"] || row["본점"] || "").trim() || null,
    capital: normalizeAmount(row.capital ?? row["자본금"]),
    fiscalMonth: row.fiscalMonth != null ? Number(row.fiscalMonth) || null : null,
    representative: String(row.representative || row.ceo || row["대표자"] || "").trim() || null,
    jurisdiction: String(row.jurisdiction || row["관할등기소"] || "").trim() || null,
    establishedDate: normalizeDateIso(row.establishedDate || row["설립일"]),
    asOfDate: normalizeDateIso(row.asOfDate || row.updatedAt || row["기준일"] || fallbackAsOf),
  });

  // Case A: colaw client-detail ({ clientseq, client: { group: { field: value } } })
  if (colawInput.client && typeof colawInput.client === "object" && !Array.isArray(colawInput.clients)) {
    const flat = flattenColawClientDetail(colawInput.client);
    const row = {
      ...flat,
      clientSeq: String(colawInput.clientseq ?? colawInput.clientSeq ?? "").trim() || null,
      asOfDate: normalizeDateIso(colawInput.asOfDate || flat.asOfDate) || null,
    };
    assertSingleSourceMatchesTarget(
      {
        corpKey: colawInput.corpKey,
        corpRegNo: row.corpRegNo,
        businessNumber: row.businessNumber,
        clientSeq: row.clientSeq,
        companyName: row.companyName,
      },
      targetIdentity,
      "colaw.client-detail",
      { multiCorpOffice },
    );
    return {
      present: true,
      verifiedOriginal: true,
      asOfDate: row.asOfDate || asOfDate,
      sourceLabel: "colaw client-detail (기존 고객 상세)",
      data: row,
      blockedForeignRecords,
    };
  }

  // Case B: Multi-row list (colaw.clients, colaw.rows, or array)
  const list = Array.isArray(colawInput)
    ? colawInput
    : Array.isArray(colawInput.clients)
      ? colawInput.clients
      : Array.isArray(colawInput.rows)
        ? colawInput.rows
        : null;
  if (list) {
    const matched = [];
    for (const raw of list) {
      if (recordBelongsToCorporation(raw, targetIdentity, { requireIdentifier: multiCorpOffice })) {
        matched.push(normalizeClientRow(raw, colawInput.asOfDate));
      } else {
        blockedForeignRecords.push({
          source: "colaw.clients",
          companyName: raw.companyName || raw.corpName || raw.sangho || raw["상호"] || raw["의뢰인"] || null,
          corpRegNo: normalizeCorpRegNo(raw.corpRegNo || raw.corporateRegistrationNumber || raw["법인등록번호"]),
          corpKey: makeCorpKey(raw),
          reason: "타 법인 또는 식별 불확실 고객 행 혼입 차단",
        });
      }
    }
    if (list.length > 0 && matched.length === 0 && blockedForeignRecords.length > 0) {
      throw new ColawCorpCompareError(
        "COLAW_DENIED",
        `colaw 고객 목록에 선택 법인과 일치하는 행이 없고 타 법인 행 ${blockedForeignRecords.length}건만 존재한다`,
        { violation: "CORP_MISMATCH_BLOCKED", source: "colaw", blockedForeignCount: blockedForeignRecords.length },
      );
    }
    const chosen = matched[0] || {};
    return {
      present: matched.length > 0,
      verifiedOriginal: matched.length > 0,
      asOfDate: chosen.asOfDate || normalizeDateIso(colawInput.asOfDate) || null,
      sourceLabel: "colaw 고객 목록 조회",
      data: chosen,
      blockedForeignRecords,
    };
  }

  // Case C: Single normalized object
  const row = normalizeClientRow(colawInput, colawInput.asOfDate);
  assertSingleSourceMatchesTarget(
    {
      corpKey: colawInput.corpKey,
      corpRegNo: row.corpRegNo,
      businessNumber: row.businessNumber,
      clientSeq: row.clientSeq,
      companyName: row.companyName,
    },
    targetIdentity,
    "colaw",
    { multiCorpOffice },
  );
  return {
    present: true,
    verifiedOriginal: colawInput.verifiedOriginal !== false,
    asOfDate: row.asOfDate || null,
    sourceLabel: colawInput.sourceLabel || "colaw 고객 정보",
    data: row,
    blockedForeignRecords,
  };
}

function adaptRegistry(registryInput, targetIdentity, asOfDate, { multiCorpOffice = false } = {}) {
  if (!registryInput || typeof registryInput !== "object") {
    return {
      present: false,
      verifiedOriginal: false,
      asOfDate: null,
      sourceLabel: "미제공",
      company: {},
      meta: {},
      officers: [],
      staleDays: null,
    };
  }

  if (registryInput.kind && registryInput.kind !== "corporate") {
    throw new ColawCorpCompareError(
      "COLAW_BAD_INPUT",
      `법인 대조표에는 corporate 등기부 분석 JSON만 사용할 수 있다(수신 kind=${registryInput.kind})`,
    );
  }

  const corpRegNo = normalizeCorpRegNo(
    registryInput.meta?.corpRegNo ||
      registryInput.downstreamHints?.week4_officerExpiry?.corpRegNo ||
      registryInput.corpRegNo,
  );
  const companyName =
    registryInput.company?.name ||
    registryInput.downstreamHints?.week4_officerExpiry?.companyName ||
    registryInput.companyName ||
    null;

  // Validate top-level & every nested source block inside registry before any officer/field merging
  assertSingleSourceMatchesTarget(
    {
      corpKey: registryInput.corpKey,
      corpRegNo: registryInput.corpRegNo || corpRegNo,
      businessNumber: registryInput.businessNumber || registryInput.bizNo,
      clientSeq: registryInput.clientSeq ?? registryInput.clientseq,
      companyName: registryInput.companyName || companyName,
    },
    targetIdentity,
    "registry",
    { multiCorpOffice },
  );
  if (registryInput.meta && typeof registryInput.meta === "object") {
    assertSingleSourceMatchesTarget(
      extractExplicitIdentityFields(registryInput.meta),
      targetIdentity,
      "registry.meta",
    );
  }
  if (registryInput.company && typeof registryInput.company === "object") {
    const companyId = extractExplicitIdentityFields(registryInput.company, { includeName: true });
    if (registryInput.company.name && !companyId.companyName) {
      companyId.companyName = registryInput.company.name;
    }
    assertSingleSourceMatchesTarget(companyId, targetIdentity, "registry.company");
  }
  if (registryInput.downstreamHints && typeof registryInput.downstreamHints === "object") {
    for (const [hintKey, hintVal] of Object.entries(registryInput.downstreamHints)) {
      if (hintVal && typeof hintVal === "object") {
        assertSingleSourceMatchesTarget(
          extractExplicitIdentityFields(hintVal),
          targetIdentity,
          `registry.downstreamHints.${hintKey}`,
        );
      }
    }
  }

  const issuedAt = normalizeDateIso(registryInput.meta?.issuedAt || registryInput.issuedAt || registryInput.analyzedAsOf);
  const rawOfficers = Array.isArray(registryInput.officers) ? registryInput.officers : [];
  const officers = [];
  for (let i = 0; i < rawOfficers.length; i++) {
    const o = rawOfficers[i];
    if (o && typeof o === "object") {
      // Note: o.name is the natural person's name (NOT companyName), so pass includeName: false
      const rowIdentity = extractExplicitIdentityFields(o, { includeName: false });
      const rowCompanyName = o.companyName || o.corpName || o.sangho || o["상호"] || null;
      if (rowCompanyName) rowIdentity.companyName = rowCompanyName;
      if (hasAnyIdentityField(rowIdentity)) {
        assertSingleSourceMatchesTarget(rowIdentity, targetIdentity, `registry.officers[${i}]`);
      }
    }
    officers.push({
      name: String(o.name || "").trim(),
      position: normalizePosition(o.position),
      appointedDate: normalizeDateIso(o.appointedDate),
      reappointedDate: normalizeDateIso(o.reappointedDate),
      resignedDate: normalizeDateIso(o.resignedDate),
      active: o.active !== false && !o.resignedDate,
      estimatedExpiryDate: normalizeDateIso(o.estimatedExpiryDate),
      source: "registry",
    });
  }

  const staleDays = issuedAt ? diffDaysIso(issuedAt, asOfDate) : null;
  const c = registryInput.company || {};
  return {
    present: true,
    verifiedOriginal: registryInput.verifiedOriginal !== false,
    asOfDate: issuedAt,
    sourceLabel: registryInput.meta?.certType || "colaw-registry 법인등기부 분석(v1.0.0)",
    staleDays,
    meta: {
      registryNo: registryInput.meta?.registryNo || null,
      corpRegNo,
      jurisdiction: registryInput.meta?.jurisdiction || null,
      issuedAt,
      includesCancelled: Boolean(registryInput.meta?.includesCancelled),
    },
    company: {
      name: companyName,
      headOffice: c.headOffice || null,
      noticeMethod: c.noticeMethod || null,
      parValue: normalizeAmount(c.parValue),
      authorizedShares: normalizeShareCount(c.authorizedShares),
      issuedShares: normalizeShareCount(c.issuedShares),
      capital: normalizeAmount(c.capital),
      establishedDate: normalizeDateIso(c.establishedDate),
      purposes: normalizeStringArray(c.purposes),
      branches: Array.isArray(c.branches) ? c.branches : null,
      dissolution: c.dissolution || null,
    },
    officers,
  };
}

function adaptOfficers(officersInput, targetIdentity, { multiCorpOffice = false } = {}) {
  if (!officersInput) {
    return {
      present: false,
      verifiedOriginal: false,
      asOfDate: null,
      sourceLabel: "미제공",
      records: [],
      blockedForeignRecords: [],
    };
  }

  const blockedForeignRecords = [];
  const rawList = Array.isArray(officersInput)
    ? officersInput
    : Array.isArray(officersInput.records)
      ? officersInput.records
      : Array.isArray(officersInput.rows)
        ? officersInput.rows
        : Array.isArray(officersInput.officers)
          ? officersInput.officers
          : [];

  // If this is a colaw-officers v1.0.0 single-corp output, enforce strict nested row validation
  const isOfficersPluginOutput = !Array.isArray(officersInput) && (officersInput.schemaVersion === "1.0.0" && officersInput.isolation?.officeIsolated);
  const headerIdentity = Array.isArray(officersInput) ? {} : extractExplicitIdentityFields(officersInput);
  const headerHasId = hasAnyIdentityField(headerIdentity);

  if (isOfficersPluginOutput) {
    assertSingleSourceMatchesTarget(headerIdentity, targetIdentity, "colaw-officers", { multiCorpOffice });
    for (let i = 0; i < rawList.length; i++) {
      const o = rawList[i];
      if (o && typeof o === "object") {
        const rowIdentity = extractExplicitIdentityFields(o, { includeName: false });
        const rowCompanyName = o.companyName || o.corpName || o.sangho || o["상호"] || null;
        if (rowCompanyName) rowIdentity.companyName = rowCompanyName;
        if (hasAnyIdentityField(rowIdentity)) {
          assertSingleSourceMatchesTarget(rowIdentity, targetIdentity, `colaw-officers.officers[${i}]`);
        }
      }
    }
  } else if (headerHasId) {
    assertSingleSourceMatchesTarget(headerIdentity, targetIdentity, "officers", { multiCorpOffice });
  }

  const requireRowIdentifier = Boolean(multiCorpOffice && !headerHasId);
  const matched = [];
  for (const raw of rawList) {
    const normalized = {
      boardMemberSeq: raw.boardMemberSeq || null,
      name: String(raw.name || "").trim(),
      position: normalizePosition(raw.position),
      companyName: raw.companyName || raw.corpName || raw.sangho || null,
      corpRegNo: normalizeCorpRegNo(raw.corpRegNo || raw.corporateRegistrationNumber || raw.corpRegNumber),
      businessNumber: normalizeBusinessNo(raw.businessNumber || raw.bizNo),
      clientSeq: raw.clientSeq ?? raw.clientseq ?? null,
      corpKey: raw.corpKey || null,
      appointedDate: normalizeDateIso(raw.appointedDate),
      reappointedDate: normalizeDateIso(raw.reappointedDate),
      expiryDate: normalizeDateIso(raw.colawExpiryDate || raw.expiryDate || raw.effectiveExpiryDate || raw.estimatedExpiryDate),
      active: raw.active !== false,
      source: raw.sourceMatch === "registry_only" ? "registry" : "colaw_officers",
    };

    if (recordBelongsToCorporation(normalized, targetIdentity, { requireIdentifier: requireRowIdentifier })) {
      matched.push(normalized);
    } else {
      blockedForeignRecords.push({
        source: "officers",
        name: normalized.name || "(미상)",
        position: normalized.position,
        companyName: normalized.companyName || null,
        corpRegNo: normalized.corpRegNo || null,
        corpKey: makeCorpKey(normalized),
        reason: requireRowIdentifier && !hasAnyIdentityField(extractExplicitIdentityFields(normalized, { includeName: false })) && !normalized.companyName
          ? "복수 법인 사무소에서 식별자 없는 임원 행 병합 차단"
          : "타 법인 임원 행 혼입 차단",
      });
    }
  }

  if (rawList.length > 0 && matched.length === 0 && blockedForeignRecords.length > 0) {
    throw new ColawCorpCompareError(
      "COLAW_DENIED",
      `임원 목록에 선택 법인 행이 없고 타 법인 행 ${blockedForeignRecords.length}건만 존재해 실행을 차단한다`,
      { violation: "CORP_MISMATCH_BLOCKED", source: "officers", blockedForeignCount: blockedForeignRecords.length },
    );
  }

  return {
    present: matched.length > 0,
    verifiedOriginal: Array.isArray(officersInput) ? true : officersInput.verifiedOriginal !== false,
    asOfDate: normalizeDateIso(Array.isArray(officersInput) ? null : officersInput.asOfDate) || null,
    sourceLabel: isOfficersPluginOutput ? "colaw-officers 대조 결과(v1.0.0)" : "colaw 임원임기만료 목록",
    records: matched,
    blockedForeignRecords,
  };
}

function adaptShareholders(shareholdersInput, targetIdentity, asOfDate, { multiCorpOffice = false } = {}) {
  if (!shareholdersInput || typeof shareholdersInput !== "object") {
    return {
      present: false,
      verifiedOriginal: false,
      asOfDate: null,
      sourceLabel: "주주명부 원본 미제출",
      totalShares: null,
      shareholders: [],
      blockedForeignRecords: [],
      staleDays: null,
    };
  }

  const headerIdentity = extractExplicitIdentityFields(shareholdersInput);
  const headerHasId = hasAnyIdentityField(headerIdentity);
  assertSingleSourceMatchesTarget(headerIdentity, targetIdentity, "shareholders", { multiCorpOffice });

  const verifiedOriginal = shareholdersInput.verifiedOriginal !== false;
  const blockedForeignRecords = [];
  const rawList = Array.isArray(shareholdersInput.shareholders) ? shareholdersInput.shareholders : [];
  const requireRowIdentifier = Boolean(multiCorpOffice && !headerHasId);
  const matched = [];

  for (const raw of rawList) {
    const rowForCheck = {
      ...raw,
      companyName: raw.companyName || raw.corpName || raw.sangho || null,
    };
    if (recordBelongsToCorporation(rowForCheck, targetIdentity, { requireIdentifier: requireRowIdentifier })) {
      matched.push({
        name: String(raw.name || "").trim(),
        shareClass: String(raw.shareClass || "보통주").trim(),
        shares: normalizeShareCount(raw.shares),
        ratioPercent: raw.ratioPercent != null ? Number(raw.ratioPercent) : null,
        hasIdentifier: Boolean(raw.hasIdentifier ?? (raw.identifierConfirmed === true || raw.idPresent === true)),
      });
    } else {
      blockedForeignRecords.push({
        source: "shareholders",
        name: String(raw.name || "(미상)").trim(),
        companyName: rowForCheck.companyName || null,
        corpRegNo: normalizeCorpRegNo(raw.corpRegNo),
        corpKey: makeCorpKey(rowForCheck),
        reason: "타 법인 또는 식별 불확실 주주 행 혼입 차단",
      });
    }
  }

  if (rawList.length > 0 && matched.length === 0 && blockedForeignRecords.length > 0) {
    throw new ColawCorpCompareError(
      "COLAW_DENIED",
      `주주명부에 선택 법인 주주가 없고 타 법인 행 ${blockedForeignRecords.length}건만 존재해 실행을 차단한다`,
      { violation: "CORP_MISMATCH_BLOCKED", source: "shareholders", blockedForeignCount: blockedForeignRecords.length },
    );
  }

  const shAsOf = normalizeDateIso(shareholdersInput.asOfDate);
  const declaredTotal = normalizeShareCount(shareholdersInput.totalShares);
  const sumShares = matched.reduce((acc, s) => acc + (s.shares ?? 0), 0);
  const hasRealContent = verifiedOriginal && matched.length > 0;

  return {
    present: hasRealContent,
    verifiedOriginal: hasRealContent,
    asOfDate: shAsOf,
    sourceLabel: shareholdersInput.sourceLabel || (verifiedOriginal ? "주주명부 원본" : "주주명부(미확인 초안 — 원본 아님)"),
    declaredTotalShares: declaredTotal,
    computedTotalShares: matched.length ? sumShares : null,
    totalShares: declaredTotal ?? (matched.length ? sumShares : null),
    shareholders: hasRealContent ? matched : [],
    blockedForeignRecords,
    staleDays: shAsOf ? diffDaysIso(shAsOf, asOfDate) : null,
    providedButUnverified: !verifiedOriginal,
  };
}

function adaptArticles(articlesInput, targetIdentity, asOfDate, { multiCorpOffice = false } = {}) {
  if (!articlesInput || typeof articlesInput !== "object") {
    return {
      present: false,
      verifiedOriginal: false,
      asOfDate: null,
      sourceLabel: "정관 원본 미제출",
      data: {},
      staleDays: null,
    };
  }

  assertSingleSourceMatchesTarget(
    extractExplicitIdentityFields(articlesInput),
    targetIdentity,
    "articles",
    { multiCorpOffice },
  );
  if (articlesInput.clauses && typeof articlesInput.clauses === "object") {
    assertSingleSourceMatchesTarget(
      extractExplicitIdentityFields(articlesInput.clauses),
      targetIdentity,
      "articles.clauses",
    );
  }

  const verifiedOriginal = articlesInput.verifiedOriginal !== false;
  const artAsOf = normalizeDateIso(articlesInput.asOfDate || articlesInput.amendedDate || articlesInput.establishedDate);
  const clauses = articlesInput.clauses && typeof articlesInput.clauses === "object" ? articlesInput.clauses : articlesInput;

  if (!verifiedOriginal) {
    return {
      present: false,
      verifiedOriginal: false,
      asOfDate: artAsOf,
      sourceLabel: "정관(미확인 초안 — 원본 아님)",
      data: {},
      staleDays: artAsOf ? diffDaysIso(artAsOf, asOfDate) : null,
      providedButUnverified: true,
    };
  }

  return {
    present: true,
    verifiedOriginal: true,
    asOfDate: artAsOf,
    sourceLabel: articlesInput.sourceLabel || "정관 원본",
    staleDays: artAsOf ? diffDaysIso(artAsOf, asOfDate) : null,
    data: {
      fiscalMonth: clauses.fiscalMonth != null ? Number(clauses.fiscalMonth) || null : null,
      directorTermYears: clauses.directorTermYears != null ? Number(clauses.directorTermYears) || null : null,
      directorTermExtendedToAgm: clauses.directorTermExtendedToAgm ?? null,
      auditorRule: clauses.auditorRule || null,
      hasBoardOfDirectors: typeof clauses.hasBoardOfDirectors === "boolean" ? clauses.hasBoardOfDirectors : null,
      noticeDaysGeneral: clauses.noticeDaysGeneral != null ? Number(clauses.noticeDaysGeneral) : null,
      writtenResolutionAllowed: typeof clauses.writtenResolutionAllowed === "boolean" ? clauses.writtenResolutionAllowed : null,
      authorizedShares: normalizeShareCount(clauses.authorizedShares),
      parValue: normalizeAmount(clauses.parValue),
      noticeMethod: clauses.noticeMethod || null,
      purposes: normalizeStringArray(clauses.purposes),
      headOfficeClause: clauses.headOfficeClause || null,
    },
  };
}

function adaptProposedChanges(changesInput, targetIdentity, { multiCorpOffice = false } = {}) {
  if (!changesInput || typeof changesInput !== "object") {
    return { present: false, asOfDate: null, sourceLabel: "미제공", round: null, officers: [], company: {}, shareholders: [], articles: {}, configuredOrgans: [] };
  }

  assertSingleSourceMatchesTarget(
    extractExplicitIdentityFields(changesInput),
    targetIdentity,
    "proposedChanges",
    { violation: "CROSS_CORP_CHANGE_BLOCKED", multiCorpOffice },
  );

  // Check immutable identity fields nested inside proposedChanges.company / proposedChanges.articles
  if (changesInput.company && typeof changesInput.company === "object") {
    assertSingleSourceMatchesTarget(
      extractExplicitIdentityFields(changesInput.company, { includeName: false }),
      targetIdentity,
      "proposedChanges.company",
      { violation: "CROSS_CORP_CHANGE_BLOCKED" },
    );
  }
  if (changesInput.articles && typeof changesInput.articles === "object") {
    assertSingleSourceMatchesTarget(
      extractExplicitIdentityFields(changesInput.articles),
      targetIdentity,
      "proposedChanges.articles",
      { violation: "CROSS_CORP_CHANGE_BLOCKED" },
    );
  }

  // Strict block if any proposed officer change row belongs to another corporation.
  const officers = Array.isArray(changesInput.officers) ? changesInput.officers : [];
  for (let i = 0; i < officers.length; i++) {
    const row = officers[i];
    if (row && typeof row === "object") {
      const rowId = extractExplicitIdentityFields(row, { includeName: false });
      const rowCompanyName = row.companyName || row.corpName || row.sangho || row["상호"] || null;
      if (rowCompanyName) rowId.companyName = rowCompanyName;
      if (hasAnyIdentityField(rowId)) {
        assertSingleSourceMatchesTarget(
          rowId,
          targetIdentity,
          `proposedChanges.officers[${i}]`,
          { violation: "CROSS_CORP_CHANGE_BLOCKED" },
        );
      }
    }
  }
  const shareholders = Array.isArray(changesInput.shareholders) ? changesInput.shareholders : [];
  for (let i = 0; i < shareholders.length; i++) {
    const row = shareholders[i];
    if (row && typeof row === "object") {
      const rowId = extractExplicitIdentityFields(row, { includeName: false });
      const rowCompanyName = row.companyName || row.corpName || row.sangho || row["상호"] || null;
      if (rowCompanyName) rowId.companyName = rowCompanyName;
      if (hasAnyIdentityField(rowId)) {
        assertSingleSourceMatchesTarget(
          rowId,
          targetIdentity,
          `proposedChanges.shareholders[${i}]`,
          { violation: "CROSS_CORP_CHANGE_BLOCKED" },
        );
      }
    }
  }

  return {
    present: true,
    asOfDate: normalizeDateIso(changesInput.asOfDate || changesInput.effectiveDate),
    sourceLabel: changesInput.sourceLabel || "검토 변경안",
    round: changesInput.round ? String(changesInput.round).trim() : null,
    configuredOrgans: Array.isArray(changesInput.configuredOrgans) ? changesInput.configuredOrgans : [],
    officers: officers.map((o) => ({
      name: String(o.name || "").trim(),
      position: normalizePosition(o.position),
      action: normalizeAction(o.action || "reappointment"),
      effectiveDate: normalizeDateIso(o.effectiveDate),
      newExpiryDate: normalizeDateIso(o.newExpiryDate),
      configuredOrgan: o.configuredOrgan || null,
      note: o.note || "",
    })),
    company: changesInput.company && typeof changesInput.company === "object" ? changesInput.company : {},
    shareholders,
    articles: changesInput.articles && typeof changesInput.articles === "object" ? changesInput.articles : {},
  };
}

function buildFieldRow({
  section,
  fieldKey,
  label,
  asOfDate,
  candidates = [], // [{ source, value, asOfDate, verified }]
  compareMode = "string",
  missingSeverity = "medium",
  mismatchSeverity = "high",
  requireOriginalMessage = null,
}) {
  const present = candidates.filter((c) => !isEmptyValue(c.value));
  const sources = [...new Set(present.map((c) => c.source))];
  const sourceAsOfDates = Object.fromEntries(present.map((c) => [c.source, c.asOfDate || null]));
  const distinctValues = [];
  for (const c of present) {
    if (!distinctValues.some((d) => valuesEqual(d.value, c.value, { mode: compareMode }))) {
      distinctValues.push(c);
    }
  }

  if (present.length === 0) {
    if (requireOriginalMessage) {
      return {
        section,
        fieldKey,
        label,
        asOfDate: null,
        sourceAsOfDates: {},
        sources: [],
        currentValue: null,
        valuesBySource: {},
        status: "user_confirmation_required",
        severity: missingSeverity,
        detail: requireOriginalMessage,
        userConfirmationRequired: true,
        confirmationPrompt: requireOriginalMessage,
      };
    }
    return {
      section,
      fieldKey,
      label,
      asOfDate: asOfDate || null,
      sourceAsOfDates: {},
      sources: [],
      currentValue: null,
      valuesBySource: {},
      status: "missing",
      severity: missingSeverity,
      detail: "제공된 모든 출처에서 값이 누락되었다.",
      userConfirmationRequired: true,
      confirmationPrompt: `${label} 값이 누락되었다. 원본 서류에서 확인한다.`,
    };
  }

  const valuesBySource = Object.fromEntries(present.map((c) => [c.source, c.value]));
  const effectiveAsOf = present.map((c) => c.asOfDate).filter(Boolean).sort().slice(-1)[0] || asOfDate || null;

  if (distinctValues.length > 1) {
    const summary = present.map((c) => `${c.source}=${Array.isArray(c.value) ? c.value.join(",") : c.value}`).join(" / ");
    return {
      section,
      fieldKey,
      label,
      asOfDate: effectiveAsOf,
      sourceAsOfDates,
      sources,
      currentValue: present[0].value,
      valuesBySource,
      status: "mismatch",
      severity: mismatchSeverity,
      detail: `출처 간 값 불일치: ${summary}`,
      userConfirmationRequired: true,
      confirmationPrompt: `${label} 출처 간 불일치(${summary}) — 원본 기준으로 확정 필요`,
    };
  }

  return {
    section,
    fieldKey,
    label,
    asOfDate: effectiveAsOf,
    sourceAsOfDates,
    sources,
    currentValue: present[0].value,
    valuesBySource,
    status: present.length >= 2 ? "matched" : "single_source_verified",
    severity: "info",
    detail: present.length >= 2 ? `${sources.join("·")} 일치` : `${sources[0]} 단일 출처 확인`,
    userConfirmationRequired: false,
    confirmationPrompt: null,
  };
}

function computeIdempotencyKey({ officeId, corpKey, asOfDate, targetMonth, round, fieldMatrix, officerExpiryList, beforeAfterTable }) {
  const canonical = {
    officeId,
    corpKey,
    asOfDate,
    targetMonth,
    round: round || null,
    fields: fieldMatrix.map((f) => [f.fieldKey, f.status, canonicalString(f.currentValue), f.sources.join("+")]),
    officers: officerExpiryList.map((o) => [o.position, o.name, o.effectiveExpiryDate, o.expiryBucket, (o.conflicts || []).map((c) => c.code).sort().join(",")]),
    changes: beforeAfterTable.map((b) => [b.section, b.fieldKey, canonicalString(b.beforeValue), canonicalString(b.afterValue), b.diffStatus]),
  };
  const digest = createHash("sha256").update(JSON.stringify(canonical)).digest("hex").slice(0, 24);
  return `cmp_${digest}`;
}

async function applyDeduplicationState({
  idempotencyKey,
  officeId,
  corpKey,
  asOfDate,
  targetMonth,
  round,
  stateless = false,
  stateDir = DEFAULT_STATE_DIR,
  nowFn = () => new Date().toISOString(),
}) {
  const nowIso = nowFn();
  if (stateless) {
    return {
      idempotencyKey,
      isDuplicateRun: false,
      status: "stateless",
      documentVersion: 1,
      runId: `run_${idempotencyKey.slice(4, 16)}`,
      firstRunAt: nowIso,
      lastRunAt: nowIso,
      runCount: 1,
    };
  }

  const safeOffice = officeId.replace(/[^A-Za-z0-9_-]/g, "_");
  const runsFile = path.join(stateDir, `runs-${safeOffice}.json`);
  await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
  let store = { officeId, runs: {} };
  try {
    const raw = await fs.readFile(runsFile, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.runs === "object") store = parsed;
  } catch {}

  const existing = store.runs[idempotencyKey];
  if (existing) {
    existing.runCount = (existing.runCount || 1) + 1;
    existing.lastRunAt = nowIso;
    await fs.writeFile(runsFile, JSON.stringify(store, null, 2), { mode: 0o600 });
    return {
      idempotencyKey,
      isDuplicateRun: true,
      status: "reused_existing",
      documentVersion: existing.documentVersion || 1,
      runId: existing.runId,
      firstRunAt: existing.firstRunAt,
      lastRunAt: existing.lastRunAt,
      runCount: existing.runCount,
    };
  }

  const scopeEntries = Object.values(store.runs).filter(
    (r) =>
      r.officeId === officeId &&
      r.corpKey === corpKey &&
      r.asOfDate === asOfDate &&
      r.targetMonth === targetMonth &&
      (r.round || null) === (round || null),
  );
  const maxVersion = scopeEntries.reduce((m, r) => Math.max(m, r.documentVersion || 1), 0);
  const documentVersion = maxVersion + 1;
  const previous = scopeEntries.sort((a, b) => (b.documentVersion || 0) - (a.documentVersion || 0))[0];
  const runId = `run_${idempotencyKey.slice(4, 14)}_v${documentVersion}`;

  store.runs[idempotencyKey] = {
    runId,
    idempotencyKey,
    officeId,
    corpKey,
    asOfDate,
    targetMonth,
    round: round || null,
    documentVersion,
    firstRunAt: nowIso,
    lastRunAt: nowIso,
    runCount: 1,
  };
  await fs.writeFile(runsFile, JSON.stringify(store, null, 2), { mode: 0o600 });

  return {
    idempotencyKey,
    isDuplicateRun: false,
    status: documentVersion > 1 ? "superseded_new_version" : "created",
    documentVersion,
    ...(previous ? { previousIdempotencyKey: previous.idempotencyKey } : {}),
    runId,
    firstRunAt: nowIso,
    lastRunAt: nowIso,
    runCount: 1,
  };
}

export async function compareCorporation(input = {}, options = {}) {
  const asOfDate = normalizeDateIso(options.asOfDate || input.asOfDate) || new Date().toISOString().slice(0, 10);
  const targetMonth = String(options.month || input.targetMonth || asOfDate.slice(0, 7)).slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
    throw new ColawCorpCompareError("COLAW_BAD_ARG", `--month 는 YYYY-MM 형식이어야 한다: ${targetMonth}`);
  }
  const round = String(options.round || input.round || input.proposedChanges?.round || "").trim() || null;

  // Merge CLI/caller overrides into effective bundle BEFORE office isolation & corp selection
  const effectiveBundle = {
    ...input,
    ...(options.colaw !== undefined ? { colaw: options.colaw } : {}),
    ...(options.registry !== undefined ? { registry: options.registry } : {}),
    ...(options.officers !== undefined ? { officers: options.officers } : {}),
    ...(options.shareholders !== undefined ? { shareholders: options.shareholders } : {}),
    ...(options.articles !== undefined ? { articles: options.articles } : {}),
    ...(options.changes !== undefined ? { proposedChanges: options.changes } : {}),
  };

  // Step 1: Recursive office isolation + corporation selection (fail-closed, BEFORE any diff or state write)
  const selection = selectCorporation(effectiveBundle, {
    officeId: options.officeId || effectiveBundle.officeId,
    corpKey: options.corpKey,
    corpRegNo: options.corpRegNo,
    clientSeq: options.clientSeq,
    companyName: options.companyName,
    strict: true,
  });
  const targetIdentity = selection.selected;
  const targetOfficeId = targetIdentity.officeId;
  const multiCorpOffice = selection.otherCorporationsInOffice.length > 0;

  // Step 2: Adapt all sources with strict nested isolation guards (BEFORE any diff or state write)
  const colaw = adaptColawClient(effectiveBundle.colaw, targetIdentity, asOfDate, { multiCorpOffice });
  const registry = adaptRegistry(effectiveBundle.registry, targetIdentity, asOfDate, { multiCorpOffice });
  const officersSrc = adaptOfficers(effectiveBundle.officers, targetIdentity, { multiCorpOffice });
  const shareholders = adaptShareholders(effectiveBundle.shareholders, targetIdentity, asOfDate, { multiCorpOffice });
  const articles = adaptArticles(effectiveBundle.articles, targetIdentity, asOfDate, { multiCorpOffice });
  const proposedChanges = adaptProposedChanges(effectiveBundle.proposedChanges, targetIdentity, { multiCorpOffice });

  const blockedForeignRecords = [
    ...colaw.blockedForeignRecords,
    ...officersSrc.blockedForeignRecords,
    ...shareholders.blockedForeignRecords,
  ];

  // Enrich identity from adapted verified sources
  const companyName = targetIdentity.companyName || registry.company.name || colaw.data.companyName || null;
  const corpRegNo = targetIdentity.corpRegNo || registry.meta.corpRegNo || colaw.data.corpRegNo || null;
  const businessNumber = targetIdentity.businessNumber || colaw.data.businessNumber || null;
  const clientSeq = targetIdentity.clientSeq || colaw.data.clientSeq || null;
  const corpKey = makeCorpKey({ corpKey: targetIdentity.corpKey, corpRegNo, businessNumber, companyName });

  const warnings = [];
  const userConfirmations = [];
  let confirmIdx = 1;
  const pushConfirm = ({ section, code, severity = "medium", label, prompt }) => {
    const id = `UC-${String(confirmIdx++).padStart(2, "0")}`;
    userConfirmations.push({ id, section, code, severity, label, prompt });
    return id;
  };

  if (blockedForeignRecords.length > 0) {
    warnings.push({
      code: "CROSS_CORP_MIXING_BLOCKED",
      severity: "high",
      count: blockedForeignRecords.length,
      message: `한 사무소 내 타 법인 행 ${blockedForeignRecords.length}건이 혼입되어 대조표·만료목록·주주명부에서 자동 격리 제외했다.`,
    });
  }

  if (registry.staleDays !== null && registry.staleDays > STALE_REGISTRY_DAYS) {
    warnings.push({
      code: "STALE_REGISTRY_DATA",
      severity: "medium",
      ageDays: registry.staleDays,
      message: `법인등기부 기준일(${registry.asOfDate})로부터 ${registry.staleDays}일이 경과했다. 최신 등기사항증명서 대조를 권장한다.`,
    });
  }

  if (shareholders.staleDays !== null && shareholders.staleDays > STALE_SHAREHOLDER_DAYS) {
    warnings.push({
      code: "STALE_SHAREHOLDER_REGISTER",
      severity: "medium",
      ageDays: shareholders.staleDays,
      message: `주주명부 기준일(${shareholders.asOfDate})로부터 ${shareholders.staleDays}일이 경과했다. 변동 내역을 확인한다.`,
    });
  }

  // Step 3: Build fieldMatrix — Company section
  const fieldMatrix = [];
  const companyFieldSpecs = [
    {
      fieldKey: "company.name",
      label: "상호",
      compareMode: "companyName",
      candidates: [
        { source: "colaw", value: colaw.data.companyName, asOfDate: colaw.asOfDate },
        { source: "registry", value: registry.company.name, asOfDate: registry.asOfDate },
      ],
    },
    {
      fieldKey: "company.corpRegNo",
      label: "법인등록번호",
      compareMode: "corpRegNo",
      candidates: [
        { source: "colaw", value: colaw.data.corpRegNo, asOfDate: colaw.asOfDate },
        { source: "registry", value: registry.meta.corpRegNo, asOfDate: registry.asOfDate },
      ],
    },
    {
      fieldKey: "company.businessNumber",
      label: "사업자등록번호",
      compareMode: "businessNumber",
      missingSeverity: "low",
      candidates: [
        { source: "colaw", value: colaw.data.businessNumber, asOfDate: colaw.asOfDate },
      ],
    },
    {
      fieldKey: "company.headOffice",
      label: "본점 주소",
      compareMode: "address",
      candidates: [
        { source: "colaw", value: colaw.data.headOffice, asOfDate: colaw.asOfDate },
        { source: "registry", value: registry.company.headOffice, asOfDate: registry.asOfDate },
        { source: "articles", value: articles.data.headOfficeClause, asOfDate: articles.asOfDate },
      ],
    },
    {
      fieldKey: "company.jurisdiction",
      label: "관할등기소",
      missingSeverity: "low",
      candidates: [
        { source: "colaw", value: colaw.data.jurisdiction, asOfDate: colaw.asOfDate },
        { source: "registry", value: registry.meta.jurisdiction, asOfDate: registry.asOfDate },
      ],
    },
    {
      fieldKey: "company.capital",
      label: "자본금",
      compareMode: "number",
      candidates: [
        { source: "colaw", value: colaw.data.capital, asOfDate: colaw.asOfDate },
        { source: "registry", value: registry.company.capital, asOfDate: registry.asOfDate },
      ],
    },
    {
      fieldKey: "company.parValue",
      label: "1주의 금액",
      compareMode: "number",
      candidates: [
        { source: "registry", value: registry.company.parValue, asOfDate: registry.asOfDate },
        { source: "articles", value: articles.data.parValue, asOfDate: articles.asOfDate },
      ],
    },
    {
      fieldKey: "company.authorizedShares",
      label: "발행예정주식총수",
      compareMode: "number",
      candidates: [
        { source: "registry", value: registry.company.authorizedShares, asOfDate: registry.asOfDate },
        { source: "articles", value: articles.data.authorizedShares, asOfDate: articles.asOfDate },
      ],
    },
    {
      fieldKey: "company.issuedShares",
      label: "발행주식총수",
      compareMode: "number",
      candidates: [
        { source: "registry", value: registry.company.issuedShares, asOfDate: registry.asOfDate },
        { source: "shareholders", value: shareholders.present ? shareholders.totalShares : null, asOfDate: shareholders.asOfDate },
      ],
    },
    {
      fieldKey: "company.noticeMethod",
      label: "공고방법",
      candidates: [
        { source: "registry", value: registry.company.noticeMethod, asOfDate: registry.asOfDate },
        { source: "articles", value: articles.data.noticeMethod, asOfDate: articles.asOfDate },
      ],
    },
    {
      fieldKey: "company.establishedDate",
      label: "설립연월일",
      compareMode: "date",
      missingSeverity: "low",
      candidates: [
        { source: "colaw", value: colaw.data.establishedDate, asOfDate: colaw.asOfDate },
        { source: "registry", value: registry.company.establishedDate, asOfDate: registry.asOfDate },
      ],
    },
    {
      fieldKey: "company.purposes",
      label: "사업 목적",
      compareMode: "array",
      candidates: [
        { source: "registry", value: registry.company.purposes, asOfDate: registry.asOfDate },
        { source: "articles", value: articles.data.purposes, asOfDate: articles.asOfDate },
      ],
    },
  ];

  for (const spec of companyFieldSpecs) {
    const row = buildFieldRow({ section: "company", asOfDate, ...spec });
    fieldMatrix.push(row);
    if (row.status === "mismatch") {
      warnings.push({ code: `MISMATCH_${spec.fieldKey.toUpperCase().replace(".", "_")}`, severity: row.severity, message: row.detail });
      pushConfirm({ section: "company", code: "FIELD_MISMATCH", severity: row.severity, label: row.label, prompt: row.confirmationPrompt });
    } else if (row.userConfirmationRequired) {
      pushConfirm({ section: "company", code: "FIELD_MISSING", severity: row.severity, label: row.label, prompt: row.confirmationPrompt });
    }
  }

  if (registry.company.dissolution) {
    warnings.push({
      code: "CORP_DISSOLUTION_RECORD",
      severity: "critical",
      message: `등기부상 해산·청산·파산 기록(${registry.company.dissolution})이 확인되었다.`,
    });
    pushConfirm({
      section: "company",
      code: "DISSOLUTION_CHECK",
      severity: "critical",
      label: "해산·청산 기록",
      prompt: `등기부에 해산·청산 기록(${registry.company.dissolution})이 있으므로 진행 가능 여부를 사용자 확인한다.`,
    });
  }

  // Step 4: Officers reconciliation & expiry list
  const directorTermYears = Number(options.directorTermYears ?? input.directorTermYears ?? articles.data.directorTermYears ?? 3);
  const fiscalMonth = Number(options.fiscalMonth ?? input.fiscalMonth ?? articles.data.fiscalMonth ?? colaw.data.fiscalMonth ?? 12);
  const agmDate = normalizeDateIso(options.agmDate || input.agmDate);

  const regMap = new Map();
  const regByName = new Map();
  for (const ro of registry.officers) {
    const k = officerMatchKey(ro.name, ro.position);
    regMap.set(k, ro);
    const nk = normalizeName(ro.name);
    if (!regByName.has(nk)) regByName.set(nk, []);
    regByName.get(nk).push(ro);
  }

  // Detect conflicting duplicate rows in officersSrc
  const colawMap = new Map();
  const duplicateConflicts = new Map();
  for (const co of officersSrc.records) {
    const k = officerMatchKey(co.name, co.position);
    const prev = colawMap.get(k);
    if (prev) {
      if (
        prev.expiryDate !== co.expiryDate ||
        prev.appointedDate !== co.appointedDate ||
        prev.reappointedDate !== co.reappointedDate ||
        prev.active !== co.active
      ) {
        duplicateConflicts.set(k, {
          code: "CONFLICTING_DUPLICATE_OFFICER_ROW",
          severity: "high",
          message: `코로 임원 목록에 동일인·동일직위(${co.position} ${co.name})의 상충하는 중복 행이 존재한다(만료일 ${prev.expiryDate || "없음"} vs ${co.expiryDate || "없음"}).`,
        });
      }
      // Keep the earlier expiry date conservatively
      if (co.expiryDate && (!prev.expiryDate || co.expiryDate < prev.expiryDate)) {
        colawMap.set(k, co);
      }
    } else {
      colawMap.set(k, co);
    }
  }

  const allOfficerKeys = new Set([...colawMap.keys(), ...regMap.keys()]);
  const capital = registry.company.capital ?? colaw.data.capital ?? null;
  const activeDirectorCount = [...allOfficerKeys].filter((k) => {
    const r = regMap.get(k);
    const c = colawMap.get(k);
    const pos = r?.position || c?.position || "";
    const isAct = r ? r.active : Boolean(c?.active);
    return isAct && isDirectorPosition(pos);
  }).length;
  const hasBoardOfDirectors =
    typeof articles.data.hasBoardOfDirectors === "boolean"
      ? articles.data.hasBoardOfDirectors
      : capital === null
        ? activeDirectorCount >= 3
        : capital >= 1000000000 || activeDirectorCount >= 3;

  let officerExpiryList = [];
  for (const key of allOfficerKeys) {
    const co = colawMap.get(key) || null;
    const ro = regMap.get(key) || null;
    const name = ro?.name || co?.name || "";
    const position = ro?.position || co?.position || "이사";
    const conflicts = [];

    if (duplicateConflicts.has(key)) {
      conflicts.push(duplicateConflicts.get(key));
    }

    const sameNameReg = regByName.get(normalizeName(name)) || [];
    const inactiveRegMatch =
      (ro && !ro.active ? ro : null) ||
      (!ro && co?.active ? sameNameReg.find((x) => !x.active && !sameNameReg.some((y) => y.active && y.position === co.position)) : null);

    if (co && co.active && inactiveRegMatch) {
      conflicts.push({
        code: "CANCELLED_OFFICER_REINTRODUCED",
        severity: "high",
        message: `등기부상 말소·퇴임(${inactiveRegMatch.resignedDate || "말소"})된 임원(${position} ${name})이 코로 현행 목록에 재유입되었다.`,
      });
      officerExpiryList.push({
        name,
        position,
        sourceMatch: "reintroduced_cancelled",
        active: false,
        cancelledReintroduced: true,
        manualReviewRequired: true,
        appointedDate: inactiveRegMatch.appointedDate || co.appointedDate || null,
        reappointedDate: inactiveRegMatch.reappointedDate || co.reappointedDate || null,
        resignedDate: inactiveRegMatch.resignedDate || null,
        colawExpiryDate: co.expiryDate || null,
        registryExpiryDate: null,
        effectiveExpiryDate: null,
        expiryBucket: "inactive",
        registrationDeadline: null,
        overdueDays: 0,
        fineRisk: { level: "none", reason: "등기부상 말소·퇴임 임원(코로 목록 정리 대상)" },
        conflicts,
      });
      continue;
    }

    if (ro && !ro.active && !co) continue;

    const appointedDate = ro?.appointedDate || co?.appointedDate || null;
    const reappointedDate = ro?.reappointedDate || co?.reappointedDate || null;
    const statutory = calculateStatutoryExpiry({
      position,
      appointedDate,
      reappointedDate,
      directorTermYears,
      fiscalMonth,
      agmDate,
    });
    const registryExpiryDate = statutory.statutoryExpiryDate || ro?.estimatedExpiryDate || null;
    const colawExpiryDate = co?.expiryDate || null;

    if (registry.present && ro && !co) {
      conflicts.push({
        code: "REGISTRY_ONLY_OFFICER",
        severity: "medium",
        message: `등기부 현행 임원(${position} ${name})이 코로 임기목록에 누락되어 있다.`,
      });
    } else if (registry.present && co && !ro) {
      conflicts.push({
        code: "COLAW_ONLY_OFFICER",
        severity: "medium",
        message: `코로 임기목록 임원(${position} ${name})이 등기부 임원란에서 확인되지 않는다.`,
      });
    }
    if (colawExpiryDate && registryExpiryDate && colawExpiryDate !== registryExpiryDate) {
      conflicts.push({
        code: "COLAW_REGISTRY_EXPIRY_MISMATCH",
        severity: "high",
        colawExpiryDate,
        registryExpiryDate,
        message: `코로 만료일(${colawExpiryDate})과 등기부 법정 만료일(${registryExpiryDate})이 불일치한다(보수적으로 이른 날짜 채택).`,
      });
    }

    let effectiveExpiryDate = null;
    if (colawExpiryDate && registryExpiryDate) {
      effectiveExpiryDate = colawExpiryDate <= registryExpiryDate ? colawExpiryDate : registryExpiryDate;
    } else {
      effectiveExpiryDate = registryExpiryDate || colawExpiryDate || null;
    }

    if (!effectiveExpiryDate) {
      conflicts.push({
        code: "MISSING_TERM_DATA",
        severity: "medium",
        message: `${position} ${name}: 취임일·중임일·만료일이 모두 누락되어 법정 만료일을 산정할 수 없다.`,
      });
    }

    officerExpiryList.push({
      name,
      position,
      sourceMatch: co && ro ? "both" : ro ? "registry_only" : "colaw_only",
      active: true,
      cancelledReintroduced: false,
      manualReviewRequired: conflicts.length > 0,
      appointedDate,
      reappointedDate,
      resignedDate: null,
      colawExpiryDate,
      registryExpiryDate,
      effectiveExpiryDate,
      statutoryBasis: statutory.basis,
      conflicts,
    });
  }

  // Detect CEO vs Director term conflict for the same person
  const byName = new Map();
  for (const o of officerExpiryList) {
    if (!o.active) continue;
    const nk = normalizeName(o.name);
    if (!byName.has(nk)) byName.set(nk, []);
    byName.get(nk).push(o);
  }
  for (const group of byName.values()) {
    const ceos = group.filter((o) => isCeoPosition(o.position));
    const dirs = group.filter((o) => isDirectorPosition(o.position) && !isCeoPosition(o.position));
    if (!ceos.length || !dirs.length) continue;
    const dirExp = dirs.map((d) => d.effectiveExpiryDate).filter(Boolean).sort()[0] || null;
    for (const ceo of ceos) {
      if (ceo.effectiveExpiryDate && dirExp && ceo.effectiveExpiryDate !== dirExp) {
        const capped = ceo.effectiveExpiryDate > dirExp ? dirExp : ceo.effectiveExpiryDate;
        const c = {
          code: "CEO_DIRECTOR_TERM_CONFLICT",
          severity: "high",
          ceoExpiryDate: ceo.effectiveExpiryDate,
          directorExpiryDate: dirExp,
          message: `${ceo.name}: 대표이사 만료일(${ceo.effectiveExpiryDate})과 사내이사 만료일(${dirExp})이 충돌한다(이른 기준일 ${capped} 적용).`,
        };
        ceo.conflicts.push(c);
        ceo.effectiveExpiryDate = capped;
        ceo.manualReviewRequired = true;
        for (const d of dirs) {
          d.conflicts.push({ ...c });
          d.manualReviewRequired = true;
        }
      }
    }
  }

  // Compute final expiry bucket / deadline / fineRisk for active officers
  officerExpiryList = officerExpiryList.map((o) => {
    if (!o.active) return o;
    const expiryBucket = classifyExpiryBucket({ expiryDate: o.effectiveExpiryDate, asOfDate, targetMonth, active: true });
    const daysUntilExpiry = o.effectiveExpiryDate ? diffDaysIso(asOfDate, o.effectiveExpiryDate) : null;
    const registrationDeadline = o.effectiveExpiryDate ? calculateRegistrationDeadline(o.effectiveExpiryDate) : null;
    const daysUntilRegistrationDeadline = registrationDeadline ? diffDaysIso(asOfDate, registrationDeadline) : null;
    const overdueDays = daysUntilRegistrationDeadline !== null && daysUntilRegistrationDeadline < 0 ? Math.abs(daysUntilRegistrationDeadline) : 0;
    const fineRisk = assessFineRisk({
      bucket: expiryBucket,
      daysUntilExpiry,
      daysUntilRegistrationDeadline,
      overdueDays,
      conflicts: o.conflicts,
    });
    return {
      ...o,
      expiryBucket,
      daysUntilExpiry,
      registrationDeadline,
      daysUntilRegistrationDeadline,
      overdueDays,
      fineRisk,
    };
  });

  officerExpiryList.sort((a, b) => {
    const pa = BUCKET_PRIORITY[a.expiryBucket] ?? 99;
    const pb = BUCKET_PRIORITY[b.expiryBucket] ?? 99;
    if (pa !== pb) return pa - pb;
    const da = a.effectiveExpiryDate || "9999-12-31";
    const db = b.effectiveExpiryDate || "9999-12-31";
    if (da !== db) return da.localeCompare(db);
    return `${a.name}:${a.position}`.localeCompare(`${b.name}:${b.position}`, "ko");
  });

  // Add officers to fieldMatrix & collect warnings/confirmations
  if (!officerExpiryList.length) {
    const row = buildFieldRow({
      section: "officers",
      fieldKey: "officers.list",
      label: "임원 목록",
      asOfDate,
      candidates: [],
      requireOriginalMessage: "임원 목록 원본(등기부 임원란 또는 코로 임원목록)이 없다. 사용자 확인 필요.",
    });
    fieldMatrix.push(row);
    pushConfirm({ section: "officers", code: "MISSING_OFFICERS_SOURCE", severity: "high", label: "임원 목록", prompt: row.confirmationPrompt });
  } else {
    for (const o of officerExpiryList) {
      const sources = [];
      if (o.sourceMatch === "both") sources.push("colaw_officers", "registry");
      else if (o.sourceMatch === "registry_only") sources.push("registry");
      else if (o.sourceMatch === "colaw_only") sources.push("colaw_officers");
      else if (o.cancelledReintroduced) sources.push("colaw_officers", "registry");

      const hasMismatch = o.conflicts.some((c) =>
        ["COLAW_REGISTRY_EXPIRY_MISMATCH", "CEO_DIRECTOR_TERM_CONFLICT", "CANCELLED_OFFICER_REINTRODUCED", "CONFLICTING_DUPLICATE_OFFICER_ROW"].includes(c.code),
      );
      const isMissing = o.expiryBucket === "missing_data" || o.sourceMatch === "registry_only" || o.sourceMatch === "colaw_only";
      const status = hasMismatch ? "mismatch" : isMissing ? "missing" : sources.length >= 2 ? "matched" : "single_source_verified";
      const detail = o.conflicts.length
        ? o.conflicts.map((c) => `${c.code}: ${c.message}`).join(" | ")
        : `${o.expiryBucket} (유효만료 ${o.effectiveExpiryDate || "-"}, 등기기한 ${o.registrationDeadline || "-"})`;

      fieldMatrix.push({
        section: "officers",
        fieldKey: `officers.${o.position}.${o.name}`,
        label: `임원(${o.position} ${o.name})`,
        asOfDate: o.effectiveExpiryDate || asOfDate,
        sourceAsOfDates: {
          ...(officersSrc.present ? { colaw_officers: officersSrc.asOfDate } : {}),
          ...(registry.present ? { registry: registry.asOfDate } : {}),
        },
        sources,
        currentValue: o.effectiveExpiryDate ? `만료 ${o.effectiveExpiryDate} (${o.expiryBucket})` : o.cancelledReintroduced ? "등기부 말소/퇴임" : "임기 정보 누락",
        valuesBySource: {
          ...(o.colawExpiryDate ? { colaw_officers: o.colawExpiryDate } : {}),
          ...(o.registryExpiryDate ? { registry: o.registryExpiryDate } : {}),
        },
        status,
        severity: hasMismatch ? "high" : isMissing ? "medium" : "info",
        detail,
        userConfirmationRequired: o.manualReviewRequired || o.expiryBucket === "missing_data",
        confirmationPrompt: o.manualReviewRequired || o.expiryBucket === "missing_data"
          ? `${o.position} ${o.name}: ${o.conflicts.map((c) => c.message).join(" ")}`
          : null,
      });

      for (const c of o.conflicts) {
        warnings.push({ code: c.code, severity: c.severity, officer: `${o.position} ${o.name}`, message: c.message });
        pushConfirm({
          section: "officers",
          code: c.code,
          severity: c.severity,
          label: `${o.position} ${o.name}`,
          prompt: c.message,
        });
      }
    }
  }

  // Capital >= 1B governance check
  if (capital !== null && capital >= 1000000000) {
    const dirs = officerExpiryList.filter((o) => o.active && isDirectorPosition(o.position));
    const auds = officerExpiryList.filter((o) => o.active && isAuditorPosition(o.position));
    if (dirs.length < 3 || auds.length < 1) {
      const msg = `자본금 10억 원 이상(${capital.toLocaleString("en-US")}원) 법인이다(현행 이사 ${dirs.length}명, 감사 ${auds.length}명). 상법상 이사 3인·감사 1인 이상 요건을 확인한다.`;
      warnings.push({ code: "CAPITAL_1B_GOVERNANCE_CHECK", severity: "high", message: msg });
      pushConfirm({ section: "officers", code: "CAPITAL_1B_GOVERNANCE_CHECK", severity: "high", label: "지배구조 요건", prompt: msg });
    }
  }

  // Step 5: Shareholders section (NEVER guess when original missing)
  if (!shareholders.present) {
    const reason = shareholders.providedButUnverified
      ? "주주명부가 원본 미확인(초안) 상태로 제공되었다. 주주 구성·지분율을 추정하지 않고 원본 제출·사용자 확인으로 남긴다."
      : "주주명부 원본이 제공되지 않았다. 주주 구성·지분율을 추정하지 않고 사용자 확인으로 남긴다.";
    for (const [fk, lbl] of [
      ["shareholders.register", "주주명부 원본"],
      ["shareholders.totalShares", "주주 총 보유주식수"],
      ["shareholders.majorHolders", "주주 구성·지분율"],
    ]) {
      fieldMatrix.push(buildFieldRow({
        section: "shareholders",
        fieldKey: fk,
        label: lbl,
        candidates: [],
        missingSeverity: "high",
        requireOriginalMessage: reason,
      }));
    }
    pushConfirm({
      section: "shareholders",
      code: "SHAREHOLDERS_ORIGINAL_MISSING",
      severity: "high",
      label: "주주명부 원본",
      prompt: reason,
    });
  } else {
    const ratioSum = shareholders.shareholders.reduce((acc, s) => acc + (s.ratioPercent ?? 0), 0);
    const hasRatios = shareholders.shareholders.some((s) => s.ratioPercent != null);
    const missingIdHolders = shareholders.shareholders.filter((s) => !s.hasIdentifier);

    const totalSharesRow = buildFieldRow({
      section: "shareholders",
      fieldKey: "shareholders.totalShares",
      label: "주주 총 보유주식수",
      asOfDate: shareholders.asOfDate,
      compareMode: "number",
      candidates: [
        { source: "shareholders", value: shareholders.computedTotalShares ?? shareholders.declaredTotalShares, asOfDate: shareholders.asOfDate },
        { source: "registry", value: registry.company.issuedShares, asOfDate: registry.asOfDate },
      ],
    });
    fieldMatrix.push(totalSharesRow);
    if (totalSharesRow.status === "mismatch") {
      warnings.push({ code: "SHAREHOLDER_TOTAL_SHARES_MISMATCH", severity: "high", message: totalSharesRow.detail });
      pushConfirm({ section: "shareholders", code: "SHAREHOLDER_TOTAL_SHARES_MISMATCH", severity: "high", label: "주주 총 보유주식수", prompt: totalSharesRow.confirmationPrompt });
    }

    if (hasRatios && Math.abs(ratioSum - 100) > 0.01) {
      const msg = `주주 지분율 합계가 ${ratioSum.toFixed(2)}%로 100%와 불일치한다.`;
      fieldMatrix.push({
        section: "shareholders",
        fieldKey: "shareholders.ratioSum",
        label: "지분율 합계",
        asOfDate: shareholders.asOfDate,
        sourceAsOfDates: { shareholders: shareholders.asOfDate },
        sources: ["shareholders"],
        currentValue: `${ratioSum.toFixed(2)}%`,
        valuesBySource: { shareholders: `${ratioSum.toFixed(2)}%` },
        status: "mismatch",
        severity: "high",
        detail: msg,
        userConfirmationRequired: true,
        confirmationPrompt: msg,
      });
      warnings.push({ code: "SHAREHOLDER_RATIO_SUM_MISMATCH", severity: "high", message: msg });
      pushConfirm({ section: "shareholders", code: "SHAREHOLDER_RATIO_SUM_MISMATCH", severity: "high", label: "지분율 합계", prompt: msg });
    } else if (hasRatios) {
      fieldMatrix.push({
        section: "shareholders",
        fieldKey: "shareholders.ratioSum",
        label: "지분율 합계",
        asOfDate: shareholders.asOfDate,
        sourceAsOfDates: { shareholders: shareholders.asOfDate },
        sources: ["shareholders"],
        currentValue: "100.00%",
        valuesBySource: { shareholders: "100.00%" },
        status: "single_source_verified",
        severity: "info",
        detail: "주주명부 원본 지분율 합계 100% 확인",
        userConfirmationRequired: false,
        confirmationPrompt: null,
      });
    }

    fieldMatrix.push({
      section: "shareholders",
      fieldKey: "shareholders.majorHolders",
      label: "주주 구성(명수/주식수)",
      asOfDate: shareholders.asOfDate,
      sourceAsOfDates: { shareholders: shareholders.asOfDate },
      sources: ["shareholders"],
      currentValue: `${shareholders.shareholders.length}명 (${shareholders.shareholders.map((s) => `${s.name} ${s.shares ?? "?"}주`).join(", ")})`,
      valuesBySource: { shareholders: shareholders.shareholders.map((s) => `${s.name}:${s.shares ?? "?"}주`) },
      status: missingIdHolders.length ? "user_confirmation_required" : "single_source_verified",
      severity: missingIdHolders.length ? "medium" : "info",
      detail: missingIdHolders.length
        ? `식별정보 미확인 주주 ${missingIdHolders.length}명(${missingIdHolders.map((s) => s.name).join(", ")}) — 로컬 보안 경로에서 확인`
        : "주주명부 원본 기준 확인(민감정보 미포함)",
      userConfirmationRequired: missingIdHolders.length > 0,
      confirmationPrompt: missingIdHolders.length
        ? `식별정보 미확인 주주(${missingIdHolders.map((s) => s.name).join(", ")})를 의뢰인 원본에서 확인한다.`
        : null,
    });
    if (missingIdHolders.length) {
      pushConfirm({
        section: "shareholders",
        code: "SHAREHOLDER_ID_MISSING",
        severity: "medium",
        label: "주주 식별정보",
        prompt: `식별정보 미확인 주주(${missingIdHolders.map((s) => s.name).join(", ")})를 로컬 원본에서 확인한다.`,
      });
    }
  }

  // Step 6: Articles of incorporation section (NEVER guess when original missing)
  if (!articles.present) {
    const reason = articles.providedButUnverified
      ? "정관이 원본 미확인(초안) 상태다. 결산월·임기단축·서면결의·소집통지 조항을 추정하지 않고 사용자 확인으로 남긴다."
      : "정관 원본이 제공되지 않았다. 결산월·이사 임기(단축/연장)·이사회 설치·소집통지기간·서면결의 허용 여부를 추정하지 않고 사용자 확인으로 남긴다.";
    for (const [fk, lbl] of [
      ["articles.fiscalMonth", "정관 결산월"],
      ["articles.directorTermYears", "정관 이사 임기·연장 조항"],
      ["articles.hasBoardOfDirectors", "정관 이사회 설치 여부"],
      ["articles.noticeDaysGeneral", "정관 소집통지기간"],
      ["articles.writtenResolutionAllowed", "정관 서면결의 허용 여부"],
    ]) {
      fieldMatrix.push(buildFieldRow({
        section: "articles",
        fieldKey: fk,
        label: lbl,
        candidates: [],
        missingSeverity: "high",
        requireOriginalMessage: reason,
      }));
    }
    pushConfirm({
      section: "articles",
      code: "ARTICLES_ORIGINAL_MISSING",
      severity: "high",
      label: "정관 원본",
      prompt: reason,
    });
  } else {
    const artSpecs = [
      { fieldKey: "articles.fiscalMonth", label: "정관 결산월", value: articles.data.fiscalMonth != null ? `${articles.data.fiscalMonth}월` : null },
      {
        fieldKey: "articles.directorTermYears",
        label: "정관 이사 임기·연장 조항",
        value: articles.data.directorTermYears != null
          ? `${articles.data.directorTermYears}년${articles.data.directorTermExtendedToAgm === true ? " (정기주총 종결시 연장)" : articles.data.directorTermExtendedToAgm === false ? " (연장 없음)" : ""}`
          : null,
      },
      { fieldKey: "articles.auditorRule", label: "정관 감사 선임·임기 규칙", value: articles.data.auditorRule },
      {
        fieldKey: "articles.hasBoardOfDirectors",
        label: "정관 이사회 설치 여부",
        value: articles.data.hasBoardOfDirectors != null ? (articles.data.hasBoardOfDirectors ? "설치" : "미설치(소규모 특례)") : null,
      },
      { fieldKey: "articles.noticeDaysGeneral", label: "정관 소집통지기간", value: articles.data.noticeDaysGeneral != null ? `${articles.data.noticeDaysGeneral}일 전` : null },
      {
        fieldKey: "articles.writtenResolutionAllowed",
        label: "정관 서면결의 허용 여부",
        value: articles.data.writtenResolutionAllowed != null ? (articles.data.writtenResolutionAllowed ? "허용" : "불허") : null,
      },
    ];
    for (const s of artSpecs) {
      const row = buildFieldRow({
        section: "articles",
        fieldKey: s.fieldKey,
        label: s.label,
        asOfDate: articles.asOfDate,
        candidates: [{ source: "articles", value: s.value, asOfDate: articles.asOfDate }],
        missingSeverity: "medium",
        requireOriginalMessage: `정관 원본에 ${s.label} 조항이 확인되지 않았다. 사용자 확인 필요.`,
      });
      fieldMatrix.push(row);
      if (row.userConfirmationRequired) {
        pushConfirm({ section: "articles", code: "ARTICLE_CLAUSE_MISSING", severity: "medium", label: s.label, prompt: row.confirmationPrompt });
      }
    }

    // Cross-check board governance with capital >= 1B
    if (capital !== null && capital >= 1000000000 && articles.data.hasBoardOfDirectors === false) {
      const msg = "자본금 10억 원 이상 법인이나 정관에 이사회 미설치(소규모 특례)로 기재되어 있다. 상법 제383조·제390조와 충돌하므로 확인 필요.";
      warnings.push({ code: "ARTICLES_BOARD_CAPITAL_CONFLICT", severity: "high", message: msg });
      pushConfirm({ section: "articles", code: "ARTICLES_BOARD_CAPITAL_CONFLICT", severity: "high", label: "이사회 설치 충돌", prompt: msg });
    }
  }

  // Step 7: Build beforeAfterTable & organMismatches
  const beforeAfterTable = [];
  const organMismatches = [];

  if (proposedChanges.present) {
    // Officer changes
    for (const chg of proposedChanges.officers) {
      const k = officerMatchKey(chg.name, chg.position);
      const existing = officerExpiryList.find((o) => officerMatchKey(o.name, o.position) === k) || null;
      const beforeVerified = Boolean(existing && (registry.present || officersSrc.present) && !existing.cancelledReintroduced);
      const requiredOrgan = deriveRequiredOrgan({
        changeSection: "officers",
        position: chg.position,
        action: chg.action,
        hasBoardOfDirectors,
      });

      if (chg.configuredOrgan && !organsCompatible(requiredOrgan, chg.configuredOrgan)) {
        const msg = `${chg.position} ${chg.name} (${chg.action}): 필요 의결기관(${requiredOrgan})과 지정 의결기관(${chg.configuredOrgan})이 불일치한다.`;
        organMismatches.push({ officer: `${chg.position} ${chg.name}`, requiredOrgan, configuredOrgan: chg.configuredOrgan, message: msg });
        warnings.push({ code: "ORGAN_MISMATCH", severity: "high", message: msg });
        pushConfirm({ section: "changes", code: "ORGAN_MISMATCH", severity: "high", label: `${chg.position} ${chg.name} 의결기관`, prompt: msg });
      }

      const beforeVal = existing
        ? existing.cancelledReintroduced
          ? `말소/퇴임(${existing.resignedDate || "일자미상"})`
          : `만료 ${existing.effectiveExpiryDate || "미상"} (${existing.position})`
        : chg.action === "appointment"
          ? "신규 선임(등기부 미등재)"
          : null;
      const afterVal = chg.newExpiryDate
        ? `${chg.action} → 만료예정 ${chg.newExpiryDate}`
        : `${chg.action}${chg.effectiveDate ? ` (효력일 ${chg.effectiveDate})` : ""}`;

      let diffStatus = "changed";
      let needsConfirm = false;
      if (existing?.cancelledReintroduced && chg.action === "reappointment") {
        diffStatus = "conflict_with_before";
        needsConfirm = true;
      } else if (existing?.conflicts?.some((c) => ["COLAW_REGISTRY_EXPIRY_MISMATCH", "CEO_DIRECTOR_TERM_CONFLICT", "CONFLICTING_DUPLICATE_OFFICER_ROW"].includes(c.code))) {
        diffStatus = "conflict_with_before";
        needsConfirm = true;
      } else if (!beforeVerified && chg.action !== "appointment") {
        diffStatus = "unverified_before_requires_user_confirmation";
        needsConfirm = true;
      } else if (!chg.effectiveDate && !chg.newExpiryDate) {
        diffStatus = "missing_after";
        needsConfirm = true;
      }

      beforeAfterTable.push({
        section: "officers",
        fieldKey: `change.officer.${chg.position}.${chg.name}`,
        label: `${chg.position} ${chg.name} (${chg.action})`,
        beforeValue: beforeVal,
        beforeSource: existing ? existing.sourceMatch : (chg.action === "appointment" ? "신규" : null),
        beforeAsOfDate: registry.asOfDate || officersSrc.asOfDate || null,
        beforeVerified,
        afterValue: afterVal,
        afterSource: proposedChanges.sourceLabel,
        effectiveDate: chg.effectiveDate,
        diffStatus,
        requiredOrgan,
        configuredOrgan: chg.configuredOrgan,
        userConfirmationRequired: needsConfirm,
      });
      if (needsConfirm && diffStatus === "unverified_before_requires_user_confirmation") {
        pushConfirm({
          section: "changes",
          code: "UNVERIFIED_CHANGE_BEFORE",
          severity: "high",
          label: `${chg.position} ${chg.name} 변경 전`,
          prompt: `${chg.position} ${chg.name} 변경(${chg.action})의 변경 전 원본이 확인되지 않았다. 등기부 확인 필요.`,
        });
      }
    }

    // Company field changes
    const companyBeforeMap = {
      name: { label: "상호", val: registry.company.name ?? colaw.data.companyName, src: registry.present ? "registry" : "colaw", asOf: registry.asOfDate || colaw.asOfDate, mode: "companyName" },
      headOffice: { label: "본점 주소", val: registry.company.headOffice ?? colaw.data.headOffice, src: registry.present ? "registry" : "colaw", asOf: registry.asOfDate || colaw.asOfDate, mode: "address" },
      capital: { label: "자본금", val: registry.company.capital ?? colaw.data.capital, src: registry.present ? "registry" : "colaw", asOf: registry.asOfDate || colaw.asOfDate, mode: "number" },
      noticeMethod: { label: "공고방법", val: registry.company.noticeMethod ?? articles.data.noticeMethod, src: registry.present ? "registry" : (articles.present ? "articles" : null), asOf: registry.asOfDate || articles.asOfDate, mode: "string" },
      purposes: { label: "사업 목적", val: registry.company.purposes ?? articles.data.purposes, src: registry.present ? "registry" : (articles.present ? "articles" : null), asOf: registry.asOfDate || articles.asOfDate, mode: "array" },
    };
    for (const [key, afterVal] of Object.entries(proposedChanges.company)) {
      if (afterVal == null || META_OR_IDENTITY_KEYS.has(key)) continue;
      const beforeInfo = companyBeforeMap[key] || { label: key, val: null, src: null, asOf: null, mode: "string" };
      const beforeVerified = !isEmptyValue(beforeInfo.val);
      const isSame = beforeVerified && valuesEqual(beforeInfo.val, afterVal, { mode: beforeInfo.mode });
      const diffStatus = !beforeVerified ? "unverified_before_requires_user_confirmation" : isSame ? "unchanged" : "changed";
      beforeAfterTable.push({
        section: "company",
        fieldKey: `change.company.${key}`,
        label: beforeInfo.label,
        beforeValue: beforeInfo.val,
        beforeSource: beforeInfo.src,
        beforeAsOfDate: beforeInfo.asOf,
        beforeVerified,
        afterValue: afterVal,
        afterSource: proposedChanges.sourceLabel,
        effectiveDate: proposedChanges.company.effectiveDate || proposedChanges.asOfDate,
        diffStatus,
        requiredOrgan: deriveRequiredOrgan({ changeSection: "company", hasBoardOfDirectors }),
        configuredOrgan: proposedChanges.company.configuredOrgan || null,
        userConfirmationRequired: !beforeVerified,
      });
    }

    // Articles changes
    for (const [key, afterVal] of Object.entries(proposedChanges.articles)) {
      if (afterVal == null || META_OR_IDENTITY_KEYS.has(key)) continue;
      const beforeVerified = articles.present && articles.data[key] != null;
      const beforeVal = beforeVerified ? articles.data[key] : null;
      const diffStatus = !beforeVerified
        ? "unverified_before_requires_user_confirmation"
        : valuesEqual(beforeVal, afterVal)
          ? "unchanged"
          : "changed";
      const requiredOrgan = deriveRequiredOrgan({ changeSection: "articles", hasBoardOfDirectors });
      if (proposedChanges.articles.configuredOrgan && !organsCompatible(requiredOrgan, proposedChanges.articles.configuredOrgan)) {
        const msg = `정관 개정(${key}): 필요 의결기관(${requiredOrgan})과 지정 의결기관(${proposedChanges.articles.configuredOrgan})이 불일치한다.`;
        organMismatches.push({ articleClause: key, requiredOrgan, configuredOrgan: proposedChanges.articles.configuredOrgan, message: msg });
        warnings.push({ code: "ORGAN_MISMATCH", severity: "high", message: msg });
        pushConfirm({ section: "changes", code: "ORGAN_MISMATCH", severity: "high", label: `정관 개정(${key}) 의결기관`, prompt: msg });
      }
      beforeAfterTable.push({
        section: "articles",
        fieldKey: `change.articles.${key}`,
        label: `정관 조항(${key})`,
        beforeValue: beforeVal,
        beforeSource: beforeVerified ? "articles" : null,
        beforeAsOfDate: beforeVerified ? articles.asOfDate : null,
        beforeVerified,
        afterValue: afterVal,
        afterSource: proposedChanges.sourceLabel,
        effectiveDate: proposedChanges.articles.effectiveDate || proposedChanges.asOfDate,
        diffStatus,
        requiredOrgan,
        configuredOrgan: proposedChanges.articles.configuredOrgan || null,
        userConfirmationRequired: !beforeVerified,
      });
      if (!beforeVerified) {
        pushConfirm({
          section: "changes",
          code: "UNVERIFIED_ARTICLE_BEFORE",
          severity: "high",
          label: `정관 개정(${key})`,
          prompt: `정관 원본이 없어 ${key}의 변경 전 조항을 확인할 수 없다. 현행 정관 원본 확인 필요.`,
        });
      }
    }

    // Shareholder changes
    for (const shChg of proposedChanges.shareholders) {
      const existingSh = shareholders.present ? shareholders.shareholders.find((s) => normalizeName(s.name) === normalizeName(shChg.name)) : null;
      const beforeVerified = Boolean(existingSh);
      const beforeVal = existingSh ? `${existingSh.shares ?? "?"}주 (${existingSh.ratioPercent ?? "?"}%)` : null;
      const afterVal = `${shChg.shares ?? "?"}주${shChg.ratioPercent != null ? ` (${shChg.ratioPercent}%)` : ""}`;
      beforeAfterTable.push({
        section: "shareholders",
        fieldKey: `change.shareholder.${shChg.name}`,
        label: `주주(${shChg.name})`,
        beforeValue: beforeVal,
        beforeSource: beforeVerified ? "shareholders" : null,
        beforeAsOfDate: beforeVerified ? shareholders.asOfDate : null,
        beforeVerified,
        afterValue: afterVal,
        afterSource: proposedChanges.sourceLabel,
        effectiveDate: normalizeDateIso(shChg.effectiveDate) || proposedChanges.asOfDate,
        diffStatus: !beforeVerified ? "unverified_before_requires_user_confirmation" : "changed",
        requiredOrgan: deriveRequiredOrgan({ changeSection: "shareholders", hasBoardOfDirectors }),
        configuredOrgan: shChg.configuredOrgan || null,
        userConfirmationRequired: !beforeVerified,
      });
      if (!beforeVerified) {
        pushConfirm({
          section: "changes",
          code: "UNVERIFIED_SHAREHOLDER_BEFORE",
          severity: "high",
          label: `주주 변동(${shChg.name})`,
          prompt: `주주명부 원본에서 ${shChg.name}의 변경 전 보유주식수를 확인할 수 없다. 주주명부 원본 확인 필요.`,
        });
      }
    }
  }

  const suggestedOfficerChanges = !proposedChanges.present
    ? officerExpiryList
        .filter((o) => o.active && ["expired", "due_this_month", "due_30d"].includes(o.expiryBucket))
        .map((o) => ({
          name: o.name,
          position: o.position,
          effectiveExpiryDate: o.effectiveExpiryDate,
          expiryBucket: o.expiryBucket,
          registrationDeadline: o.registrationDeadline,
          requiredOrgan: deriveRequiredOrgan({ changeSection: "officers", position: o.position, action: "reappointment", hasBoardOfDirectors }),
          note: "변경안 미제출 — 검토 후보(실제 변경안으로 확정되지 않음)",
        }))
    : [];

  warnings.sort((a, b) => (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0));

  const idempotencyKey = computeIdempotencyKey({
    officeId: targetOfficeId,
    corpKey,
    asOfDate,
    targetMonth,
    round,
    fieldMatrix,
    officerExpiryList,
    beforeAfterTable,
  });

  const deduplication = await applyDeduplicationState({
    idempotencyKey,
    officeId: targetOfficeId,
    corpKey,
    asOfDate,
    targetMonth,
    round,
    stateless: Boolean(options.stateless),
    stateDir: options.stateDir || DEFAULT_STATE_DIR,
    nowFn: options.nowFn,
  });

  const highestFineRiskLevel = officerExpiryList.reduce((max, o) => {
    const map = { critical: 4, high: 3, medium: 2, low: 1, none: 0 };
    return (map[o.fineRisk?.level] || 0) > (map[max] || 0) ? o.fineRisk.level : max;
  }, "none");

  const mismatchCount = fieldMatrix.filter((f) => f.status === "mismatch").length;
  const missingCount = fieldMatrix.filter((f) => f.status === "missing").length;
  const userConfirmationRequiredCount = fieldMatrix.filter((f) => f.status === "user_confirmation_required" || f.userConfirmationRequired).length;
  const conflictChangeCount = beforeAfterTable.filter((b) => b.diffStatus === "conflict_with_before").length;
  const unverifiedBeforeCount = beforeAfterTable.filter((b) => b.diffStatus === "unverified_before_requires_user_confirmation").length;

  const summary = {
    totalFields: fieldMatrix.length,
    matchedCount: fieldMatrix.filter((f) => f.status === "matched").length,
    singleSourceCount: fieldMatrix.filter((f) => f.status === "single_source_verified").length,
    mismatchCount,
    missingCount,
    userConfirmationRequiredCount,
    expiredCount: officerExpiryList.filter((o) => o.expiryBucket === "expired").length,
    dueThisMonthCount: officerExpiryList.filter((o) => o.expiryBucket === "due_this_month").length,
    due30dCount: officerExpiryList.filter((o) => o.expiryBucket === "due_30d").length,
    due60dCount: officerExpiryList.filter((o) => o.expiryBucket === "due_60d").length,
    due90dCount: officerExpiryList.filter((o) => o.expiryBucket === "due_90d").length,
    missingOfficerDataCount: officerExpiryList.filter((o) => o.expiryBucket === "missing_data").length,
    officerConflictCount: officerExpiryList.filter((o) => o.conflicts.length > 0).length,
    highestFineRiskLevel,
    hasProposedChanges: proposedChanges.present,
    beforeAfterCount: beforeAfterTable.length,
    changedCount: beforeAfterTable.filter((b) => b.diffStatus === "changed").length,
    conflictChangeCount,
    unverifiedBeforeCount,
    organMismatchCount: organMismatches.length,
    userConfirmationItems: userConfirmations.length,
    blockedForeignCount: blockedForeignRecords.length,
    readyForMeetingPrep:
      mismatchCount === 0 &&
      conflictChangeCount === 0 &&
      organMismatches.length === 0 &&
      userConfirmations.length === 0,
  };

  const meetingAgendas = beforeAfterTable.length
    ? beforeAfterTable.map((b) => ({
        agendaType: b.section === "officers" ? "임원_변경_검토" : b.section === "articles" ? "정관_개정_검토" : b.section === "company" ? "법인기본사항_변경" : "주주명부_변동확인",
        label: b.label,
        requiredOrgan: b.requiredOrgan,
        configuredOrgan: b.configuredOrgan,
        effectiveDate: b.effectiveDate,
        diffStatus: b.diffStatus,
        userConfirmationRequired: b.userConfirmationRequired,
      }))
    : suggestedOfficerChanges.map((s) => ({
        agendaType: "임원_중임_후보",
        label: `${s.position} ${s.name}`,
        requiredOrgan: s.requiredOrgan,
        configuredOrgan: null,
        effectiveDate: s.effectiveExpiryDate,
        diffStatus: "candidate_only",
        userConfirmationRequired: true,
      }));

  const downstream = {
    week_meetingPrep_NSM15276: {
      schemaVersion: SCHEMA_VERSION,
      officeId: targetOfficeId,
      corpKey,
      idempotencyKey,
      documentVersion: deduplication.documentVersion,
      asOfDate,
      targetMonth,
      round,
      companyName,
      corpRegNo,
      agendas: meetingAgendas,
      requiredOrgans: [...new Set(meetingAgendas.map((a) => a.requiredOrgan).filter(Boolean))],
      organMismatches,
      missingInputs: userConfirmations.map((u) => ({ id: u.id, section: u.section, code: u.code, label: u.label, reason: u.prompt })),
      readyForMeetingPrep: summary.readyForMeetingPrep,
    },
    week7_officerChange_NSM14106: {
      schemaVersion: SCHEMA_VERSION,
      officeId: targetOfficeId,
      corpKey,
      idempotencyKey,
      asOfDate,
      companyName,
      corpRegNo,
      capital,
      hasBoardOfDirectors,
      scenario: "officer_reappointment",
      targets: officerExpiryList
        .filter((o) => o.active && ["expired", "due_this_month", "due_30d"].includes(o.expiryBucket))
        .map((o) => ({
          position: o.position,
          name: o.name,
          appointedDate: o.appointedDate,
          reappointedDate: o.reappointedDate,
          effectiveExpiryDate: o.effectiveExpiryDate,
          registrationDeadline: o.registrationDeadline,
          expiryBucket: o.expiryBucket,
          fineRiskLevel: o.fineRisk?.level || "none",
          requiredResolutionOrgan: deriveRequiredOrgan({ changeSection: "officers", position: o.position, action: "reappointment", hasBoardOfDirectors }),
          manualReviewRequired: o.manualReviewRequired,
        })),
    },
  };

  const filteredFieldMatrix = options.onlyIssues
    ? fieldMatrix.filter((f) => ["mismatch", "missing", "user_confirmation_required"].includes(f.status))
    : options.includeNormal
      ? fieldMatrix
      : fieldMatrix;

  return {
    schemaVersion: SCHEMA_VERSION,
    plugin: PLUGIN_NAME,
    officeId: targetOfficeId,
    corpKey,
    companyName,
    corpRegNo,
    businessNumber,
    clientSeq,
    asOfDate,
    targetMonth,
    round,
    idempotencyKey,
    sourceRegistry: {
      colaw: { present: colaw.present, verifiedOriginal: colaw.verifiedOriginal, asOfDate: colaw.asOfDate, sourceLabel: colaw.sourceLabel, staleDays: colaw.asOfDate ? diffDaysIso(colaw.asOfDate, asOfDate) : null },
      registry: { present: registry.present, verifiedOriginal: registry.verifiedOriginal, asOfDate: registry.asOfDate, sourceLabel: registry.sourceLabel, staleDays: registry.staleDays },
      officers: { present: officersSrc.present, verifiedOriginal: officersSrc.verifiedOriginal, asOfDate: officersSrc.asOfDate, sourceLabel: officersSrc.sourceLabel, staleDays: officersSrc.asOfDate ? diffDaysIso(officersSrc.asOfDate, asOfDate) : null },
      shareholders: { present: shareholders.present, verifiedOriginal: shareholders.verifiedOriginal, asOfDate: shareholders.asOfDate, sourceLabel: shareholders.sourceLabel, staleDays: shareholders.staleDays },
      articles: { present: articles.present, verifiedOriginal: articles.verifiedOriginal, asOfDate: articles.asOfDate, sourceLabel: articles.sourceLabel, staleDays: articles.staleDays },
      proposedChanges: { present: proposedChanges.present, verifiedOriginal: proposedChanges.present, asOfDate: proposedChanges.asOfDate, sourceLabel: proposedChanges.sourceLabel, staleDays: null },
    },
    isolation: {
      officeIsolated: true,
      targetOfficeId,
      targetCorpKey: corpKey,
      otherCorporationsInOffice: selection.otherCorporationsInOffice,
      blockedForeignCount: blockedForeignRecords.length,
      blockedForeignRecords,
    },
    deduplication,
    summary,
    warnings,
    fieldMatrix: filteredFieldMatrix,
    officerExpiryList,
    beforeAfterTable,
    suggestedOfficerChanges,
    organMismatches,
    userConfirmations,
    downstream,
    safety: {
      readOnly: true,
      caseCreationRequired: false,
      writeBlocked: true,
      outboundDispatchBlocked: true,
      paidIssuanceBlocked: true,
      printExecBlocked: true,
      colawCoreModified: false,
    },
  };
}
