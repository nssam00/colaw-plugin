// Office isolation and multi-corporation selection for colaw-corp-compare.
// Fail-closed: never guess between multiple corporations in the same office.
import { ColawCorpCompareError } from "./errors.mjs";
import {
  makeCorpKey,
  normalizeBusinessNo,
  normalizeCompanyName,
  normalizeCorpRegNo,
} from "./legal-rules.mjs";

function extractIdentityFromObject(obj, sourceLabel) {
  if (!obj || typeof obj !== "object") return null;
  const corpRegNo = normalizeCorpRegNo(
    obj.corpRegNo ||
      obj.corporateRegistrationNumber ||
      obj.corpRegNumber ||
      obj.meta?.corpRegNo ||
      obj.downstreamHints?.week4_officerExpiry?.corpRegNo ||
      obj.법인등록번호,
  );
  const businessNumber = normalizeBusinessNo(
    obj.businessNumber ||
      obj.bizNo ||
      obj.company?.businessNumber ||
      obj.사업자등록번호,
  );
  const companyName = String(
    obj.companyName ||
      obj.corpName ||
      obj.sangho ||
      obj.company?.name ||
      obj.name ||
      obj.downstreamHints?.week4_officerExpiry?.companyName ||
      obj.상호 ||
      obj.의뢰인 ||
      "",
  ).trim() || null;
  const clientSeqRaw = obj.clientSeq ?? obj.clientseq ?? obj._ids?.clientseq ?? null;
  const clientSeq = clientSeqRaw != null && String(clientSeqRaw).trim() && String(clientSeqRaw).trim() !== "0"
    ? String(clientSeqRaw).trim()
    : null;
  const corpKey = makeCorpKey({ corpKey: obj.corpKey, corpRegNo, businessNumber, companyName });
  const officeId = obj.officeId ? String(obj.officeId).trim() : null;

  if (!corpKey && !corpRegNo && !businessNumber && !companyName && !clientSeq) {
    return null;
  }
  return {
    officeId,
    corpKey,
    corpRegNo,
    businessNumber,
    clientSeq,
    companyName,
    sourceLabel,
  };
}

function identitiesReferToSameCorp(a, b) {
  if (!a || !b) return false;
  if (a.corpRegNo && b.corpRegNo) {
    return a.corpRegNo === b.corpRegNo;
  }
  if (a.businessNumber && b.businessNumber) {
    return a.businessNumber === b.businessNumber;
  }
  if (a.corpKey && b.corpKey && a.corpKey === b.corpKey) {
    return true;
  }
  if (a.clientSeq && b.clientSeq && a.clientSeq === b.clientSeq) {
    return true;
  }
  if (a.companyName && b.companyName) {
    return normalizeCompanyName(a.companyName) === normalizeCompanyName(b.companyName);
  }
  return false;
}

function mergeIdentity(target, incoming) {
  if (!target.corpRegNo && incoming.corpRegNo) target.corpRegNo = incoming.corpRegNo;
  if (!target.businessNumber && incoming.businessNumber) target.businessNumber = incoming.businessNumber;
  if (!target.clientSeq && incoming.clientSeq) target.clientSeq = incoming.clientSeq;
  if (!target.companyName && incoming.companyName) target.companyName = incoming.companyName;
  if (!target.officeId && incoming.officeId) target.officeId = incoming.officeId;
  if ((!target.corpKey || target.corpKey.startsWith("corp-name:")) && incoming.corpKey) {
    if (incoming.corpKey.startsWith("corp:") || !target.corpKey) {
      target.corpKey = incoming.corpKey;
    }
  }
  target.corpKey = makeCorpKey(target);
  if (!target.sources.includes(incoming.sourceLabel)) {
    target.sources.push(incoming.sourceLabel);
  }
}

