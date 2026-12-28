// ego-browser 6-tab corporate change-registration wizard runner (dry-run by default; --save required to persist).
import { STEP_ORDER } from "./catalog.mjs";
import { ColawChangeError } from "./errors.mjs";
import { COLAW_ORIGIN, guardAction, guardChangeSaveAllowed, guardOfficeIsolation, guardPath, guardTab } from "./guard.mjs";
import { findDuplicateInLedger, loadLedger, recordDraftInLedger, resolveLedgerPath } from "./idempotency.mjs";
import * as defaultUi from "./ui.mjs";

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Open /changeregistManage/popupChangeRegistFoundation from the change-registration list screen.
 */
export async function openChangeRegistPopup(
  popupPage,
  { seq = 0, year = 0 } = {},
  ui = defaultUi,
) {
  guardPath("/documentManage/documentChangeRegistList");
  guardPath("/changeregistManage/popupChangeRegistFoundation");

  await ui.throttle();
  await popupPage.goto(`${COLAW_ORIGIN}/documentManage/documentChangeRegistList`, {
    waitUntil: "load",
    timeout: 30000,
  });
  await ui.throttle();

  await popupPage.evaluate(
    ({ casebasicsseq, diaryyear }) => {
      const f = document.createElement("form");
      f.method = "POST";
      f.action = "/changeregistManage/popupChangeRegistFoundation";
      const params = {
        casebasicsseq: String(casebasicsseq || 0),
        diaryyear: String(diaryyear || 0),
      };
      for (const [k, v] of Object.entries(params)) {
        const inp = document.createElement("input");
        inp.type = "hidden";
        inp.name = k;
        inp.value = v;
        f.appendChild(inp);
      }
      document.body.appendChild(f);
      f.submit();
    },
    { casebasicsseq: seq, diaryyear: year },
  );

  await popupPage.waitForLoadState("load", { timeout: 30000 });
  guardPath(await popupPage.url());
  return { opened: true, seq: String(seq || 0), year: String(year || 0) };
}

/**
 * Read-only DOM inspection of controls, tabs, and buttons inside the active wizard page.
 */
export async function inspectChangeWizardControls(popupPage) {
  return popupPage.evaluate(() => {
    const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
    const tabs = [...document.querySelectorAll(".nav-tabs a, [data-tab]")]
      .map((t) => ({
        text: norm(t.textContent),
        dataTab: t.getAttribute("data-tab") || "",
        href: t.getAttribute("href") || "",
        active: t.classList.contains("active") || Boolean(t.closest("li.active")),
      }))
      .filter((t) => t.text || t.dataTab);

    const controls = [...document.querySelectorAll("form input, form select, form textarea")]
      .filter((e) => e.type !== "hidden")
      .map((e) => {
        const tr = e.closest("tr");
        const th = tr?.querySelector("th");
        const lab = e.id
          ? [...document.querySelectorAll(`label[for="${e.id}"]`)].map((l) => norm(l.textContent)).join(" ")
          : "";
        return {
          tag: e.tagName,
          type: e.type || "",
          id: e.id || "",
          name: e.name || "",
          th: th ? norm(th.textContent) : "",
          label: lab,
          visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length),
          options:
            e.tagName === "SELECT"
              ? [...e.options].map((o) => ({ value: o.value, text: norm(o.textContent), selected: Boolean(o.selected) }))
              : undefined,
        };
      });

    const buttons = [...document.querySelectorAll("button, input[type='button'], input[type='submit'], a.btn")]
      .map((b) => ({
        tag: b.tagName,
        id: b.id || "",
        className: b.className || "",
        text: norm(b.textContent || b.value || ""),
      }))
      .filter((b) => b.id || b.text);

    return {
      url: location.pathname,
      title: document.title || "",
      tabs,
      controlCount: controls.length,
      controls,
      buttons,
    };
  });
}

/**
 * Fill fields belonging to a single wizard tab using candidate selectors and label fallbacks.
 */
