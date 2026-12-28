// ego-browser popupCaseInfo runner: open, inspect controls, fill normalized fields, and optionally save draft.
import { ColawCaseError } from "./errors.mjs";
import { COLAW_ORIGIN, guardAction, guardOfficeIsolation, guardPath } from "./guard.mjs";
import { findDuplicateInLedger, loadLedger, recordDraftInLedger, resolveLedgerPath } from "./idempotency.mjs";
import { fillAndTrigger, saveFormPost, selectOptionSafe, throttle } from "./ui.mjs";

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function openCaseInfoPopup(
  popupPage,
  { seq = 0, year = 0 } = {},
  { throttleFn = throttle, sleepFn = defaultSleep } = {},
) {
  guardPath("/caseManage/caseMainList");
  guardPath("/caseManage/popupCaseInfo");

  await throttleFn();
  await popupPage.goto(`${COLAW_ORIGIN}/caseManage/caseMainList`, { waitUntil: "load", timeout: 30000 });
  await throttleFn();

  await popupPage.evaluate(
    ({ casebasicsseq, diaryyear }) => {
      const f = document.createElement("form");
      f.method = "POST";
      f.action = "/caseManage/popupCaseInfo";
      const params = {
        casebasicsseq: String(casebasicsseq || 0),
        diaryyear: String(diaryyear || 0),
        tabname: "caseinfo",
        division: "case",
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
  await sleepFn(500);
  guardPath(await popupPage.url());
  return { opened: true, seq: String(seq || 0), year: String(year || 0) };
}

export async function inspectCasePopupControls(popupPage) {
  return popupPage.evaluate(() => {
    const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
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
      controlCount: controls.length,
      controls,
      buttons,
    };
  });
}

export async function fillCasePopupFields(
  popupPage,
  preparedRecord,
  { fillFn = fillAndTrigger, selectFn = selectOptionSafe, sleepFn = defaultSleep } = {},
) {
  const fieldMap = preparedRecord?.popupFieldMap || [];
  const filledFields = [];
  const unmatchedFields = [];

  for (const item of fieldMap) {
    const resolved = await popupPage.evaluate(
      ({ candidateSelectors, labels, targetKey }) => {
        const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
        for (const old of document.querySelectorAll("[data-colaw-case-target]")) {
          old.removeAttribute("data-colaw-case-target");
        }
        for (const sel of candidateSelectors || []) {
          const el = document.querySelector(sel);
          if (el) {
            el.setAttribute("data-colaw-case-target", targetKey);
            return { found: true, selector: sel, tag: el.tagName, id: el.id || "", text: "" };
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
            el.setAttribute("data-colaw-case-target", targetKey);
            const selector = el.id ? `#${el.id}` : `[data-colaw-case-target="${targetKey}"]`;
            return { found: true, selector, tag: el.tagName, id: el.id || "", text: th || lab };
          }
        }
        return { found: false };
      },
      { candidateSelectors: item.candidateSelectors, labels: item.labels, targetKey: item.key },
    );

    if (!resolved?.found) {
      unmatchedFields.push({ key: item.key, candidateSelectors: item.candidateSelectors, labels: item.labels });
      continue;
    }

    guardAction({ selector: resolved.selector, text: resolved.text });
    if (resolved.tag === "SELECT" || item.controlType === "select") {
      await selectFn(popupPage, resolved.selector, item.value);
      if (item.key === "caseInfo.category") {
        await sleepFn(150);
      }
    } else {
      await fillFn(popupPage, resolved.selector, item.value);
    }
    filledFields.push({ key: item.key, selector: resolved.selector });
  }

  return {
    filledCount: filledFields.length,
    unmatchedCount: unmatchedFields.length,
    filledFields,
    unmatchedFields,
    selectorVerification: "candidate_unverified_offline",
  };
}

export async function saveCaseDraft(
  popupPage,
  preparedRecord,
  {
    allowSave = false,
    session = null,
    ledgerPath = "",
    throttleFn = throttle,
    sleepFn = defaultSleep,
    savePostFn = saveFormPost,
  } = {},
) {
  if (!allowSave) {
    guardPath("/caseManage/popupCaseInfoInsert", { allowSave: false });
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
  if (dup.duplicate) {
    return {
      saved: false,
      duplicate: true,
      action: "reused_existing",
      ledgerPath: targetLedger,
      existingRecord: dup.existingRecord,
    };
  }

  const targetPath = "/caseManage/popupCaseInfoInsert";
  guardPath(targetPath, { allowSave: true });
  const postRes = await savePostFn(popupPage, "#insert-case", {
    allowSave: true,
    targetPath,
    throttleFn,
    sleepFn,
  });

  const ids = await popupPage.evaluate(() => {
    const seqEl = document.querySelector("#casebasicsseq, input[name='casebasicsseq']");
    const yearEl = document.querySelector("#diaryyear, input[name='diaryyear']");
    return {
      casebasicsseq: String(seqEl?.value || "").trim(),
      diaryyear: String(yearEl?.value || "").trim(),
    };
  });

  if (!ids.casebasicsseq) {
    throw new ColawCaseError("COLAW_STEP_FAILED", "사건 저장 후 casebasicsseq 를 확인하지 못했다.");
  }

  const caseRef = {
    casebasicsseq: ids.casebasicsseq,
    diaryyear: ids.diaryyear,
    caseName: preparedRecord.caseInfo.caseName,
    draftStatus: preparedRecord.draftPrefix ? "ai_draft" : "confirmed",
  };

  const ledgerRes = await recordDraftInLedger(targetLedger, preparedRecord, {
    mode: "colaw-saved",
    caseRef,
  });

  return {
    saved: true,
    duplicate: false,
    action: ledgerRes.action,
    dialogMessage: postRes.dialogMessage,
    caseRef,
    ledgerPath: ledgerRes.ledgerPath,
  };
}
