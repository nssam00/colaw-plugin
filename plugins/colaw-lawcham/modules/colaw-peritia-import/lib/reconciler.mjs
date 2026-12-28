// Standalone CoLaw flow runner, human-review queue/approval binding, and 14-doc local draft reconciler.
import { buildMeetingPrepPlan } from "../../colaw-meeting-prep/lib/planner.mjs";
import { computeDeidCaseRef } from "./canonical.mjs";
import { collectVaultSecrets, ColawPeritiaImportError } from "./errors.mjs";
import {
  assertAiDraftGuard,
  buildSafetyMeta,
  guardNoAutoApply,
  guardNoExternalTransmission,
  guardNoLiveColawOrBypass,
  guardNoLogPiiLeak,
  guardNoPeritiaAutoConnect,
  guardNoSeoIndexing,
  guardOfficeAndCaseIsolation,
} from "./guard.mjs";
import { assertMutualCaseConsistency, mergeDocumentPlaceholdersLocal, validateLocalVaultScope } from "./local-merge.mjs";
import { validateExchangeJson } from "./validator.mjs";

export const PLUGIN_NAME = "colaw-peritia-import";
export const SCHEMA_VERSION = "1.0.0";

/**
 * 14-document mapping between RAG-15274 doc_kind codes and colaw-meeting-prep readiness items / providedDocuments.
 */
export const DOC_KIND_TO_COLAW_MAP = Object.freeze({
  convocation_notice: { section: "notice", codes: ["SHAREHOLDER_NOTICE_DATE", "BOARD_NOTICE_DATE"], providedNames: ["소집통지서", "주주총회소집통지서"] },
  notice_waiver_consent: { section: "notice", codes: ["NOTICE_WAIVER_CONSENT"], providedNames: ["소집절차생략동의서", "기간단축동의서"] },
  shareholders_minutes: { section: "resolution", codes: ["SHAREHOLDER_MEETING_DATE", "SHAREHOLDER_QUORUM"], providedNames: ["주주총회의사록"] },
  written_resolution: { section: "resolution", codes: ["WRITTEN_RESOLUTION"], providedNames: ["주주전원서면결의서", "서면결의서"] },
  board_minutes: { section: "resolution", codes: ["BOARD_MEETING_DATE"], providedNames: ["이사회의사록"] },
  notarization_pack: { section: "attachment", codes: ["NOTARIZATION"], providedNames: ["공증서", "의사록공증", "공증촉탁서"] },
  acceptance_letter: { section: "attachment", codes: ["ACCEPTANCE_LETTER"], providedNames: ["취임승낙서", "중임승낙서"] },
  officer_seal_cert: { section: "attachment", codes: ["SEAL_CERT", "RESIDENT_ABSTRACT"], providedNames: ["인감증명서", "주민등록표초본", "주민등록초본"] },
  power_of_attorney: { section: "attachment", codes: ["POWER_OF_ATTORNEY"], providedNames: ["위임장"] },
  registry_application: { section: "changeHandoff", codes: ["REGISTRY_APPLICATION"], providedNames: ["변경등기신청서", "등기신청서"] },
  attachment_checklist: { section: "attachment", codes: ["ATTACHMENT_CHECKLIST"], providedNames: ["첨부서면목록표"] },
  articles_copy: { section: "attachment", codes: ["ARTICLES_COPY"], providedNames: ["정관사본", "정관"] },
  shareholder_list: { section: "attachment", codes: ["SHAREHOLDER_LIST"], providedNames: ["주주명부"] },
  registration_tax_receipt: { section: "attachment", codes: ["REGISTRATION_TAX_RECEIPT"], providedNames: ["등록면허세영수필확인서", "영수필확인서"] },
});

function normText(s) {
  return String(s || "").replace(/\s+/g, "").toLowerCase();
}