export async function fillWizardTab(
  popupPage,
  stepPlan,
  {
    fillFn = defaultUi.fillAndTrigger,
    selectFn = defaultUi.selectOptionSafe,
    checkFn = defaultUi.setCheckOrRadio,
    sleepFn = defaultSleep,
  } = {},
) {
  guardTab(stepPlan.tab);
  const filledFields = [];
  const unmatchedFields = [];

  for (const item of stepPlan.fields || []) {
    const resolved = await popupPage.evaluate(
      ({ candidateSelectors, labels, targetKey }) => {
        const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
        for (const old of document.querySelectorAll("[data-colaw-change-target]")) {
          old.removeAttribute("data-colaw-change-target");
        }
        for (const sel of candidateSelectors || []) {
          const el = document.querySelector(sel);
          if (el) {
            el.setAttribute("data-colaw-change-target", targetKey);
            return { found: true, selector: sel, tag: el.tagName, type: el.type || "", id: el.id || "", text: "" };
          }
        }
        const candidates = [...document.querySelectorAll("form input, form select, form textarea")].filter(
          (e) => e.type !== "hidden",
        );
        for (const el of candidates) {
          const th = norm(el.closest("tr")?.querySelector("th")?.textContent || "");
          const lab = el.id
            ? [...document.querySelectorAll(`label[for="${el.id}"]`)].map((l) => norm(l.textContent)).join(" ")
            : "";
          if ((labels || []).some((l) => th === l || lab === l || th.includes(l) || lab.includes(l))) {
            el.setAttribute("data-colaw-change-target", targetKey);
            const selector = el.id ? `#${el.id}` : `[data-colaw-change-target="${targetKey}"]`;
            return { found: true, selector, tag: el.tagName, type: el.type || "", id: el.id || "", text: th || lab };
          }
        }
        return { found: false };
      },
      { candidateSelectors: item.candidateSelectors, labels: item.labels, targetKey: item.key },
    );

    if (!resolved?.found) {
      unmatchedFields.push({
        key: item.key,
        candidateSelectors: item.candidateSelectors,
        labels: item.labels,
        selectorStatus: item.selectorStatus || "candidate_unverified_offline",
      });
      continue;
    }

    guardAction({ selector: resolved.selector, text: resolved.text });

    if (resolved.tag === "SELECT" || item.controlType === "select") {
      await selectFn(popupPage, resolved.selector, item.value);
      await sleepFn(50);
    } else if ((resolved.type === "checkbox" || resolved.type === "radio") && resolved.id) {
      const checked = item.value === "true" || item.value === true;
      await checkFn(popupPage, resolved.id, checked);
    } else {
      await fillFn(popupPage, resolved.selector, item.value);
    }
    filledFields.push({ key: item.key, selector: resolved.selector });
  }

  return {
    tab: stepPlan.tab,
    label: stepPlan.label,
    filledCount: filledFields.length,
    unmatchedCount: unmatchedFields.length,
    filledFields,
    unmatchedFields,
    selectorVerification: "candidate_unverified_offline",
  };
}

/**
 * Execute the 6-tab change-registration wizard with office isolation, idempotency, resume checkpoints, and --save gating.
 */
