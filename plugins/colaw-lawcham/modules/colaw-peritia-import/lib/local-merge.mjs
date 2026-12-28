// Case-scoped local-only placeholder merge engine (NEVER transmits, logs, or publishes raw PII).
import { computeDeidCaseRef } from "./canonical.mjs";
import { collectVaultSecrets, ColawPeritiaImportError } from "./errors.mjs";
import { writePrivateLocalFile } from "./fs-safe.mjs";
import {
  buildLocalBoundaryMeta,
  guardNoLogPiiLeak,
  guardNoSeoIndexing,
  guardOfficeAndCaseIsolation,
} from "./guard.mjs";

const TOKEN_PLACEHOLDER_RE = /^\{\{([A-Z]+-[0-9]{2,}|CASE)\.([a-z0-9_]+)\}\}$/;

function normStr(val) {
  return val === null || val === undefined ? "" : String(val).trim();
}

function assertAllEqual(entries, { code, label, context }) {
  const present = entries.filter((e) => e.value);
  if (present.length === 0) return "";
  const first = present[0];
  for (let i = 1; i < present.length; i++) {
    if (present[i].value !== first.value) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        `${context}: ${label} 상호 충돌 차단(${first.source}=${first.value} vs ${present[i].source}=${present[i].value})`,
        { code, leftSource: first.source, rightSource: present[i].source },
      );
    }
  }
  return first.value;
}

/**
 * Exhaustively collect and cross-check officeId, corpKey, and caseRef (both explicit and derived from caseId)
 * across options, localCase, localVault (incl. nested entries), colawBundle, exchangePkg, and reviewApproval.
 * Never short-circuits with `||` so any single conflicting field is rejected with COLAW_DENIED.
 */
export function assertMutualCaseConsistency({
  optionsOfficeId = "",
  optionsCorpKey = "",
  optionsCaseRef = "",
  localCase = null,
  localVault = null,
  exchangeCaseRef = "",
  approvalCaseRef = "",
  context = "사건·사무소·법인 격리",
} = {}) {
  const vault = localVault || localCase?.localVault || null;
  const bundle = localCase?.colawBundle || null;

  const caseRefs = [];
  const pushCaseRef = (source, raw) => {
    const v = normStr(raw);
    if (v) caseRefs.push({ source, value: v });
  };
  const pushCaseId = (source, raw) => {
    const v = normStr(raw);
    if (v) caseRefs.push({ source: `${source}(파생해시)`, value: computeDeidCaseRef(v) });
  };

  pushCaseRef("options.expectedCaseRef", optionsCaseRef);
  pushCaseId("localCase.caseId", localCase?.caseId);
  pushCaseRef("localCase.expectedCaseRef", localCase?.expectedCaseRef);
  pushCaseRef("localCase.caseRef", localCase?.caseRef);
  pushCaseId("localVault.caseId", vault?.caseId);
  pushCaseRef("localVault.expectedCaseRef", vault?.expectedCaseRef);
  pushCaseRef("localVault.caseRef", vault?.caseRef);
  pushCaseRef("exchangePkg.case_ref", exchangeCaseRef);
  pushCaseRef("reviewApproval.caseRef", approvalCaseRef);

  const officeIds = [];
  const pushOffice = (source, raw) => {
    const v = normStr(raw);
    if (v) officeIds.push({ source, value: v });
  };
  pushOffice("options.officeId", optionsOfficeId);
  pushOffice("localCase.officeId", localCase?.officeId);
  pushOffice("localVault.officeId", vault?.officeId);
  pushOffice("colawBundle.compareReport.officeId", bundle?.compareReport?.officeId);
  pushOffice("colawBundle.meetingPrep.officeId", bundle?.meetingPrep?.officeId);

  const corpKeys = [];
  const pushCorp = (source, raw) => {
    const v = normStr(raw);
    if (v) corpKeys.push({ source, value: v });
  };
  pushCorp("options.corpKey", optionsCorpKey);
  pushCorp("localCase.corpKey", localCase?.corpKey);
  pushCorp("localVault.corpKey", vault?.corpKey);
  pushCorp("colawBundle.compareReport.corpKey", bundle?.compareReport?.corpKey);
  pushCorp("colawBundle.meetingPrep.corpKey", bundle?.meetingPrep?.corpKey);

  const collectNested = (obj, label) => {
    if (!obj || typeof obj !== "object") return;
    pushCaseId(`${label}.caseId`, obj.caseId);
    pushCaseRef(`${label}.caseRef`, obj.caseRef);
    pushCaseRef(`${label}.expectedCaseRef`, obj.expectedCaseRef);
    pushOffice(`${label}.officeId`, obj.officeId);
    pushCorp(`${label}.corpKey`, obj.corpKey);
  };

  if (vault && typeof vault === "object") {
    collectNested(vault.company, "localVault.company");
    collectNested(vault.caseMeta, "localVault.caseMeta");
    if (vault.officers && typeof vault.officers === "object") {
      for (const [tok, entry] of Object.entries(vault.officers)) {
        collectNested(entry, `localVault.officers.${tok}`);
      }
    }
  }

  const caseRef = assertAllEqual(caseRefs, {
    code: "CASE_REF_MISMATCH",
    label: "case_ref",
    context,
  });
  const officeId = assertAllEqual(officeIds, {
    code: "OFFICE_ISOLATION_VIOLATION",
    label: "officeId",
    context,
  });
  const corpKey = assertAllEqual(corpKeys, {
    code: "CROSS_CORP_CONTAMINATION",
    label: "corpKey",
    context,
  });

  return { caseRef, officeId, corpKey };
}