function getLocalDocumentStatus(docKind, plan, localCase) {
  const mapping = DOC_KIND_TO_COLAW_MAP[docKind];
  if (!mapping) return { localStatus: "unmapped", note: "매핑 미정의" };

  const provided = new Set(
    (localCase?.colawBundle?.meetingPrep?.tax?.providedDocuments || []).map(normText),
  );
  const providedHit = mapping.providedNames.some((n) => provided.has(normText(n)));

  if (docKind === "registry_application") {
    return plan?.changeHandoff?.preparedChangeRecord
      ? { localStatus: "ready", note: "colaw-change 변경등기 [AI초안] 준비됨" }
      : { localStatus: "missing", note: "로컬 변경등기 초안 없음" };
  }
  if (docKind === "attachment_checklist") {
    const items = plan?.attachmentReadiness?.items || [];
    return items.length > 0
      ? { localStatus: "ready", note: `로컬 첨부 체크리스트 ${items.length}건 생성됨` }
      : { localStatus: "missing", note: "로컬 첨부 체크리스트 없음" };
  }
  if (docKind === "notarization_pack") {
    const capital = Number(localCase?.colawBundle?.meetingPrep?.scale?.capital || 0);
    if (capital >= 1_000_000_000) {
      return providedHit
        ? { localStatus: "ready", note: "자본금 10억↑ 공증 필요(구비)" }
        : { localStatus: "conditional_or_missing", note: "자본금 10억↑ 공증 필요(로컬 구비목록 미기재)" };
    }
    return { localStatus: "not_required", note: "자본금 10억 미만 공증 면제 대상" };
  }
  if (docKind === "board_minutes") {
    const hasBoardAgenda = (plan?.agendaReadiness || []).some(
      (a) => a.requiredOrgan === "이사회" || a.configuredOrgan === "이사회",
    );
    if (hasBoardAgenda) {
      return providedHit
        ? { localStatus: "ready", note: "로컬 초안에 이사회 안건 포함 및 의사록 구비" }
        : { localStatus: "missing", note: "로컬 초안에 이사회 안건 포함(의사록 미구비)" };
    }
    return { localStatus: "not_required", note: "로컬 초안에 이사회 안건 없음" };
  }
  if (docKind === "convocation_notice") {
    const noticeItems = plan?.noticeReadiness?.items || [];
    const anyMissing = noticeItems.some((i) => i.status === "missing");
    return anyMissing
      ? { localStatus: "missing", note: "소집통지 일정 누락" }
      : { localStatus: "ready", note: "로컬 소집통지 일정 확인됨" };
  }
  if (docKind === "shareholders_minutes") {
    const resItems = plan?.resolutionReadiness?.items || [];
    const anyMissing = resItems.some((i) => i.status === "missing");
    if (providedHit && !anyMissing) {
      return { localStatus: "ready", note: "로컬 주총 의사록 및 결의 요건 구비" };
    }
    return { localStatus: "missing", note: "로컬 주총 의사록 또는 결의 요건 누락" };
  }
  if (providedHit) {
    return { localStatus: "ready", note: "로컬 구비서류 목록 포함" };
  }
  return { localStatus: "missing", note: "로컬 구비서류 목록 미포함" };
}

/**
 * Verify that CoLaw operates cleanly WITHOUT Peritia (standalone non-linked path).
 */
export async function runStandaloneCoLawFlow({ localCase, options = {} } = {}) {
  guardNoPeritiaAutoConnect({ ...options, params: options });
  guardNoExternalTransmission({ ...options, params: options });
  guardNoSeoIndexing({ ...options, params: options });
  guardNoLiveColawOrBypass(options, { input: localCase?.colawBundle || {} });

  if (!localCase?.colawBundle) {
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", "로컬 사건 번들(localCase.colawBundle)이 필요하다");
  }
  const plan = await buildMeetingPrepPlan({ input: localCase.colawBundle }, {
    asOfDate: options.asOfDate,
    draftPrefix: true,
    allowSave: false,
  });
  const aiDraftGuard = assertAiDraftGuard(plan.changeHandoff?.preparedChangeRecord);
  const vaultSecrets = collectVaultSecrets(localCase.localVault);

  const result = {
    plugin: PLUGIN_NAME,
    schemaVersion: SCHEMA_VERSION,
    command: "standalone",
    peritiaLinked: false,
    peritiaImportUsed: false,
    networkCalls: 0,
    officeId: plan.officeId,
    corpKey: plan.corpKey,
    meetingPrepKey: plan.meetingPrepKey,
    readyForChangeDraft: plan.readyForChangeDraft,
    aiDraftGuardApplied: aiDraftGuard.enforced,
    draftTitlePrefixOk: String(plan.changeHandoff?.draftTitle || "").startsWith("[AI초안] "),
    blockingIssueCount: plan.blockingIssues?.length || 0,
    organMismatchCount: plan.organMismatches?.length || 0,
    missingInputCount: plan.missingInputs?.length || 0,
    safety: buildSafetyMeta(),
  };

  guardNoLogPiiLeak(result, vaultSecrets, "standalone 출력");
  return result;
}