export function collectCorporationCandidates(bundle = {}) {
  const raw = [];
  const push = (obj, label) => {
    const id = extractIdentityFromObject(obj, label);
    if (id) raw.push(id);
  };

  // Top-level explicit hint (only if provided directly)
  if (bundle.corpKey || bundle.corpRegNo || bundle.companyName || bundle.clientSeq) {
    push(bundle, "bundle");
  }

  // colaw (clients[], rows[], or single detail)
  const colaw = bundle.colaw;
  if (colaw) {
    if (Array.isArray(colaw)) {
      for (const item of colaw) push(item, "colaw");
    } else if (typeof colaw === "object") {
      if (Array.isArray(colaw.clients)) {
        for (const c of colaw.clients) push(c, "colaw.clients");
      }
      if (Array.isArray(colaw.rows)) {
        for (const r of colaw.rows) push(r, "colaw.rows");
      }
      if (colaw.client && typeof colaw.client === "object") {
        // colaw client-detail grouped object
        const flat = flattenColawClientDetail(colaw.client);
        push({ ...flat, clientseq: colaw.clientseq, officeId: colaw.officeId }, "colaw.client");
      }
      if (!Array.isArray(colaw.clients) && !Array.isArray(colaw.rows) && !colaw.client) {
        push(colaw, "colaw");
      }
    }
  }

  // registry
  if (bundle.registry && typeof bundle.registry === "object") {
    push(bundle.registry, "registry");
  }

  // officers
  const officers = bundle.officers;
  if (officers) {
    if (Array.isArray(officers)) {
      for (const o of officers) push(o, "officers");
    } else if (typeof officers === "object") {
      push(officers, "officers");
      for (const list of [officers.records, officers.rows, officers.officers]) {
        if (Array.isArray(list)) {
          for (const row of list) {
            if (row && (row.corpRegNo || row.corpKey || row.companyName)) {
              push(
                {
                  officeId: row.officeId,
                  corpKey: row.corpKey,
                  corpRegNo: row.corpRegNo || row.corporateRegistrationNumber,
                  companyName: row.companyName,
                },
                "officers.records",
              );
            }
          }
        }
      }
    }
  }

  // shareholders
  const sh = bundle.shareholders;
  if (sh && typeof sh === "object") {
    push(sh, "shareholders");
    if (Array.isArray(sh.shareholders)) {
      for (const row of sh.shareholders) {
        if (row && (row.corpRegNo || row.corpKey || row.companyName)) {
          push(
            {
              officeId: row.officeId,
              corpKey: row.corpKey,
              corpRegNo: row.corpRegNo,
              companyName: row.companyName,
            },
            "shareholders.rows",
          );
        }
      }
    }
  }

  // articles
  if (bundle.articles && typeof bundle.articles === "object") {
    push(bundle.articles, "articles");
  }

  // proposedChanges
  if (bundle.proposedChanges && typeof bundle.proposedChanges === "object") {
    push(bundle.proposedChanges, "proposedChanges");
    if (Array.isArray(bundle.proposedChanges.officers)) {
      for (const row of bundle.proposedChanges.officers) {
        if (row && (row.corpRegNo || row.corpKey || row.companyName)) {
          push(
            {
              officeId: row.officeId,
              corpKey: row.corpKey,
              corpRegNo: row.corpRegNo,
              companyName: row.companyName,
            },
            "proposedChanges.officers",
          );
        }
      }
    }
  }

  // Deduplicate/merge by identity
  const merged = [];
  for (const item of raw) {
    const existing = merged.find((m) => identitiesReferToSameCorp(m, item));
    if (existing) {
      mergeIdentity(existing, item);
    } else {
      merged.push({ ...item, sources: [item.sourceLabel] });
    }
  }
  return merged;
}

export function flattenColawClientDetail(clientObj = {}) {
  const flat = {};
  for (const [k, v] of Object.entries(clientObj)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [sk, sv] of Object.entries(v)) {
        if (sv != null && String(sv).trim() !== "") flat[sk] = sv;
      }
    } else if (v != null && String(v).trim() !== "") {
      flat[k] = v;
    }
  }
  return {
    companyName: flat.sangho || flat.companyName || flat.clientName || flat["상호"] || flat["의뢰인"] || null,
    corpRegNo: normalizeCorpRegNo(flat.corpRegNo || flat.corpno || flat.corporateRegistrationNumber || flat["법인등록번호"]),
    businessNumber: normalizeBusinessNo(flat.businessNumber || flat.bizno || flat.saupno || flat["사업자등록번호"]),
    headOffice: flat.address || flat.addr || flat.headOffice || flat["주소"] || flat["본점"] || null,
    capital: flat.capital != null ? Number(String(flat.capital).replace(/[^\d]/g, "")) || null : null,
    fiscalMonth: flat.fiscalMonth || flat["결산월"] || null,
    representative: flat.ceo || flat.representative || flat["대표자"] || null,
    asOfDate: flat.updatedAt || flat.asOfDate || flat["수정일"] || flat["기준일"] || null,
  };
}

