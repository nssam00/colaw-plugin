// Reusable ego-browser UI automation helpers for colaw-establish.
import { ColawEstablishError } from "./errors.mjs";
import { COLAW_ORIGIN, guardAction, guardPath, guardTab } from "./guard.mjs";

const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");

export const SPACE_NAME = "colaw";
export const STATE_DIR = path.join(os.homedir(), ".local/state/orbit/colaw");
export const LAST_CALL_FILE = path.join(STATE_DIR, "last-call");
export const MIN_GAP_MS = 3000;
export const MAX_GAP_MS = 5000;

export const TAB_URLS = {
  foundation: "/establishManage/popupEstablishFoundation",
  baseitem: "/establishManage/popupEstablishBaseItem",
  object: "/establishManage/popupEstablishObject",
  executives: "/establishManage/popupEstablishExecutives",
  articlesincorporation: "/establishManage/popupArticlesIncorporation",
  tax: "/establishManage/popupEstablishTax",
};

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const AJAX_ERROR_PATTERN = /(필수|에러|실패|불가|없습니다|변경해주세요|일치하지|입력하시기|선택하세요|존재하지)/;
const AJAX_OK_PATTERN = /(정상적으로|성공|완료)/;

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
  };
}

export async function openColaw({ takeover = false, g = globalThis, throttleFn = throttle } = {}) {
  const spaces = await g.listTaskSpaces();
  const entry = spaces.find((s) => s.name === SPACE_NAME);
  if (entry && entry.ownership === "agentDelegatedToUser" && !takeover) {
    throw new ColawEstablishError(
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
    throw new ColawEstablishError(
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
  guardAction({ selector, text: opts.text, path: opts.path });
  return page.click(selector, {
    timeout: opts.timeout ?? 10000,
    ...(opts.label ? { label: opts.label } : {}),
  });
}

async function readChecked(page, inputId, frameSelector) {
  return page.evaluate(
    ({ id, frameSel }) => {
      const doc = frameSel ? document.querySelector(frameSel)?.contentDocument : document;
      const el = doc?.getElementById(id);
      if (!el) return null;
      return Boolean(el.checked);
    },
    { id: inputId, frameSel: frameSelector },
  );
}

export async function clickCustomInput(
  page,
  inputId,
  { checked = true, frameSelector = null, acceptConfirm = false, label, timeout = 10000, sleepFn = defaultSleep } = {},
) {
  guardAction({ selector: `#${inputId}` });
  const before = await readChecked(page, inputId, frameSelector);
  if (before === null) {
    throw new ColawEstablishError("COLAW_STEP_FAILED", `입력 요소를 찾지 못했다: #${inputId}`);
  }
  if (before === Boolean(checked)) {
    return { changed: false, checked: before, dialogMessage: "" };
  }

  const labelSelector = `label[for="${inputId}"] >> nth=-1`;
  const receipt = await page.click(labelSelector, {
    timeout,
    ...(label ? { label } : {}),
  });

  let dialogMessage = "";
  if (receipt?.dialog) {
    dialogMessage = typeof receipt.dialog === "string" ? receipt.dialog : receipt.dialog.message || "";
    if (acceptConfirm) {
      await page.acceptDialog();
    } else {
      await page.dismissDialog().catch(() => {});
      throw new ColawEstablishError("COLAW_STEP_FAILED", `예기치 않은 다이얼로그(#${inputId}): ${dialogMessage}`);
    }
  } else if (acceptConfirm) {
    const res = await acceptPendingDialog(page, { waitMs: 800, sleepFn });
    if (res.handled) dialogMessage = res.message;
  }

  const after = await readChecked(page, inputId, frameSelector);
  if (after !== Boolean(checked)) {
    throw new ColawEstablishError(
      "COLAW_STEP_FAILED",
      `커스텀 입력 상태 반영 실패(#${inputId}: 기대=${Boolean(checked)}, 실제=${after})`,
    );
  }
  return { changed: true, checked: after, dialogMessage };
}

export async function fillAndTrigger(page, selector, value, { frameSelector = null, timeout = 10000 } = {}) {
  const str = String(value ?? "");
  if (!frameSelector) {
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
    return;
  }

  // ego-browser fill() searches frames when top document has no match, or we update directly inside frame and dispatch events.
  const ok = await page.evaluate(
    ({ sel, val, frameSel }) => {
      const doc = document.querySelector(frameSel)?.contentDocument;
      const el = doc?.querySelector(sel);
      if (!el) return false;
      el.focus();
      el.value = val;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("keyup", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.dispatchEvent(new Event("blur", { bubbles: true }));
      return true;
    },
    { sel: selector, val: str, frameSel: frameSelector },
  );
  if (!ok) {
    throw new ColawEstablishError("COLAW_STEP_FAILED", `iframe(${frameSelector}) 내 입력 요소를 찾지 못했다: ${selector}`);
  }
}

export async function selectOptionSafe(page, selector, value, { frameSelector = null, timeout = 10000 } = {}) {
  const str = String(value ?? "");
  if (!frameSelector) {
    await page.selectOption(selector, str, { timeout });
    return;
  }
  const matched = await page.evaluate(
    ({ sel, val, frameSel }) => {
      const doc = document.querySelector(frameSel)?.contentDocument;
      const el = doc?.querySelector(sel);
      if (!el) return false;
      const opt = [...el.options].find((o) => o.value === val || o.textContent.trim() === val);
      if (!opt) return false;
      el.value = opt.value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    },
    { sel: selector, val: str, frameSel: frameSelector },
  );
  if (!matched) {
    throw new ColawEstablishError("COLAW_STEP_FAILED", `iframe(${frameSelector}) select 옵션(${str}) 선택 실패: ${selector}`);
  }
}

function assertDialogSucceeded(dialogMessage, context) {
  if (!dialogMessage) return;
  if (AJAX_ERROR_PATTERN.test(dialogMessage) && !AJAX_OK_PATTERN.test(dialogMessage)) {
    throw new ColawEstablishError("COLAW_STEP_FAILED", `${context} 실패 알림: ${dialogMessage}`);
  }
}

export async function saveFormPost(
  page,
  buttonSelector,
  { throttleFn = throttle, timeout = 20000, postLoadWaitMs = 2500, sleepFn = defaultSleep } = {},
) {
  guardAction({ selector: buttonSelector });
  await throttleFn();
  const receipt = await page.click(buttonSelector, { timeout: 10000, label: "save establish form (POST)" });
  if (receipt?.dialog) {
    const msg = typeof receipt.dialog === "string" ? receipt.dialog : receipt.dialog.message || "";
    await page.acceptDialog();
    throw new ColawEstablishError("COLAW_STEP_FAILED", `저장 전 입력 검증 오류: ${msg}`);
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
  assertDialogSucceeded(pending.message, "POST 저장");
  return { mode: "post", dialogMessage: pending.message };
}

export async function saveAjaxSync(
  page,
  buttonSelector,
  { throttleFn = throttle, expectReload = true, timeout = 20000, dialogWaitMs = 5000, sleepFn = defaultSleep } = {},
) {
  guardAction({ selector: buttonSelector });
  await throttleFn();
  if (expectReload && typeof page.evaluate === "function") {
    await page.evaluate(() => {
      window.__colawPreReload = true;
    }).catch(() => {});
  }
  // Always use native CDP page.click() so synchronous $.ajax({async:false}) + alert() does not hang Runtime.evaluate.
  const receipt = await page.click(buttonSelector, { timeout: 10000, label: "save establish form (AJAX)" });
  let dialogMessage = "";
  if (receipt?.dialog) {
    dialogMessage = typeof receipt.dialog === "string" ? receipt.dialog : receipt.dialog.message || "";
    await page.acceptDialog();
  } else {
    const pending = await acceptPendingDialog(page, { waitMs: dialogWaitMs, sleepFn });
    dialogMessage = pending.message;
  }

  assertDialogSucceeded(dialogMessage, "AJAX 저장");

  if (expectReload) {
    await sleepFn(400);
    if (typeof page.waitForFunction === "function") {
      await page
        .waitForFunction(() => !window.__colawPreReload && document.readyState === "complete", undefined, { timeout })
        .catch(() => {});
    }
    await page.waitForLoadState("load", { timeout });
    // After reload, clear any trailing alert if present.
    await acceptPendingDialog(page, { waitMs: 300, sleepFn });
  }
  return { mode: "ajax", dialogMessage };
}

export async function detectVisibleSaveButton(page, insertSelector, updateSelector) {
  const chosen = await page.evaluate(
    ({ ins, upt }) => {
      const isVisible = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        const st = getComputedStyle(el);
        return st.display !== "none" && st.visibility !== "hidden" && el.offsetParent !== null;
      };
      if (isVisible(ins)) return ins;
      if (isVisible(upt)) return upt;
      return document.querySelector(ins) ? ins : upt;
    },
    { ins: insertSelector, upt: updateSelector },
  );
  guardAction({ selector: chosen });
  return chosen;
}

export async function navigateEstablishTab(popupPage, tabId, { throttleFn = throttle, timeout = 20000 } = {}) {
  guardTab(tabId);
  const expectedPath = TAB_URLS[tabId];
  await throttleFn();
  const receipt = await popupPage.click(`.establish-head-nav#${tabId}`, {
    timeout: 10000,
    label: `navigate to ${tabId} tab`,
  });
  if (receipt?.dialog) {
    const msg = typeof receipt.dialog === "string" ? receipt.dialog : receipt.dialog.message || "";
    await popupPage.acceptDialog();
    throw new ColawEstablishError("COLAW_STEP_FAILED", `탭 이동 차단(${tabId}): ${msg}`);
  }
  if (expectedPath && typeof popupPage.waitForURL === "function") {
    await popupPage.waitForURL((u) => String(u).includes(expectedPath), { timeout });
  }
  await popupPage.waitForLoadState("load", { timeout });
  if (typeof popupPage.waitForFunction === "function") {
    await popupPage
      .waitForFunction(() => document.readyState === "complete", undefined, { timeout })
      .catch(() => {});
  }
  const url = await popupPage.url();
  guardPath(url);
  return url;
}