/**
 * Build an explicit human review queue from a validated exchange package and optional user selection.
 * Deferred, missing, or basis-held items are ALWAYS classified as blocked_hold_or_missing.
 */
export function buildHumanReviewQueue({ validationReport, selection = {} } = {}) {
  if (!validationReport || typeof validationReport !== "object") {
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", "검증 보고서(validationReport)가 필요하다");
  }
  if (!validationReport.valid || !validationReport.package) {
    return {
      importStatus: "blocked_validation",
      caseRef: validationReport.caseRef || "",
      payloadSha256: validationReport.actualSha256 || "",
      autoApplyBlocked: true,
      violations: validationReport.violations || [],
      warnings: validationReport.warnings || [],
      officers: [],
      issues: [],
      documents: [],
      selectableCounts: { officers: 0, issues: 0, documents: 0, blocked: 0 },
    };
  }

  const pkg = validationReport.package;
  // Explicit empty array ([]) selects 0 items (never treated as "allow all").
  // Only undefined means "no explicit filter was provided".
  const selDocs = Array.isArray(selection.docKinds) ? new Set(selection.docKinds) : null;
  const selOfficers = Array.isArray(selection.officerTokens) ? new Set(selection.officerTokens) : null;
  const selIssues = Array.isArray(selection.issueIds) ? new Set(selection.issueIds) : null;

  const packageDeferred =
    pkg.review_summary?.overall_status === "deferred" ||
    pkg.review_summary?.ready_for_drafting !== true ||
    pkg.base_dates?.required_dates_complete === false;

  const blockedOfficerMap = new Map(
    (validationReport.blockedItems?.officers || []).map((x) => [x.token, x.reason]),
  );
  const blockedIssueMap = new Map(
    (validationReport.blockedItems?.issues || []).map((x) => [x.id, x.reason]),
  );
  const blockedDocMap = new Map(
    (validationReport.blockedItems?.documents || []).map((x) => [x.docKind, x.reason]),
  );

  let blockedCount = 0;

  const officers = (pkg.officers || []).map((o) => {
    const selected = !selOfficers || selOfficers.has(o.token);
    if (!selected) {
      return { token: o.token, roles: o.roles, termStatus: o.term_status, reappointTarget: o.reappoint_target, decision: "not_selected", reason: "" };
    }
    if (blockedOfficerMap.has(o.token) || packageDeferred || o.term_status === "deferred") {
      blockedCount += 1;
      return {
        token: o.token,
        roles: o.roles,
        termStatus: o.term_status,
        reappointTarget: o.reappoint_target,
        decision: "blocked_hold_or_missing",
        reason: blockedOfficerMap.get(o.token) || "패키지 전체 보류 또는 필수 기준일 누락으로 자동 반영 차단",
      };
    }
    return {
      token: o.token,
      roles: o.roles,
      termStatus: o.term_status,
      reappointTarget: o.reappoint_target,
      decision: "pending_human_review",
      reason: "",
    };
  });

  const issues = (pkg.issues || []).map((iss) => {
    const selected = !selIssues || selIssues.has(iss.id);
    if (!selected) {
      return { id: iss.id, status: iss.status, decision: "not_selected", reason: "" };
    }
    if (blockedIssueMap.has(iss.id) || iss.status === "deferred" || packageDeferred) {
      blockedCount += 1;
      return {
        id: iss.id,
        status: iss.status,
        decision: "blocked_hold_or_missing",
        reason: blockedIssueMap.get(iss.id) || "쟁점 또는 패키지 근거 보류로 자동 반영 차단",
      };
    }
    return { id: iss.id, status: iss.status, decision: "pending_human_review", reason: "" };
  });

  const documents = (pkg.documents || []).map((d) => {
    const selected = !selDocs || selDocs.has(d.doc_kind);
    if (!selected) {
      return { docKind: d.doc_kind, status: d.status, decision: "not_selected", reason: "" };
    }
    if (blockedDocMap.has(d.doc_kind) || d.status === "deferred" || packageDeferred) {
      blockedCount += 1;
      return {
        docKind: d.doc_kind,
        status: d.status,
        decision: "blocked_hold_or_missing",
        reason: blockedDocMap.get(d.doc_kind) || d.hold_reason || "문서/근거 보류 또는 필수 자료 누락으로 자동 반영 차단",
      };
    }
    if (d.status === "excluded") {
      return {
        docKind: d.doc_kind,
        status: d.status,
        decision: "excluded_confirmation_only",
        reason: d.exclusion_reason || "",
      };
    }
    return {
      docKind: d.doc_kind,
      status: d.status,
      decision: "pending_human_review",
      reason: "",
    };
  });

  return {
    importStatus: packageDeferred ? "blocked_deferred_package" : "awaiting_human_review",
    caseRef: validationReport.caseRef,
    payloadSha256: validationReport.actualSha256,
    autoApplyBlocked: true,
    overallStatus: validationReport.overallStatus,
    readyForDrafting: validationReport.readyForDrafting,
    basisHoldCount: validationReport.basisHoldCount || 0,
    warnings: validationReport.warnings || [],
    officers,
    issues,
    documents,
    selectableCounts: {
      officers: officers.filter((o) => o.decision === "pending_human_review").length,
      issues: issues.filter((i) => i.decision === "pending_human_review").length,
      documents: documents.filter((d) => d.decision === "pending_human_review").length,
      blocked: blockedCount,
    },
  };
}