export async function runChangeWizard(
  popupPage,
  preparedRecord,
  {
    allowSave = false,
    fromStep = "",
    toStep = "tax",
    session = null,
    ledgerPath = "",
    ui = defaultUi,
  } = {},
) {
  // Block Week 9 save (standalone & combined) BEFORE any session/ledger/page/UI call, including resume.
  if (allowSave) {
    guardChangeSaveAllowed(preparedRecord, { allowSave: true });
  }

  if (session?.officeId && preparedRecord?.officeId) {
    guardOfficeIsolation({
      expectedOfficeId: preparedRecord.officeId,
      actualOfficeId: session.officeId,
      context: "코로 활성 세션",
    });
  }

  const targetLedger = resolveLedgerPath(preparedRecord.officeId, ledgerPath);
  const ledger = await loadLedger(targetLedger, preparedRecord.officeId);
  const dup = findDuplicateInLedger(ledger, preparedRecord.idempotencyKey);

  if (dup.duplicate && !dup.existingRecord?.resumeCheckpoint?.nextStep) {
    return {
      saved: false,
      duplicate: true,
      action: "reused_existing",
      ledgerPath: targetLedger,
      existingRecord: dup.existingRecord,
      stepResults: [],
    };
  }

  const effectiveFrom = fromStep || dup.existingRecord?.resumeCheckpoint?.nextStep || "foundation";
  guardTab(effectiveFrom);
  guardTab(toStep);

  const startIdx = STEP_ORDER.indexOf(effectiveFrom);
  const endIdx = STEP_ORDER.indexOf(toStep);
  if (startIdx < 0 || endIdx < 0 || startIdx > endIdx) {
    throw new ColawChangeError(
      "COLAW_BAD_ARG",
      `단계 범위가 올바르지 않다(from=${effectiveFrom}, to=${toStep})`,
    );
  }

  const completedSteps = new Set(dup.existingRecord?.resumeCheckpoint?.completedSteps || []);
  const stepResults = [];
  let draftRef = dup.existingRecord?.draftRef || {
    casebasicsseq: "",
    changeregistseq: "",
    diaryyear: "",
    draftTitle: preparedRecord.foundation?.draftTitle || "",
    draftStatus: preparedRecord.draftPrefix ? "ai_draft" : "confirmed",
  };

  for (let i = startIdx; i <= endIdx; i++) {
    const stepPlan = preparedRecord.wizardSteps[i];
    if (!stepPlan) continue;

    if (i > startIdx && typeof ui.navigateChangeTab === "function") {
      await ui.navigateChangeTab(popupPage, stepPlan.tab);
    }

    const fillRes = await fillWizardTab(popupPage, stepPlan, {
      fillFn: ui.fillAndTrigger,
      selectFn: ui.selectOptionSafe,
      checkFn: ui.setCheckOrRadio,
    });

    let saveRes = { saved: false, mode: "dry-run" };
    if (allowSave) {
      if (fillRes.unmatchedCount > 0) {
        const missingKeys = fillRes.unmatchedFields.map((f) => f.key).join(", ");
        throw new ColawChangeError(
          "COLAW_DENIED",
          `탭(${stepPlan.tab})에 실화면 미확정/미매칭 필드(${missingKeys})가 ${fillRes.unmatchedCount}건 있어 저장을 차단한다(UNMATCHED_FIELDS_SAVE_BLOCKED).`,
          { code: "UNMATCHED_FIELDS_SAVE_BLOCKED", tab: stepPlan.tab, unmatchedFields: fillRes.unmatchedFields },
        );
      }
      const savePath = stepPlan.savePaths[0];
      guardPath(savePath, { allowSave: true });
      const saveBtn =
        typeof ui.detectVisibleSaveButton === "function"
          ? await ui.detectVisibleSaveButton(popupPage)
          : "#btn-ins";
      const postRes =
        stepPlan.saveMode === "ajax" && typeof ui.saveAjaxSync === "function"
          ? await ui.saveAjaxSync(popupPage, saveBtn, { allowSave: true, targetPath: savePath })
          : await ui.saveFormPost(popupPage, saveBtn, { allowSave: true, targetPath: savePath });

      const ids = await popupPage.evaluate(() => {
        const val = (sel) => document.querySelector(sel)?.value?.trim() || "";
        return {
          casebasicsseq: val("#casebasicsseq, input[name='casebasicsseq']"),
          changeregistseq: val("#changeregistseq, input[name='changeregistseq']"),
          diaryyear: val("#diaryyear, input[name='diaryyear']"),
        };
      });
      draftRef = {
        ...draftRef,
        casebasicsseq: ids.casebasicsseq || draftRef.casebasicsseq,
        changeregistseq: ids.changeregistseq || draftRef.changeregistseq,
        diaryyear: ids.diaryyear || draftRef.diaryyear,
      };
      saveRes = { saved: true, ...postRes };

      completedSteps.add(stepPlan.tab);
      const nextStep = i + 1 < STEP_ORDER.length ? STEP_ORDER[i + 1] : "";
      await recordDraftInLedger(targetLedger, preparedRecord, {
        mode: "colaw-saved",
        draftRef,
        completedSteps: [...completedSteps],
        nextStep,
        updateCheckpoint: true,
      });
    }

    stepResults.push({
      ...fillRes,
      saveResult: saveRes,
    });
  }

  const totalFilledFields = stepResults.reduce((sum, s) => sum + (s.filledCount || 0), 0);
  const totalUnmatchedFields = stepResults.reduce((sum, s) => sum + (s.unmatchedCount || 0), 0);
  const unmatchedFieldKeys = stepResults.flatMap((s) =>
    (s.unmatchedFields || []).map((f) => ({
      tab: s.tab,
      key: f.key,
      selectorStatus: f.selectorStatus || "candidate_unverified_offline",
      candidateSelectors: f.candidateSelectors || [],
      labels: f.labels || [],
    })),
  );
  const unverifiedCandidateFieldKeys = stepResults.flatMap((s) =>
    (s.filledFields || []).map((f) => ({
      tab: s.tab,
      key: f.key,
      selectorStatus: "candidate_unverified_offline",
    })),
  );
  const dryRunNotice =
    totalUnmatchedFields > 0
      ? `실화면 미확정 후보 셀렉터 ${totalUnmatchedFields}건이 DOM에서 미매칭(누락)되었습니다: ${unmatchedFieldKeys.map((f) => `${f.tab}.${f.key}`).join(", ")}. 실화면 inspect로 셀렉터 확정 전 저장은 금지됩니다.`
      : "모든 필드는 오프라인 후보 셀렉터(candidate_unverified_offline) 기준 dry-run으로만 처리되었으며 저장되지 않았습니다.";

  return {
    saved: allowSave,
    duplicate: false,
    action: allowSave ? (endIdx === STEP_ORDER.length - 1 ? "created" : "checkpoint_saved") : "dry_run",
    resumedFrom: effectiveFrom,
    draftRef,
    ledgerPath: targetLedger,
    selectorVerification: "candidate_unverified_offline",
    totalFilledFields,
    totalUnmatchedFields,
    unmatchedFieldKeys,
    unverifiedCandidateFieldKeys,
    dryRunNotice,
    stepResults,
  };
}