export function assertOfficeIsolation(bundle = {}, targetOfficeId = "") {
  const expected = String(targetOfficeId || bundle.officeId || "").trim();
  if (!expected) {
    throw new ColawCorpCompareError(
      "COLAW_BAD_INPUT",
      "사무소 격리를 위해 officeId(--office-id 또는 입력 JSON officeId)가 필수다",
    );
  }

  const check = (found, label) => {
    if (found != null && String(found).trim() !== "" && String(found).trim() !== expected) {
      throw new ColawCorpCompareError(
        "COLAW_DENIED",
        `타 사무소 데이터 혼입 차단(${label}: 기대=${expected}, 발견=${found})`,
        {
          violation: "OFFICE_ISOLATION_VIOLATION",
          expectedOfficeId: expected,
          foundOfficeId: String(found).trim(),
          source: label,
        },
      );
    }
  };

  const visited = new WeakSet();
  const scanRecursive = (node, label) => {
    if (!node || typeof node !== "object") return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        scanRecursive(node[i], `${label}[${i}]`);
      }
      return;
    }

    if (Object.hasOwn(node, "officeId")) {
      check(node.officeId, label === "bundle" ? "bundle" : label);
    }
    if (Object.hasOwn(node, "targetOfficeId")) {
      check(node.targetOfficeId, `${label}.targetOfficeId`);
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === "officeId" || k === "targetOfficeId") continue;
      if (v && typeof v === "object") {
        const nextLabel = label === "bundle" ? k : `${label}.${k}`;
        scanRecursive(v, nextLabel);
      }
    }
  };

  scanRecursive(bundle, "bundle");
  return expected;
}

