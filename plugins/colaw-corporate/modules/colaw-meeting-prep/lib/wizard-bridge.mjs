// Resumable 5-stage meeting-prep pipeline & loopback-synthetic bridge to colaw-change (NSM-14106) 6-tab wizard.
// Real colaw saves (--save / allowSave) and non-loopback live connections are permanently blocked in this scope.
import { STEP_ORDER } from "../../colaw-change/lib/catalog.mjs";
import { runChangeWizard } from "../../colaw-change/lib/change-runner.mjs";
import {
  findDuplicateInLedger,
  loadLedger as loadChangeLedger,
  recordDraftInLedger as recordChangeDraftInLedger,
  resolveLedgerPath as resolveChangeLedgerPath,
} from "../../colaw-change/lib/idempotency.mjs";
import { ColawMeetingPrepError } from "./errors.mjs";
import {
  assertAiDraftGuard,
  guardLiveColawSaveBlocked,
  guardLoopbackSyntheticUrl,
  guardMeetingPrepAction,
  guardNoDraftPrefixBypass,
  guardSessionOfficeVerified,
} from "./guard.mjs";
import { buildMeetingPrepPlan } from "./planner.mjs";
import {
  findMeetingRecord,
  loadMeetingLedger,
  resolveStateLedgerPath,
  saveMeetingCheckpoint,
  STAGE_ORDER,
} from "./state.mjs";

function stageIndex(stage) {
  return STAGE_ORDER.indexOf(stage);
}

/**
 * Execute the idempotent, resumable 5-stage meeting-prep pipeline:
 * intake_compare -> agenda_organ_check -> notice_resolution_docs -> change_preflight -> change_draft_link
 */