/**
 * Verify an explicit human review approval record bound to (caseRef, payloadSha256).
 * Rejects stale/mismatched approvals and blocks any deferred/excluded/basis-held items.
 */
export function verifyHumanReviewApproval({ validationReport, reviewQueue, reviewApproval } = {}) {
  if (!reviewApproval || typeof reviewApproval !== "object") {
    return {
      approved: false,
      status: "review_pending",
      reason: "사람 검토 승인 레코드가 없어 병합 및 대조 확정을 보류한다(자동 반영 차단).",
      approvedOfficerTokens: [],
      approvedDocKinds: [],
      rejectedItems: [],
    };
  }
  if (reviewApproval.decision !== "approved") {
    return {
      approved: false,
      status: "review_rejected",
      reason: `사람 검토 결정이 approved가 아니다(decision=${reviewApproval.decision || "(없음)"}).`,
      approvedOfficerTokens: [],
      approvedDocKinds: [],
      rejectedItems: [],
    };
  }
  if (
    String(reviewApproval.caseRef || "") !== String(validationReport.caseRef || "") ||
    String(reviewApproval.payloadSha256 || "") !== String(validationReport.actualSha256 || "")
  ) {
    throw new ColawPeritiaImportError(
      "COLAW_DENIED",
      `사람 검토 승인 바인딩 불일치(타 사건 또는 변조된 패키지 재사용 차단): approval=(${reviewApproval.caseRef},${reviewApproval.payloadSha256}), package=(${validationReport.caseRef},${validationReport.actualSha256})`,
      { code: "APPROVAL_BINDING_MISMATCH" },
    );
  }
  if (!String(reviewApproval.reviewer || "").trim() || !String(reviewApproval.reviewedAt || "").trim()) {
    return {
      approved: false,
      status: "review_incomplete",
      reason: "검토자(reviewer)와 검토 시각(reviewedAt)이 필수다.",
      approvedOfficerTokens: [],
      approvedDocKinds: [],
      rejectedItems: [],
    };
  }

  const officerQueueMap = new Map((reviewQueue.officers || []).map((o) => [o.token, o]));
  const docQueueMap = new Map((reviewQueue.documents || []).map((d) => [d.docKind, d]));

  const approvedOfficerTokens = [];
  const approvedDocKinds = [];
  const rejectedItems = [];

  for (const tok of reviewApproval.approvedOfficerTokens || []) {
    const q = officerQueueMap.get(tok);
    if (!q || q.decision !== "pending_human_review") {
      rejectedItems.push({
        type: "officer",
        key: tok,
        code: q?.decision === "blocked_hold_or_missing" ? "DEFERRED_ITEM_BLOCKED" : "NOT_SELECTABLE_ITEM",
        reason: q?.reason || "선택 불가 또는 보류된 임원 토큰",
      });
      continue;
    }
    approvedOfficerTokens.push(tok);
  }

  for (const dk of reviewApproval.approvedDocKinds || []) {
    const q = docQueueMap.get(dk);
    if (!q || q.decision !== "pending_human_review") {
      rejectedItems.push({
        type: "document",
        key: dk,
        code: q?.decision === "blocked_hold_or_missing" ? "BASIS_DEFERRED_BLOCKED" : "EXCLUDED_OR_UNSELECTED_DOC",
        reason: q?.reason || "보류·누락·제외 또는 미선택 문서",
      });
      continue;
    }
    approvedDocKinds.push(dk);
  }

  const isDeferredPkg = reviewQueue.importStatus === "blocked_deferred_package";
  const approved = !isDeferredPkg && (approvedOfficerTokens.length > 0 || approvedDocKinds.length > 0);
  return {
    approved,
    status: isDeferredPkg
      ? "blocked_deferred_package"
      : approved
        ? "human_approved"
        : "review_no_eligible_items",
    reviewerRef: "human_reviewer_verified",
    reviewedAt: String(reviewApproval.reviewedAt),
    caseRef: reviewApproval.caseRef,
    payloadSha256: reviewApproval.payloadSha256,
    approvedOfficerTokens,
    approvedDocKinds,
    rejectedItems,
    notes: String(reviewApproval.notes || ""),
  };
}