export function recordBelongsToCorporation(record, targetIdentity, { requireIdentifier = false } = {}) {
  if (!record || typeof record !== "object") return !requireIdentifier;
  const recReg = normalizeCorpRegNo(
    record.corpRegNo || record.corporateRegistrationNumber || record.corpRegNumber || record["법인등록번호"],
  );
  const recBiz = normalizeBusinessNo(record.businessNumber || record.bizNo || record["사업자등록번호"]);
  const recName = String(
    record.companyName || record.corpName || record.sangho || record["상호"] || record["의뢰인"] || "",
  ).trim() || null;
  const recSeqRaw = record.clientSeq ?? record.clientseq ?? record._ids?.clientseq ?? null;
  const recSeq = recSeqRaw != null && String(recSeqRaw).trim() && String(recSeqRaw).trim() !== "0"
    ? String(recSeqRaw).trim()
    : null;
  const explicitRecKey = record.corpKey && String(record.corpKey).trim() ? String(record.corpKey).trim() : null;
  const recKey = makeCorpKey({ corpKey: explicitRecKey, corpRegNo: recReg, businessNumber: recBiz, companyName: recName });

  const hasStrongId = Boolean(recReg || recBiz || recSeq || (explicitRecKey && !explicitRecKey.startsWith("corp-name:")));
  const hasAnyId = Boolean(hasStrongId || explicitRecKey || recName);

  // Inherit target only when allowed and row carries zero corporation identifiers (single-corp scoped table).
  if (!hasAnyId) return !requireIdentifier;

  // Check ALL present strong identifiers; any single conflict fails closed.
  if (targetIdentity.corpRegNo && recReg && targetIdentity.corpRegNo !== recReg) return false;
  if (targetIdentity.businessNumber && recBiz && targetIdentity.businessNumber !== recBiz) return false;
  if (targetIdentity.clientSeq && recSeq && targetIdentity.clientSeq !== recSeq) return false;
  if (explicitRecKey && targetIdentity.corpKey) {
    if (explicitRecKey.startsWith("corp:") && targetIdentity.corpKey.startsWith("corp:")) {
      if (explicitRecKey !== targetIdentity.corpKey) return false;
    } else if (explicitRecKey.startsWith("biz:") && targetIdentity.corpKey.startsWith("biz:")) {
      if (explicitRecKey !== targetIdentity.corpKey) return false;
    } else if (explicitRecKey !== targetIdentity.corpKey) {
      // Explicit corpKey present with different prefix or value: verify consistency with derived strong IDs
      const recCorpDigits = explicitRecKey.startsWith("corp:") ? explicitRecKey.slice(5) : null;
      const targetCorpDigits = targetIdentity.corpRegNo ? targetIdentity.corpRegNo.replace(/\D/g, "") : null;
      if (recCorpDigits && targetCorpDigits && recCorpDigits !== targetCorpDigits) return false;
      const recBizDigits = explicitRecKey.startsWith("biz:") ? explicitRecKey.slice(4) : null;
      const targetBizDigits = targetIdentity.businessNumber ? targetIdentity.businessNumber.replace(/\D/g, "") : null;
      if (recBizDigits && targetBizDigits && recBizDigits !== targetBizDigits) return false;
      if (explicitRecKey.startsWith("corp-name:") && targetIdentity.companyName) {
        if (normalizeCompanyName(explicitRecKey.slice("corp-name:".length)) !== normalizeCompanyName(targetIdentity.companyName)) {
          return false;
        }
      } else if (!recCorpDigits && !recBizDigits && !explicitRecKey.startsWith("corp-name:")) {
        return false;
      }
    }
  }

  // Also check explicit corpKey embedded as corp:<13digits> even if targetIdentity used biz/name corpKey
  if (explicitRecKey?.startsWith("corp:") && targetIdentity.corpRegNo) {
    if (explicitRecKey !== `corp:${targetIdentity.corpRegNo.replace(/\D/g, "")}`) return false;
  }
  if (explicitRecKey?.startsWith("biz:") && targetIdentity.businessNumber) {
    if (explicitRecKey !== `biz:${targetIdentity.businessNumber.replace(/\D/g, "")}`) return false;
  }

  // If the row has a corpRegNo/businessNumber/clientSeq/corpKey that matches target, accept only if companyName doesn't contradict when no strong ID matched
  const matchedStrongId = Boolean(
    (targetIdentity.corpRegNo && recReg && targetIdentity.corpRegNo === recReg) ||
    (targetIdentity.businessNumber && recBiz && targetIdentity.businessNumber === recBiz) ||
    (targetIdentity.clientSeq && recSeq && targetIdentity.clientSeq === recSeq) ||
    (explicitRecKey && targetIdentity.corpKey && explicitRecKey === targetIdentity.corpKey && !explicitRecKey.startsWith("corp-name:")),
  );
  if (matchedStrongId) return true;

  // No strong ID matched: fail closed if row carries an unverified strong ID while target lacks that strong ID
  if (hasStrongId && requireIdentifier) return false;
  if (recReg && !targetIdentity.corpRegNo) return false;
  if (recBiz && !targetIdentity.businessNumber) return false;
  if (explicitRecKey && (explicitRecKey.startsWith("corp:") || explicitRecKey.startsWith("biz:"))) {
    if (explicitRecKey !== targetIdentity.corpKey) return false;
  }

  // Fallback to companyName equality check (regardless of whether targetIdentity has corpRegNo!)
  if (recName) {
    if (!targetIdentity.companyName) return false;
    return normalizeCompanyName(targetIdentity.companyName) === normalizeCompanyName(recName);
  }
  if (targetIdentity.corpKey && recKey) {
    return targetIdentity.corpKey === recKey;
  }
  return !requireIdentifier;
}