export async function runMeetingPrepPipeline(rawInputs, options = {}) {
  const {
    stateLedgerPath = "",
    changeLedgerPath = "",
    stopAfter = "",
    stateless = false,
  } = options;

  guardLiveColawSaveBlocked({ allowSave: Boolean(options.allowSave), save: Boolean(options.save) });
  guardNoDraftPrefixBypass(options, rawInputs);

  if (stopAfter && !STAGE_ORDER.includes(stopAfter)) {
    throw new ColawMeetingPrepError(
      "COLAW_BAD_ARG",
      `알 수 없는 중단 단계(--stop-after): ${stopAfter}. 가능: ${STAGE_ORDER.join(", ")}`,
    );
  }

  guardMeetingPrepAction({ params: options, allowSave: false });

  const plan = await buildMeetingPrepPlan(rawInputs, {
    expectedOfficeId: options.expectedOfficeId || "",
    expectedCorpKey: options.expectedCorpKey || "",
    asOfDate: options.asOfDate || "",
    changeLedgerPath,
  });

  const targetStateLedger = resolveStateLedgerPath(plan.officeId, stateLedgerPath);
  const existingLedger = stateless
    ? { officeId: plan.officeId, records: [] }
    : await loadMeetingLedger(targetStateLedger, plan.officeId);
  const existing = findMeetingRecord(existingLedger, plan.meetingPrepKey);

  // If already completed, reuse without creating duplicates
  if (existing.duplicate && existing.existingRecord.status === "completed") {
    return {
      status: "ok",
      action: "reused_existing",
      duplicate: true,
      created: false,
      resumed: false,
      completedStages: existing.existingRecord.completedStages,
      skippedStages: [...STAGE_ORDER],
      nextStage: "",
      stateLedgerPath: stateless ? null : targetStateLedger,
      plan,
      record: existing.existingRecord,
      changeLinkResult: null,
      safety: plan.safety,
    };
  }

  const alreadyDone = new Set(existing.duplicate ? existing.existingRecord.completedStages || [] : []);
  const resumed = Boolean(existing.duplicate && alreadyDone.size > 0);
  const resumedFromStage = resumed ? (existing.existingRecord.nextStage || STAGE_ORDER.find((s) => !alreadyDone.has(s)) || "") : STAGE_ORDER[0];
  const stopIdx = stopAfter ? stageIndex(stopAfter) : STAGE_ORDER.length - 1;

  const skippedStages = [];
  const executedStages = [];
  let haltedAtStage = "";
  let changeLinkResult = null;

  for (let i = 0; i <= stopIdx; i++) {
    const stage = STAGE_ORDER[i];
    if (alreadyDone.has(stage) && !options.forceReeval) {
      skippedStages.push(stage);
      continue;
    }

    if (
      stage === "intake_compare" ||
      stage === "agenda_organ_check" ||
      stage === "notice_resolution_docs" ||
      stage === "change_preflight"
    ) {
      alreadyDone.add(stage);
      executedStages.push(stage);
    } else if (stage === "change_draft_link") {
      if (!plan.readyForChangeDraft) {
        if (!stateless) {
          await saveMeetingCheckpoint(targetStateLedger, {
            meetingPrepKey: plan.meetingPrepKey,
            officeId: plan.officeId,
            corpKey: plan.corpKey,
            companyName: plan.companyName,
            asOfDate: plan.asOfDate,
            round: plan.round,
            documentVersion: plan.documentVersion,
            changeIdempotencyKey: plan.changeHandoff.idempotencyKey,
            draftTitle: plan.changeHandoff.draftTitle,
            completedStages: [...alreadyDone],
            nextStage: "change_draft_link",
            status: "blocked",
          });
        }
        throw new ColawMeetingPrepError(
          "COLAW_BAD_INPUT",
          `주총·이사회 준비 미충족으로 NSM-14106 초안 연결을 차단한다(blocking=${plan.blockingIssues.length}, organMismatch=${plan.organMismatches.length}, missing=${plan.missingInputs.length})`,
          { code: "MEETING_PREP_BLOCKED", plan },
        );
      }

      assertAiDraftGuard(plan.changeHandoff.preparedChangeRecord);

      if (!stateless) {
        changeLinkResult = await recordChangeDraftInLedger(
          changeLedgerPath,
          plan.changeHandoff.preparedChangeRecord,
          {
            mode: "meeting-prep-linked",
            nextStep: "foundation",
          },
        );
      } else {
        changeLinkResult = { created: false, duplicate: false, action: "stateless_preview" };
      }

      alreadyDone.add(stage);
      executedStages.push(stage);
    }

    if (i === stopIdx && stopIdx < STAGE_ORDER.length - 1) {
      haltedAtStage = stage;
    }
  }

  const nextStage = haltedAtStage ? STAGE_ORDER[stopIdx + 1] : "";
  const finalStatus = nextStage ? "in_progress" : "completed";
  let savedRes = null;

  if (!stateless) {
    savedRes = await saveMeetingCheckpoint(targetStateLedger, {
      meetingPrepKey: plan.meetingPrepKey,
      officeId: plan.officeId,
      corpKey: plan.corpKey,
      companyName: plan.companyName,
      asOfDate: plan.asOfDate,
      round: plan.round,
      documentVersion: plan.documentVersion,
      changeIdempotencyKey: plan.changeHandoff.idempotencyKey,
      draftTitle: plan.changeHandoff.draftTitle,
      completedStages: [...alreadyDone],
      nextStage,
      status: finalStatus,
    });
  }

  return {
    status: "ok",
    action: savedRes ? savedRes.action : (nextStage ? "checkpoint_preview" : "completed_preview"),
    duplicate: Boolean(savedRes?.duplicate),
    created: Boolean(savedRes?.created),
    resumed,
    resumedFromStage: resumed ? resumedFromStage : null,
    haltedAtStage: haltedAtStage || null,
    completedStages: [...alreadyDone],
    executedStages,
    skippedStages,
    nextStage,
    stateLedgerPath: stateless ? null : targetStateLedger,
    changeLinkResult,
    record: savedRes?.record || null,
    plan,
    safety: plan.safety,
  };
}

/**
 * Connect a validated meeting-prep plan to the existing colaw-change 6-tab ego-browser wizard
 * in loopback-only synthetic preview mode (allowSave is ALWAYS false; synthetic checkpoints remain resumable).
 */
