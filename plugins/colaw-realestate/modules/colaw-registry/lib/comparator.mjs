// Deterministic local comparison and on-demand watch engine for colaw-registry.
// Reuses existing analyzer.mjs, errors.mjs, and registry-lookup.mjs without duplicating parsers.
import { createHash } from "node:crypto";
import { analyzeRegistryText, SCHEMA_VERSION, validateAnalysisSchema } from "./analyzer.mjs";
import { mask } from "./errors.mjs";
import { normalizeCorpName, parseCorpRegNo, parseUniqueNumber } from "./registry-lookup.mjs";

export const COMPARE_SCHEMA_VERSION = "1.0.0";

export const COMPARE_SAFETY_META = Object.freeze({
  readOnly: true,
  onDemandOnly: true,
  alwaysOnMonitoring: false,
  serverWatchRegistered: false,
  externalNotificationSent: false,
  autoSaved: false,
  paidCharged: false,
  newPaidIssuanceBlocked: true,
});

const RISK_CATEGORIES = new Set([
  "auction",
  "seizure",
  "tax_seizure",
  "injunction",
  "trust",
  "provisional_registration",
  "mortgage",
  "jeonse",
  "lease",
  "ownership_transfer",
]);

const RRN_HASH_RE = /(?<!\d)(\d{6})\s*-\s*([1-8]\d{6})(?!\d)/g;

function hashPersonId(rrnRaw) {
  const digits = String(rrnRaw || "").replace(/\D/g, "");
  if (digits.length !== 13) return null;
  // Private in-memory comparison token only. Never included in any output object.
  return createHash("sha256").update(`colaw-registry-person:${digits}`).digest("hex");
}

function normStr(v) {
  return String(v ?? "").replace(/\s+/g, " ").trim();
}

function normCompact(v) {
  return normStr(v).replace(/\s+/g, "").toLowerCase();
}

function extractPreciseTimestamp(rawText) {
  const s = String(rawText || "");
  const headerLine = (s.match(/(?:열람일시|발행일시|발급일시)\s*[:：]?\s*([^\n]+)/) || [])[1] || "";
  if (!headerLine) return null;

  const dtKo = headerLine.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일(?:\s*(\d{1,2})\s*시\s*(\d{1,2})\s*분)?/);
  if (dtKo) {
    const date = `${dtKo[1]}-${dtKo[2].padStart(2, "0")}-${dtKo[3].padStart(2, "0")}`;
    if (dtKo[4] !== undefined && dtKo[5] !== undefined) {
      return `${date}T${dtKo[4].padStart(2, "0")}:${dtKo[5].padStart(2, "0")}`;
    }
    return date;
  }

  const dtIso = headerLine.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2}))?/);
  if (dtIso) {
    const date = `${dtIso[1]}-${dtIso[2].padStart(2, "0")}-${dtIso[3].padStart(2, "0")}`;
    if (dtIso[4] !== undefined && dtIso[5] !== undefined) {
      return `${date}T${dtIso[4].padStart(2, "0")}:${dtIso[5].padStart(2, "0")}`;
    }
    return date;
  }
  return null;
}

