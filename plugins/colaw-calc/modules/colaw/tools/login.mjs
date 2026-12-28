// colaw login — 사용자가 요청할 때만 쓰는 로그인. 다른 도구는 세션이 끊기면 멈출 뿐 이 도구를 부르지 않는다.
//   --account <아이디> (기본: 설정의 account). 비밀번호는 OS 자격증명 저장소에서 꺼내 로그인 칸에만 넣는다.
//   - 이미 로그인돼 있으면 아무것도 하지 않는다.
//   - 1회만 시도한다. 거절되면 다시 시도하지 않는다(계정 잠금 위험).
//   - 캡차·휴대폰 인증번호(OTP) 단계가 나오면 화면을 사용자에게 넘기고 멈춘다(종료코드 5).
// 출력은 고정 키만: status, account, user, spaceId, message. 비밀번호·입력값은 어디에도 내지 않는다.
const CR = await import("../lib/creds.mjs");

export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const account = ARGS.account || (await C.readConfig()).account;
  return loginFlow(C, ctx, { account, getPassword: CR.getPassword, waitMs: 1000 });
});

// 시험에서 가짜 page·자격증명으로 부를 수 있게 분리했다.
export async function loginFlow(C, ctx, { account, getPassword, waitMs = 1000 }) {
  const { task, page } = ctx;
  const before = await C.loginStatus(ctx);
  if (before.alive) return { status: "already_logged_in", user: before.user, spaceId: task.spaceId };

  if (!account) throw new C.ColawError("COLAW_NO_CREDENTIAL", `계정이 정해지지 않았다. --account 를 주거나 colaw config --account <아이디>. 비밀번호 등록: ${CR.setHint()}`);
  let pw;
  try { pw = getPassword(account); } catch (e) { throw new C.ColawError("COLAW_NO_CREDENTIAL", String(e.message).replace(/^COLAW_NO_CREDENTIAL: /, "")); }

  try {
    await C.throttle();
    await page.goto(C.ORIGIN + "/", { waitUntil: "load", timeout: 30000 });
    await page.waitForSelector("#pwd", { state: "visible", timeout: 15000 });
    const captcha = await page.evaluate(() => {
      const e = document.getElementById("colawCaptchaAnswer");
      if (!e) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (captcha) {
      await task.handOff();
      return { status: "need_human", reason: "captcha", account, spaceId: task.spaceId,
        message: "자동입력 방지 문자가 떠 있다. 사용자가 ego lite 창에서 직접 로그인하고, 끝나면 --takeover 로 다음 명령을 실행한다." };
    }
    await page.fill("#id", account, { clearFirst: true });
    await page.fill("#pwd", pw, { clearFirst: true });
    pw = null;
    await page.press("#pwd", "Enter");
  } catch (e) {
    pw = null;
    throw new C.ColawError("COLAW_LOGIN_FAILED", `로그인 칸 입력 단계에서 멈췄다(${e?.name || "Error"}). 다시 시도하지 말고 화면을 확인한다.`);
  }

  // 결과 기다리기: 경고창(거절) · 추가 인증 창(cotp-*) · 로그인된 화면
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(waitMs);
    const info = await page.info().catch(() => ({}));
    if (info.dialog) {
      const msg = String(info.dialog.message || "").slice(0, 200);
      await page.dismissDialog().catch(() => {});
      return { status: "rejected", account, spaceId: task.spaceId, message: msg || "로그인이 거절됐다", note: "다시 시도하지 않았다. 아이디·비밀번호를 사용자가 확인한다." };
    }
    const st = await page.evaluate(() => ({
      otp: !!document.querySelector("[class^='cotp-'],[class*=' cotp-']"),
      company: (document.getElementById("my_company")?.textContent || "").trim().length > 0,
    })).catch(() => ({}));
    if (st.otp) {
      await task.handOff();
      return { status: "need_human", reason: "login_auth", account, spaceId: task.spaceId,
        message: "로그인 인증(휴대폰 인증번호 등) 창이 떴다. 사용자가 ego lite 창에서 인증을 마치고, 끝나면 --takeover 로 colaw session 을 실행한다." };
    }
    if (st.company) break;
  }
  const after = await C.loginStatus(ctx);
  if (!after.alive) return { status: "unknown", account, spaceId: task.spaceId, message: "로그인 결과를 확인하지 못했다. 다시 시도하지 말고 화면을 확인한다." };
  return { status: "logged_in", account, user: after.user, spaceId: task.spaceId };
}