function buildReconciliation({ exchangePkg, plan, localCase, localVault, humanReview, reviewQueue }) {
  const companyDiffs = [];
  const baseDateDiffs = [];
  const officerDiffs = [];
  const documentDiffs = [];

  // Company structure comparison
  const localCapital = Number(localCase.colawBundle?.meetingPrep?.scale?.capital ?? 0);
  const peritiaCapital = Number(exchangePkg.company?.capital_krw ?? 0);
  companyDiffs.push({
    field: "capital_krw",
    peritiaValue: peritiaCapital,
    localValue: localCapital,
    status: localCapital === peritiaCapital ? "matched" : "mismatch",
  });

  const localHasBoard = Boolean(localCase.colawBundle?.meetingPrep?.scale?.hasBoardOfDirectors);
  const peritiaRepBoard = exchangePkg.company?.rep_director_body === "board";
  companyDiffs.push({
    field: "board_governance",
    peritiaValue: exchangePkg.company?.rep_director_body || "",
    localValue: localHasBoard ? "board" : "no_board",
    status: localHasBoard === peritiaRepBoard ? "matched" : "mismatch",
  });

  const localFiscal = String(localCase.colawBundle?.meetingPrep?.baseitem?.fiscalMonth || "").padStart(2, "0");
  const peritiaFiscal = String(exchangePkg.company?.fiscal_year_end || "").split("-")[0];
  companyDiffs.push({
    field: "fiscal_year_end_month",
    peritiaValue: peritiaFiscal,
    localValue: localFiscal,
    status: peritiaFiscal && localFiscal && peritiaFiscal === localFiscal ? "matched" : "mismatch",
  });

  const localTermYears = Number(localCase.colawBundle?.meetingPrep?.baseitem?.directorTermYears ?? 0);
  const peritiaTermYears = Number(exchangePkg.company?.director_term_years ?? 0);
  companyDiffs.push({
    field: "director_term_years",
    peritiaValue: peritiaTermYears,
    localValue: localTermYears,
    status: localTermYears === peritiaTermYears ? "matched" : "mismatch",
  });

  // Base date comparison
  const localAsOf = String(plan.asOfDate || "");
  const peritiaAsOf = String(exchangePkg.base_dates?.as_of || "");
  baseDateDiffs.push({
    field: "as_of",
    peritiaValue: peritiaAsOf,
    localValue: localAsOf,
    status: peritiaAsOf && localAsOf === peritiaAsOf ? "matched" : peritiaAsOf ? "mismatch" : "missing_in_peritia",
  });

  const localAgm = String(localCase.colawBundle?.meetingPrep?.minutes?.shareholderMeetingDate || "");
  const peritiaAgm = String(exchangePkg.base_dates?.planned_agm_date?.value || "");
  baseDateDiffs.push({
    field: "planned_agm_date",
    peritiaValue: peritiaAgm,
    localValue: localAgm,
    status: peritiaAgm && localAgm === peritiaAgm ? "matched" : "mismatch",
  });

  // Officer comparison by token ONLY (no raw names in output!)
  const localExpiryList = localCase.colawBundle?.compareReport?.officerExpiryList || [];
  const normName = (s) => String(s || "").replace(/\s+/g, "");
  for (const off of exchangePkg.officers || []) {
    const mapped = localVault?.officers?.[off.token];
    const mappedName = mapped?.name ? normName(mapped.name) : "";
    const localRows = mappedName
      ? localExpiryList.filter((row) => normName(row.name) === mappedName)
      : [];
    const roleMatch = localRows.find((r) => (off.roles || []).includes(r.position)) || localRows[0] || null;
    const localExpiry = roleMatch?.effectiveExpiryDate || "";
    const peritiaExpiry = off.effective_expiry_on || "";

    let status = "matched";
    let note = "";
    if (!mapped) {
      status = "missing_local_mapping";
      note = "로컬 볼트 토큰 매핑 없음";
    } else if (!roleMatch) {
      status = "missing_in_local";
      note = "로컬 대조표 임원 목록에서 미발견";
    } else if (off.term_status === "deferred") {
      status = "deferred_blocked";
      note = "페리티아 임기 검토 보류";
    } else if (peritiaExpiry && localExpiry && peritiaExpiry !== localExpiry) {
      status = "mismatch";
      note = "임기만료일 불일치";
    } else if (off.primary_role && roleMatch.position !== off.primary_role) {
      status = "mismatch";
      note = "직위 불일치";
    }

    officerDiffs.push({
      token: off.token,
      peritiaRoles: off.roles || [],
      localPosition: roleMatch?.position || "",
      reappointTarget: Boolean(off.reappoint_target),
      peritiaTermStatus: off.term_status,
      peritiaExpiryOn: peritiaExpiry,
      localExpiryOn: localExpiry,
      status,
      note,
    });
  }

  // 14-document comparison
  const approvedDocSet = new Set(humanReview.approvedDocKinds || []);
  const queueDocMap = new Map((reviewQueue.documents || []).map((d) => [d.docKind, d]));

  for (const doc of exchangePkg.documents || []) {
    const q = queueDocMap.get(doc.doc_kind);
    const localInfo = getLocalDocumentStatus(doc.doc_kind, plan, localCase);
    let status = "matched";
    let humanReviewRequired = false;
    let note = localInfo.note;

    if (q?.decision === "not_selected") {
      status = "not_selected";
    } else if (doc.status === "deferred" || q?.decision === "blocked_hold_or_missing") {
      status = "deferred_blocked";
      humanReviewRequired = true;
      note = q?.reason || doc.hold_reason || "보류 항목 자동 반영 차단";
    } else if (doc.status === "excluded") {
      if (localInfo.localStatus === "ready" || (doc.doc_kind === "board_minutes" && localInfo.localStatus === "missing")) {
        status = "status_mismatch";
        humanReviewRequired = true;
        note = `페리티아 제외(${doc.exclusion_reason}) vs 로컬 초안(${localInfo.note})`;
      } else {
        status = "excluded_confirmed";
        note = doc.exclusion_reason || "";
      }
    } else if (doc.status === "required") {
      if (localInfo.localStatus === "ready") {
        status = approvedDocSet.has(doc.doc_kind) ? "matched" : "pending_approval";
      } else {
        status = "missing_in_local";
        humanReviewRequired = true;
      }
    } else if (doc.status === "conditional") {
      if (localInfo.localStatus === "ready") {
        status = "matched";
      } else {
        status = "conditional_review";
        humanReviewRequired = true;
      }
    }

    documentDiffs.push({
      docKind: doc.doc_kind,
      peritiaStatus: doc.status,
      localStatus: localInfo.localStatus,
      selectedAndApproved: approvedDocSet.has(doc.doc_kind),
      legalBasisIds: doc.legal_basis_ids || [],
      status,
      humanReviewRequired,
      note,
    });
  }

  const allDiffs = [...companyDiffs, ...baseDateDiffs, ...officerDiffs, ...documentDiffs];
  const matchedCount = allDiffs.filter((d) => d.status === "matched" || d.status === "excluded_confirmed").length;
  const mismatchCount = allDiffs.filter((d) => d.status === "mismatch" || d.status === "status_mismatch").length;
  const missingInLocalCount = allDiffs.filter((d) => d.status === "missing_in_local" || d.status === "missing_local_mapping").length;
  const blockedItemCount =
    allDiffs.filter((d) => d.status === "deferred_blocked").length +
    (humanReview.rejectedItems?.length || 0);

  return {
    companyDiffs,
    baseDateDiffs,
    officerDiffs,
    documentDiffs,
    counts: {
      matchedCount,
      mismatchCount,
      missingInLocalCount,
      blockedItemCount,
    },
  };
}

