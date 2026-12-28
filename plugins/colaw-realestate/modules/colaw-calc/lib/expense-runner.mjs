// Quick-expense screen runner (popupExpenseView): switch code, inspect controls, apply inputs, calculate, and optional --save draft.
import { getCatalogEntry } from "./catalog.mjs";
import { ColawCalcError } from "./errors.mjs";
import { guardAction, guardPath } from "./guard.mjs";
import { acceptPendingDialog, assertDialogSucceeded, clickSafe, fillAndTrigger, saveFormPost, selectOptionSafe, setCheckOrRadio, throttle } from "./ui.mjs";

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LEFT_FIXED_IDS = new Set([
  "name", "progresschargename", "coperationname", "companytelnumber", "faxnumber",
  "chargename", "chargemobilephone", "othername", "suitcourtofficeshortword", "estatemark",
  "requestamount", "chk-validation-item", "gongsumvalue", "bosumvalue", "dcsumvalue", "totalsumvalue",
  "expensepaymentaccout", "requiredocument", "referencefacts",
  "w0012combine", "w0051combine", "bankaccount0", "bankaccount1", "bankaccount", "directentryaccount",
  "supertaxoption_1", "supertaxoption_2", "supertaxoption_3",
  "supertaxwonoption_1", "supertaxwonoption_2", "supertaxwonoption_3",
  "moneyreceivedkind", "depositdate", "progressstatusresult",
]);

