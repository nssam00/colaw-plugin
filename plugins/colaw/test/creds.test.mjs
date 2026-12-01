// 자격증명 명령 구성·인자 파싱 시험(실제 저장소는 건드리지 않는다)
import { test } from "node:test";
import assert from "node:assert/strict";
const CR = await import(new URL("../lib/creds.mjs", import.meta.url));
const C = await import(new URL("../lib/colaw.mjs", import.meta.url));

test("플랫폼별 조회 명령: 비밀번호는 인자에 없다", () => {
  assert.deepEqual(CR.command("darwin", "get", "me"), ["/usr/bin/security", ["find-generic-password", "-s", "colaw-login", "-a", "me", "-w"]]);
  assert.deepEqual(CR.command("linux", "get", "me"), ["secret-tool", ["lookup", "service", "colaw-login", "account", "me"]]);
  const [cmd, args] = CR.command("win32", "get", "me");
  assert.equal(cmd, "powershell.exe"); assert.deepEqual(args.slice(-3, -2).map((p) => p.endsWith("colaw-credential.ps1")), [true]);
  assert.deepEqual(args.slice(-2), ["get", "me"]);
  assert.equal(CR.command("win32", "has", "me")[1].at(-2), "check");
});

test("계정 이름 검사: 셸·옵션 주입 차단", () => {
  for (const a of ["", "a b", "-w", "x;rm", "$(id)", "a".repeat(65)]) assert.throws(() => CR.command("darwin", "get", a));
});

test("없는 계정은 COLAW_NO_CREDENTIAL(이 OS 저장소 조회)", { skip: !["darwin", "linux"].includes(process.platform) }, () => {
  assert.throws(() => CR.getPassword("no-such-colaw-test-account-zz"), (e) => e.code === "COLAW_NO_CREDENTIAL");
  assert.equal(CR.hasPassword("no-such-colaw-test-account-zz"), false);
});

test("parseArgv", () => {
  assert.deepEqual(C.parseArgv(["--query", "홍 길동", "--md", "--set", "a=b=c", "x"]), { _: ["x"], set: { a: "b=c" }, query: "홍 길동", md: true });
  assert.throws(() => C.parseArgv(["--query"]), (e) => e.code === "COLAW_BAD_ARG");
  assert.throws(() => C.parseArgv(["--set", "novalue"]), (e) => e.code === "COLAW_BAD_ARG");
});

test("설정 파일에는 비밀값 키를 쓰지 않는다", async () => {
  await assert.rejects(C.writeConfig({ password: "x" }), (e) => e.code === "COLAW_BAD_ARG");
});