function normalizeTimestampOption(value) {
  if (value === undefined || value === null || String(value).trim() === "") return { provided: false, value: null, valid: true };
  const s = String(value).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?$/);
  if (!m) return { provided: true, value: s, valid: false };
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return { provided: true, value: s, valid: false };
  }
  if (m[4] !== undefined) {
    const hh = Number(m[4]);
    const mm = Number(m[5]);
    if (hh > 23 || mm > 59) return { provided: true, value: s, valid: false };
    return { provided: true, value: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`, valid: true };
  }
  return { provided: true, value: `${m[1]}-${m[2]}-${m[3]}`, valid: true };
}

function datePart(ts) {
  return ts ? String(ts).slice(0, 10) : null;
}

function hasTimePart(ts) {
  return Boolean(ts && String(ts).includes("T"));
}

function extractCorporateOfficerFingerprints(rawText) {
  const map = new Map();
  if (!rawText) return map;
  const roleRe = /^\s*(대표이사|사내이사|사외이사|기타비상무이사|공동대표이사|감사|청산인|이사)\s+([가-힣A-Za-z]{2,20})\s*(.*)$/;
  for (const rawLine of String(rawText).split(/\r?\n/)) {
    const line = rawLine.replace(/\|/g, " ").replace(/\s+/g, " ").trim();
    const m = line.match(roleRe);
    if (!m) continue;
    const key = `${m[1]}|${m[2]}`;
    const rest = m[3] || "";
    const rrnMatches = [...rest.matchAll(RRN_HASH_RE)];
    const hashes = rrnMatches.map((rm) => hashPersonId(`${rm[1]}-${rm[2]}`)).filter(Boolean);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(...hashes);
  }
  return map;
}

function extractRealEstateHolderFingerprints(rawText) {
  const byName = new Map();
  if (!rawText) return byName;
  const holderRe = /(소유자|공유자|근저당권자|저당권자|채권자|가압류권자|가처분권자|전세권자|임차권자|수탁자|위탁자|가등기권자|권리자)\s*[:：]?\s*([가-힣A-Za-z0-9()]{2,30})\s+(\d{6}\s*-\s*[1-8]\d{6})/g;
  for (const m of String(rawText).matchAll(holderRe)) {
    const name = normStr(m[2]);
    const h = hashPersonId(m[3]);
    if (!name || !h) continue;
    if (!byName.has(name)) byName.set(name, new Set());
    byName.get(name).add(h);
  }
  return byName;
}

function extractExplicitlyCancelledPurposes(rawText) {
  const set = new Set();
  if (!rawText) return set;
  const m = String(rawText).match(/(?:^|\n)\s*목\s*적\s*[:：]?\s*\n([\s\S]*?)(?=\n\s*(?:임원에 관한 사항|지\s*점|해산사유|존립기간|기타사항|발행할 주식|$))/);
  if (!m) return set;
  for (const line of m[1].split(/\r?\n/)) {
    if (!/\[말소\]|\(말소\)|<말소>/.test(line)) continue;
    const clean = line.replace(/\[말소\]|\(말소\)|<말소>/g, "").trim().replace(/^\d+\.\s*/, "");
    if (clean) set.add(normCompact(clean));
  }
  return set;
}

function normalizeComparisonInput(input, { sideLabel, kind = null, asOfDate }) {
  if (input === null || input === undefined) {
    return {
      sideLabel,
      source: sideLabel,
      hasRawText: false,
      hasAnalysis: false,
      analysis: null,
      rawText: "",
      headerTimestamp: null,
      extractionError: "입력이 비어 있다",
      parseError: null,
      officerFingerprints: new Map(),
      holderFingerprints: new Map(),
      cancelledPurposes: new Set(),
    };
  }

  if (typeof input === "string") {
    const rawText = input;
    if (!rawText.trim()) {
      return {
        sideLabel,
        source: sideLabel,
        hasRawText: false,
        hasAnalysis: false,
        analysis: null,
        rawText: "",
        headerTimestamp: null,
        extractionError: "원문 텍스트가 비어 있다",
        parseError: null,
        officerFingerprints: new Map(),
        holderFingerprints: new Map(),
        cancelledPurposes: new Set(),
      };
    }
    return buildFromRawText(rawText, { sideLabel, source: sideLabel, kind, asOfDate });
  }

  if (typeof input === "object" && !Array.isArray(input)) {
    const source = normStr(input.source || sideLabel);
    if (input.extractionError) {
      return {
        sideLabel,
        source,
        hasRawText: false,
        hasAnalysis: false,
        analysis: null,
        rawText: "",
        headerTimestamp: null,
        extractionError: normStr(input.extractionError),
        parseError: null,
        officerFingerprints: new Map(),
        holderFingerprints: new Map(),
        cancelledPurposes: new Set(),
      };
    }

    // Already analyzed v1.0.0 JSON
    if (input.schemaVersion === SCHEMA_VERSION) {
      try {
        validateAnalysisSchema(input);
      } catch (e) {
        return {
          sideLabel,
          source,
          hasRawText: false,
          hasAnalysis: false,
          analysis: null,
          rawText: "",
          headerTimestamp: null,
          extractionError: null,
          parseError: e.message,
          officerFingerprints: new Map(),
          holderFingerprints: new Map(),
          cancelledPurposes: new Set(),
        };
      }
      const rawText = typeof input.rawText === "string" ? input.rawText : "";
      const headerTimestamp = rawText ? extractPreciseTimestamp(rawText) : (input.meta?.issuedAt || null);
      return {
        sideLabel,
        source,
        hasRawText: Boolean(rawText.trim()),
        hasAnalysis: true,
        analysis: input,
        rawText,
        headerTimestamp,
        extractionError: null,
        parseError: null,
        officerFingerprints: rawText ? extractCorporateOfficerFingerprints(rawText) : new Map(),
        holderFingerprints: rawText ? extractRealEstateHolderFingerprints(rawText) : new Map(),
        cancelledPurposes: rawText ? extractExplicitlyCancelledPurposes(rawText) : new Set(),
      };
    }

    // Raw text wrapper object
    const rawText = String(input.rawText ?? input.text ?? input.extractedText ?? "");
    const explicitTs = input.issuedAt ? normStr(input.issuedAt) : null;
    if (!rawText.trim()) {
      return {
        sideLabel,
        source,
        hasRawText: false,
        hasAnalysis: false,
        analysis: null,
        rawText: "",
        headerTimestamp: explicitTs,
        extractionError: "원문 텍스트가 비어 있거나 미추출 상태다",
        parseError: null,
        officerFingerprints: new Map(),
        holderFingerprints: new Map(),
        cancelledPurposes: new Set(),
      };
    }
    const built = buildFromRawText(rawText, { sideLabel, source, kind: input.kind || kind, asOfDate });
    if (!built.headerTimestamp && explicitTs) built.headerTimestamp = explicitTs;
    return built;
  }

  return {
    sideLabel,
    source: sideLabel,
    hasRawText: false,
    hasAnalysis: false,
    analysis: null,
    rawText: "",
    headerTimestamp: null,
    extractionError: "지원하지 않는 입력 형식이다",
    parseError: null,
    officerFingerprints: new Map(),
    holderFingerprints: new Map(),
    cancelledPurposes: new Set(),
  };
}

function buildFromRawText(rawText, { sideLabel, source, kind, asOfDate }) {
  const headerTimestamp = extractPreciseTimestamp(rawText);
  try {
    const analysis = analyzeRegistryText(rawText, {
      source,
      kind: kind || null,
      asOfDate,
      includeCancelled: true,
      rawTextOutput: false,
    });
    return {
      sideLabel,
      source,
      hasRawText: true,
      hasAnalysis: true,
      analysis,
      rawText,
      headerTimestamp: headerTimestamp || analysis.meta?.issuedAt || null,
      extractionError: null,
      parseError: null,
      officerFingerprints: analysis.kind === "corporate" ? extractCorporateOfficerFingerprints(rawText) : new Map(),
      holderFingerprints: analysis.kind === "real_estate" ? extractRealEstateHolderFingerprints(rawText) : new Map(),
      cancelledPurposes: analysis.kind === "corporate" ? extractExplicitlyCancelledPurposes(rawText) : new Set(),
    };
  } catch (e) {
    return {
      sideLabel,
      source,
      hasRawText: true,
      hasAnalysis: false,
      analysis: null,
      rawText,
      headerTimestamp,
      extractionError: null,
      parseError: e.message,
      officerFingerprints: new Map(),
      holderFingerprints: new Map(),
      cancelledPurposes: new Set(),
    };
  }
}

function verifyEvidenceSufficiency(before, after, unconfirmedItems) {
  let ok = true;
  for (const doc of [before, after]) {
    if (doc.extractionError) {
      ok = false;
      unconfirmedItems.push({
        code: "RAW_TEXT_MISSING",
        side: doc.sideLabel,
        message: `${doc.sideLabel} 원문 텍스트 누락/미추출: ${doc.extractionError}`,
      });
    } else if (doc.parseError) {
      ok = false;
      unconfirmedItems.push({
        code: "RAW_TEXT_PARSE_FAILED",
        side: doc.sideLabel,
        message: `${doc.sideLabel} 등기부 파싱 실패: ${doc.parseError}`,
      });
    } else if (!doc.hasAnalysis) {
      ok = false;
      unconfirmedItems.push({
        code: "INSUFFICIENT_EVIDENCE",
        side: doc.sideLabel,
        message: `${doc.sideLabel} 분석 가능한 등기부 근거가 부족하다.`,
      });
    } else if (doc.analysis.kind === "real_estate") {
      const hasAddr = Boolean(normStr(doc.analysis.titleSection?.address));
      const hasEntries = (doc.analysis.gapgu?.entries?.length || 0) + (doc.analysis.eulgu?.entries?.length || 0) > 0;
      const hasNoRecordNote = /기록사항\s*없음/.test(doc.rawText || "");
      if (!hasAddr && !hasEntries && !hasNoRecordNote) {
        ok = false;
        unconfirmedItems.push({
          code: "INSUFFICIENT_SECTION_EVIDENCE",
          side: doc.sideLabel,
          message: `${doc.sideLabel} 부동산 등기부 핵심 섹션(표제부 주소·갑구·을구) 근거가 부족하다.`,
        });
      }
    } else if (doc.analysis.kind === "corporate") {
      const c = doc.analysis.company || {};
      const hasCore =
        Boolean(normStr(c.headOffice)) ||
        c.capital != null ||
        (Array.isArray(c.purposes) && c.purposes.length > 0) ||
        (Array.isArray(doc.analysis.officers) && doc.analysis.officers.length > 0);
      if (!hasCore) {
        ok = false;
        unconfirmedItems.push({
          code: "INSUFFICIENT_SECTION_EVIDENCE",
          side: doc.sideLabel,
          message: `${doc.sideLabel} 법인 등기부 핵심 섹션(본점·자본금·목적·임원) 근거가 부족하다.`,
        });
      }
    }
  }

  return {
    status: ok ? "CONFIRMED" : "UNCONFIRMED",
    beforeCertType: before.analysis?.meta?.certType || null,
    afterCertType: after.analysis?.meta?.certType || null,
    beforeIncludesCancelled: before.analysis?.meta?.includesCancelled ?? null,
    afterIncludesCancelled: after.analysis?.meta?.includesCancelled ?? null,
    beforeHasRawText: before.hasRawText,
    afterHasRawText: after.hasRawText,
  };
}

function verifyTargetIdentity(before, after, unconfirmedItems) {
  if (!before.hasAnalysis || !after.hasAnalysis) {
    return { status: "UNCONFIRMED", kind: null, beforeId: null, afterId: null };
  }

  const bKind = before.analysis.kind;
  const aKind = after.analysis.kind;
  if (bKind !== aKind) {
    unconfirmedItems.push({
      code: "KIND_MISMATCH",
      beforeValue: bKind,
      afterValue: aKind,
      message: `등기부 종류가 서로 다르다(이전: ${bKind}, 이후: ${aKind}).`,
    });
    return { status: "UNCONFIRMED", kind: null, beforeId: null, afterId: null };
  }

  if (bKind === "corporate") {
    const bRegParsed = parseCorpRegNo(before.analysis.meta?.corpRegNo);
    const aRegParsed = parseCorpRegNo(after.analysis.meta?.corpRegNo);
    const bValid = typeof bRegParsed === "string" ? bRegParsed : null;
    const aValid = typeof aRegParsed === "string" ? aRegParsed : null;
    const bName = normStr(before.analysis.company?.name);
    const aName = normStr(after.analysis.company?.name);

    let ok = true;
    if (bRegParsed && typeof bRegParsed === "object" && bRegParsed.invalid) {
      ok = false;
      unconfirmedItems.push({
        code: "IDENTITY_INVALID",
        side: "before",
        message: "이전본 법인등록번호 형식이 유효하지 않다(NNNNNN-NNNNNNN 필수).",
      });
    } else if (!bValid) {
      ok = false;
      unconfirmedItems.push({
        code: "IDENTITY_MISSING",
        side: "before",
        message: "이전본 법인등록번호가 누락되어 동일 법인 여부를 확정할 수 없다.",
      });
    }

    if (aRegParsed && typeof aRegParsed === "object" && aRegParsed.invalid) {
      ok = false;
      unconfirmedItems.push({
        code: "IDENTITY_INVALID",
        side: "after",
        message: "이후본 법인등록번호 형식이 유효하지 않다(NNNNNN-NNNNNNN 필수).",
      });
    } else if (!aValid) {
      ok = false;
      unconfirmedItems.push({
        code: "IDENTITY_MISSING",
        side: "after",
        message: "이후본 법인등록번호가 누락되어 동일 법인 여부를 확정할 수 없다.",
      });
    }

    if (bValid && aValid && bValid !== aValid) {
      ok = false;
      const sameName = bName && aName && normalizeCorpName(bName) === normalizeCorpName(aName);
      if (sameName) {
        unconfirmedItems.push({
          code: "HOMONYM_CORP_CONFLICT",
          beforeValue: `${bName} (${bValid})`,
          afterValue: `${aName} (${aValid})`,
          message: `동일 상호(${bName})이나 법인등록번호가 서로 다르다(${bValid} vs ${aValid}). 동명이인 법인 가능성이 있어 비교를 중단한다.`,
        });
      }
      unconfirmedItems.push({
        code: "DIFFERENT_TARGET",
        beforeValue: bValid,
        afterValue: aValid,
        message: `다른 법인 대상이다(법인등록번호 이전: ${bValid} vs 이후: ${aValid}).`,
      });
    } else if (bValid && aValid) {
      const bJur = normCompact(before.analysis.meta?.jurisdiction);
      const aJur = normCompact(after.analysis.meta?.jurisdiction);
      const bRegNo = normStr(before.analysis.meta?.registryNo);
      const aRegNo = normStr(after.analysis.meta?.registryNo);
      if (bJur && aJur && bJur === aJur && bRegNo && aRegNo && bRegNo !== aRegNo) {
        ok = false;
        unconfirmedItems.push({
          code: "REGISTRY_NO_CONFLICT",
          beforeValue: bRegNo,
          afterValue: aRegNo,
          message: `동일 관할등기소에서 등기번호가 충돌한다(이전: ${bRegNo} vs 이후: ${aRegNo}).`,
        });
      }
    }

    return {
      status: ok ? "CONFIRMED" : "UNCONFIRMED",
      kind: "corporate",
      beforeId: bValid,
      afterId: aValid,
      beforeName: bName || null,
      afterName: aName || null,
    };
  }

  // real_estate
  const bUniqParsed = parseUniqueNumber(before.analysis.meta?.uniqueNumber);
  const aUniqParsed = parseUniqueNumber(after.analysis.meta?.uniqueNumber);
  const bValid = typeof bUniqParsed === "string" ? bUniqParsed : null;
  const aValid = typeof aUniqParsed === "string" ? aUniqParsed : null;
  const bAddr = normStr(before.analysis.titleSection?.address);
  const aAddr = normStr(after.analysis.titleSection?.address);

  let ok = true;
  if (bUniqParsed && typeof bUniqParsed === "object" && bUniqParsed.invalid) {
    ok = false;
    unconfirmedItems.push({
      code: "IDENTITY_INVALID",
      side: "before",
      message: "이전본 부동산 고유번호 형식이 유효하지 않다(NNNN-NNNN-NNNNNN 필수).",
    });
  } else if (!bValid) {
    ok = false;
    unconfirmedItems.push({
      code: "IDENTITY_MISSING",
      side: "before",
      message: "이전본 부동산 고유번호가 누락되어 동일 물건 여부를 확정할 수 없다.",
    });
  }

  if (aUniqParsed && typeof aUniqParsed === "object" && aUniqParsed.invalid) {
    ok = false;
    unconfirmedItems.push({
      code: "IDENTITY_INVALID",
      side: "after",
      message: "이후본 부동산 고유번호 형식이 유효하지 않다(NNNN-NNNN-NNNNNN 필수).",
    });
  } else if (!aValid) {
    ok = false;
    unconfirmedItems.push({
      code: "IDENTITY_MISSING",
      side: "after",
      message: "이후본 부동산 고유번호가 누락되어 동일 물건 여부를 확정할 수 없다.",
    });
  }

  if (bValid && aValid && bValid !== aValid) {
    ok = false;
    if (bAddr && aAddr && normCompact(bAddr) === normCompact(aAddr)) {
      unconfirmedItems.push({
        code: "SAME_ADDRESS_DIFFERENT_UNIQUE_NO",
        beforeValue: `${bAddr} (${bValid})`,
        afterValue: `${aAddr} (${aValid})`,
        message: `소재지 주소는 같으나 부동산 고유번호가 다르다(${bValid} vs ${aValid}).`,
      });
    }
    unconfirmedItems.push({
      code: "DIFFERENT_TARGET",
      beforeValue: bValid,
      afterValue: aValid,
      message: `다른 부동산 대상이다(고유번호 이전: ${bValid} vs 이후: ${aValid}).`,
    });
  } else if (bValid && aValid) {
    const bProp = normStr(before.analysis.meta?.propertyKind);
    const aProp = normStr(after.analysis.meta?.propertyKind);
    if (bProp && aProp && bProp !== aProp) {
      ok = false;
      unconfirmedItems.push({
        code: "PROPERTY_KIND_CONFLICT",
        beforeValue: bProp,
        afterValue: aProp,
        message: `부동산 종류가 충돌한다(이전: ${bProp} vs 이후: ${aProp}).`,
      });
    }
  }

  return {
    status: ok ? "CONFIRMED" : "UNCONFIRMED",
    kind: "real_estate",
    beforeId: bValid,
    afterId: aValid,
    beforeAddress: bAddr || null,
    afterAddress: aAddr || null,
  };
}

function buildSubstantiveFingerprint(analysis) {
  if (!analysis) return "";
  if (analysis.kind === "corporate") {
    return JSON.stringify({
      name: analysis.company?.name || "",
      headOffice: analysis.company?.headOffice || "",
      capital: analysis.company?.capital ?? null,
      issuedShares: analysis.company?.issuedShares ?? null,
      authorizedShares: analysis.company?.authorizedShares ?? null,
      parValue: analysis.company?.parValue ?? null,
      purposes: analysis.company?.purposes || [],
      branches: analysis.company?.branches || [],
      dissolution: analysis.company?.dissolution || null,
      officers: (analysis.officers || []).map((o) => ({
        position: o.position,
        name: o.name,
        appointedDate: o.appointedDate,
        reappointedDate: o.reappointedDate,
        resignedDate: o.resignedDate,
        active: o.active,
      })),
    });
  }
  return JSON.stringify({
    titleSection: analysis.titleSection || {},
    gapgu: (analysis.gapgu?.entries || []).map((e) => ({
      rank: e.rank,
      purpose: e.purpose,
      category: e.category,
      cancelled: e.cancelled,
      effectiveAmount: e.effectiveAmount ?? null,
      effectiveDebtor: e.effectiveDebtor || null,
      effectiveHolders: (e.effectiveHolders || []).map((h) => ({ role: h.role, name: h.name, share: h.share?.text || null })),
    })),
    eulgu: (analysis.eulgu?.entries || []).map((e) => ({
      rank: e.rank,
      purpose: e.purpose,
      category: e.category,
      cancelled: e.cancelled,
      effectiveAmount: e.effectiveAmount ?? null,
      effectiveDebtor: e.effectiveDebtor || null,
      effectiveHolders: (e.effectiveHolders || []).map((h) => ({ role: h.role, name: h.name, share: h.share?.text || null })),
    })),
  });
}

function verifyTimeEvidence(before, after, { beforeDate, afterDate }, unconfirmedItems) {
  const bOpt = normalizeTimestampOption(beforeDate);
  const aOpt = normalizeTimestampOption(afterDate);
  let ok = true;

  if (bOpt.provided && !bOpt.valid) {
    ok = false;
    unconfirmedItems.push({ code: "TIMESTAMP_INVALID", side: "before", message: `--before-date 형식 오류: ${bOpt.value}` });
  }
  if (aOpt.provided && !aOpt.valid) {
    ok = false;
    unconfirmedItems.push({ code: "TIMESTAMP_INVALID", side: "after", message: `--after-date 형식 오류: ${aOpt.value}` });
  }

  function checkedHeader(timestamp, side) {
    const header = normalizeTimestampOption(timestamp);
    if (!header.valid) {
      ok = false;
      unconfirmedItems.push({ code: "TIMESTAMP_INVALID", side, message: "문서의 열람·발급 날짜 또는 시간이 올바르지 않습니다." });
      return null;
    }
    return header.value;
  }
  const bHeader = checkedHeader(before.headerTimestamp, "before");
  const aHeader = checkedHeader(after.headerTimestamp, "after");

  if (bOpt.provided && bOpt.valid && bHeader) {
    const mismatch = hasTimePart(bOpt.value) && hasTimePart(bHeader)
      ? bOpt.value !== bHeader
      : datePart(bOpt.value) !== datePart(bHeader);
    if (mismatch) {
      ok = false;
      unconfirmedItems.push({
        code: "TIMESTAMP_CONFLICT",
        side: "before",
        beforeValue: bHeader,
        afterValue: bOpt.value,
        message: `이전본 헤더 시점(${bHeader})과 지정 --before-date(${bOpt.value})가 충돌한다.`,
      });
    }
  }
  if (aOpt.provided && aOpt.valid && aHeader) {
    const mismatch = hasTimePart(aOpt.value) && hasTimePart(aHeader)
      ? aOpt.value !== aHeader
      : datePart(aOpt.value) !== datePart(aHeader);
    if (mismatch) {
      ok = false;
      unconfirmedItems.push({
        code: "TIMESTAMP_CONFLICT",
        side: "after",
        beforeValue: aHeader,
        afterValue: aOpt.value,
        message: `이후본 헤더 시점(${aHeader})과 지정 --after-date(${aOpt.value})가 충돌한다.`,
      });
    }
  }

  const bTs = bHeader || (bOpt.valid ? bOpt.value : null);
  const aTs = aHeader || (aOpt.valid ? aOpt.value : null);
  let note = null;

  if (!bTs) {
    ok = false;
    unconfirmedItems.push({
      code: "TIMESTAMP_MISSING",
      side: "before",
      message: "이전본 열람·발급 시점 근거가 누락되었다.",
    });
  }
  if (!aTs) {
    ok = false;
    unconfirmedItems.push({
      code: "TIMESTAMP_MISSING",
      side: "after",
      message: "이후본 열람·발급 시점 근거가 누락되었다.",
    });
  }

  if (bTs && aTs) {
    const bothTimed = hasTimePart(bTs) && hasTimePart(aTs);
    const cmpLeft = bothTimed ? bTs : datePart(bTs);
    const cmpRight = bothTimed ? aTs : datePart(aTs);

    if (cmpLeft > cmpRight) {
      ok = false;
      unconfirmedItems.push({
        code: "TIMESTAMP_REVERSED",
        beforeValue: bTs,
        afterValue: aTs,
        message: `시점 순서가 뒤바뀌었다(이전: ${bTs} > 이후: ${aTs}). 자동으로 순서를 바꾸지 않으므로 이전/이후 입력을 다시 확인한다.`,
      });
    } else if (cmpLeft === cmpRight) {
      const sameContent =
        before.hasAnalysis &&
        after.hasAnalysis &&
        buildSubstantiveFingerprint(before.analysis) === buildSubstantiveFingerprint(after.analysis);
      if (!sameContent && before.hasAnalysis && after.hasAnalysis) {
        ok = false;
        unconfirmedItems.push({
          code: "TIMESTAMP_AMBIGUOUS_EQUAL",
          beforeValue: bTs,
          afterValue: aTs,
          message: `두 문서의 시점(${bTs} / ${aTs})이 같아 선후를 입증할 수 없으나 내용이 서로 다르다.`,
        });
      } else {
        note = "SAME_TIMESTAMP";
      }
    }
  }

  return {
    status: ok ? "CONFIRMED" : "UNCONFIRMED",
    beforeTimestamp: bTs,
    afterTimestamp: aTs,
    beforeSource: bHeader ? "header" : bOpt.valid && bOpt.value ? "option" : "missing",
    afterSource: aHeader ? "header" : aOpt.valid && aOpt.value ? "option" : "missing",
    ...(note ? { note } : {}),
  };
}

function setsOverlap(aArr, bArr) {
  const bSet = new Set(bArr);
  return aArr.some((x) => bSet.has(x));
}

function formatHolders(holders) {
  if (!Array.isArray(holders) || !holders.length) return "";
  return holders
    .map((h) => `${h.role ? `${h.role} ` : ""}${h.name || ""}${h.share?.text ? `(${h.share.text})` : ""}`.trim())
    .join(", ");
}

function summarizeEntry(e) {
  if (!e) return null;
  const parts = [`순위 ${e.rank}`, e.purpose];
  if (e.effectiveAmount != null) parts.push(`금액 ${e.effectiveAmount.toLocaleString("en-US")}원`);
  if (e.effectiveDebtor) parts.push(`채무자 ${e.effectiveDebtor}`);
  const h = formatHolders(e.effectiveHolders || e.holders);
  if (h) parts.push(h);
  if (e.cancelled) parts.push(e.cancelledBy && e.cancelledBy !== "inline" ? `[말소: ${e.cancelledBy}번]` : "[말소]");
  return parts.join(" / ");
}

function absenceReasonText(afterMeta) {
  if (afterMeta?.includesCancelled === false) {
    return "이후본이 '현재 유효사항' 기준이므로 명시적 말소 근거 없이 미기재됨(말소로 단정 금지)";
  }
  if (/일부증명서/.test(afterMeta?.certType || "")) {
    return "이후본이 '등기사항일부증명서'이므로 발췌 누락 가능성이 있어 말소로 단정 금지";
  }
  return "이후본 원문에 명시적 말소 근거 없이 해당 항목 기재가 없음(말소로 단정 금지)";
}

function diffRealEstate(before, after, unconfirmedItems) {
  const changes = [];
  const bA = before.analysis;
  const aA = after.analysis;

  // 1. Title section fields
  const titleFields = [
    ["address", "소재지"],
    ["exclusivePart", "전유부분"],
    ["landRight", "대지권"],
  ];
  for (const [key, label] of titleFields) {
    const bv = normStr(bA.titleSection?.[key]);
    const av = normStr(aA.titleSection?.[key]);
    if (bv === av) continue;
    if (!bv && av) {
      changes.push({
        changeType: "added",
        section: "titleSection",
        key,
        label,
        beforeValue: null,
        afterValue: av,
        evidence: "이후본 표제부 기재 추가",
        riskFlag: false,
      });
    } else if (bv && !av) {
      changes.push({
        changeType: "absent_in_after",
        section: "titleSection",
        key,
        label,
        beforeValue: bv,
        afterValue: null,
        evidence: absenceReasonText(aA.meta),
        riskFlag: false,
      });
      unconfirmedItems.push({
        code: "ABSENT_WITHOUT_CANCELLATION_EVIDENCE",
        section: "titleSection",
        field: key,
        message: `표제부 ${label} 항목이 이후본에 기재되지 않았다(말소·삭제 단정 금지).`,
      });
    } else {
      changes.push({
        changeType: "modified",
        section: "titleSection",
        key,
        label,
        beforeValue: bv,
        afterValue: av,
        evidence: "표제부 값 변경",
        riskFlag: true,
      });
    }
  }

  // 2. Real estate holder homonym checks (co-owners / matching names with conflicting RRN hashes)
  const homonymHolderNames = new Set();
  const ownerNameCounts = new Map();
  for (const o of [...(bA.gapgu?.currentOwners || [])]) {
    ownerNameCounts.set(`b:${o.name}`, (ownerNameCounts.get(`b:${o.name}`) || 0) + 1);
  }
  for (const o of [...(aA.gapgu?.currentOwners || [])]) {
    ownerNameCounts.set(`a:${o.name}`, (ownerNameCounts.get(`a:${o.name}`) || 0) + 1);
  }
  for (const [k, cnt] of ownerNameCounts.entries()) {
    if (cnt >= 2) {
      const name = k.slice(2);
      homonymHolderNames.add(name);
      const hashes = after.holderFingerprints.get(name) || before.holderFingerprints.get(name);
      const code = hashes && hashes.size >= 2 ? "HOMONYM_HOLDER_CONFLICT" : "HOMONYM_HOLDER_UNCONFIRMED";
      unconfirmedItems.push({
        code,
        section: "gapgu",
        field: name,
        message: `동일 성명 소유자/공유자(${name})가 복수 기재되어 동명이인 구분 확인이 필요하다.`,
      });
    }
  }
  for (const [name, bHashes] of before.holderFingerprints.entries()) {
    const aHashes = after.holderFingerprints.get(name);
    if (aHashes && bHashes.size > 0 && aHashes.size > 0 && !setsOverlap([...bHashes], [...aHashes])) {
      homonymHolderNames.add(name);
      unconfirmedItems.push({
        code: "HOMONYM_HOLDER_CONFLICT",
        section: "gapgu",
        field: name,
        message: `이전본·이후본의 동일 성명 권리자(${name}) 신원 정보가 서로 달라 동명이인으로 판단되어 단정하지 않는다.`,
      });
    }
  }

  // 3. Gapgu & Eulgu entries
  for (const [sectionKey, sectionLabel] of [
    ["gapgu", "갑구"],
    ["eulgu", "을구"],
  ]) {
    const bEntries = bA[sectionKey]?.entries || [];
    const aEntries = aA[sectionKey]?.entries || [];
    const bMainMap = new Map(bEntries.filter((e) => !e.isSubRank && e.category !== "cancellation").map((e) => [e.rank, e]));
    const aMainMap = new Map(aEntries.filter((e) => !e.isSubRank && e.category !== "cancellation").map((e) => [e.rank, e]));

    // Check existing entries in before
    for (const [rank, bEntry] of bMainMap.entries()) {
      const aEntry = aMainMap.get(rank);
      if (!aEntry) {
        if (!bEntry.cancelled) {
          changes.push({
            changeType: "absent_in_after",
            section: sectionKey,
            key: rank,
            label: `${sectionLabel} ${rank}번 ${bEntry.purpose}`,
            beforeValue: summarizeEntry(bEntry),
            afterValue: null,
            evidence: absenceReasonText(aA.meta),
            riskFlag: false,
          });
          unconfirmedItems.push({
            code: "ABSENT_WITHOUT_CANCELLATION_EVIDENCE",
            section: sectionKey,
            field: rank,
            message: `${sectionLabel} ${rank}번(${bEntry.purpose})이 이후본에 명시적 말소 근거 없이 미기재되었다(말소 단정 금지).`,
          });
        }
        continue;
      }

      if (!bEntry.cancelled && aEntry.cancelled) {
        const cancelEvidence =
          aEntry.cancelledBy && aEntry.cancelledBy !== "inline"
            ? `이후본 ${sectionLabel} ${aEntry.cancelledBy}번 ${aEntry.cancelReason || "말소"}${aEntry.cancelledDate ? ` (${aEntry.cancelledDate})` : ""}`
            : "이후본 원문 [말소] 표기 확인";
        changes.push({
          changeType: "explicitly_cancelled",
          section: sectionKey,
          key: rank,
          label: `${sectionLabel} ${rank}번 ${bEntry.purpose}`,
          beforeValue: summarizeEntry(bEntry),
          afterValue: summarizeEntry(aEntry),
          evidence: cancelEvidence,
          riskFlag: bEntry.category === "ownership_transfer" || bEntry.category === "ownership_preservation",
        });
        continue;
      }

      if (bEntry.cancelled && !aEntry.cancelled) {
        changes.push({
          changeType: "modified",
          section: sectionKey,
          key: rank,
          label: `${sectionLabel} ${rank}번 ${aEntry.purpose}`,
          beforeValue: summarizeEntry(bEntry),
          afterValue: summarizeEntry(aEntry),
          evidence: "말소 상태에서 유효 상태로 변경(말소회복 등 원문 확인 필요)",
          riskFlag: true,
        });
        continue;
      }

      // Check homonym conflict on this entry's holders
      const entryHolderNames = (aEntry.effectiveHolders || aEntry.holders || []).map((h) => h.name);
      const hasHomonymOnEntry = entryHolderNames.some((n) => homonymHolderNames.has(n));
      if (hasHomonymOnEntry) {
        changes.push({
          changeType: "unconfirmed",
          section: sectionKey,
          key: rank,
          label: `${sectionLabel} ${rank}번 ${aEntry.purpose}`,
          beforeValue: summarizeEntry(bEntry),
          afterValue: summarizeEntry(aEntry),
          evidence: "동명이인 신원 불일치/모호로 동일 권리자 여부를 단정할 수 없음",
          riskFlag: true,
        });
        continue;
      }

      // Compare effective fields (including sub-rank amendments like 2-1)
      const amountChanged = (bEntry.effectiveAmount ?? null) !== (aEntry.effectiveAmount ?? null);
      const debtorChanged = normStr(bEntry.effectiveDebtor) !== normStr(aEntry.effectiveDebtor);
      const holdersChanged =
        formatHolders(bEntry.effectiveHolders || bEntry.holders) !==
        formatHolders(aEntry.effectiveHolders || aEntry.holders);
      const purposeChanged = bEntry.purpose !== aEntry.purpose;
      const amendCountChanged = (bEntry.amendments?.length || 0) !== (aEntry.amendments?.length || 0);

      if (amountChanged || debtorChanged || holdersChanged || purposeChanged || amendCountChanged) {
        const latestAmend = (aEntry.amendments || []).slice(-1)[0];
        const evidenceParts = [];
        if (latestAmend && amendCountChanged) {
          evidenceParts.push(`부기등기 ${latestAmend.rank}번 ${latestAmend.purpose}${latestAmend.receiptDate ? ` (${latestAmend.receiptDate})` : ""}`);
        }
        if (amountChanged) {
          evidenceParts.push(
            `금액 ${(bEntry.effectiveAmount ?? 0).toLocaleString("en-US")}원 → ${(aEntry.effectiveAmount ?? 0).toLocaleString("en-US")}원`,
          );
        }
        if (debtorChanged) evidenceParts.push(`채무자 변경`);
        if (holdersChanged) evidenceParts.push(`권리자/지분 변경`);
        changes.push({
          changeType: "modified",
          section: sectionKey,
          key: rank,
          label: `${sectionLabel} ${rank}번 ${aEntry.purpose}`,
          beforeValue: summarizeEntry(bEntry),
          afterValue: summarizeEntry(aEntry),
          evidence: evidenceParts.join(", ") || "등기 내용 변경",
          riskFlag: RISK_CATEGORIES.has(aEntry.category),
        });
      }
    }

    // Check newly added entries in after (skip pure cancellation rows whose target is already reported)
    for (const [rank, aEntry] of aMainMap.entries()) {
      if (bMainMap.has(rank)) continue;
      if (aEntry.cancelled) continue;
      changes.push({
        changeType: "added",
        section: sectionKey,
        key: rank,
        label: `${sectionLabel} ${rank}번 ${aEntry.purpose}`,
        beforeValue: null,
        afterValue: summarizeEntry(aEntry),
        evidence: `이후본 ${sectionLabel} 신규 등재${aEntry.receiptDate ? ` (${aEntry.receiptDate})` : ""}`,
        riskFlag: RISK_CATEGORIES.has(aEntry.category),
      });
    }
  }

  return changes;
}

function diffCorporate(before, after, unconfirmedItems) {
  const changes = [];
  const bA = before.analysis;
  const aA = after.analysis;

  // 1. Company scalar fields
  const scalarFields = [
    ["company.name", "상호", bA.company?.name, aA.company?.name, true],
    ["company.headOffice", "본점", bA.company?.headOffice, aA.company?.headOffice, true],
    ["company.capital", "자본금", bA.company?.capital, aA.company?.capital, true],
    ["company.parValue", "1주의 금액", bA.company?.parValue, aA.company?.parValue, true],
    ["company.authorizedShares", "발행할 주식의 총수", bA.company?.authorizedShares, aA.company?.authorizedShares, false],
    ["company.issuedShares", "발행주식의 총수", bA.company?.issuedShares, aA.company?.issuedShares, true],
    ["company.noticeMethod", "공고방법", bA.company?.noticeMethod, aA.company?.noticeMethod, false],
    ["company.dissolution", "해산·청산", bA.company?.dissolution, aA.company?.dissolution, true],
    ["meta.jurisdiction", "관할등기소", bA.meta?.jurisdiction, aA.meta?.jurisdiction, true],
    ["meta.registryNo", "등기번호", bA.meta?.registryNo, aA.meta?.registryNo, false],
  ];
  for (const [key, label, bvRaw, avRaw, isRisk] of scalarFields) {
    const bv = bvRaw === undefined || bvRaw === "" ? null : bvRaw;
    const av = avRaw === undefined || avRaw === "" ? null : avRaw;
    if (bv === av) continue;
    if (bv === null && av !== null) {
      changes.push({
        changeType: "added",
        section: "company",
        key,
        label,
        beforeValue: null,
        afterValue: av,
        evidence: "이후본 원문 기재 추가",
        riskFlag: isRisk,
      });
    } else if (bv !== null && av === null) {
      changes.push({
        changeType: "absent_in_after",
        section: "company",
        key,
        label,
        beforeValue: bv,
        afterValue: null,
        evidence: absenceReasonText(aA.meta),
        riskFlag: false,
      });
      unconfirmedItems.push({
        code: "ABSENT_WITHOUT_CANCELLATION_EVIDENCE",
        section: "company",
        field: key,
        message: `${label} 항목이 이후본에 명시적 말소 근거 없이 미기재되었다(말소 단정 금지).`,
      });
    } else {
      changes.push({
        changeType: "modified",
        section: "company",
        key,
        label,
        beforeValue: bv,
        afterValue: av,
        evidence:
          key === "meta.jurisdiction"
            ? "관할등기소 변경(관외 본점이전 등 확인 필요)"
            : `${label} 변경`,
        riskFlag: isRisk,
      });
    }
  }

  // 2. Purposes
  const bPurposes = new Map((bA.company?.purposes || []).map((p) => [normCompact(p), p]));
  const aPurposes = new Map((aA.company?.purposes || []).map((p) => [normCompact(p), p]));
  for (const [k, rawP] of aPurposes.entries()) {
    if (!bPurposes.has(k)) {
      changes.push({
        changeType: "added",
        section: "purposes",
        key: rawP,
        label: "목적",
        beforeValue: null,
        afterValue: rawP,
        evidence: "이후본 목적 추가",
        riskFlag: false,
      });
    }
  }
  for (const [k, rawP] of bPurposes.entries()) {
    if (aPurposes.has(k)) continue;
    if (after.cancelledPurposes.has(k)) {
      changes.push({
        changeType: "explicitly_cancelled",
        section: "purposes",
        key: rawP,
        label: "목적",
        beforeValue: rawP,
        afterValue: null,
        evidence: "이후본 원문 [말소] 표기 확인",
        riskFlag: false,
      });
    } else {
      changes.push({
        changeType: "absent_in_after",
        section: "purposes",
        key: rawP,
        label: "목적",
        beforeValue: rawP,
        afterValue: null,
        evidence: absenceReasonText(aA.meta),
        riskFlag: false,
      });
      unconfirmedItems.push({
        code: "ABSENT_WITHOUT_CANCELLATION_EVIDENCE",
        section: "purposes",
        field: rawP,
        message: `목적 '${rawP}' 항목이 이후본에 명시적 말소 근거 없이 미기재되었다.`,
      });
    }
  }

  // 3. Branches
  const bBranches = new Map((bA.company?.branches || []).map((b) => [normCompact(b.text), b]));
  const aBranches = new Map((aA.company?.branches || []).map((b) => [normCompact(b.text), b]));
  for (const [k, ab] of aBranches.entries()) {
    const bb = bBranches.get(k);
    if (!bb) {
      if (ab.active) {
        changes.push({
          changeType: "added",
          section: "branches",
          key: ab.text,
          label: "지점",
          beforeValue: null,
          afterValue: ab.text,
          evidence: "이후본 지점 신설",
          riskFlag: false,
        });
      }
    } else if (bb.active && !ab.active) {
      changes.push({
        changeType: "explicitly_cancelled",
        section: "branches",
        key: ab.text,
        label: "지점",
        beforeValue: bb.text,
        afterValue: `${ab.text} [말소/폐지]`,
        evidence: "이후본 원문 지점 말소/폐지 확인",
        riskFlag: false,
      });
    }
  }
  for (const [k, bb] of bBranches.entries()) {
    if (!aBranches.has(k) && bb.active) {
      changes.push({
        changeType: "absent_in_after",
        section: "branches",
        key: bb.text,
        label: "지점",
        beforeValue: bb.text,
        afterValue: null,
        evidence: absenceReasonText(aA.meta),
        riskFlag: false,
      });
      unconfirmedItems.push({
        code: "ABSENT_WITHOUT_CANCELLATION_EVIDENCE",
        section: "branches",
        field: bb.text,
        message: `지점 '${bb.text}' 항목이 이후본에 명시적 말소 근거 없이 미기재되었다.`,
      });
    }
  }

  // 4. Officers (with strict homonym detection using private in-memory RRN SHA-256 hashes)
  const groupByKey = (officers) => {
    const m = new Map();
    for (const o of officers || []) {
      const k = `${o.position}|${o.name}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(o);
    }
    return m;
  };
  const bOff = groupByKey(bA.officers);
  const aOff = groupByKey(aA.officers);
  const allKeys = [...new Set([...bOff.keys(), ...aOff.keys()])];

  for (const k of allKeys) {
    const [position, name] = k.split("|");
    const bList = bOff.get(k) || [];
    const aList = aOff.get(k) || [];
    const bHashes = before.officerFingerprints.get(k) || [];
    const aHashes = after.officerFingerprints.get(k) || [];

    // Intra-document duplicate officer name + position → cannot disambiguate reliably
    if (bList.length > 1 || aList.length > 1) {
      const distinctHashes = new Set([...bHashes, ...aHashes]);
      const code = distinctHashes.size >= 2 ? "HOMONYM_OFFICER_CONFLICT" : "HOMONYM_OFFICER_UNCONFIRMED";
      unconfirmedItems.push({
        code,
        section: "officers",
        field: `${position} ${name}`,
        message: `동일 직위·성명 임원(${position} ${name})이 한 문서에 복수 기재되어 동명이인 구분 확인이 필요하다.`,
      });
      changes.push({
        changeType: "unconfirmed",
        section: "officers",
        key: `${position} ${name}`,
        label: `임원 ${position} ${name}`,
        beforeValue: `이전 ${bList.length}건`,
        afterValue: `이후 ${aList.length}건`,
        evidence: "동일 직위·성명 복수 기재로 개별 동일인 여부를 단정할 수 없음",
        riskFlag: true,
      });
      continue;
    }

    const bO = bList[0] || null;
    const aO = aList[0] || null;

    if (bO && aO) {
      // Cross-document homonym conflict via private RRN hash
      if (bHashes.length > 0 && aHashes.length > 0 && !setsOverlap(bHashes, aHashes)) {
        unconfirmedItems.push({
          code: "HOMONYM_OFFICER_CONFLICT",
          section: "officers",
          field: `${position} ${name}`,
          message: `동일 직위·성명 임원(${position} ${name})의 신원 정보가 이전·이후본 간 서로 달라 동명이인으로 판단한다.`,
        });
        changes.push({
          changeType: "unconfirmed",
          section: "officers",
          key: `${position} ${name}`,
          label: `임원 ${position} ${name}`,
          beforeValue: `${position} ${name} (취임 ${bO.appointedDate || "미기재"})`,
          afterValue: `${position} ${name} (취임 ${aO.appointedDate || "미기재"})`,
          evidence: "신원 대조 결과 서로 다른 사람(동명이인)으로 확인되어 변경/중임으로 단정 금지",
          riskFlag: true,
        });
        continue;
      }

      // No RRN hashes available, appointedDate changed without reappointment → potential homonym
      if (
        (bHashes.length === 0 || aHashes.length === 0) &&
        bO.appointedDate &&
        aO.appointedDate &&
        bO.appointedDate !== aO.appointedDate &&
        !aO.reappointedDate
      ) {
        unconfirmedItems.push({
          code: "HOMONYM_OFFICER_UNCONFIRMED",
          section: "officers",
          field: `${position} ${name}`,
          message: `동일 직위·성명 임원(${position} ${name})의 취임일이 달라졌으나 신원 근거가 없어 동명이인/재선임 구분이 미확인이다.`,
        });
        changes.push({
          changeType: "unconfirmed",
          section: "officers",
          key: `${position} ${name}`,
          label: `임원 ${position} ${name}`,
          beforeValue: `취임 ${bO.appointedDate}`,
          afterValue: `취임 ${aO.appointedDate}`,
          evidence: "주민등록번호 신원 근거 부재로 동일인 여부 미확인",
          riskFlag: true,
        });
        continue;
      }

      if (bO.active && !aO.active) {
        changes.push({
          changeType: "explicitly_cancelled",
          section: "officers",
          key: `${position} ${name}`,
          label: `임원 ${position} ${name}`,
          beforeValue: `현행 (취임 ${bO.appointedDate || "미기재"}${bO.reappointedDate ? `, 중임 ${bO.reappointedDate}` : ""})`,
          afterValue: `퇴임/사임/말소${aO.resignedDate ? ` (${aO.resignedDate})` : ""}`,
          evidence: aO.resignedDate ? `이후본 사임·퇴임·해임일 ${aO.resignedDate} 기재` : "이후본 원문 사임/말소 표기 확인",
          riskFlag: true,
        });
      } else if (!bO.active && aO.active) {
        changes.push({
          changeType: "added",
          section: "officers",
          key: `${position} ${name}`,
          label: `임원 ${position} ${name}`,
          beforeValue: "비현행/말소",
          afterValue: `현행 (취임 ${aO.appointedDate || "미기재"}${aO.reappointedDate ? `, 중임 ${aO.reappointedDate}` : ""})`,
          evidence: "이후본 현행 임원 등재",
          riskFlag: true,
        });
      } else if (bO.active && aO.active) {
        if ((bO.reappointedDate || null) !== (aO.reappointedDate || null) || (bO.appointedDate || null) !== (aO.appointedDate || null)) {
          changes.push({
            changeType: "modified",
            section: "officers",
            key: `${position} ${name}`,
            label: `임원 ${position} ${name}`,
            beforeValue: `취임 ${bO.appointedDate || "미기재"}${bO.reappointedDate ? `, 중임 ${bO.reappointedDate}` : ""}`,
            afterValue: `취임 ${aO.appointedDate || "미기재"}${aO.reappointedDate ? `, 중임 ${aO.reappointedDate}` : ""}`,
            evidence: aO.reappointedDate ? `중임일 ${aO.reappointedDate} 변경` : "취임일 변경",
            riskFlag: true,
          });
        }
      }
      continue;
    }

    if (bO && !aO) {
      if (bO.active) {
        changes.push({
          changeType: "absent_in_after",
          section: "officers",
          key: `${position} ${name}`,
          label: `임원 ${position} ${name}`,
          beforeValue: `현행 (취임 ${bO.appointedDate || "미기재"}${bO.reappointedDate ? `, 중임 ${bO.reappointedDate}` : ""})`,
          afterValue: null,
          evidence: absenceReasonText(aA.meta),
          riskFlag: false,
        });
        unconfirmedItems.push({
          code: "ABSENT_WITHOUT_CANCELLATION_EVIDENCE",
          section: "officers",
          field: `${position} ${name}`,
          message: `현행 임원 ${position} ${name}이 이후본에 명시적 사임·말소 근거 없이 미기재되었다.`,
        });
      }
      continue;
    }

    if (!bO && aO && aO.active) {
      changes.push({
        changeType: "added",
        section: "officers",
        key: `${position} ${name}`,
        label: `임원 ${position} ${name}`,
        beforeValue: null,
        afterValue: `현행 (취임 ${aO.appointedDate || "미기재"}${aO.reappointedDate ? `, 중임 ${aO.reappointedDate}` : ""})`,
        evidence: "이후본 신규 임원 등재",
        riskFlag: true,
      });
    }
  }

  return changes;
}

