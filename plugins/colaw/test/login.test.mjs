// 로그인 흐름 시험: 가짜 page·자격증명으로 거절·추가 인증·캡차·성공 경로를 본다(실제 계정 잠금 위험 없음).
import { test } from "node:test";
import assert from "node:assert/strict";
const real = await import(new URL("../lib/colaw.mjs", import.meta.url));
const { loginFlow } = await import(new URL("../tools/login.mjs", import.meta.url));
const SECRET = "S3cr3t!pw-테스트";

function fake({ alive = [false, true], captcha = false, dialog = null, otp = false, company = true } = {}) {
  const calls = [];
  let n = 0;
  const C = { ...real, throttle: async () => {}, loginStatus: async () => ({ alive: alive[Math.min(n++, alive.length - 1)], user: "홍길동" }) };
  const page = {
    goto: async () => {}, waitForSelector: async () => {}, waitForTimeout: async () => {},
    evaluate: async (fn) => (String(fn).includes("colawCaptchaAnswer") ? captcha : { otp, company }),
    fill: async (sel, v) => calls.push(["fill", sel, v]), press: async (sel, k) => calls.push(["press", sel, k]),
    info: async () => (dialog ? { dialog: { message: dialog } } : {}), dismissDialog: async () => calls.push(["dismiss"]),
  };
  const task = { spaceId: 9, handOff: async () => calls.push(["handOff"]) };
  return { C, ctx: { task, page }, calls };
}
const noSecret = (r) => assert.ok(!JSON.stringify(r).includes(SECRET), "결과에 비밀번호가 없어야 한다");

test("이미 로그인돼 있으면 입력하지 않는다", async () => {
  const f = fake({ alive: [true] });
  const r = await loginFlow(f.C, f.ctx, { account: "me", getPassword: () => { throw new Error("부르면 안 됨"); } });
  assert.equal(r.status, "already_logged_in"); assert.equal(f.calls.length, 0);
});

test("성공: 비밀번호는 #pwd 에만 들어가고 결과에는 없다", async () => {
  const f = fake();
  const r = await loginFlow(f.C, f.ctx, { account: "me", getPassword: () => SECRET, waitMs: 0 });
  assert.equal(r.status, "logged_in"); noSecret(r);
  assert.deepEqual(f.calls.filter((c) => c[2] === SECRET).map((c) => c[1]), ["#pwd"]);
});

test("거절(경고창): 한 번만 시도하고 멈춘다", async () => {
  const f = fake({ dialog: "아이디 또는 비밀번호가 일치하지 않습니다", company: false });
  const r = await loginFlow(f.C, f.ctx, { account: "me", getPassword: () => SECRET, waitMs: 0 });
  assert.equal(r.status, "rejected"); noSecret(r);
  assert.equal(f.calls.filter((c) => c[0] === "press").length, 1);
});

test("추가 인증 창(cotp-*): 사람에게 넘긴다", async () => {
  const f = fake({ otp: true, company: false });
  const r = await loginFlow(f.C, f.ctx, { account: "me", getPassword: () => SECRET, waitMs: 0 });
  assert.equal(r.status, "need_human"); assert.equal(r.reason, "login_auth");
  assert.ok(f.calls.some((c) => c[0] === "handOff")); noSecret(r);
});

test("캡차가 보이면 입력 전에 사람에게 넘긴다", async () => {
  const f = fake({ captcha: true });
  const r = await loginFlow(f.C, f.ctx, { account: "me", getPassword: () => SECRET, waitMs: 0 });
  assert.equal(r.status, "need_human"); assert.equal(r.reason, "captcha");
  assert.ok(!f.calls.some((c) => c[0] === "fill"));
});

test("자격증명이 없으면 COLAW_NO_CREDENTIAL", async () => {
  const f = fake();
  await assert.rejects(loginFlow(f.C, f.ctx, { account: "me", getPassword: () => { throw new Error("COLAW_NO_CREDENTIAL: 없음"); } }), (e) => e.code === "COLAW_NO_CREDENTIAL");
  const g = fake();
  await assert.rejects(loginFlow(g.C, g.ctx, { account: "", getPassword: () => SECRET }), (e) => e.code === "COLAW_NO_CREDENTIAL");
});

test("입력 단계 예외는 고정 문구로 바꾼다(입력값을 싣지 않는다)", async () => {
  const f = fake();
  f.ctx.page.fill = async (_s, v) => { throw new Error("boom " + v); };
  await assert.rejects(loginFlow(f.C, f.ctx, { account: "me", getPassword: () => SECRET, waitMs: 0 }),
    (e) => e.code === "COLAW_LOGIN_FAILED" && !e.message.includes(SECRET) && !e.message.includes("boom"));
});
