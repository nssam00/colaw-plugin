// Various calculator runner (/commonManage/popupVariousCalculateWindow and its sub-calculators).
import { ColawCalcError } from "./errors.mjs";
import { guardAction, guardPath } from "./guard.mjs";
import { acceptPendingDialog, assertDialogSucceeded, clickSafe, fillAndTrigger, selectOptionSafe, setCheckOrRadio, throttle } from "./ui.mjs";

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const VARIOUS_TABS = [
  {
    id: "bond",
    name: "채권매입 계산",
    path: "/bondManage/popupBondCalculateVariousView",
    external: false,
    calcButton: "#bond-calculate",
    subTabs: {
      ownership: "#tab_number_1",
      mortgage: "#tab_number_2",
      inheritance: "#tab_number_3",
      "burden-gift": "#tab_number_4",
    },
    description: "국민주택채권 매입액 및 당일 할인율·매도단가 기준 본인부담금 계산 (소유권이전/근저당/상속/부담부증여)",
  },
  {
    id: "interest",
    name: "이자 계산",
    path: "/commonManage/popupVariousInterestWindow",
    external: false,
    calcButton: "#interes-calculate",
    description: "법정·약정 이자 계산 (계산방법 1: 평년 365일 고정, 계산방법 2: 윤년 366일/평년 365일 분리 합산)",
  },
  {
    id: "vat",
    name: "부가세 계산",
    path: "/commonManage/popupVariousServiceTaxWindow",
    external: false,
    calcButton: "#calculate",
    description: "합계 금액 기준 공급가액·부가세액(10%) 역산",
  },
  {
    id: "lawsuit",
    name: "소가 계산",
    path: "/lawsuitcostManage/lawSuitCost",
    external: false,
    calcButton: "#btn_selectcategory",
    description: "민사·행정·가사 소가 산정 및 이력 조회",
  },
  {
    id: "assessed",
    name: "시가표준액 계산",
    path: "/objectCostManage/objectCostList",
    external: false,
    calcButton: null,
    description: "부동산 시가표준액·목적물가액 목록 조회",
  },
  {
    id: "litigation",
    name: "소송비용 계산",
    path: "https://ecfs.scourt.go.kr/psp/link.on?m=PSP007P01",
    external: true,
    calcButton: null,
    description: "대법원 전자소송 소송비용 계산기 외부 링크 (colaw.co.kr 외부 도메인이므로 브라우저 자동화 차단)",
  },
  {
    id: "auction",
    name: "경매비용 계산",
    path: "https://www.courtauction.go.kr/pgj/index.on?w2xPath=/pgj/ui/pgj100/PGJ176F01.xml",
    external: true,
    calcButton: null,
    description: "대법원 법원경매정보 경매비용 계산기 외부 링크 (colaw.co.kr 외부 도메인이므로 브라우저 자동화 차단)",
  },
];

export function getVariousTab(tabId) {
  const key = String(tabId || "").trim().toLowerCase();
  return VARIOUS_TABS.find((t) => t.id === key || t.name === String(tabId || "").trim()) || null;
}

export function listVariousTabs() {
  return VARIOUS_TABS.map((t) => ({
    id: t.id,
    name: t.name,
    external: t.external,
    path: t.path,
    ...(t.subTabs ? { subTabs: Object.keys(t.subTabs) } : {}),
    description: t.description,
  }));
}

export async function openVariousTab(popupPage, tabId, { subTab = "", throttleFn = throttle, sleepFn = defaultSleep } = {}) {
  const tab = getVariousTab(tabId);
  if (!tab) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `알 수 없는 각종계산 탭: ${tabId}. 가능한 탭: ${VARIOUS_TABS.map((t) => t.id).join(", ")}`);
  }
  if (tab.external) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `${tab.name}(${tab.id})은 외부 법원 사이트(${tab.path}) 링크이므로 colaw-calc에서 자동화하지 않는다.`);
  }

  guardPath("/commonManage/popupVariousCalculateWindow");
  guardPath(tab.path);

  await throttleFn();
  await popupPage.goto("https://colaw.co.kr/commonManage/popupVariousCalculateWindow", { waitUntil: "load", timeout: 30000 });
  await throttleFn();
  await popupPage.evaluate((targetUrl) => {
    const f = document.clculateForm;
    f.action = targetUrl;
    f.target = "_self";
    f.method = "POST";
    f.submit();
  }, tab.path);
  await popupPage.waitForLoadState("load", { timeout: 30000 });
  await sleepFn(500);
  guardPath(await popupPage.url());

  if (tab.id === "bond" && subTab) {
    const sel = tab.subTabs[String(subTab).trim().toLowerCase()];
    if (!sel) {
      throw new ColawCalcError("COLAW_BAD_INPUT", `bond 하위 탭을 알 수 없다: ${subTab} (${Object.keys(tab.subTabs).join(", ")})`);
    }
    await throttleFn();
    await clickSafe(popupPage, sel, { label: `switch bond sub-tab ${subTab}` });
    await popupPage.waitForLoadState("load", { timeout: 30000 });
    await sleepFn(500);
  }
  return tab;
}

