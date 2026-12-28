// ego-browser nodejs -e 부트가 부르는 진입점. bin/colaw 가 인자를 NUL 구분 UTF-8 임시 파일로 넘긴다
// (Windows PowerShell 의 stdin·명령줄 인코딩 문제를 피하려고 인자를 스크립트에 싣지 않는다).
const fs = await import("node:fs/promises");

// 명령 이름 → tools/<이름>.mjs. 고정 목록이라 경로 조작(../)이 들어올 수 없다.
const COMMANDS = new Set(["session", "case-search", "case-detail", "client-search", "client-detail", "expense-list", "expense",
  "accounting", "call", "login", "doctor", "config", "close"]);

export async function main(argsFile) {
  let raw = "";
  try { raw = await fs.readFile(argsFile, "utf8"); } finally { await fs.rm(argsFile, { force: true }).catch(() => {}); }
  const argv = raw.split("\0");
  if (argv[argv.length - 1] === "") argv.pop();
  const cmd = argv.shift();
  const C = await import("./colaw.mjs");
  if (!COMMANDS.has(cmd)) {
    console.log(JSON.stringify({ error: "COLAW_BAD_ARG", message: `알 수 없는 명령: ${cmd}. 가능한 명령: ${[...COMMANDS].join(", ")}` }));
    throw new Error("COLAW_BAD_ARG");
  }
  let ARGS;
  try { ARGS = C.parseArgv(argv); } catch (e) {
    console.log(JSON.stringify({ error: e.code || "COLAW_BAD_ARG", message: e.message }));
    throw new Error("COLAW_BAD_ARG");
  }
  const mod = await import(new URL(`../tools/${cmd}.mjs`, import.meta.url));
  await mod.default(C, ARGS);
}
