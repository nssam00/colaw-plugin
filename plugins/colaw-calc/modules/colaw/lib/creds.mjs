// OS 자격증명 저장소에서 colaw 비밀번호를 꺼낸다. 저장은 `colaw credential set --window`(새 터미널 창) 또는 사용자 터미널의 `colaw credential set` 으로 한다.
//
//   macOS   : 키체인 generic password  — service "colaw-login", account <아이디>     (/usr/bin/security)
//   Windows : 자격 증명 관리자 Generic — target "colaw-login:<아이디>"               (bin/colaw-credential.ps1, CredRead)
//   Linux   : Secret Service(libsecret) — service colaw-login account <아이디>        (secret-tool)
//
// 비밀번호는 반환값으로만 넘긴다. argv·로그·오류 메시지에 싣지 않는다(오류는 고정 문구).
const { execFileSync } = await import("node:child_process");
const path = await import("node:path");
const { fileURLToPath } = await import("node:url");

export const SERVICE = "colaw-login";
const PS1 = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "colaw-credential.ps1");

// 플랫폼별 명령. 순수 함수라 단위 시험한다. op: get | has
export function command(platform, op, account) {
  if (!/^[A-Za-z0-9][\w.@+-]{0,63}$/.test(account || "")) throw new Error("bad account");
  if (platform === "darwin") {
    return op === "get"
      ? ["/usr/bin/security", ["find-generic-password", "-s", SERVICE, "-a", account, "-w"]]
      : ["/usr/bin/security", ["find-generic-password", "-s", SERVICE, "-a", account]];
  }
  if (platform === "win32") {
    return ["powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", PS1, op === "get" ? "get" : "check", account]];
  }
  if (platform === "linux") return ["secret-tool", ["lookup", "service", SERVICE, "account", account]];
  throw new Error("unsupported platform " + platform);
}

export class CredentialError extends Error { constructor(code, message) { super(`${code}: ${message}`); this.code = code; } }

const SET_HINT = {
  darwin: "colaw credential set --window  (새 터미널 창에서 입력 → macOS 키체인). 직접 터미널을 열었다면 --window 없이",
  win32: "colaw credential set --window  (새 Git Bash 창에서 입력 → Windows 자격 증명 관리자). 직접 Git Bash 를 열었다면 --window 없이",
  linux: "colaw credential set --window  (새 터미널 창에서 입력 → Secret Service). 직접 터미널을 열었다면 --window 없이",
};

export function hasPassword(account, platform = process.platform) {
  try {
    const [cmd, args] = command(platform, "has", account);
    execFileSync(cmd, args, { stdio: ["ignore", "ignore", "ignore"], timeout: 15000 });
    return true;
  } catch { return false; }
}

export function getPassword(account, platform = process.platform) {
  let out;
  try {
    const [cmd, args] = command(platform, "get", account);
    out = execFileSync(cmd, args, { stdio: ["ignore", "pipe", "ignore"], timeout: 15000, encoding: "utf8" });
  } catch {
    throw new CredentialError("COLAW_NO_CREDENTIAL", `${account} 의 비밀번호가 OS 자격증명 저장소에 없다. ${SET_HINT[platform] || ""}`);
  }
  const pw = out.replace(/\r?\n$/, "");
  if (!pw) throw new CredentialError("COLAW_NO_CREDENTIAL", `${account} 의 비밀번호가 비어 있다. ${SET_HINT[platform] || ""}`);
  return pw;
}

export function setHint(platform = process.platform) { return SET_HINT[platform] || "지원하지 않는 OS"; }