export async function inspectVariousTab(popupPage, tab) {
  return popupPage.evaluate(() => {
    const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
    const controls = [...document.querySelectorAll("input, select, textarea")]
      .filter((e) => e.type !== "hidden")
      .map((e) => {
        const th = e.closest("tr")?.querySelector("th");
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
          visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length),
          options: e.tagName === "SELECT"
            ? [...e.options].map((o) => ({ value: o.value, text: norm(o.textContent) }))
            : undefined,
        };
      });
    const buttons = [...document.querySelectorAll("button, a.btn, input[type=button]")]
      .map((b) => ({ id: b.id, text: norm(b.textContent || b.value) }))
      .filter((b) => b.text && !/에러전송|Centered Large|창닫기|닫기/.test(b.text));
    return { url: location.href, title: document.title, controls, buttons };
  });
}

async function setVariousField(popupPage, key, value, { sleepFn = defaultSleep } = {}) {
  const target = await popupPage.evaluate(({ rawKey, rawVal }) => {
    const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
    const k = String(rawKey || "").trim();
    const kNoHash = k.replace(/^#/, "");
    const controls = [...document.querySelectorAll("input, select, textarea")].filter((e) => e.type !== "hidden");
    controls.forEach((e) => e.removeAttribute("data-colaw-calc-target"));

    let matches = controls.filter((e) => e.id === kNoHash);
    if (!matches.length) matches = controls.filter((e) => e.name === k);
    if (!matches.length) {
      const compactK = k.replace(/\s+/g, "");
      matches = controls.filter((e) => {
        const th = norm(e.closest("tr")?.querySelector("th")?.textContent || "");
        const lab = e.id ? [...document.querySelectorAll(`label[for="${e.id}"]`)].map((l) => norm(l.textContent)).join(" ") : "";
        return th === k || lab === k || th.replace(/\s+/g, "").includes(compactK) || lab.replace(/\s+/g, "").includes(compactK);
      });
    }
    if (!matches.length) return { found: false };
    if (matches.length > 1 && matches[0].type === "radio") {
      const vStr = String(rawVal ?? "").trim();
      const chosen = matches.find((e) => {
        const lab = e.id ? [...document.querySelectorAll(`label[for="${e.id}"]`)].map((l) => norm(l.textContent)).join(" ") : "";
        return e.value === vStr || lab === vStr || lab.includes(vStr);
      });
      if (!chosen) return { found: false };
      return { found: true, kind: "radio", id: chosen.id };
    }
    const el = matches.find((e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length)) || matches[0];
    if (el.type === "radio") return { found: true, kind: "radio", id: el.id };
    if (el.type === "checkbox") return { found: true, kind: "checkbox", id: el.id };
    if (el.tagName === "SELECT") {
      el.setAttribute("data-colaw-calc-target", "1");
      return { found: true, kind: "select", selector: '[data-colaw-calc-target="1"]', id: el.id };
    }
    el.setAttribute("data-colaw-calc-target", "1");
    return { found: true, kind: "text", selector: '[data-colaw-calc-target="1"]', id: el.id };
  }, { rawKey: key, rawVal: value });

  if (!target.found) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `각종계산 화면에서 필드를 찾지 못했다: ${key}`);
  }
  if (target.kind === "radio") {
    await setCheckOrRadio(popupPage, target.id, true, { sleepFn });
  } else if (target.kind === "checkbox") {
    const b = typeof value === "boolean" ? value : ["true", "1", "on", "y", "yes", "예"].includes(String(value).trim().toLowerCase());
    await setCheckOrRadio(popupPage, target.id, b, { sleepFn });
  } else if (target.kind === "select") {
    await selectOptionSafe(popupPage, target.selector, value);
  } else {
    await fillAndTrigger(popupPage, target.selector, value);
  }
  await popupPage.evaluate(() => {
    document.querySelectorAll("[data-colaw-calc-target]").forEach((e) => e.removeAttribute("data-colaw-calc-target"));
  });
}