/**
 * Verify that the local vault strictly belongs to the expected office, corporation, and caseRef.
 * Rejects any cross-case, cross-office, or cross-corp contamination across all sources and nested entries.
 */
export function validateLocalVaultScope({
  localVault,
  localCase = null,
  expectedOfficeId = "",
  expectedCorpKey = "",
  expectedCaseRef = "",
  exchangeCaseRef = "",
  approvalCaseRef = "",
} = {}) {
  if (!localVault || typeof localVault !== "object" || Array.isArray(localVault)) {
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", "로컬 사건 식별정보 볼트(localVault)가 유효한 객체가 아니다");
  }

  const vaultOfficeId = normStr(localVault.officeId);
  if (expectedOfficeId && !vaultOfficeId) {
    throw new ColawPeritiaImportError("COLAW_DENIED", "로컬 볼트에 officeId가 없어 사무소 격리를 확인할 수 없다", {
      code: "OFFICE_ISOLATION_VIOLATION",
    });
  }

  const resolved = assertMutualCaseConsistency({
    optionsOfficeId: expectedOfficeId,
    optionsCorpKey: expectedCorpKey,
    optionsCaseRef: expectedCaseRef,
    localCase,
    localVault,
    exchangeCaseRef,
    approvalCaseRef,
    context: "localVault 격리 검증",
  });

  // Also run shared guard for explicit error parity when office/corp/case values are present
  guardOfficeAndCaseIsolation({
    expectedOfficeId: resolved.officeId,
    actualOfficeId: vaultOfficeId,
    expectedCorpKey: resolved.corpKey,
    actualCorpKey: normStr(localVault.corpKey),
    expectedCaseRef: resolved.caseRef,
    actualCaseRef: normStr(localVault.caseRef || localVault.expectedCaseRef),
    context: "localVault 최상위",
  });

  return {
    verified: true,
    officeId: resolved.officeId,
    corpKey: resolved.corpKey,
    caseRef: resolved.caseRef,
    secrets: collectVaultSecrets(localVault),
  };
}

