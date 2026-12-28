// Read-only ego-browser helpers for colaw-officers (3-5s pacing, no auto-login).
import { ColawOfficersError } from "./errors.mjs";
import { COLAW_ORIGIN, guardAction, guardPath } from "./guard.mjs";

const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");

export const SPACE_NAME = "colaw";
export const STATE_DIR = path.join(os.homedir(), ".local/state/orbit/colaw");
export const LAST_CALL_FILE = path.join(STATE_DIR, "last-call");
export const MIN_GAP_MS = 3000;
export const MAX_GAP_MS = 5000;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
    companyCode: info.companycode || using.companycode || "",
  };
}

export async function openColaw({ takeover = false, g = globalThis, throttleFn = throttle } = {}) {
  const spaces = await g.listTaskSpaces();
  const entry = spaces.find((s) => s.name === SPACE_NAME);
  if (entry && entry.ownership === "agentDelegatedToUser" && !takeover) {
    throw new ColawOfficersError(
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
    throw new ColawOfficersError(
      "COLAW_SESSION_LOST",
      `코로 세션이 끊겼다(중복 로그인 또는 만료). 자동 로그인을 하지 않고 멈춘다. 사용자가 직접 코로에 로그인한 뒤 다시 실행할 것 (ego space ${task.spaceId}).`,
    );
  }

  return { task, page, session };
}

export async function clickSafe(page, selector, opts = {}) {
  guardAction({ selector, text: opts.text, path: opts.path });
  return page.click(selector, {
    timeout: opts.timeout ?? 10000,
    ...(opts.label ? { label: opts.label } : {}),
  });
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
