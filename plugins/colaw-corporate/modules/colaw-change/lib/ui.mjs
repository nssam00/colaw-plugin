// Reusable ego-browser UI automation helpers for colaw-change (3-5s throttle, no auto-login).
import { WIZARD_TABS } from "./catalog.mjs";
import { ColawChangeError } from "./errors.mjs";
import { COLAW_ORIGIN, guardAction, guardPath, guardTab } from "./guard.mjs";

const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");

export const SPACE_NAME = "colaw";
export const STATE_DIR = path.join(os.homedir(), ".local/state/orbit/colaw");
export const LAST_CALL_FILE = path.join(STATE_DIR, "last-call");
export const MIN_GAP_MS = 3000;
export const MAX_GAP_MS = 5000;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const AJAX_ERROR_PATTERN = /(필수|에러|실패|불가|없습니다|변경해주세요|일치하지|입력하시기|선택하세요|존재하지|입력해주세요|정확하지)/;
const AJAX_OK_PATTERN = /(정상적으로|성공|완료|저장되었습니다|등록되었습니다)/;

export async function throttle({
  minMs = MIN_GAP_MS,
  maxMs = MAX_GAP_MS,
  sleepFn = defaultSleep,
  nowFn = () => Date.now(),
  randomFn = () => Math.random(),
  stateFile = LAST_CALL_FILE,
} = {}) {
  await fs.mkdir(path.dirname(stateFile), { recursive: true });
  let last = 0;
  try {
    last = Number(await fs.readFile(stateFile, "utf8")) || 0;
  } catch {}
  const jitter = Math.max(0, maxMs - minMs);
  const target = last + minMs + Math.floor(randomFn() * (jitter + 1));
  const wait = target - nowFn();
  if (wait > 0) await sleepFn(wait);
  await fs.writeFile(stateFile, String(nowFn()));
}

export async function checkSession(page, { throttleFn = throttle } = {}) {
  guardPath("/myPage/ajaxMyLoginInfoView");
  await throttleFn();
  const res = await page.fetch("/myPage/ajaxMyLoginInfoView", {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      seq: "0",
      sendid: "",
      receiveid: "",
      companycode: "",
      writedate: "",
      id: "",
      mypostitseq: "",
      call_location: "basic-header",
    }),
    timeout: 15000,
  });
  let j = {};
  try {
    j = JSON.parse(res.body);
  } catch {
    return { alive: false };
  }
  const info = j.myInfo || {};
  const using = j.usingPeriodMonth || {};
  return {
    alive: j.isLoginStatus === "Alive",
    user: info.name || "",
    duty: info.duty || "",
    office: using.sangho || info.sangho || "",
    officeId: String(using.companycode || info.companycode || "").trim(),
  };
}

export async function openColaw({ takeover = false, g = globalThis, throttleFn = throttle } = {}) {
  const spaces = await g.listTaskSpaces();
  const entry = spaces.find((s) => s.name === SPACE_NAME);
  if (entry && entry.ownership === "agentDelegatedToUser" && !takeover) {
    throw new ColawChangeError(
      "COLAW_WITH_USER",
      `ego space ${entry.id} 는 사용자가 쓰는 중이다. 사용자가 끝냈다고 하면 --takeover 를 붙여 다시 실행한다.`,
    );
  }
  const task = !entry
    ? await g.taskSpace(SPACE_NAME)
    : entry.ownership === "user"
      ? await g.claimTaskSpace(entry.id)
      : entry.ownership === "agentDelegatedToUser"
        ? await g.takeOverTaskSpace(entry.id)
        : await g.taskSpace(entry.id);

  let page = (await task.pages())[0];
  if (!page) {
    const tab = (await task.tabs())[0];
    page = tab ? await task.adopt(tab.page) : await task.newPage();
  }

  const curUrl = await page.url();
  if (!String(curUrl).startsWith(`${COLAW_ORIGIN}/`)) {
    guardPath("/");
    await throttleFn();
    await page.goto(`${COLAW_ORIGIN}/`, { waitUntil: "load", timeout: 30000 });
  }

  const session = await checkSession(page, { throttleFn });
  if (!session.alive) {
    throw new ColawChangeError(
      "COLAW_SESSION_LOST",
      `코로 세션이 끊겼다(중복 로그인 또는 만료). 자동 로그인을 하지 않고 멈춘다. 사용자가 직접 코로에 로그인한 뒤 다시 실행할 것 (ego space ${task.spaceId}).`,
    );
  }

  return { task, page, session };
}

