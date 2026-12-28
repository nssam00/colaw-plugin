// Steps 1-6 and print-list verification for colaw-establish.
import { ColawEstablishError } from "./errors.mjs";
import { COLAW_ORIGIN, guardPath } from "./guard.mjs";
import * as defaultUi from "./ui.mjs";

export const STEP_ORDER = [
  "foundation",
  "baseitem",
  "object",
  "executives",
  "articlesincorporation",
  "tax",
];

const SETTLEMENT_MAP = { 12: "settlementperiod_1", 9: "settlementperiod_2", 6: "settlementperiod_3", 3: "settlementperiod_4" };
const CAPITAL_SCALE_MAP = {
  over10eok_min3: "capitalscale_1",
  under10eok_min3: "directorsnumber_1",
  under10eok_max2: "directorsnumber_0",
};
const AUDIT_SYSTEM_MAP = {
  audit_committee: "auditsystem_1",
  auditor: "auditsystem_2",
  none: "auditsystem_3",
};
const REPRESENTATIVE_MAP = {
  ceo: "representative_1",
  inside_director: "representative_2",
  chief_exec: "representative_3",
  exec: "representative_4",
};
const AGENT_TYPE_MAP = {
  scivener: "agentgubun_01",
  lawyer: "agentgubun_02",
  etc: "agentgubun_03",
};

export async function openEstablishPopup(listPage, _task, { seq = 0, year = 0 } = {}, ui = defaultUi) {
  const curUrl = await listPage.url();
  if (!String(curUrl).includes("/documentManage/documentEstablishList")) {
    guardPath("/documentManage/documentEstablishList");
    await ui.throttle();
    await listPage.goto(`${COLAW_ORIGIN}/documentManage/documentEstablishList`, {
      waitUntil: "load",
      timeout: 30000,
    });
  }

  await ui.throttle();
  const popupPromise = listPage.waitForEvent("popup", { timeout: 15000 });
  if (Number(seq) > 0) {
    const sel = `#open-establish-window[data-params*='"casebasicsseq":"${Number(seq)}"']`;
    await ui.clickSafe(listPage, sel, { label: `open establish draft ${seq}` });
  } else {
    await ui.clickSafe(listPage, "#make-establish", { label: "create new establish draft" });
  }
  const popupPage = await popupPromise;
  await popupPage.waitForLoadState("load", { timeout: 20000 });
  const popUrl = await popupPage.url();
  guardPath(popUrl);
  return popupPage;
}