/**
 * Full selective import -> human review -> local-only merge -> draft reconciliation pipeline.
 * NEVER auto-applies changes, NEVER mutates colaw-meeting-prep/colaw-change ledgers,
 * and NEVER leaks localVault raw PII into the returned report.
 */
export async function reconcileWithLocalDraft({
  rawExchange,
  localCase,
  reviewApproval = null,
  selection = {},
  options = {},
} = {}) {
  guardNoAutoApply({ ...options, params: options });
  guardNoPeritiaAutoConnect({ ...options, params: options });
  guardNoExternalTransmission({ ...options, params: options });
  guardNoSeoIndexing({ ...options, params: options });
  guardNoLiveColawOrBypass(options, { input: localCase?.colawBundle || {} });

  if (!localCase?.localVault || !localCase?.colawBundle) {
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", "localCase에는 localVault와 colawBundle이 모두 필요하다");
  }

  // 0. Extract raw package case_ref if parseable JSON and enforce mutual consistency across ALL sources BEFORE validation/merge
  let rawExchangeCaseRef = "";
  try {
    const parsedRaw = typeof rawExchange === "string" || Buffer.isBuffer(rawExchange)
      ? JSON.parse(rawExchange.toString("utf8"))
      : rawExchange;
    if (parsedRaw && typeof parsedRaw === "object" && typeof parsedRaw.case_ref === "string") {
      rawExchangeCaseRef = parsedRaw.case_ref;
    }
  } catch {
    // Parse failure will be reported cleanly by validateExchangeJson below
  }

  const mutual = assertMutualCaseConsistency({
    optionsOfficeId: options.officeId || "",
    optionsCaseRef: options.expectedCaseRef || "",
    localCase,
    localVault: localCase.localVault,
    exchangeCaseRef: rawExchangeCaseRef,
    approvalCaseRef: reviewApproval?.caseRef || "",
    context: "reconcileWithLocalDraft",
  });

  // 1. Validate localVault isolation and extract secrets
  const vaultScope = validateLocalVaultScope({
    localVault: localCase.localVault,
    localCase,
    expectedOfficeId: mutual.officeId,
    expectedCorpKey: mutual.corpKey,
    expectedCaseRef: mutual.caseRef,
    exchangeCaseRef: rawExchangeCaseRef,
    approvalCaseRef: reviewApproval?.caseRef || "",
  });

  // Also check localCase top-level vs bundle office/corp isolation
  guardOfficeAndCaseIsolation({
    expectedOfficeId: vaultScope.officeId,
    actualOfficeId: localCase.colawBundle?.compareReport?.officeId || "",
    expectedCorpKey: vaultScope.corpKey,
    actualCorpKey: localCase.colawBundle?.compareReport?.corpKey || "",
    context: "localCase.colawBundle.compareReport",
  });

  // 2. Validate Peritia exchange JSON (with knownSecrets + expectedCaseRef)
  const validationReport = validateExchangeJson(rawExchange, {
    knownSecrets: vaultScope.secrets,
    expectedCaseRef: vaultScope.caseRef,
  });

  // 3. Build human review queue
  const reviewQueue = buildHumanReviewQueue({ validationReport, selection });

  if (!validationReport.valid) {
    const blockedResult = {
      plugin: PLUGIN_NAME,
      schemaVersion: SCHEMA_VERSION,
      command: "reconcile",
      status: "blocked_validation",
      caseRef: validationReport.caseRef || vaultScope.caseRef,
      officeId: vaultScope.officeId,
      corpKey: vaultScope.corpKey,
      payloadSha256: validationReport.actualSha256 || "",
      validation: {
        valid: false,
        checksumValid: validationReport.checksumValid,
        schema: validationReport.schema,
        schemaVersion: validationReport.schemaVersion,
        overallStatus: validationReport.overallStatus,
        readyForDrafting: false,
        violations: validationReport.violations,
        warnings: validationReport.warnings,
      },
      humanReview: { status: "blocked_validation", approved: false, rejectedItems: [] },
      reviewQueue,
      localMergeSummary: null,
      reconciliation: null,
      summary: {
        autoApplied: false,
        autoApplyBlocked: true,
        draftMutated: false,
        matchedCount: 0,
        mismatchCount: 0,
        missingInLocalCount: 0,
        blockedItemCount: validationReport.violations.length,
      },
      safety: buildSafetyMeta(),
    };
    guardNoLogPiiLeak(blockedResult, vaultScope.secrets, "blocked reconciliation 출력");
    return { report: blockedResult, localMergedDocuments: null, vaultSecrets: vaultScope.secrets };
  }

  // 4. Verify human review approval (bound to caseRef + payloadSha256)
  const humanReview = verifyHumanReviewApproval({ validationReport, reviewQueue, reviewApproval });

  // 5. Run local colaw-meeting-prep plan (read-only, no ledger mutation, [AI초안] enforced)
  const plan = await buildMeetingPrepPlan({ input: localCase.colawBundle }, {
    asOfDate: options.asOfDate,
    draftPrefix: true,
    allowSave: false,
  });
  assertAiDraftGuard(plan.changeHandoff?.preparedChangeRecord);

  // 6. Local-only placeholder merge (ONLY when human-approved & not deferred package)
  let mergeOut = null;
  if (humanReview.approved) {
    mergeOut = mergeDocumentPlaceholdersLocal({
      exchangePkg: validationReport.package,
      localVault: localCase.localVault,
      localCase,
      approvedDocKinds: humanReview.approvedDocKinds,
      approvedOfficerTokens: humanReview.approvedOfficerTokens,
      expectedOfficeId: vaultScope.officeId,
      expectedCorpKey: vaultScope.corpKey,
      expectedCaseRef: vaultScope.caseRef,
      approvalCaseRef: reviewApproval?.caseRef || "",
    });
  }

  // 7. Reconcile company/base_dates/officers(token-only)/14-docs
  const reconciliation = buildReconciliation({
    exchangePkg: validationReport.package,
    plan,
    localCase,
    localVault: localCase.localVault,
    humanReview,
    reviewQueue,
  });

  const report = {
    plugin: PLUGIN_NAME,
    schemaVersion: SCHEMA_VERSION,
    command: "reconcile",
    status: humanReview.approved ? "reconciled_for_human_confirmation" : humanReview.status,
    caseRef: validationReport.caseRef,
    officeId: vaultScope.officeId,
    corpKey: vaultScope.corpKey,
    payloadSha256: validationReport.actualSha256,
    localDraft: {
      meetingPrepKey: plan.meetingPrepKey,
      readyForChangeDraft: plan.readyForChangeDraft,
      aiDraftGuardApplied: true,
      draftTitlePrefixOk: String(plan.changeHandoff?.draftTitle || "").startsWith("[AI초안] "),
      draftMutated: false,
    },
    validation: {
      valid: true,
      checksumValid: validationReport.checksumValid,
      schema: validationReport.schema,
      schemaVersion: validationReport.schemaVersion,
      overallStatus: validationReport.overallStatus,
      readyForDrafting: validationReport.readyForDrafting,
      basisHoldCount: validationReport.basisHoldCount,
      violations: [],
      warnings: validationReport.warnings,
    },
    humanReview,
    reviewQueue,
    localMergeSummary: mergeOut ? mergeOut.safeSummary : null,
    reconciliation,
    summary: {
      autoApplied: false,
      autoApplyBlocked: true,
      draftMutated: false,
      matchedCount: reconciliation.counts.matchedCount,
      mismatchCount: reconciliation.counts.mismatchCount,
      missingInLocalCount: reconciliation.counts.missingInLocalCount,
      blockedItemCount: reconciliation.counts.blockedItemCount,
    },
    safety: buildSafetyMeta(),
  };

  // Hard assertion: zero raw vault PII in report (stdout / audit safe)
  guardNoLogPiiLeak(report, vaultScope.secrets, "reconcile 출력");

  return {
    report,
    localMergedDocuments: mergeOut ? mergeOut.localMergedDocuments : null,
    vaultSecrets: vaultScope.secrets,
  };
}