export async function runMeetingPrepWizard(
  rawInputs,
  {
    popupPage,
    allowSave = false,
    fromStep = "",
    toStep = "tax",
    session = null,
    stateLedgerPath = "",
    changeLedgerPath = "",
    expectedOfficeId = "",
    expectedCorpKey = "",
    asOfDate = "",
    noDraftPrefix = false,
    syntheticOrigin = "",
    recordCheckpoint = true,
    ui = undefined,
  } = {},
) {
  // 1. Fail-closed guards BEFORE touching popupPage, UI, or ledgers (0 calls guarantee)
  guardLiveColawSaveBlocked({ allowSave: Boolean(allowSave) });
  guardNoDraftPrefixBypass({ noDraftPrefix }, rawInputs);
  guardMeetingPrepAction({ path: "/changeregistManage/popupChangeRegistFoundation", allowSave: false });

  if (syntheticOrigin) {
    guardLoopbackSyntheticUrl(syntheticOrigin, "runMeetingPrepWizard.syntheticOrigin");
  }
  if (typeof popupPage?.url === "function") {
    const curUrl = await popupPage.url();
    guardLoopbackSyntheticUrl(curUrl, "runMeetingPrepWizard.popupPage");
  }

  const plan = await buildMeetingPrepPlan(rawInputs, {
    expectedOfficeId,
    expectedCorpKey,
    asOfDate,
    changeLedgerPath,
  });

  if (!plan.readyForChangeDraft) {
    throw new ColawMeetingPrepError(
      "COLAW_BAD_INPUT",
      `안건·의결기관·서류 검증 미충족으로 위저드 실행을 차단한다(blocking=${plan.blockingIssues.length})`,
      { code: "MEETING_PREP_BLOCKED", plan },
    );
  }

  const preparedRecord = plan.changeHandoff.preparedChangeRecord;
  assertAiDraftGuard(preparedRecord);

  // Require verified session officeId matching plan.officeId BEFORE any DOM interaction
  guardSessionOfficeVerified(session, plan.officeId);

  // 2. Check existing synthetic checkpoint / completed record (0 UI calls on duplicate completion)
  const resolvedChangeLedger = resolveChangeLedgerPath(plan.officeId, changeLedgerPath);
  const chgLedger = await loadChangeLedger(resolvedChangeLedger, plan.officeId);
  const dup = findDuplicateInLedger(chgLedger, preparedRecord.idempotencyKey);
  const targetStateLedger = resolveStateLedgerPath(plan.officeId, stateLedgerPath);

  if (dup.duplicate && !dup.existingRecord?.resumeCheckpoint?.nextStep) {
    return {
      status: "ok",
      plan,
      wizardResult: {
        saved: false,
        duplicate: true,
        action: "reused_existing",
        ledgerPath: resolvedChangeLedger,
        existingRecord: dup.existingRecord,
        stepResults: [],
      },
      stateLedgerResult: {
        created: false,
        duplicate: true,
        action: "reused_existing",
        ledgerPath: targetStateLedger,
      },
      safety: plan.safety,
    };
  }

  const effectiveFrom = fromStep || dup.existingRecord?.resumeCheckpoint?.nextStep || "foundation";
  const endIdx = STEP_ORDER.indexOf(toStep);
  const startIdx = STEP_ORDER.indexOf(effectiveFrom);
  if (startIdx < 0 || endIdx < 0 || startIdx > endIdx) {
    throw new ColawMeetingPrepError(
      "COLAW_BAD_ARG",
      `단계 범위가 올바르지 않다(from=${effectiveFrom}, to=${toStep})`,
    );
  }

  // Always run colaw-change wizard with allowSave: false (never triggers saveFormPost/saveAjaxSync)
  const wizardResult = await runChangeWizard(popupPage, preparedRecord, {
    allowSave: false,
    fromStep: effectiveFrom,
    toStep,
    session,
    ledgerPath: resolvedChangeLedger,
    ...(ui ? { ui } : {}),
  });

  const mergedSteps = new Set([
    ...(dup.existingRecord?.resumeCheckpoint?.completedSteps || []),
    ...STEP_ORDER.slice(startIdx, endIdx + 1),
  ]);
  const nextStep = endIdx + 1 < STEP_ORDER.length ? STEP_ORDER[endIdx + 1] : "";
  const completedAllTabs = nextStep === "";

  let stateRes = null;
  if (recordCheckpoint) {
    await recordChangeDraftInLedger(resolvedChangeLedger, preparedRecord, {
      mode: "synthetic-preview",
      completedSteps: [...mergedSteps],
      nextStep,
      updateCheckpoint: true,
    });

    stateRes = await saveMeetingCheckpoint(targetStateLedger, {
      meetingPrepKey: plan.meetingPrepKey,
      officeId: plan.officeId,
      corpKey: plan.corpKey,
      companyName: plan.companyName,
      asOfDate: plan.asOfDate,
      round: plan.round,
      documentVersion: plan.documentVersion,
      changeIdempotencyKey: preparedRecord.idempotencyKey,
      draftTitle: preparedRecord.foundation.draftTitle,
      completedStages: completedAllTabs
        ? [...STAGE_ORDER]
        : STAGE_ORDER.slice(0, STAGE_ORDER.length - 1),
      nextStage: completedAllTabs ? "" : "change_draft_link",
      status: completedAllTabs ? "completed" : "in_progress",
      wizardCheckpoint: {
        action: completedAllTabs ? "synthetic_preview_completed" : "synthetic_checkpoint_saved",
        resumedFrom: effectiveFrom,
        lastSavedTab: STEP_ORDER[endIdx],
        nextStep,
        saved: false,
        duplicate: Boolean(dup.duplicate),
      },
    });
  }

  return {
    status: "ok",
    plan,
    wizardResult: {
      ...wizardResult,
      saved: false,
      action: completedAllTabs ? "synthetic_preview_completed" : "synthetic_checkpoint_saved",
      resumedFrom: effectiveFrom,
      nextStep,
      completedSteps: [...mergedSteps],
    },
    stateLedgerResult: stateRes,
    safety: plan.safety,
  };
}