export async function runFoundation(popupPage, data, ui = defaultUi) {
  const f = data.foundation;
  if (f.firmStyle === "unfixed") {
    await ui.clickCustomInput(popupPage, "unfixedstatus", { checked: true, label: "enable unfixed firm name" });
  } else {
    await ui.clickCustomInput(popupPage, "unfixedstatus", { checked: false, label: "disable unfixed firm name" });
    const radioId = f.firmStyle === "suffix" ? "stockperfixsuffix_2" : "stockperfixsuffix_1";
    await ui.clickCustomInput(popupPage, radioId, { checked: true, label: `select firm style ${f.firmStyle}` });
  }

  await ui.fillAndTrigger(popupPage, "#firmname", f.firmName);
  await ui.selectOptionSafe(popupPage, "#sido", f.sido);

  if (f.gugun) {
    await popupPage.waitForFunction(
      (targetGugun) => {
        const sel = document.querySelector("#gugun");
        return Boolean(sel && [...sel.options].some((o) => o.value === targetGugun));
      },
      f.gugun,
      { timeout: 10000 },
    );
    await ui.selectOptionSafe(popupPage, "#gugun", f.gugun);
  }

  await ui.clickCustomInput(popupPage, f.branchInstall ? "branchinstall_1" : "branchinstall_2", {
    checked: true,
    label: "set branch install",
  });
  await ui.clickCustomInput(popupPage, f.establishForm === "subscription" ? "establishform_2" : "establishform_1", {
    checked: true,
    label: "set establish form",
  });

  // Order matters: scalechk click resets excutorofficer/representative/auditsystem disabled states.
  await ui.clickCustomInput(popupPage, CAPITAL_SCALE_MAP[f.capitalScale], {
    checked: true,
    label: `set capital scale ${f.capitalScale}`,
  });
  await ui.clickCustomInput(popupPage, AUDIT_SYSTEM_MAP[f.auditSystem], {
    checked: true,
    label: `set audit system ${f.auditSystem}`,
  });
  await ui.clickCustomInput(popupPage, f.executiveOfficer ? "excutorofficer_1" : "excutorofficer_2", {
    checked: true,
    label: "set executive officer",
  });
  await ui.clickCustomInput(popupPage, REPRESENTATIVE_MAP[f.representativeType], {
    checked: true,
    label: `set representative ${f.representativeType}`,
  });

  await ui.clickCustomInput(popupPage, f.stockIssueMethod === "no_par" ? "stockissuemethod_2" : "stockissuemethod_1", {
    checked: true,
    label: "set stock issue method",
  });
  await ui.clickCustomInput(popupPage, f.stockOption ? "stockpurchase_1" : "stockpurchase_2", { checked: true });
  await ui.clickCustomInput(popupPage, f.stockTransferRestriction ? "stocktransfer_1" : "stocktransfer_2", { checked: true });
  await ui.clickCustomInput(popupPage, f.managerSystem ? "manager_1" : "manager_2", { checked: true });
  await ui.clickCustomInput(popupPage, f.existPeriod ? "existperiod_1" : "existperiod_2", { checked: true });
  await ui.clickCustomInput(popupPage, f.dissolutionReason ? "breakreason_1" : "breakreason_2", { checked: true });

  await ui.fillAndTrigger(popupPage, "#coperationname", f.corporationName);

  if (f.agent.sameAsCompany) {
    await ui.clickCustomInput(popupPage, "same-company-agent", { checked: true, label: "copy company agent info" });
  } else {
    await ui.clickCustomInput(popupPage, "same-company-agent", { checked: false });
    await ui.clickCustomInput(popupPage, AGENT_TYPE_MAP[f.agent.type] || "agentgubun_02", { checked: true });
    await ui.fillAndTrigger(popupPage, "#agentname", f.agent.name);
    if (f.agent.residentNumber) await ui.fillAndTrigger(popupPage, "#residentnumber", f.agent.residentNumber);
    if (f.agent.tel) await ui.fillAndTrigger(popupPage, "#agenttel", f.agent.tel);
    if (f.agent.fax) await ui.fillAndTrigger(popupPage, "#agentfax", f.agent.fax);
    if (f.agent.email) await ui.fillAndTrigger(popupPage, "#agentmail", f.agent.email);
    if (f.agent.zip) await ui.fillAndTrigger(popupPage, "#agentzip", f.agent.zip);
    if (f.agent.address) await ui.fillAndTrigger(popupPage, "#agentaddress", f.agent.address);
  }

  const saveBtn = await ui.detectVisibleSaveButton(popupPage, "#btn-ins", "#btn-upt");
  const saveRes = await ui.saveFormPost(popupPage, saveBtn);

  const ids = await popupPage.evaluate(() => {
    const val = (sel) => document.querySelector(sel)?.value?.trim() || "";
    return {
      casebasicsseq: val('#popupForm #casebasicsseq') || val('#frm_contents input[name="casebasicsseq"]'),
      diaryyear: val('#popupForm #diaryyear') || val('#frm_contents input[name="diaryyear"]'),
      establishfoundationseq:
        val('#popupForm #establishfoundationseq') || val('#frm_contents input[name="establishfoundationseq"]'),
      corporationName: val("#coperationname"),
    };
  });

  if (!ids.casebasicsseq || ids.casebasicsseq === "0" || !ids.establishfoundationseq) {
    throw new ColawEstablishError("COLAW_STEP_FAILED", `1단계 저장 후 seq 확보 실패: ${JSON.stringify(ids)}`);
  }

  return { ...saveRes, ...ids };
}