function resolvePlaceholderValue(template, localVault) {
  const m = String(template || "").match(TOKEN_PLACEHOLDER_RE);
  if (!m) return { found: false, value: null, scope: "", field: "" };
  const [, token, field] = m;
  if (token.startsWith("CORP-")) {
    const comp = localVault?.company;
    if (comp && typeof comp === "object" && (!comp.token || comp.token === token)) {
      const val = comp[field];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        return { found: true, value: String(val), scope: token, field };
      }
    }
    return { found: false, value: null, scope: token, field };
  }
  if (token.startsWith("OFF-")) {
    const off = localVault?.officers?.[token];
    if (off && typeof off === "object") {
      const val = off[field];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        return { found: true, value: String(val), scope: token, field };
      }
    }
    return { found: false, value: null, scope: token, field };
  }
  if (token === "CASE") {
    const cm = localVault?.caseMeta;
    if (cm && typeof cm === "object") {
      const val = cm[field];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        return { found: true, value: String(val), scope: token, field };
      }
    }
    return { found: false, value: null, scope: token, field };
  }
  return { found: false, value: null, scope: token, field };
}

function isPlaceholderAllowedByRules(template, rules) {
  if (!rules || rules.merge_policy !== "local_merge_only" || !Array.isArray(rules.allowed_placeholders)) {
    return false;
  }
  const pat = rules.pattern ? new RegExp(rules.pattern) : TOKEN_PLACEHOLDER_RE;
  if (!pat.test(template)) return false;
  const m = template.match(TOKEN_PLACEHOLDER_RE);
  if (!m) return false;
  const [, token, field] = m;
  const normalized = token.startsWith("OFF-") ? `{{OFF-NN.${field}}}` : template;
  return rules.allowed_placeholders.some(
    (def) => def && def.local_only === true && (def.template === template || def.template === normalized),
  );
}

/**
 * Perform case-scoped local placeholder merge for explicitly approved documents & officers.
 * Strict fail-closed policy:
 * - Empty approvedOfficerTokens ([]) NEVER allows all officers; 0 OFF-* keys are resolved.
 * - Partial approval (e.g. ["OFF-01"]) resolves ONLY approved tokens; 0 unapproved OFF-* keys leak.
 * - Empty approvedDocKinds ([]) produces 0 merged documents.
 * - Any mutual case/office/corp conflict across options/localCase/localVault/exchangePkg/approval fails with COLAW_DENIED.
 */
