// colaw doctor — 실행 환경 점검(ego-browser 는 런처가 먼저 확인했다). 비밀값은 있는지만 본다.
const CR = await import("../lib/creds.mjs");
const { execFileSync } = await import("node:child_process");
const has = (cmd, args) => { try { execFileSync(cmd, args, { stdio: "ignore", timeout: 10000 }); return true; } catch { return false; } };

export default (C, ARGS) => C.run(ARGS, async () => {
  const platform = process.platform;
  const cfg = await C.readConfig();
  const checks = [];
  const add = (name, ok, detail, fix) => checks.push({ name, ok, detail, ...(ok ? {} : { fix }) });
  add("ego-browser", true, `동작함 (node ${process.version}, ${platform})`);
  add("지원 OS", ["darwin", "win32"].includes(platform), platform,
    platform === "linux" ? "ego lite Linux 설치본이 없다(https://lite.ego.app/ 확인). 자격증명 저장(secret-tool)만 지원." : "지원하지 않는 OS");
  const store = platform === "darwin" ? (await import("node:fs")).existsSync("/usr/bin/security")
    : platform === "win32" ? has("powershell.exe", ["-NoProfile", "-Command", "exit 0"])
    : platform === "linux" ? has("secret-tool", ["--version"]) : false;
  add("자격증명 저장소", store, { darwin: "macOS 키체인(security)", win32: "Windows 자격 증명 관리자(PowerShell)", linux: "Secret Service(secret-tool)" }[platform] || platform,
    platform === "linux" ? "sudo apt install libsecret-tools (gnome-keyring 등 필요)" : "PowerShell 실행 확인");
  add("기본 계정", !!cfg.account, cfg.account || "(없음)", "colaw config --account <아이디>");
  const cred = cfg.account ? CR.hasPassword(cfg.account) : false;
  add("비밀번호 등록", cred, cfg.account ? (cred ? "있음" : "없음") : "계정 먼저", CR.setHint());
  let session = { alive: false };
  let spaceId = null;
  try {
    const ctx = await C.open({ takeover: !!ARGS.takeover });
    spaceId = ctx.task.spaceId;
    session = await C.loginStatus(ctx);
    add("코로 세션", session.alive, session.alive ? `로그인됨: ${session.user} / ${session.office}` : "로그인 안 됨",
      "사용자가 원하면 colaw login (중복 로그인 감시가 있어 같은 계정의 다른 세션이 끊길 수 있다)");
  } catch (e) {
    add("코로 세션", false, e.code || e.name, e.code === "COLAW_WITH_USER" ? "사용자가 ego 창을 쓰는 중. 끝나면 --takeover" : "ego lite 앱이 켜져 있는지 확인");
  }
  return { ok: checks.every((c) => c.ok), platform, spaceId, config: C.CONFIG_FILE, checks };
}, { noOpen: true });