export async function runBaseItem(popupPage, data, ui = defaultUi) {
  await ui.navigateEstablishTab(popupPage, "baseitem");
  const b = data.baseitem;

  if (b.romanName) await ui.fillAndTrigger(popupPage, "#romancharacters", b.romanName);
  await ui.fillAndTrigger(popupPage, "#officeaddress", b.officeAddress);
  if (b.registry) await ui.fillAndTrigger(popupPage, "#registry", b.registry);
  await ui.fillAndTrigger(popupPage, "#publicmethod", b.publicMethod);

  if (data.foundation.stockIssueMethod === "par") {
    await ui.fillAndTrigger(popupPage, "#onebondmoney", String(b.parValue));
  }
  await ui.fillAndTrigger(popupPage, "#totalpublishbondnumber", String(b.totalAuthorizedShares));

  if (b.commonShares > 0) {
    await ui.clickCustomInput(popupPage, "commonbondchk", { checked: true, label: "check common shares" });
    await ui.fillAndTrigger(popupPage, "#commonbondnumber", String(b.commonShares));
  } else {
    await ui.clickCustomInput(popupPage, "commonbondchk", { checked: false });
  }

  if (b.preferredShares > 0) {
    await ui.clickCustomInput(popupPage, "prebondchk", { checked: true, label: "check preferred shares" });
    await ui.fillAndTrigger(popupPage, "#prebondnumber", String(b.preferredShares));
  } else {
    await ui.clickCustomInput(popupPage, "prebondchk", { checked: false });
  }

  if (b.etcShares > 0) {
    await ui.clickCustomInput(popupPage, "etcbondchk", { checked: true, label: "check etc shares" });
    await ui.fillAndTrigger(popupPage, "#etcbondnumber", String(b.etcShares));
    await ui.selectOptionSafe(popupPage, "#etcbondname", b.etcShareName);
  } else {
    await ui.clickCustomInput(popupPage, "etcbondchk", { checked: false });
  }

  const summaryBeforeSave = await popupPage.evaluate(() => ({
    registry: document.querySelector("#registry")?.value?.trim() || "",
    totalCapital: document.querySelector("#totalmoney")?.value?.trim() || "",
    totalIssuedShares: document.querySelector("#threepublishbondtotalnumber")?.value?.trim() || "",
  }));

  const saveBtn = await ui.detectVisibleSaveButton(popupPage, "#btn-ins", "#btn-upt");
  const saveRes = await ui.saveFormPost(popupPage, saveBtn);

  return { ...saveRes, ...summaryBeforeSave };
}