export function mergeDocumentPlaceholdersLocal({
  exchangePkg,
  localVault,
  localCase = null,
  approvedDocKinds = [],
  approvedOfficerTokens = [],
  expectedOfficeId = "",
  expectedCorpKey = "",
  expectedCaseRef = "",
  approvalCaseRef = "",
} = {}) {
  const scope = validateLocalVaultScope({
    localVault,
    localCase,
    expectedOfficeId,
    expectedCorpKey,
    expectedCaseRef,
    exchangeCaseRef: exchangePkg?.case_ref || "",
    approvalCaseRef,
  });

  const rules = exchangePkg?.placeholder_rules;
  const approvedDocList = Array.isArray(approvedDocKinds) ? approvedDocKinds : [];
  const approvedOffList = Array.isArray(approvedOfficerTokens) ? approvedOfficerTokens : [];
  const approvedDocSet = new Set(approvedDocList);
  const approvedOffSet = new Set(approvedOffList);
  const localBoundary = buildLocalBoundaryMeta();

  const mergedDocs = [];
  const docSummaries = [];
  const unresolvedPlaceholders = [];
  const mergedPlaceholderKeys = new Set();
  let resolvedCount = 0;

  for (const doc of exchangePkg?.documents || []) {
    if (!approvedDocSet.has(doc.doc_kind)) continue;
    if (doc.status === "deferred" || doc.status === "excluded") continue;

    const placeholders = Array.isArray(doc.placeholders) ? doc.placeholders : [];
    const resolvedFields = {};
    const docUnresolved = [];
    const docResolvedKeys = [];

    for (const ph of placeholders) {
      if (!isPlaceholderAllowedByRules(ph, rules)) {
        docUnresolved.push({ placeholder: ph, reason: "규격 placeholder_rules 미허용 자리표시자" });
        unresolvedPlaceholders.push({ docKind: doc.doc_kind, placeholder: ph, reason: "미허용 자리표시자" });
        continue;
      }
      const m = ph.match(TOKEN_PLACEHOLDER_RE);
      // Fail-closed: require explicit token approval even when approvedOffSet is empty!
      if (m && m[1].startsWith("OFF-") && !approvedOffSet.has(m[1])) {
        docUnresolved.push({ placeholder: ph, reason: "사람 검토 미승인 임원 토큰" });
        unresolvedPlaceholders.push({ docKind: doc.doc_kind, placeholder: ph, reason: "미승인 임원 토큰" });
        continue;
      }
      const res = resolvePlaceholderValue(ph, localVault);
      if (!res.found) {
        docUnresolved.push({ placeholder: ph, reason: "로컬 볼트에 매핑 값 없음(추측 금지)" });
        unresolvedPlaceholders.push({ docKind: doc.doc_kind, placeholder: ph, reason: "로컬 볼트 값 누락" });
        continue;
      }
      resolvedFields[ph] = res.value;
      docResolvedKeys.push(ph);
      mergedPlaceholderKeys.add(ph);
      resolvedCount += 1;
    }

    // Defense-in-depth invariant: no unapproved OFF-* key may ever appear in resolvedFields
    for (const key of Object.keys(resolvedFields)) {
      const m = key.match(TOKEN_PLACEHOLDER_RE);
      if (m && m[1].startsWith("OFF-") && !approvedOffSet.has(m[1])) {
        throw new ColawPeritiaImportError(
          "COLAW_DENIED",
          `미승인 임원 토큰(${m[1]}) 병합이 불변식 검증에서 차단되었다`,
          { code: "UNAPPROVED_OFFICER_MERGE_BLOCKED" },
        );
      }
    }

    const complete = docUnresolved.length === 0;
    mergedDocs.push({
      docKind: doc.doc_kind,
      title: doc.title,
      status: doc.status,
      officerTokens: doc.officer_tokens || [],
      localOnly: true,
      robotsDirective: localBoundary.robotsDirective,
      resolvedFields,
      unresolved: docUnresolved,
      complete,
    });
    docSummaries.push({
      docKind: doc.doc_kind,
      resolvedCount: docResolvedKeys.length,
      unresolvedCount: docUnresolved.length,
      resolvedPlaceholderKeys: docResolvedKeys,
      complete,
    });
  }

  const safeSummary = {
    caseRef: scope.caseRef,
    officeId: scope.officeId,
    corpKey: scope.corpKey,
    mergedDocumentCount: docSummaries.length,
    resolvedCount,
    unresolvedPlaceholders,
    mergedPlaceholderKeys: [...mergedPlaceholderKeys].sort(),
    documents: docSummaries,
    complete: docSummaries.length > 0 && unresolvedPlaceholders.length === 0,
    localBoundary,
  };

  // Hard assertion: safeSummary must NEVER contain any raw secret from the local vault
  guardNoLogPiiLeak(safeSummary, scope.secrets, "로컬 병합 요약(safeSummary)");

  return {
    safeSummary,
    localMergedDocuments: {
      caseRef: scope.caseRef,
      localOnly: true,
      ...localBoundary,
      documents: mergedDocs,
    },
  };
}

/**
 * Write merged local-only documents to a private local file (mode 0600).
 * Never chmods pre-existing parent directories and refuses symlink targets/ancestors.
 */
export async function writeLocalMergedFile(targetPath, localMergedDocuments, localBoundary = buildLocalBoundaryMeta()) {
  guardNoSeoIndexing({ targetPath, metadata: localBoundary });

  const payload = {
    ...localMergedDocuments,
    localOnly: true,
    ...buildLocalBoundaryMeta(),
    savedAt: new Date().toISOString(),
  };
  const written = await writePrivateLocalFile(
    targetPath,
    JSON.stringify(payload, null, 2) + "\n",
    { label: "로컬 병합 출력 경로" },
  );
  return {
    written: written.written,
    path: written.path,
    mode: written.mode,
    robotsDirective: localBoundary.robotsDirective,
  };
}