export function compareRegistries(beforeInput, afterInput, options = {}) {
  const mode = options.watch ? "watch" : "compare";
  const asOfDate = options.asOfDate || new Date().toISOString().slice(0, 10);
  const kind = options.kind || null;

  const before = normalizeComparisonInput(beforeInput, { sideLabel: "before", kind, asOfDate });
  const after = normalizeComparisonInput(afterInput, { sideLabel: "after", kind, asOfDate });

  const unconfirmedItems = [];
  const evidenceCheck = verifyEvidenceSufficiency(before, after, unconfirmedItems);
  const identityCheck = verifyTargetIdentity(before, after, unconfirmedItems);
  const timeCheck = verifyTimeEvidence(before, after, { beforeDate: options.beforeDate, afterDate: options.afterDate }, unconfirmedItems);

  const gatesPassed =
    evidenceCheck.status === "CONFIRMED" &&
    identityCheck.status === "CONFIRMED" &&
    timeCheck.status === "CONFIRMED";

  if (!gatesPassed) {
    return mask({
      schemaVersion: COMPARE_SCHEMA_VERSION,
      mode,
      comparisonStatus: "UNCONFIRMED",
      ...(mode === "watch" ? { watchStatus: "UNCONFIRMED_CANNOT_VERIFY" } : {}),
      hasConfirmedChanges: false,
      kind: identityCheck.kind || before.analysis?.kind || after.analysis?.kind || null,
      beforeSource: before.source,
      afterSource: after.source,
      identityCheck,
      timeCheck,
      evidenceCheck,
      counts: {
        added: 0,
        modified: 0,
        explicitly_cancelled: 0,
        absent_in_after: 0,
        unconfirmed: unconfirmedItems.length,
        riskFlagCount: 0,
      },
      changes: [],
      unconfirmedItems,
      safety: { ...COMPARE_SAFETY_META },
    });
  }

  const changes =
    identityCheck.kind === "real_estate"
      ? diffRealEstate(before, after, unconfirmedItems)
      : diffCorporate(before, after, unconfirmedItems);

  const counts = {
    added: changes.filter((c) => c.changeType === "added").length,
    modified: changes.filter((c) => c.changeType === "modified").length,
    explicitly_cancelled: changes.filter((c) => c.changeType === "explicitly_cancelled").length,
    absent_in_after: changes.filter((c) => c.changeType === "absent_in_after").length,
    unconfirmed: changes.filter((c) => c.changeType === "unconfirmed").length,
    riskFlagCount: changes.filter((c) => c.riskFlag).length,
  };

  const confirmedChangeCount = counts.added + counts.modified + counts.explicitly_cancelled;
  const hasConfirmedChanges = confirmedChangeCount > 0;
  const hasAmbiguity = counts.absent_in_after > 0 || counts.unconfirmed > 0;

  const watchStatus = hasConfirmedChanges
    ? "CHANGES_DETECTED"
    : hasAmbiguity
      ? "UNCONFIRMED_CANNOT_VERIFY"
      : "NO_CHANGES_DETECTED";

  return mask({
    schemaVersion: COMPARE_SCHEMA_VERSION,
    mode,
    comparisonStatus: "CONFIRMED",
    ...(mode === "watch" ? { watchStatus } : {}),
    hasConfirmedChanges,
    kind: identityCheck.kind,
    beforeSource: before.source,
    afterSource: after.source,
    identityCheck,
    timeCheck,
    evidenceCheck,
    counts,
    changes,
    unconfirmedItems,
    safety: { ...COMPARE_SAFETY_META },
  });
}

export function checkRegistryWatch(beforeInput, afterInput, options = {}) {
  return compareRegistries(beforeInput, afterInput, { ...options, watch: true });
}