export async function runObject(popupPage, data, ui = defaultUi) {
  await ui.navigateEstablishTab(popupPage, "object");
  const o = data.object;

  if (o.mode === "lines") {
    await ui.clickCustomInput(popupPage, "establishChk", { checked: true, label: "enable line-by-line objects" });
    const existingCount = await popupPage.evaluate(() => document.querySelectorAll('input[name="publicmethod"]').length);
    for (let i = existingCount; i < o.items.length; i++) {
      await ui.clickSafe(popupPage, "#_btnAddOjbect", { label: "add object row" });
    }
    await popupPage.evaluate((items) => {
      const inputs = [...document.querySelectorAll('input[name="publicmethod"]')];
      items.forEach((txt, idx) => {
        if (inputs[idx]) {
          inputs[idx].value = txt;
          inputs[idx].dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
    }, o.items);
  } else {
    await ui.clickCustomInput(popupPage, "establishChk", { checked: false, label: "use textarea object mode" });
    await ui.fillAndTrigger(popupPage, "textarea#publicmethod", o.items.join("\n"));
  }

  const saveBtn = await ui.detectVisibleSaveButton(popupPage, "#btn-ins", "#btn-upt");
  const saveRes = await ui.saveAjaxSync(popupPage, saveBtn, { expectReload: true });

  return { ...saveRes, itemCount: o.items.length, mode: o.mode };
}

export async function runExecutives(popupPage, data, ui = defaultUi) {
  await ui.navigateEstablishTab(popupPage, "executives");
  await ui.throttle();
  await ui.clickSafe(popupPage, "#create_officer", { label: "open executive registration modal" });

  const frameSel = "#iframe-executives-view";
  await popupPage.waitForFunction(
    (sel) => Boolean(document.querySelector(sel)?.contentDocument?.querySelector("#btn_Ins")),
    frameSel,
    { timeout: 15000 },
  );

  const registered = [];
  for (let idx = 0; idx < data.executives.length; idx++) {
    const exec = data.executives[idx];
    await popupPage.waitForFunction(
      (sel) => {
        const doc = document.querySelector(sel)?.contentDocument;
        const btn = doc?.querySelector("#btn_Ins");
        const nameEl = doc?.querySelector("#name");
        return Boolean(btn && getComputedStyle(btn).display !== "none" && nameEl && nameEl.value === "");
      },
      frameSel,
      { timeout: 15000 },
    );

    await ui.clickCustomInput(popupPage, "imwongubun_1", { checked: true, frameSelector: frameSel, label: "select officer category" });
    await ui.selectOptionSafe(popupPage, "#sponser", exec.sponsorRole, { frameSelector: frameSel });
    await ui.selectOptionSafe(popupPage, "#responsibilities", exec.position, { frameSelector: frameSel });

    // Select #leaderduty ("1": 대표이사/대표집행임원) before checking #chkunionrepresetation,
    // because colaw resets #chkexistrepresetation on #responsibilities change and requires leaderduty == 1 for joint representation.
    const hasVisibleLeaderDuty = await popupPage.evaluate((sel) => {
      const doc = document.querySelector(sel)?.contentDocument;
      const el = doc?.querySelector("#leaderduty");
      return Boolean(el && getComputedStyle(el).display !== "none");
    }, frameSel);
    if (hasVisibleLeaderDuty) {
      await ui.selectOptionSafe(popupPage, "#leaderduty", exec.hasRepresentation ? "1" : "0", { frameSelector: frameSel });
    }

    await ui.clickCustomInput(popupPage, "chkexistrepresetation", {
      checked: exec.hasRepresentation,
      frameSelector: frameSel,
    });
    await ui.clickCustomInput(popupPage, "chkunionrepresetation", {
      checked: exec.jointRepresentation,
      frameSelector: frameSel,
    });

    await ui.fillAndTrigger(popupPage, "#name", exec.name, { frameSelector: frameSel });
    if (exec.romanName) {
      await ui.clickCustomInput(popupPage, "chkromename", { checked: true, frameSelector: frameSel });
      await ui.fillAndTrigger(popupPage, "#romename", exec.romanName, { frameSelector: frameSel });
    } else {
      await ui.clickCustomInput(popupPage, "chkromename", { checked: false, frameSelector: frameSel });
    }

    if (exec.idType === "birth") {
      await ui.clickCustomInput(popupPage, "certificategubun_2", { checked: true, frameSelector: frameSel });
      await ui.fillAndTrigger(popupPage, "#txtcergificate3", exec.birthDate, { frameSelector: frameSel });
    } else {
      await ui.clickCustomInput(popupPage, "certificategubun_1", { checked: true, frameSelector: frameSel });
      await ui.fillAndTrigger(popupPage, "#txtcergificate1", exec.rrn1, { frameSelector: frameSel });
      await ui.fillAndTrigger(popupPage, "#txtcergificate2", exec.rrn2, { frameSelector: frameSel });
    }

    await ui.selectOptionSafe(popupPage, "#citizenship", exec.citizenship, { frameSelector: frameSel });
    if (exec.citizenship === "기타외국인") {
      await ui.fillAndTrigger(popupPage, "#etccitizenship", exec.etcCitizenship, { frameSelector: frameSel });
    }
    await ui.fillAndTrigger(popupPage, "#address", exec.address, { frameSelector: frameSel });

    const saveRes = await ui.saveAjaxSync(popupPage, "#btn_Ins", { expectReload: false });
    registered.push({
      name: exec.name,
      sponsorRole: exec.sponsorRole,
      position: exec.position,
      dialogMessage: saveRes.dialogMessage,
    });
  }

  await ui.throttle();
  await ui.clickSafe(popupPage, "#close_officer-edit_btn", { label: "close officer modal" });
  await popupPage.waitForLoadState("load", { timeout: 20000 });

  const tableRows = await popupPage.evaluate(() => document.querySelectorAll("#tbl_sort_officer tbody tr").length);
  return { count: registered.length, tableRows, registered };
}

export async function runArticlesIncorporation(popupPage, data, ui = defaultUi) {
  await ui.navigateEstablishTab(popupPage, "articlesincorporation");
  const a = data.articles;

  // Section 1: articles, payment, meetings, promoter share allocation
  await ui.clickCustomInput(popupPage, SETTLEMENT_MAP[a.settlementMonth], { checked: true, label: "set settlement month" });
  await ui.clickCustomInput(popupPage, a.notary ? "notarychk_2" : "notarychk_1", { checked: true, label: "set notary check" });
  if (a.notary) {
    await ui.fillAndTrigger(popupPage, "#notaryoffice", a.notaryOffice);
    await ui.fillAndTrigger(popupPage, "#notarydate", a.notaryDate);
  }
  await ui.clickCustomInput(popupPage, "corporationchk", { checked: a.officerPayClause });

  await ui.fillAndTrigger(popupPage, "#paymentbank", a.paymentBank);
  await ui.fillAndTrigger(popupPage, "#paymentbranchname", a.paymentBranch);
  await ui.fillAndTrigger(popupPage, "#paymentcompletedate", a.paymentCompleteDate);
  await ui.clickCustomInput(popupPage, "certificatechk", { checked: a.balanceCertificate });

  await ui.fillAndTrigger(popupPage, "#generalmeetingstartdate", a.generalMeeting.startDate);
  await ui.fillAndTrigger(popupPage, "#generalmeetingstarttime", a.generalMeeting.startHour);
  await ui.fillAndTrigger(popupPage, "#generalmeetingstartminute", a.generalMeeting.startMinute);
  await ui.fillAndTrigger(popupPage, "#generalmeetingenddate", a.generalMeeting.endDate);
  await ui.fillAndTrigger(popupPage, "#generalmeetingendtime", a.generalMeeting.endHour);
  await ui.fillAndTrigger(popupPage, "#generalmeetingendminute", a.generalMeeting.endMinute);

  if (a.boardMeeting) {
    await ui.fillAndTrigger(popupPage, "#boardmeetingstartdate", a.boardMeeting.startDate);
    await ui.fillAndTrigger(popupPage, "#boardmeetingstarttime", a.boardMeeting.startHour);
    await ui.fillAndTrigger(popupPage, "#boardmeetingstartminute", a.boardMeeting.startMinute);
    await ui.fillAndTrigger(popupPage, "#boardmeetingenddate", a.boardMeeting.endDate);
    await ui.fillAndTrigger(popupPage, "#boardmeetingendtime", a.boardMeeting.endHour);
    await ui.fillAndTrigger(popupPage, "#boardmeetingendminute", a.boardMeeting.endMinute);
  }

  // Promoter share allocation
  const promoters = data.executives.filter((e) => e.sponsorRole !== "발기인(청약인)아님");
  const domRows = await popupPage.evaluate(() => {
    return [...document.querySelectorAll('table[id^="tb2_officer_"]')].map((tbl) => ({
      tableId: tbl.id,
      name: tbl.querySelector('input[name="name"]')?.value?.trim() || "",
      sponsor: tbl.querySelector('input[name="sponser"]')?.value?.trim() || "",
    }));
  });

  const usedIndices = new Set();
  for (const row of domRows) {
    if (row.sponsor === "발기인(청약인)아님") continue;
    let matchIdx = promoters.findIndex((p, i) => !usedIndices.has(i) && p.name === row.name);
    if (matchIdx === -1) {
      matchIdx = promoters.findIndex((_, i) => !usedIndices.has(i));
    }
    if (matchIdx === -1) {
      throw new ColawEstablishError("COLAW_STEP_FAILED", `5단계 발기인 주식배정 매칭 실패: ${row.name}`);
    }
    usedIndices.add(matchIdx);
    const p = promoters[matchIdx];
    const rowSel = `#${row.tableId}`;
    if (data.baseitem.commonShares > 0) {
      await ui.fillAndTrigger(popupPage, `${rowSel} input[name="commonbondnumber"]`, String(p.shares?.common ?? 0));
    }
    if (data.baseitem.preferredShares > 0) {
      await ui.fillAndTrigger(popupPage, `${rowSel} input[name="prebondnumber"]`, String(p.shares?.preferred ?? 0));
    }
    if (data.baseitem.etcShares > 0) {
      await ui.fillAndTrigger(popupPage, `${rowSel} input[name="etcbondnumber"]`, String(p.shares?.etc ?? 0));
    }
  }

  const saveBtn1 = await ui.detectVisibleSaveButton(popupPage, "#insert-establish", "#update-establish");
  const section1 = await ui.saveAjaxSync(popupPage, saveBtn1, { expectReload: true });

  // Section 2: investigation reporter (runs after reload)
  if (a.investigator.type === "notary") {
    await ui.clickCustomInput(popupPage, "nonnotarycheck", {
      checked: true,
      acceptConfirm: true,
      label: "select notary investigator",
    });
    await ui.fillAndTrigger(popupPage, "#nonname", a.investigator.notaryName);
    await ui.fillAndTrigger(popupPage, "#nonaddress", a.investigator.notaryAddress);
  } else {
    await ui.clickCustomInput(popupPage, "nonnotarycheck", {
      checked: false,
      label: "use officer investigator",
    });
  }

  const saveBtn2 = await ui.detectVisibleSaveButton(popupPage, "#insert-establish-2", "#update-establish-2");
  const section2 = await ui.saveAjaxSync(popupPage, saveBtn2, { expectReload: true });

  return { section1, section2 };
}

export async function runTax(popupPage, data, ui = defaultUi) {
  await ui.navigateEstablishTab(popupPage, "tax");
  const t = data.tax;

  await ui.clickCustomInput(popupPage, "threetimestaxchk", {
    checked: Boolean(t.heavyTax),
    label: `set heavy tax ${Boolean(t.heavyTax)}`,
  });

  if (t.registApplicantTaxBankNumber) {
    await ui.fillAndTrigger(popupPage, "#registapplicanttaxbanknumber", t.registApplicantTaxBankNumber);
  }

  if (Array.isArray(t.attachDocs) && t.attachDocs.length > 0) {
    const curRows = await popupPage.evaluate(() => document.querySelectorAll('#tbl_attachdoc input[name="attachname"]').length);
    for (let i = curRows; i < t.attachDocs.length; i++) {
      await ui.clickSafe(popupPage, "#btn_commercialtaxandattachdoc_add", { label: "add attach doc row" });
    }
    await popupPage.evaluate((docs) => {
      const names = [...document.querySelectorAll('#tbl_attachdoc input[name="attachname"]')];
      const counts = [...document.querySelectorAll('#tbl_attachdoc input[name="attachnumber"]')];
      docs.forEach((d, idx) => {
        if (names[idx]) names[idx].value = d.name;
        if (counts[idx]) counts[idx].value = String(d.count);
      });
    }, t.attachDocs);
  }

  const saveBtn = await ui.detectVisibleSaveButton(popupPage, "#btn-ins", "#btn-upt");
  const saveRes = await ui.saveAjaxSync(popupPage, saveBtn, { expectReload: true });

  const summary = await popupPage.evaluate(() => ({
    taxBase: document.querySelector("#totalmoney")?.value?.trim() || "",
    registryOffice: document.querySelector("#branchcontrolname")?.value?.trim() || "",
    heavyTaxApplied: Boolean(document.querySelector("#threetimestaxchk")?.checked),
    registrationLicenseTax: document.querySelector("#registpermittax")?.value?.trim() || "",
    localEducationTax: document.querySelector("#regiontax")?.value?.trim() || "",
    applicationFee: document.querySelector("#registapplicanttax")?.value?.trim() || "",
    totalTax: document.querySelector("#totaltaxmoney")?.value?.trim() || "",
    attachDocCount: document.querySelectorAll('#tbl_attachdoc input[name="attachname"]').length,
  }));

  return { ...saveRes, ...summary };
}

export async function verifyPrintList(popupPage, ui = defaultUi) {
  await ui.throttle();
  const popupPromise = popupPage.waitForEvent("popup", { timeout: 15000 });
  await ui.clickSafe(popupPage, "#print_all", {
    text: "설립등기 열람/출력",
    label: "open establish document list",
  });
  const printPage = await popupPromise;
  await printPage.waitForLoadState("load", { timeout: 20000 });

  const url = await printPage.url();
  guardPath(url);

  // Never click #all_print or #select_print; read document list only.
  const documents = await printPage.evaluate(() => {
    const rows = [...document.querySelectorAll("table.tableView tr")];
    return rows
      .map((tr) => tr.textContent.replace(/\s+/g, " ").trim())
      .filter((txt) => txt && txt !== "서식명" && txt !== "선택");
  });

  await printPage.close().catch(() => {});
  return { url, count: documents.length, documents };
}

export const STEP_HANDLERS = {
  foundation: runFoundation,
  baseitem: runBaseItem,
  object: runObject,
  executives: runExecutives,
  articlesincorporation: runArticlesIncorporation,
  tax: runTax,
};