export function selectCorporation(bundle = {}, options = {}) {
  const targetOfficeId = assertOfficeIsolation(bundle, options.officeId || bundle.officeId);

  const candidates = collectCorporationCandidates(bundle);
  if (!candidates.length) {
    const result = {
      status: "NO_MATCH",
      officeId: targetOfficeId,
      selected: null,
      candidates: [],
      otherCorporationsInOffice: [],
      message: "선택 가능한 법인 식별자(corpKey·corpRegNo·clientSeq·companyName)가 없다",
    };
    if (options.strict !== false) {
      throw new ColawCorpCompareError("COLAW_BAD_INPUT", result.message, { status: result.status });
    }
    return result;
  }

  const selCorpKey = String(options.corpKey || bundle.selectedCorp?.corpKey || "").trim() || null;
  const selCorpRegNo = normalizeCorpRegNo(options.corpRegNo || bundle.selectedCorp?.corpRegNo);
  const selClientSeq = String(options.clientSeq || bundle.selectedCorp?.clientSeq || "").trim() || null;
  const selCompanyName = String(options.companyName || bundle.selectedCorp?.companyName || "").trim() || null;
  const hasExplicitSelector = Boolean(selCorpKey || selCorpRegNo || selClientSeq || selCompanyName);

  let matched = candidates;
  if (hasExplicitSelector) {
    // Priority: corpKey > corpRegNo > clientSeq > normalized companyName
    if (selCorpKey) {
      matched = matched.filter((c) => c.corpKey === selCorpKey);
    }
    if (selCorpRegNo) {
      matched = matched.filter((c) => c.corpRegNo === selCorpRegNo);
    }
    if (selClientSeq) {
      matched = matched.filter((c) => c.clientSeq === selClientSeq);
    }
    if (selCompanyName) {
      const targetNorm = normalizeCompanyName(selCompanyName);
      matched = matched.filter((c) => c.companyName && normalizeCompanyName(c.companyName) === targetNorm);
    }
  }

  if (matched.length === 0) {
    const result = {
      status: "NO_MATCH",
      officeId: targetOfficeId,
      selected: null,
      candidates: candidates.map(stripCandidateSources),
      otherCorporationsInOffice: candidates.map(stripCandidateSources),
      message: `지정한 선택 조건과 일치하는 법인이 사무소(${targetOfficeId}) 후보에 없다`,
    };
    if (options.strict !== false) {
      throw new ColawCorpCompareError("COLAW_BAD_INPUT", result.message, { status: result.status, candidates: result.candidates });
    }
    return result;
  }

  if (matched.length > 1) {
    const result = {
      status: "AMBIGUOUS_CORP_SELECTION",
      officeId: targetOfficeId,
      selected: null,
      candidates: matched.map(stripCandidateSources),
      otherCorporationsInOffice: candidates.map(stripCandidateSources),
      message: hasExplicitSelector
        ? `선택 조건에 ${matched.length}개 법인이 동시에 일치해 추측하지 않고 중단한다. corpRegNo 또는 corpKey를 명시한다.`
        : `사무소(${targetOfficeId}) 내 ${matched.length}개 법인이 감지되었다. 혼입 방지를 위해 --corp-key 또는 --corp-reg-no 로 대상 법인을 선택한다.`,
    };
    if (options.strict !== false) {
      throw new ColawCorpCompareError("COLAW_BAD_INPUT", result.message, {
        status: result.status,
        candidates: result.candidates,
      });
    }
    return result;
  }

  const chosen = matched[0];
  const selected = {
    officeId: targetOfficeId,
    corpKey: makeCorpKey(chosen),
    corpRegNo: chosen.corpRegNo || null,
    businessNumber: chosen.businessNumber || null,
    clientSeq: chosen.clientSeq || null,
    companyName: chosen.companyName || null,
  };
  const otherCorporationsInOffice = candidates
    .filter((c) => !identitiesReferToSameCorp(c, selected))
    .map(stripCandidateSources);

  return {
    status: "SINGLE_SELECTED",
    officeId: targetOfficeId,
    selected,
    candidates: candidates.map(stripCandidateSources),
    otherCorporationsInOffice,
  };
}

function stripCandidateSources(c) {
  return {
    corpKey: c.corpKey || null,
    corpRegNo: c.corpRegNo || null,
    businessNumber: c.businessNumber || null,
    clientSeq: c.clientSeq || null,
    companyName: c.companyName || null,
    sources: c.sources || [],
  };
}