export async function acceptPendingDialog(page, { waitMs = 0, pollMs = 150, sleepFn = defaultSleep } = {}) {
  const deadline = Date.now() + Math.max(0, waitMs);
  while (true) {
    const info = await page.info();
    if (info?.dialog) {
      const message = typeof info.dialog === "string" ? info.dialog : info.dialog.message || String(info.dialog);
      await page.acceptDialog();
      return { handled: true, message };
    }
    if (Date.now() >= deadline) {
      return { handled: false, message: "" };
    }
    await sleepFn(pollMs);
  }
}

export async function clickSafe(page, selector, opts = {}) {
  guardAction({ selector, text: opts.text, path: opts.path, allowSave: opts.allowSave });
  return page.click(selector, {
    timeout: opts.timeout ?? 10000,
    ...(opts.label ? { label: opts.label } : {}),
  });
}

export async function setCheckOrRadio(
  page,
  inputId,
  checked = true,
  { label, timeout = 10000, sleepFn = defaultSleep } = {},
) {
  guardAction({ selector: `#${inputId}` });
  const state = await page.evaluate((id) => {
    const el = document.getElementById(id);
    if (!el) return null;
    return {
      type: el.type,
      checked: Boolean(el.checked),
      visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length),
      hasLabel: document.querySelectorAll(`label[for="${id}"]`).length > 0,
    };
  }, inputId);

  if (!state) {
    throw new ColawChangeError("COLAW_STEP_FAILED", `입력 요소를 찾지 못했다: #${inputId}`);
  }
  if (state.checked === Boolean(checked)) {
    return { changed: false, checked: state.checked };
  }

  const clickTarget = state.hasLabel ? `label[for="${inputId}"] >> nth=-1` : `#${inputId}`;
  const receipt = await page.click(clickTarget, {
    timeout,
    ...(label ? { label } : {}),
  });
  if (receipt?.dialog) {
    const msg = typeof receipt.dialog === "string" ? receipt.dialog : receipt.dialog.message || "";
    await page.acceptDialog();
    throw new ColawChangeError("COLAW_STEP_FAILED", `입력 변경 중 알림(#${inputId}): ${msg}`);
  }

  let after = await page.evaluate((id) => Boolean(document.getElementById(id)?.checked), inputId);
  if (after !== Boolean(checked)) {
    await page.evaluate(
      ({ id, val }) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.checked = val;
        el.dispatchEvent(new Event("click", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      },
      { id: inputId, val: Boolean(checked) },
    );
    await sleepFn(100);
    after = await page.evaluate((id) => Boolean(document.getElementById(id)?.checked), inputId);
  }
  if (after !== Boolean(checked)) {
    throw new ColawChangeError("COLAW_STEP_FAILED", `입력 상태 반영 실패(#${inputId}: 기대=${Boolean(checked)}, 실제=${after})`);
  }
  return { changed: true, checked: after };
}

export async function fillAndTrigger(page, selector, value, { timeout = 10000 } = {}) {
  const str = String(value ?? "");
  const isReadOnly = await page.evaluate((sel) => Boolean(document.querySelector(sel)?.readOnly), selector);
  if (!isReadOnly) {
    await page.fill(selector, str, { timeout });
  }
  await page.evaluate(
    ({ sel, val, ro }) => {
      const el = document.querySelector(sel);
      if (!el) return;
      if (ro) el.value = val;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("keyup", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.dispatchEvent(new Event("blur", { bubbles: true }));
    },
    { sel: selector, val: str, ro: isReadOnly },
  );
}

export async function selectOptionSafe(page, selector, value, { timeout = 10000 } = {}) {
  const str = String(value ?? "");
  try {
    await page.selectOption(selector, str, { timeout });
  } catch {
    const ok = await page.evaluate(
      ({ sel, val }) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        const opt = [...el.options].find((o) => o.value === val || o.textContent.trim() === val);
        if (!opt) return false;
        el.value = opt.value;
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      },
      { sel: selector, val: str },
    );
    if (!ok) {
      throw new ColawChangeError("COLAW_STEP_FAILED", `select 옵션(${str}) 선택 실패: ${selector}`);
    }
  }
}