function parseWon(str) {
  const clean = String(str ?? "").replace(/,/g, "").trim();
  if (!clean) return 0;
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

export async function openExpenseScreen(popupPage, code, { throttleFn = throttle, sleepFn = defaultSleep } = {}) {
  const entry = getCatalogEntry(code);
  if (!entry) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `알 수 없는 비용내역서 코드: ${code}`);
  }
  guardPath("/caseManage/quickExpenseMainList");
  guardPath("/caseManage/popupExpenseView");

  await throttleFn();
  await popupPage.goto("https://colaw.co.kr/caseManage/quickExpenseMainList", { waitUntil: "load", timeout: 30000 });
  await throttleFn();
  await popupPage.evaluate(
    ({ baseCode, subCode, firstCategory }) => {
      const f = document.createElement("form");
      f.method = "POST";
      f.action = "/caseManage/popupExpenseView";
      const params = {
        casebasicsseq: "0",
        diaryyear: "0",
        tabname: "expense",
        division: "single",
        expensecode: baseCode,
        sub_expensecode: subCode,
        expensecode_deteil: subCode,
        first_category: firstCategory,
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
    { baseCode: entry.baseCode, subCode: entry.subCode, firstCategory: entry.firstCategory },
  );
  await popupPage.waitForLoadState("load", { timeout: 30000 });
  await sleepFn(500);
  guardPath(await popupPage.url());
  return entry;
}

export async function inspectExpenseControls(popupPage) {
  return popupPage.evaluate((skipIds) => {
    const skip = new Set(skipIds);
    const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
    const headCode = document.querySelector("#expenseHeadForm #expensecode")?.value || "";
    const headSub = document.querySelector("#expenseHeadForm #sub_expensecode")?.value || "";
    const screenTitle = document.getElementById("name")?.value || "";
    const controls = [...document.querySelectorAll("#expenseViewForm input, #expenseViewForm select, #expenseViewForm textarea")]
      .filter((e) => e.type !== "hidden" && !/^(gong|bo)MoneyList\[/.test(e.name) && !skip.has(e.id))
      .map((e) => {
        const tr = e.closest("tr");
        const th = tr?.querySelector("th");
        const lab = e.id ? [...document.querySelectorAll(`label[for="${e.id}"]`)].map((l) => norm(l.textContent)).join(" ") : "";
        return {
          tag: e.tagName,
          type: e.type,
          id: e.id,
          name: e.name,
          th: th ? norm(th.textContent) : "",
          label: lab,
          value: e.value,
          checked: e.type === "checkbox" || e.type === "radio" ? Boolean(e.checked) : undefined,
          readonly: Boolean(e.readOnly),
          visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length),
          options: e.tagName === "SELECT"
            ? [...e.options].map((o) => ({ value: o.value, text: norm(o.textContent), selected: Boolean(o.selected) }))
            : undefined,
        };
      });
    const publicChargeItems = [...document.querySelectorAll("input[name^='gongMoneyList['][name$='.name']")]
      .map((e) => e.value)
      .filter(Boolean);
    const remunerationItems = [...document.querySelectorAll("input[name^='boMoneyList['][name$='.name']")]
      .map((e) => e.value)
      .filter(Boolean);
    return { headCode, headSub, screenTitle, controls, publicChargeItems, remunerationItems };
  }, [...LEFT_FIXED_IDS]);
}

async function resolveGenericTarget(popupPage, key, value) {
  return popupPage.evaluate(
    ({ rawKey, rawVal, skipIds }) => {
      const skip = new Set(skipIds);
      const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
      const k = String(rawKey || "").trim();
      const kNoHash = k.replace(/^#/, "");
      const controls = [...document.querySelectorAll("#expenseViewForm input, #expenseViewForm select, #expenseViewForm textarea")]
        .filter((e) => e.type !== "hidden" && !/^(gong|bo)MoneyList\[/.test(e.name) && !skip.has(e.id));

      for (const old of controls) old.removeAttribute("data-colaw-calc-target");

      // 1. Exact ID match (visible first)
      let matches = controls.filter((e) => e.id === kNoHash);
      // 2. Exact name match
      if (!matches.length) matches = controls.filter((e) => e.name === k);
      // 3. Label or TH text match
      if (!matches.length) {
        const compactK = k.replace(/\s+/g, "");
        matches = controls.filter((e) => {
          const th = norm(e.closest("tr")?.querySelector("th")?.textContent || "");
          const lab = e.id ? [...document.querySelectorAll(`label[for="${e.id}"]`)].map((l) => norm(l.textContent)).join(" ") : "";
          return th === k || lab === k || th.replace(/\s+/g, "").includes(compactK) || lab.replace(/\s+/g, "").includes(compactK);
        });
      }

      if (!matches.length) return { found: false };

      // If radio group matched by name or TH, pick radio option matching value
      if (matches.length > 1 && matches[0].type === "radio") {
        const vStr = String(rawVal ?? "").trim();
        const chosen = matches.find((e) => {
          const lab = e.id ? [...document.querySelectorAll(`label[for="${e.id}"]`)].map((l) => norm(l.textContent)).join(" ") : "";
          return e.value === vStr || lab === vStr || lab.includes(vStr);
        });
        if (!chosen) return { found: false };
        return { found: true, kind: "radio", id: chosen.id };
      }

      // If duplicate IDs (e.g. dtxtbox1), prefer visible element
      const el = matches.find((e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)) || matches[0];
      if (el.type === "radio") return { found: true, kind: "radio", id: el.id };
      if (el.type === "checkbox") return { found: true, kind: "checkbox", id: el.id };
      if (el.tagName === "SELECT") {
        el.setAttribute("data-colaw-calc-target", "1");
        return { found: true, kind: "select", selector: '[data-colaw-calc-target="1"]', id: el.id };
      }
      el.setAttribute("data-colaw-calc-target", "1");
      return { found: true, kind: "text", selector: '[data-colaw-calc-target="1"]', id: el.id };
    },
    { rawKey: key, rawVal: value, skipIds: [...LEFT_FIXED_IDS] },
  );
}

export async function applyExpenseFields(popupPage, fieldOps, { sleepFn = defaultSleep } = {}) {
  for (const op of fieldOps) {
    if (op.kind === "radio") {
      await setCheckOrRadio(popupPage, op.id, true, { sleepFn, label: `select radio #${op.id}` });
    } else if (op.kind === "checkbox") {
      await setCheckOrRadio(popupPage, op.id, Boolean(op.checked), { sleepFn, label: `toggle checkbox #${op.id}` });
    } else if (op.kind === "select") {
      guardAction({ selector: `#${op.id}` });
      await selectOptionSafe(popupPage, `#${op.id}`, op.value);
    } else if (op.kind === "text") {
      guardAction({ selector: `#${op.id}` });
      if (op.thMatch || op.visibleOnly) {
        const ok = await popupPage.evaluate(
          ({ id, thMatch, visibleOnly }) => {
            const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
            document.querySelectorAll("[data-colaw-calc-target]").forEach((e) => e.removeAttribute("data-colaw-calc-target"));
            const candidates = [...document.querySelectorAll(`#expenseViewForm [id="${id}"]`)];
            const el = candidates.find((c) => {
              const vis = !!(c.offsetWidth || c.offsetHeight || c.getClientRects().length);
              if (visibleOnly && !vis) return false;
              if (thMatch) {
                const th = norm(c.closest("tr")?.querySelector("th")?.textContent || "");
                return th.includes(thMatch);
              }
              return true;
            });
            if (!el) return false;
            el.setAttribute("data-colaw-calc-target", "1");
            return true;
          },
          { id: op.id, thMatch: op.thMatch || "", visibleOnly: Boolean(op.visibleOnly) },
        );
        if (!ok) {
          throw new ColawCalcError("COLAW_STEP_FAILED", `입력 요소를 찾지 못했다: #${op.id} (${op.thMatch || "visible"})`);
        }
        await fillAndTrigger(popupPage, '[data-colaw-calc-target="1"]', op.value);
        await popupPage.evaluate(() => {
          document.querySelectorAll("[data-colaw-calc-target]").forEach((e) => e.removeAttribute("data-colaw-calc-target"));
        });
      } else {
        await fillAndTrigger(popupPage, `#${op.id}`, op.value);
      }
    } else if (op.kind === "auto") {
      const target = await resolveGenericTarget(popupPage, op.key, op.value);
      if (!target.found) {
        throw new ColawCalcError("COLAW_BAD_INPUT", `화면에서 필드를 찾지 못했다: ${op.key}`);
      }
      if (target.kind === "radio") {
        await setCheckOrRadio(popupPage, target.id, true, { sleepFn, label: `select ${op.key}` });
      } else if (target.kind === "checkbox") {
        const b = typeof op.value === "boolean"
          ? op.value
          : ["true", "1", "on", "y", "yes", "예"].includes(String(op.value).trim().toLowerCase());
        await setCheckOrRadio(popupPage, target.id, b, { sleepFn, label: `toggle ${op.key}` });
      } else if (target.kind === "select") {
        await selectOptionSafe(popupPage, target.selector, op.value);
      } else {
        await fillAndTrigger(popupPage, target.selector, op.value);
      }
      await popupPage.evaluate(() => {
        document.querySelectorAll("[data-colaw-calc-target]").forEach((e) => e.removeAttribute("data-colaw-calc-target"));
      });
    }
    await sleepFn(60);
  }
}

export async function assertNoHousingBugInDom(popupPage, code) {
  const normCode = String(code || "").trim().toUpperCase();
  if (!["F1003", "F1007", "F1008"].includes(normCode)) return;
  const housingChecked = await popupPage.evaluate(() => Boolean(document.getElementById("rdobox1_1")?.checked));
  if (housingChecked) {
    throw new ColawCalcError(
      "COLAW_BAD_INPUT",
      `${normCode} 화면에서 '주택'(#rdobox1_1) 선택이 감지되어 계산을 차단했다(취득세 자릿수 깨짐·교육세 NaN 버그 방어).`,
    );
  }
}

export async function runExpenseCalculation(popupPage, code, { sleepFn = defaultSleep } = {}) {
  await assertNoHousingBugInDom(popupPage, code);
  const receipt = await clickSafe(popupPage, "#expense-auto-calculate", { label: "calculate expense" });
  let dialogMsg = "";
  if (receipt?.dialog) {
    dialogMsg = typeof receipt.dialog === "string" ? receipt.dialog : receipt.dialog.message || "";
    await popupPage.acceptDialog();
  } else {
    const pending = await acceptPendingDialog(popupPage, { waitMs: 400, sleepFn });
    dialogMsg = pending.message;
  }
  assertDialogSucceeded(dialogMsg, "비용계산하기");
  await sleepFn(400);

  const rawResult = await popupPage.evaluate(() => {
    const readList = (prefix) => {
      const byIdx = {};
      for (const el of document.querySelectorAll(`input[name^="${prefix}["], select[name^="${prefix}["]`)) {
        const m = el.name.match(/\[(\d+)\]\.(\w+)$/);
        if (!m) continue;
        (byIdx[m[1]] ||= {})[m[2]] = el.value || "";
      }
      return Object.keys(byIdx)
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => byIdx[k])
        .filter((r) => (r.name && r.name.trim()) || (r.money && r.money !== "0" && r.money !== ""))
        .map((r) => ({
          code: r.code || "",
          name: (r.name || "").trim(),
          amountText: (r.money || "0").trim(),
        }));
    };

    return {
      caseName: document.getElementById("name")?.value || "",
      clientName: document.getElementById("coperationname")?.value || "",
      otherName: document.getElementById("othername")?.value || "",
      publicCharges: readList("gongMoneyList"),
      remuneration: readList("boMoneyList"),
      gongSumText: document.getElementById("gongsumvalue")?.value || "0",
      boSumText: document.getElementById("bosumvalue")?.value || "0",
      vatText: document.getElementById("dcsumvalue")?.value || "0",
      totalSumText: document.getElementById("totalsumvalue")?.value || "0",
      basis: document.getElementById("requestamount")?.value || "",
      requiredDocs: document.getElementById("requiredocument")?.value || "",
      notes: document.getElementById("referencefacts")?.value || "",
    };
  });

  const formatRows = (rows) =>
    rows.map((r) => ({
      ...(r.code ? { code: r.code } : {}),
      name: r.name,
      amount: parseWon(r.amountText),
      amountText: r.amountText,
    }));

  return {
    caseName: rawResult.caseName,
    publicCharges: formatRows(rawResult.publicCharges),
    remuneration: formatRows(rawResult.remuneration),
    totals: {
      publicCharges: parseWon(rawResult.gongSumText),
      remuneration: parseWon(rawResult.boSumText),
      vat: parseWon(rawResult.vatText),
      grandTotal: parseWon(rawResult.totalSumText),
    },
    basis: rawResult.basis,
    requiredDocs: rawResult.requiredDocs,
    notes: rawResult.notes,
  };
}

export async function saveQuickExpenseDraft(popupPage, draft, { throttleFn = throttle, sleepFn = defaultSleep } = {}) {
  guardPath("/caseManage/popupExpenseViewInsert", { allowSave: true });
  guardAction({ selector: "#insert-expense", text: "저장", allowSave: true });

  await fillAndTrigger(popupPage, "#name", draft.caseName);
  await fillAndTrigger(popupPage, "#coperationname", draft.clientName);
  if (draft.otherName) await fillAndTrigger(popupPage, "#othername", draft.otherName);
  if (draft.propertyMark) await fillAndTrigger(popupPage, "#estatemark", draft.propertyMark);
  if (draft.courtOrOffice) await fillAndTrigger(popupPage, "#suitcourtofficeshortword", draft.courtOrOffice);

  const saveRes = await saveFormPost(popupPage, "#insert-expense", {
    allowSave: true,
    targetPath: "/caseManage/popupExpenseViewInsert",
    throttleFn,
    sleepFn,
  });

  const savedIds = await popupPage.evaluate(() => ({
    casebasicsseq:
      document.querySelector("#expenseHeadForm #casebasicsseq")?.value ||
      document.querySelector("#expenseViewForm #casebasicsseq")?.value ||
      "",
    diaryyear:
      document.querySelector("#expenseHeadForm #diaryyear")?.value ||
      document.querySelector("#expenseViewForm #diaryyear")?.value ||
      "",
    url: location.href,
  }));

  return {
    saved: true,
    caseName: draft.caseName,
    clientName: draft.clientName,
    dialogMessage: saveRes.dialogMessage,
    casebasicsseq: savedIds.casebasicsseq && savedIds.casebasicsseq !== "0" ? savedIds.casebasicsseq : undefined,
    diaryyear: savedIds.diaryyear && savedIds.diaryyear !== "0" ? savedIds.diaryyear : undefined,
  };
}