function normalizeVariousInputs(tabId, raw) {
  const input = raw.fields && typeof raw.fields === "object" ? { ...raw.fields } : { ...raw };
  delete input.tab;
  delete input.subTab;
  delete input.fields;

  if (tabId === "vat") {
    const map = {};
    if (input.sumPrice !== undefined || input.합계금액 !== undefined || input.amount !== undefined) {
      map.sum_price = String(input.sumPrice ?? input.합계금액 ?? input.amount).replace(/,/g, "");
    }
    return { ...input, ...map, ...(map.sum_price ? { sumPrice: undefined, 합계금액: undefined, amount: undefined } : {}) };
  }
  if (tabId === "interest") {
    const out = {};
    if (input.mode !== undefined) {
      const m = String(input.mode);
      out[m === "partial" || m === "2" ? "types_02" : "types_01"] = true;
    }
    if (input.principal !== undefined || input.원금 !== undefined) {
      out.principal = String(input.principal ?? input.원금).replace(/,/g, "");
    }
    if (input.partialPrincipal !== undefined) {
      out.types_02 = true;
      out.inmoney = String(input.partialPrincipal).replace(/,/g, "");
    }
    if (input.startDate !== undefined || input.시작일 !== undefined) {
      out.statdate_1 = String(input.startDate ?? input.시작일);
    }
    if (input.endDate !== undefined || input.종료일 !== undefined) {
      out.enddate_1 = String(input.endDate ?? input.종료일);
    }
    if (input.periodUnit !== undefined) {
      out.selYearMonth = String(input.periodUnit) === "month" ? "month" : "year";
    }
    if (input.rate !== undefined || input.이율 !== undefined) {
      out.persent = String(input.rate ?? input.이율);
    }
    for (const [k, v] of Object.entries(input)) {
      if (!["mode", "principal", "원금", "partialPrincipal", "startDate", "시작일", "endDate", "종료일", "periodUnit", "rate", "이율"].includes(k)) {
        out[k] = v;
      }
    }
    return out;
  }
  if (tabId === "bond") {
    const out = {};
    if (input.buyerType !== undefined) {
      const b = String(input.buyerType);
      out[b === "법인" || b === "2" ? "gubun_02" : b === "외국인" || b === "3" ? "gubun_03" : "gubun_01"] = true;
    }
    if (input.bondLocation !== undefined) {
      const l = String(input.bondLocation);
      out[l === "other" || l === "기타" || l === "2" ? "location_02" : "location_01"] = true;
    }
    if (input.propertyType !== undefined) {
      const p = String(input.propertyType);
      out[/토지/.test(p) ? "types_02" : /비주택|주택 외|상가|건물/.test(p) ? "types_03" : /복합/.test(p) ? "types_05" : "types_01"] = true;
    }
    if (input.bondMethod !== undefined) {
      const m = String(input.bondMethod);
      out[m === "보유" || m === "P" ? "discount_02" : "discount_01"] = true;
    }
    if (input.officialPrice !== undefined || input.시가표준액 !== undefined) {
      out.housemoney = String(input.officialPrice ?? input.시가표준액).replace(/,/g, "");
    }
    for (const [k, v] of Object.entries(input)) {
      if (!["buyerType", "bondLocation", "propertyType", "bondMethod", "officialPrice", "시가표준액"].includes(k)) {
        out[k] = v;
      }
    }
    return out;
  }
  return input;
}

export async function calcVariousTab(popupPage, tab, rawInput, { sleepFn = defaultSleep } = {}) {
  if (!tab.calcButton) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `${tab.name}(${tab.id})은 단일 계산 버튼 실행을 지원하지 않는다. util-inspect 로 화면을 확인하세요.`);
  }
  const fields = normalizeVariousInputs(tab.id, rawInput);
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    await setVariousField(popupPage, k, v, { sleepFn });
    await sleepFn(60);
  }

  const receipt = await clickSafe(popupPage, tab.calcButton, { label: `calculate ${tab.id}` });
  let dialogMsg = "";
  if (receipt?.dialog) {
    dialogMsg = typeof receipt.dialog === "string" ? receipt.dialog : receipt.dialog.message || "";
    await popupPage.acceptDialog();
  } else {
    const pending = await acceptPendingDialog(popupPage, { waitMs: 300, sleepFn });
    dialogMsg = pending.message;
  }
  assertDialogSucceeded(dialogMsg, `${tab.name} 계산`);
  await sleepFn(250);

  return popupPage.evaluate((id) => {
    const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
    if (id === "vat") {
      return {
        sumPrice: document.getElementById("sum_price")?.value || "",
        supplyPrice: norm(document.getElementById("_supply_price")?.textContent),
        taxPrice: norm(document.getElementById("_tax_price")?.textContent),
      };
    }
    if (id === "interest") {
      return {
        principal: document.getElementById("principal")?.value || "",
        standard365: {
          formula: norm(document.getElementById("_result_desc1_total_sum_text1")?.textContent),
          total: norm(document.getElementById("_total_sum1")?.textContent),
        },
        leapYearSplit: {
          formula: norm(document.getElementById("_result_desc2_total_sum_text2")?.textContent),
          total: norm(document.getElementById("_total_sum2")?.textContent),
        },
      };
    }
    if (id === "bond") {
      return {
        kind: document.getElementById("result-kind")?.value || "",
        propertyKind: document.getElementById("estate-kind")?.value || "",
        location: document.getElementById("estate-address")?.value || "",
        formula: norm(document.getElementById("_result_desc")?.textContent),
        totalPurchaseAmount: norm(document.getElementById("total_sum_text")?.textContent) || document.getElementById("totalsum")?.value || "",
        rateInfo: norm(document.getElementById("rateText")?.textContent),
        selfBurdenAmount: norm(document.getElementById("discount_money_text")?.textContent) || document.getElementById("discount_money_complete")?.value || "",
      };
    }
    return { text: norm(document.body?.innerText || "").slice(0, 2000) };
  }, tab.id);
}
