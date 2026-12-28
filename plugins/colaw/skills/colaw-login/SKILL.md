---
name: colaw-login
description: "colaw.co.kr(코로)에 로그인한다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저에서는 기존 세션을 먼저 확인하고 사용자의 명시적 요청 시에만 PowerShell 5.1 UIA로 Windows 자격 증명 관리자(colaw-login:*) 값을 값 노출 없이 1회 입력하며(OTP·캡차·중복·만료·거절·승인창 안전 중단), ego-browser CLI 환경에서는 OS 자격증명 저장소(macOS 키체인·Windows 자격 증명 관리자·Linux Secret Service)로 로그인한다. 사용자가 '코로 로그인해줘'처럼 명시적으로 요청할 때만 쓴다. 세션 끊김·만료를 이유로 자동으로 부르지 않는다."
---

# colaw-login

## 실행 환경 및 모드 분기

| 모드 | 대상 환경 | 로그인 경로 | 자동 재시도·무단 호출 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode login -ConfirmExplicitUserRequest` (Windows 자격 증명 관리자 `colaw-login:*`, 단일 프로세스 메모리 전용) | **절대 금지** (명시적 요청 시 1회만) |
| **모드 2 — `ego-browser` CLI 모드** | `ego-browser`(ego lite) 설치 환경 (macOS·Windows Git Bash) | `bin/colaw login` (OS 자격증명 저장소) | **절대 금지** (명시적 요청 시 1회만) |

---

## 모드 1 — Windows 데스크톱 내장 브라우저

Node.js나 `ego-browser`가 없어도 스킬 폴더 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스: [login-and-credentials.md](references/login-and-credentials.md) — 자격증명 설정 3가지, 11개 사전조건 게이트, 상태·종료코드(`SESSION_EXPIRED` `25` 포함) 표
- 스크립트: `scripts/colaw-browser-login.ps1`

```powershell
# 1. 먼저 기존 세션·사전조건 확인 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check

# 2. 사용자가 명시적으로 로그인을 요청한 경우에만 정확히 1회 실행
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode login -ConfirmExplicitUserRequest
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode login -ConfirmExplicitUserRequest
```

### 핵심 실행 규칙 (모드 1)

1. **기존 세션 우선**: `-Mode check`에서 `ALREADY_LOGGED_IN` (`sessionState: AUTHENTICATED`)이면 로그인하지 않고 기존 인증 탭을 재사용한다.
2. **명시적 요청 시에만 1회**: 코로는 중복 로그인을 감시하므로, 새 로그인으로 같은 계정의 다른 세션이 끊길 수 있음을 실행 전에 한 줄로 알린다. `-ConfirmExplicitUserRequest` 없이 호출하면 종료코드 `2`로 거부된다.
3. **안전 중단 및 재시도 금지**:
   - **잘못된 창·탭·출처**(`DESKTOP_LOCKED`, `APP_NOT_RUNNING`, `UNTRUSTED_APP_PROCESS`, `WINDOW_NOT_FOREGROUND`, `TAB_NOT_SELECTED`, `PRECHECK_FAILED`, 종료코드 `10`), **승인창**(`APPROVAL_PROMPT_DETECTED`, `12`) → 대신 클릭·우회 금지, 즉시 중단.
   - **ChatGPT Desktop 목록(사이드바) 접힘 한계**: 좌측 목록(사이드바)이 접혀 `사이드바 보기` 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 약화나 자동 사이드바 클릭 없이 그대로 중단하며, 좌측 사이드바를 펼친 상태(`Codex` 모드 표시)에서 다시 실행한다.
   - **세션 만료**(`SESSION_EXPIRED`, `25`), **중복 로그인**(`DUPLICATE_SESSION`, `23`), **OTP**(`NEED_HUMAN_OTP`, `20`), **캡차**(`NEED_HUMAN_CAPTCHA`, `22`), **거절**(`REJECTED`, `21`), **상태 미확정**(`UNKNOWN_POST_LOGIN`, `24`) → 재시도 금지, 창 보존 후 사용자 인계.
4. **인증 후 재개**: OTP·캡차를 사용자가 직접 마친 뒤에는 기존 인증 탭을 그대로 재사용해 `colaw-session`으로 상태를 확인한다.
5. **비밀 보호 및 영상 제외**: 자격증명은 단일 프로세스 메모리에서만 읽어 UIA `ValuePattern.SetValue()`로 `#id`/`#pwd`에만 넣는다. 인증 시연 영상·스크린샷에서는 비밀 입력과 OTP·계정 화면을 반드시 제외한다.

---

## 모드 2 — `ego-browser` CLI

```bash
COLAW="<Base directory>/../../bin/colaw"
```

```bash
"$COLAW" login                      # 설정의 기본 계정(colaw config --account)
"$COLAW" login --account <아이디>
```

### 언제 쓰나

- **사용자가 로그인을 요청했을 때만.** 코로는 중복 로그인을 감시해서, 새로 로그인하면 같은 계정으로 다른 곳에 열린 세션이 끊길 수 있다. 실행 전에 이 점을 한 줄로 알린다.
- 다른 colaw 명령이 종료코드 3을 내면 사용자에게 알리고 멈춘다. 그 자리에서 이 스킬을 자동으로 부르지 않는다.

### 결과

| status | 뜻 | 할 일 |
|---|---|---|
| `already_logged_in` | 이미 로그인됨 | 아무것도 안 했다 |
| `logged_in` | 로그인 성공 | `colaw session`으로 이어서 작업 |
| `need_human` (`reason: login_auth`) | 휴대폰 인증번호 창이 떴다 | 화면을 사용자에게 넘겼다(종료코드 0, ego space는 사용자 소유). 사용자가 ego lite 창에서 인증을 마쳤다고 하면 `"$COLAW" session --takeover` |
| `need_human` (`reason: captcha`) | 자동입력 방지 문자가 보인다 | 사용자가 ego lite 창에서 직접 로그인하고, 끝나면 `--takeover` |
| `rejected` | 경고창으로 거절됐다(message에 사이트 문구) | **다시 시도하지 않는다.** 사용자에게 아이디·비밀번호 확인을 요청 |
| `unknown` | 결과를 확인하지 못했다 | 다시 시도하지 말고 화면을 확인 |

오류 `COLAW_NO_CREDENTIAL`(종료코드 6): 계정이나 비밀번호가 등록되지 않았다. `colaw-setup`의 자격증명 등록을 안내한다.

### 비밀번호를 다루는 규칙

- 비밀번호는 OS 자격증명 저장소에만 있다. 도구가 꺼내 로그인 칸(`#pwd`)에만 넣는다. 출력·오류·로그에는 나오지 않는다.
- 에이전트는 비밀번호를 묻거나 대화로 받지 않는다. 등록은 사용자가 자기 터미널에서 숨김 입력으로 한다(`colaw-setup`).
- 한 번만 시도한다. 계정 잠금 위험이 있으니 반복하지 않는다.
