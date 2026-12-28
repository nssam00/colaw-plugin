// Resumable 4-stage offline draft pipeline and loopback-only 4-tab eForm wizard runner.
// Real colaw saves, non-loopback live connections, and IROS eForm link/submit actions are permanently blocked.
import { SELECTOR_VERIFICATION_STATUS, STEP_ORDER, TAX_OUTPUT_SELECTORS, WIZARD_TABS } from "./catalog.mjs";
import { ColawRealEstateError } from "./errors.mjs";
import {
  assertAiDraftGuard,
  guardEFormAction,
  guardLiveColawSaveBlocked,
  guardLoopbackSyntheticUrl,
  guardNoDraftPrefixBypass,
  guardSessionOfficeVerified,
} from "./guard.mjs";
import { findDuplicateInLedger, loadLedger, resolveLedgerPath, saveDraftCheckpoint } from "./idempotency.mjs";
import { runRealEstatePreflight } from "./preflight.mjs";

export const OFFLINE_STAGE_ORDER = Object.freeze(["preflight", "matter_draft", "cost_linkage", "review_ready"]);

const defaultUi = {
  async navigateTab(page, tabMeta) {
    const cur = typeof page.url === "function" ? await page.url() : "";
    if (!cur) return { navigated: false, tab: tabMeta.step };
    const targetUrl = new URL(tabMeta.path, cur).toString();
    guardLoopbackSyntheticUrl(targetUrl, `navigateTab(${tabMeta.step})`);
    guardEFormAction({ path: tabMeta.path, allowSave: false });
    if (typeof page.goto === "function") {
      await page.goto(targetUrl, { waitUntil: "load", timeout: 15000 });
    }
    return { navigated: true, tab: tabMeta.step, url: targetUrl };
  },
  async inspectField(page, spec) {
    return page.evaluate((s) => {
      const el = document.querySelector(s.selector);
      if (!el) return { found: false, selector: s.selector };
      return { found: true, selector: s.selector, tag: el.tagName, type: el.type || "" };
    }, spec);
  },
  async fillField(page, spec, value) {
    return page.evaluate(({ selector, kind, val }) => {
      const el = document.querySelector(selector);
      if (!el) return false;
      if (kind === "checkbox") {
        el.checked = Boolean(val);
      } else {
        el.value = String(val ?? "");
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, { selector: spec.selector, kind: spec.kind, val: value });
  },
  async triggerSyntheticTaxCalc(page, selectors) {
    return page.evaluate(async (sel) => {
      const btn = document.querySelector(sel.calcButton);
      if (!btn) return { ok: false, reason: "CALC_BUTTON_NOT_FOUND" };
      const statusEl = document.querySelector("#calc-status");
      if (statusEl) statusEl.textContent = "";
      btn.click();
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        const txt = String(statusEl?.textContent || "");
        if (txt.includes("계산완료") || txt.includes("계산실패")) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      const statusText = String(statusEl?.textContent || "");
      if (statusText.includes("계산실패")) {
        return { ok: false, reason: statusText };
      }
      const readNum = (q) => (q ? Number(String(document.querySelector(q)?.value || "0").replace(/,/g, "")) : 0);
      return {
        ok: statusText.includes("계산완료"),
        statusText,
        acquisitionTax: readNum(sel.acqTax),
        registrationLicenseTax: readNum(sel.regTax),
        localEducationTax: readNum(sel.eduTax),
        ruralSpecialTax: readNum(sel.ruralTax),
        stampDuty: readNum(sel.stampDuty),
        courtFee: readNum(sel.courtFee),
        certFee: readNum(sel.certFee),
        housingBondPurchaseAmount: readNum(sel.bondPurchase),
        totalWithoutCertFee: readNum(sel.taxTotal),
      };
    }, selectors);
  },
};

export async function runOfflineDraftPipeline(rawInputs, options = {}) {
  const { stopAfter = "", stateless = false, ledgerPath = "" } = options;

  guardLiveColawSaveBlocked({ allowSave: Boolean(options.allowSave), save: Boolean(options.save) });
  guardNoDraftPrefixBypass(options, rawInputs);
  guardEFormAction({ params: options, allowSave: false });

  if (stopAfter && !OFFLINE_STAGE_ORDER.includes(stopAfter)) {
    throw new ColawRealEstateError(
      "COLAW_BAD_ARG",
      `알 수 없는 중단 단계(--stop-after): ${stopAfter}. 가능: ${OFFLINE_STAGE_ORDER.join(", ")}`,
    );
  }

  const plan = await runRealEstatePreflight(rawInputs, { ...options, stateless: true });
  const targetLedger = stateless ? null : resolveLedgerPath(plan.officeId, ledgerPath);
  const existingLedger = stateless
    ? { officeId: plan.officeId, records: [] }
    : await loadLedger(targetLedger, plan.officeId);
  const dup = findDuplicateInLedger(existingLedger, plan.idempotencyKey, plan);

  if (dup.duplicate && dup.existingRecord.status === "completed") {
    return {
      status: "ok",
      action: "reused_existing",
      duplicate: true,
      created: false,
      resumed: false,
      saved: false,
      completedStages: dup.existingRecord.resumeCheckpoint?.completedSteps || [...OFFLINE_STAGE_ORDER],
      skippedStages: [...OFFLINE_STAGE_ORDER],
      nextStage: "",
      ledgerPath: targetLedger,
      plan,
      record: dup.existingRecord,
      safety: plan.safety,
    };
  }

  const alreadyDone = new Set(dup.duplicate ? dup.existingRecord.resumeCheckpoint?.completedSteps || [] : []);
  const resumed = Boolean(dup.duplicate && alreadyDone.size > 0);
  const resumedFromStage = resumed
    ? dup.existingRecord.resumeCheckpoint?.nextStep || OFFLINE_STAGE_ORDER.find((s) => !alreadyDone.has(s)) || ""
    : OFFLINE_STAGE_ORDER[0];
  const stopIdx = stopAfter ? OFFLINE_STAGE_ORDER.indexOf(stopAfter) : OFFLINE_STAGE_ORDER.length - 1;

  const executedStages = [];
  const skippedStages = [];
  for (let i = 0; i <= stopIdx; i++) {
    const st = OFFLINE_STAGE_ORDER[i];
    if (alreadyDone.has(st)) {
      skippedStages.push(st);
      continue;
    }
    alreadyDone.add(st);
    executedStages.push(st);
  }

  const nextStage = stopIdx + 1 < OFFLINE_STAGE_ORDER.length ? OFFLINE_STAGE_ORDER[stopIdx + 1] : "";
  const finalStatus = nextStage ? "in_progress" : "completed";
  let savedRes = null;

  if (!stateless && targetLedger) {
    savedRes = await saveDraftCheckpoint(targetLedger, plan, {
      mode: "offline-draft",
      completedSteps: [...alreadyDone],
      nextStep: nextStage,
      status: finalStatus,
      updateCheckpoint: true,
    });
  }

  const action = nextStage
    ? (resumed ? "checkpoint_resumed_partial" : "checkpoint_saved")
    : (resumed ? "completed_after_resume" : "completed");

  return {
    status: "ok",
    action,
    duplicate: Boolean(dup.duplicate),
    created: Boolean(savedRes?.created),
    resumed,
    resumedFromStage: resumed ? resumedFromStage : null,
    haltedAtStage: nextStage ? OFFLINE_STAGE_ORDER[stopIdx] : null,
    saved: false,
    completedStages: [...alreadyDone],
    executedStages,
    skippedStages,
    nextStage,
    ledgerPath: targetLedger,
    plan,
    record: savedRes?.record || null,
    safety: plan.safety,
  };
}

export async function runEFormWizard(
  rawInputs,
  {
    popupPage,
    allowSave = false,
    save = false,
    noDraftPrefix = false,
    fromStep = "",
    toStep = "files",
    session = null,
    ledgerPath = "",
    syntheticOrigin = "",
    recordCheckpoint = true,
    stateless = false,
    regType = "",
    asOfDate = "",
    expectedOfficeId = "",
    expectedUniqueNumber = "",
    expectedCaseRef = "",
    ui = defaultUi,
  } = {},
) {
  // 1. Fail-closed hard locks BEFORE opening popupPage, UI, or ledgers (0-call guarantee)
  guardLiveColawSaveBlocked({ allowSave: Boolean(allowSave), save: Boolean(save) });
  guardNoDraftPrefixBypass({ noDraftPrefix }, rawInputs);
  guardEFormAction({ path: "/eFormManage/popupLinkRegisterType", allowSave: false });

  if (syntheticOrigin) {
    guardLoopbackSyntheticUrl(syntheticOrigin, "runEFormWizard.syntheticOrigin");
  }
  const pageUrl = typeof popupPage?.url === "function" ? await popupPage.url() : "";
  if (pageUrl) {
    guardLoopbackSyntheticUrl(pageUrl, "runEFormWizard.popupPage");
  } else if (!syntheticOrigin) {
    guardLoopbackSyntheticUrl("", "runEFormWizard.popupPage");
  }

  // 2. Offline preflight & mandatory [AI초안] guard
  const plan = await runRealEstatePreflight(rawInputs, {
    regType,
    asOfDate,
    expectedOfficeId,
    expectedUniqueNumber,
    expectedCaseRef,
    stateless: true,
  });
  assertAiDraftGuard(plan);

  // 3. Verified session office isolation BEFORE any DOM interaction
  guardSessionOfficeVerified(session, plan.officeId);

  // 4. Ledger duplicate check (0 UI calls on completed duplicate)
  const targetLedger = stateless ? null : resolveLedgerPath(plan.officeId, ledgerPath);
  const ledger = stateless
    ? { officeId: plan.officeId, records: [] }
    : await loadLedger(targetLedger, plan.officeId);
  const dup = findDuplicateInLedger(ledger, plan.idempotencyKey, plan);

  if (dup.duplicate && dup.existingRecord?.status === "completed") {
    return {
      status: "ok",
      action: "reused_existing",
      duplicate: true,
      saved: false,
      selectorVerification: SELECTOR_VERIFICATION_STATUS,
      totalFilledFields: 0,
      totalUnmatchedFields: 0,
      unmatchedFieldKeys: [],
      unverifiedCandidateFieldKeys: [],
      dryRunNotice: "완료된 동일 idempotencyKey 초안이 존재해 UI 호출 0회로 재사용했다.",
      stepResults: [],
      taxVerification: dup.existingRecord.taxVerification || null,
      ledgerPath: targetLedger,
      plan,
      existingRecord: dup.existingRecord,
      safety: plan.safety,
    };
  }

  const effectiveFrom = fromStep || dup.existingRecord?.resumeCheckpoint?.nextStep || STEP_ORDER[0];
  const startIdx = STEP_ORDER.indexOf(effectiveFrom);
  const endIdx = STEP_ORDER.indexOf(toStep);
  if (startIdx < 0 || endIdx < 0 || startIdx > endIdx) {
    throw new ColawRealEstateError("COLAW_BAD_ARG", `단계 범위가 올바르지 않다(from=${effectiveFrom}, to=${toStep})`);
  }

  const stepResults = [];
  const unmatchedFieldKeys = [];
  const unverifiedCandidateFieldKeys = [];
  let totalFilledFields = 0;
  let taxVerification = null;

  for (let i = startIdx; i <= endIdx; i++) {
    const step = STEP_ORDER[i];
    const tabPlan = plan.tabFieldPlan[step];
    const navRes = await ui.navigateTab(popupPage, WIZARD_TABS[step]);

    let filled = 0;
    const stepUnmatched = [];
    for (const field of tabPlan.fields) {
      unverifiedCandidateFieldKeys.push(`${step}.${field.key}`);
      const inspected = await ui.inspectField(popupPage, field);
      if (!inspected?.found) {
        stepUnmatched.push(`${step}.${field.key}`);
        unmatchedFieldKeys.push(`${step}.${field.key}`);
        continue;
      }
      await ui.fillField(popupPage, field, field.value);
      filled++;
      totalFilledFields++;
    }

    if (step === "tax" && typeof ui.triggerSyntheticTaxCalc === "function") {
      const calcRes = await ui.triggerSyntheticTaxCalc(popupPage, TAX_OUTPUT_SELECTORS);
      const expected = plan.costCalc.referenceEstimate;
      if (!calcRes?.ok) {
        throw new ColawRealEstateError(
          "COLAW_ERROR",
          `합성 공과금 계산 버튼 실행 실패(${calcRes?.reason || "unknown"})`,
          { code: "TAX_CALC_FAILED" },
        );
      }
      const compareKeys =
        plan.regType === "ownership_transfer_sale"
          ? [
              "acquisitionTax",
              "localEducationTax",
              "ruralSpecialTax",
              "stampDuty",
              "courtFee",
              "housingBondPurchaseAmount",
              "certFee",
              "totalWithoutCertFee",
            ]
          : plan.regType === "mortgage_setup"
            ? ["registrationLicenseTax", "localEducationTax", "courtFee", "certFee", "totalWithoutCertFee", "housingBondPurchaseAmount"]
            : ["registrationLicenseTax", "localEducationTax", "courtFee", "certFee", "totalWithoutCertFee"];
      const mismatches = [];
      for (const k of compareKeys) {
        if (Number(calcRes[k]) !== Number(expected[k])) {
          mismatches.push(`${k}: 화면=${calcRes[k]} vs 기준=${expected[k]}`);
        }
      }
      if (mismatches.length > 0) {
        throw new ColawRealEstateError(
          "COLAW_ERROR",
          `화면 공과금 계산 결과와 ${plan.costCalc.code} 기준값이 불일치한다(TAX_CALC_MISMATCH: ${mismatches.join(", ")})`,
          { code: "TAX_CALC_MISMATCH" },
        );
      }
      taxVerification = {
        verified: true,
        screenResult: calcRes,
        referenceEstimate: expected,
      };
    }

    stepResults.push({
      step,
      label: WIZARD_TABS[step].label,
      navigated: Boolean(navRes?.navigated),
      filledFields: filled,
      unmatchedFields: stepUnmatched,
    });
  }

  const mergedSteps = new Set([
    ...(dup.existingRecord?.resumeCheckpoint?.completedSteps || []),
    ...STEP_ORDER.slice(startIdx, endIdx + 1),
  ]);
  const nextStep = endIdx + 1 < STEP_ORDER.length ? STEP_ORDER[endIdx + 1] : "";
  const completedAll = nextStep === "";

  let savedRes = null;
  if (recordCheckpoint && !stateless && targetLedger) {
    savedRes = await saveDraftCheckpoint(targetLedger, plan, {
      mode: "synthetic-eform-preview",
      completedSteps: [...mergedSteps],
      nextStep,
      status: completedAll ? "completed" : "in_progress",
      tabSummary: stepResults,
      taxVerification,
      updateCheckpoint: true,
    });
  }

  return {
    status: "ok",
    action: completedAll ? "synthetic_preview_completed" : "synthetic_checkpoint_saved",
    duplicate: Boolean(dup.duplicate),
    resumed: Boolean(dup.duplicate && (dup.existingRecord?.resumeCheckpoint?.completedSteps || []).length > 0),
    resumedFrom: effectiveFrom,
    nextStep,
    completedSteps: [...mergedSteps],
    saved: false,
    selectorVerification: SELECTOR_VERIFICATION_STATUS,
    totalFilledFields,
    totalUnmatchedFields: unmatchedFieldKeys.length,
    unmatchedFieldKeys,
    unverifiedCandidateFieldKeys,
    dryRunNotice:
      "로컬 합성 4탭 eForm 미리보기 결과다. 실서비스 코로 저장·연동·제출은 수행하지 않았으며, 모든 셀렉터는 실화면 미검증 후보값이다.",
    stepResults,
    taxVerification,
    ledgerPath: targetLedger,
    record: savedRes?.record || null,
    plan,
    safety: plan.safety,
  };
}