export function assertDialogSucceeded(dialogMessage, context) {
  if (!dialogMessage) return;
  if (AJAX_ERROR_PATTERN.test(dialogMessage) && !AJAX_OK_PATTERN.test(dialogMessage)) {
    throw new ColawChangeError("COLAW_STEP_FAILED", `${context} 실패 알림: ${dialogMessage}`);
  }
}

export async function navigateChangeTab(popupPage, tabId, { throttleFn = throttle, sleepFn = defaultSleep } = {}) {
  guardTab(tabId);
  const tabMeta = WIZARD_TABS.find((t) => t.tab === tabId);
  if (!tabMeta) {
    throw new ColawChangeError("COLAW_DENIED", `알 수 없는 변경등기 탭: ${tabId}`);
  }
  guardPath(tabMeta.path);
  await throttleFn();

  const clicked = await popupPage.evaluate((tId) => {
    const el =
      document.querySelector(`[data-tab="${tId}"]`) ||
      document.querySelector(`.nav-tabs a[href*="${tId}"]`);
    if (el) {
      el.click();
      return true;
    }
    return false;
  }, tabId);

  if (clicked) {
    await popupPage.waitForLoadState("load", { timeout: 20000 }).catch(() => {});
    await sleepFn(300);
  }
  return { navigated: clicked, tab: tabId, path: tabMeta.path };
}

export async function detectVisibleSaveButton(popupPage, insSel = "#btn-ins", uptSel = "#btn-upt") {
  const found = await popupPage.evaluate(
    ({ ins, upt }) => {
      for (const s of [ins, upt, "#btn-save", "#save-change"]) {
        const el = document.querySelector(s);
        if (el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length)) return s;
      }
      return null;
    },
    { ins: insSel, upt: uptSel },
  );
  return found || insSel;
}

export async function saveFormPost(
  page,
  buttonSelector,
  { allowSave = false, targetPath = "", throttleFn = throttle, timeout = 20000, postLoadWaitMs = 2500, sleepFn = defaultSleep } = {},
) {
  guardAction({ selector: buttonSelector, path: targetPath, allowSave });
  await throttleFn();
  const receipt = await page.click(buttonSelector, { timeout: 10000, label: "save change draft" });
  if (receipt?.dialog) {
    const msg = typeof receipt.dialog === "string" ? receipt.dialog : receipt.dialog.message || "";
    await page.acceptDialog();
    throw new ColawChangeError("COLAW_STEP_FAILED", `저장 전 입력 검증 오류: ${msg}`);
  }
  await sleepFn(500);
  try {
    await page.waitForLoadState("load", { timeout });
  } catch (e) {
    if (!/PageDialogOpenedError|dialog.*is open/i.test(String(e?.message || e))) {
      throw e;
    }
  }
  const pending = await acceptPendingDialog(page, { waitMs: postLoadWaitMs, sleepFn });
  assertDialogSucceeded(pending.message, "변경등기 초안 저장");
  return { mode: "post", dialogMessage: pending.message };
}

export async function saveAjaxSync(
  page,
  buttonSelector,
  { allowSave = false, targetPath = "", throttleFn = throttle, timeout = 20000, sleepFn = defaultSleep } = {},
) {
  guardAction({ selector: buttonSelector, path: targetPath, allowSave });
  await throttleFn();
  const receipt = await page.click(buttonSelector, { timeout: 10000, label: "save change ajax" });
  if (receipt?.dialog) {
    const msg = typeof receipt.dialog === "string" ? receipt.dialog : receipt.dialog.message || "";
    await page.acceptDialog();
    assertDialogSucceeded(msg, "변경등기 AJAX 저장");
    return { mode: "ajax", dialogMessage: msg };
  }
  const pending = await acceptPendingDialog(page, { waitMs: Math.min(timeout, 2500), sleepFn });
  assertDialogSucceeded(pending.message, "변경등기 AJAX 저장");
  return { mode: "ajax", dialogMessage: pending.message };
}

export async function runWithTempPage(task, fn, { keepOpen = false } = {}) {
  const tempPage = await task.newPage();
  try {
    return await fn(tempPage);
  } finally {
    if (!keepOpen) {
      await tempPage.close().catch(() => {});
    }
  }
}
