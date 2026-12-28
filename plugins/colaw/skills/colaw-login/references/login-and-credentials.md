# Windows PowerShell 5.1 UIA 코로 로그인 연결 및 자격증명 안내

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 내장 브라우저에서 **기존 세션이 없을 때, 사용자의 명시적 요청이 있는 경우에만** 1회 로그인을 수행하는 절차와 Windows 자격증명 설정 안내다.

> **절대 원칙**
> - **기존 세션 우선**: 먼저 내장 브라우저에서 `https://colaw.co.kr/` 인증 여부(`-Mode check`)를 확인한다. 이미 로그인돼 있으면(`ALREADY_LOGGED_IN` / `AUTHENTICATED`) 이 스크립트로 로그인을 시도하지 않는다.
> - **명시적 요청 시에만 1회**: `-Mode login`은 반드시 `-ConfirmExplicitUserRequest`를 함께 주어야 하며, 거절·오류·OTP·캡차·중복 세션·만료 시 **절대 재시도하지 않는다.**
> - **사용자 승인 대신 클릭 금지**: OS·앱 권한/승인 버튼(`Allow`, `Approve`, `허용`, `승인`, `항상 허용`, `관리자 액세스 없이 계속`)이 보이면 즉시 중단한다.
> - **자격증명 노출 금지**: Windows 자격증명 관리자 `colaw-login:*` 저장값은 PowerShell 단일 프로세스 메모리에서만 읽고 UIA `ValuePattern.SetValue()`로만 입력한다. 사용자명·비밀번호·원문을 출력·명령 인자·로그·클립보드·AI 컨텍스트·스크립트 파일·HTTP로 절대 노출하지 않는다.
> - **중복 로그인 안내**: 코로는 중복 로그인을 감시하므로, 새 로그인으로 같은 계정의 다른 기기/창 세션이 끊길 수 있음을 실행 전에 사용자에게 알린다.

---

## 1. 사전 준비: Windows 자격증명(`colaw-login:<아이디>`) 설정 방법

아래 3가지 방법 중 환경에 맞는 하나를 **사용자가 직접** 실행한다. **채팅창이나 평문 명령 인자(`cmdkey /pass:` 등)로 비밀번호를 입력하지 않는다.**

### 방법 A — `plugins/colaw` 사용 환경 (`colaw-setup`)
```bash
colaw config --account <아이디>
colaw credential set --window
```
새 터미널 창이 열리면 숨김 입력으로 비밀번호를 등록한다.

### 방법 B — `colaw-credential.ps1` 단독 사용 (Node.js·ego 미설치, Windows 기본 PowerShell)
```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<plugins\colaw\bin\colaw-credential.ps1 경로>" set <아이디>
```
숨김 프롬프트(`Read-Host -AsSecureString`)로 비밀번호를 입력하면 Windows 자격 증명 관리자 `colaw-login:<아이디>`에 저장된다. (확인: `check <아이디>` — 값은 출력하지 않음. `get`은 수동 실행 금지.)

### 방법 C — Node.js / ego / `colaw` 모두 미설치 Windows (수동 GUI)
1. Windows **제어판** → **사용자 계정** → **자격 증명 관리자** → **Windows 자격 증명** 선택.
2. **일반 자격 증명 추가** 클릭.
3. 아래 형식으로 입력 후 저장:
   - **인터넷 또는 네트워크 주소**: `colaw-login:<코로아이디>` (예: `colaw-login:myid`)
   - **사용자 이름**: `<코로아이디>`
   - **암호**: `<코로 비밀번호>`
4. `colaw-login:*` 항목이 2개 이상이면 어느 계정을 쓸지 확정하기 위해 `%USERPROFILE%\.config\orbit\colaw\config.json`에 `{"account": "<코로아이디>"}`를 둔다(비밀번호는 절대 넣지 않는다).

---

## 2. 스크립트 실행 (`scripts/colaw-browser-login.ps1`)

스킬 폴더 기준 상대 경로 `scripts/colaw-browser-login.ps1`을 **Windows PowerShell 5.1**(`powershell.exe`)로 실행한다.

### 사전 점검 (로그인 제출 없음, 안전)
```powershell
# 모의 사전점검 (UIA 호출 없음, 경로·모듈 동작 확인)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App claude -Mode check -DryRun

# 실제 UIA 사전조건·기존 세션 점검 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 명시적 사용자 요청 시 1회 로그인
실행 전 조건:
- **Claude Desktop**: Code 탭이 선택되어 있고 **`브라우저 패널에서 열기`**로 가시 브라우저 패널이 열려 `https://colaw.co.kr/`가 전경 창에 표시돼 있어야 한다.
- **ChatGPT Desktop**: Codex 모드에서 **`Ctrl+Shift+B`** 내장 브라우저 패널이 열려 `https://colaw.co.kr/`가 전경 창에 표시돼 있어야 한다. 좌측 목록(사이드바)이 접혀 `사이드바 보기` 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 약화나 자동 사이드바 클릭 없이 안전 중단을 유지하며, 사용자가 좌측 사이드바를 펼친 상태(`Codex` 모드 표시)에서 재실행한다.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App claude -Mode login -ConfirmExplicitUserRequest
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode login -ConfirmExplicitUserRequest
```

---

## 3. 검증 항목 (11개 사전조건 게이트)

스크립트는 자격증명을 읽기 전에 아래 조건을 모두 검증하고, 하나라도 불명확하면 즉시 중단한다.

1. 데스크톱 잠금 해제 상태(`LogonUI` 프로세스 없음).
2. 정품 앱 프로세스 확인(외부 브라우저 `chrome`/`msedge`/`firefox`/`ego-browser` 등 차단; `Claude`는 `Anthropic` Authenticode Valid, `ChatGPT`는 `OpenAI` Authenticode Valid 및 정품 경로).
3. 대상 앱 창이 실제 전경 창(`GetForegroundWindow` PID 일치; 강제 포커스 탈취 `SetForegroundWindow` 미사용).
4. 대상 탭/모드 선택 확인(Claude `Code` 탭 또는 사이드바 접힘 시 제한적 `Claude Code` 셸 문서, ChatGPT `Codex` 모드).
5. 승인/권한 다이얼로그 버튼(`Allow`, `Approve`, `허용`, `승인`, `항상 허용`, `관리자 액세스 없이 계속` 등) 부재.
6. 단일 `colaw.co.kr` `Document`(암호 필드 없는 신뢰 `/adminManage/colawNotifyMessagePopup` 알림 팝업 iframe 제외) 및 `ValuePattern` URI가 정확한 HTTPS 호스트(`colaw.co.kr` 또는 `www.colaw.co.kr`, `UserInfo`/비표준 포트 없음).
7. `Document` 외부 상단 `ToolBar`/`ComboBox`/`Edit` 주소창 존재 및 `Document` 호스트와 정확 일치(Claude는 명시적 `https://` 요구, ChatGPT는 `https://` 생략 표시 및 정확 라벨 `ComboBox` 허용).
8. 동일 `Document` 내부에 고유한 `#id`(`IsPassword=false`), `#pwd`(`IsPassword=true`, 문서 내 유일한 password 입력란), 로그인 버튼(`#loginBtn` 또는 `btn-primary` + `LOGIN`/`로그인`) 존재.
9. `ScrollIntoView()` 후 3개 요소 모두 가시(`!IsOffscreen`), 활성화(`IsEnabled`), 입력/클릭 가능(`ValuePattern` 쓰기 가능, `InvokePattern` 지원).
10. 가시 캡차(`#colawCaptchaAnswer`가 화면에 보임), 사전 OTP, 중복 접속, 세션 만료(`/myPage/pleaseLoginAgain`·만료 문구), 거절 경고 없음.
11. Windows 자격증명 관리자 `colaw-login:*` 항목이 단일 확정되고 `config.json` `account`(있을 때)와 일치.

추가 라이브 재검증:
- **`pre_fill`**: 자격증명을 읽기 직전 전경 창, 승인창 부재, 문서 URI/호스트, 주소창 요소·호스트, `#id`/`#pwd`/버튼 동일성 및 상태를 재검증.
- **`pre_submit`**: 값 입력 및 메모리 초기화 후 `Invoke()` 클릭 직전 동일 상태를 재검증.

---

## 4. 상태 코드 · `sessionState` · 종료코드 대응

| 종료코드 | `status` | `sessionState` | 의미 | 다음 행동 |
|---:|---|---|---|---|
| `0` | `ALREADY_LOGGED_IN` | `AUTHENTICATED` | 이미 코로에 로그인됨 | 로그인 생략 → 기존 인증 탭 재사용 |
| `0` | `AUTHENTICATED` | `AUTHENTICATED` | 1회 로그인 성공 (인증 메뉴 확인, `#pwd` 소멸) | 기존 인증 탭으로 요청 업무 재개 |
| `0` | `CHECK_NEEDS_LOGIN` | `UNAUTHENTICATED` | `-Mode check` 결과 미인증·사전조건 충족 | 사용자 명시 요청 시 `-Mode login -ConfirmExplicitUserRequest` |
| `0` | `DRY_RUN_READY` | `UNKNOWN` | `-DryRun` 정상 종료 | UIA 미실행 |
| `2` | `INVALID_ARGUMENT` / `EXPLICIT_REQUEST_REQUIRED` | `UNKNOWN` | 인자 오류 또는 명시적 확인 플래그 누락 | 인자 확인 후 재실행 |
| `10` | `PRECHECK_FAILED` / `PRE_FILL_RECHECK_FAILED` / `PRE_SUBMIT_RECHECK_FAILED` / `APP_NOT_RUNNING` / `UNTRUSTED_APP_PROCESS` / `WINDOW_NOT_FOREGROUND` / `TAB_NOT_SELECTED` / `DESKTOP_LOCKED` | 신뢰 게이트 통과 시 문서 신호(`UNAUTHENTICATED` 등), 그 외 `UNKNOWN` | 환경·창·주소창·폼 사전조건 또는 재검증 실패 | 창·패널·주소를 맞춘 뒤 확인(자동 재시도 금지) |
| `12` | `APPROVAL_PROMPT_DETECTED` | `UNKNOWN` | 권한·승인 다이얼로그 감지 | **사용자가 직접 확인·결정** |
| `15` | `NO_CREDENTIAL` / `AMBIGUOUS_CREDENTIALS` / `CREDENTIAL_CONFIG_MISMATCH` / `EMPTY_CREDENTIAL` | `UNKNOWN` | 자격증명 없음·중복·설정 불일치·빈 값 | 위 1절 자격증명 설정 확인 |
| `20` | `NEED_HUMAN_OTP` | `NEED_HUMAN_OTP` | 휴대폰 인증번호(OTP) 모달 표시 | **창 보존** → 사용자 인증 완료 후 기존 인증 탭 재사용 |
| `21` | `REJECTED` | `UNKNOWN` | 로그인 거절·계정 잠금·경고창 | **재시도 금지** → 사용자에게 아이디·비밀번호 확인 요청 |
| `22` | `NEED_HUMAN_CAPTCHA` | `NEED_HUMAN_CAPTCHA` | 가시 캡차 표시 | **재시도 금지** → 사용자가 직접 브라우저에서 로그인 후 재개 |
| `23` | `DUPLICATE_SESSION` | `DUPLICATE_SESSION` | 중복 접속/기존 세션 해제 확인 창 | **재시도 금지** → 사용자 확인 후 결정 |
| `24` | `UNKNOWN_POST_LOGIN` | `UNKNOWN` | 제출 후 상태 미확정 | **재시도 금지** → 화면 직접 확인 |
| `25` | `SESSION_EXPIRED` | `EXPIRED` | 세션 만료(`/myPage/pleaseLoginAgain`·만료 문구) | **자동 로그인 금지** → 사용자 확인 후 명시적 로그인 진행 |

---

## 5. 기존 `ego-browser` CLI 로그인과의 관계

- `ego-browser` 환경의 로그인은 기존 `colaw` CLI(`bin/colaw login`, `tools/login.mjs`)가 담당하며, 조회 도구의 경로 가드(`lib/colaw.mjs` `ALLOW`)와 마스킹 정책은 변경되지 않는다.
- Windows 내장 브라우저의 `scripts/colaw-browser-login.ps1`은 `colaw-login` · `colaw-session` · `colaw-calc`가 **동일한 바이트 사본**을 공유해 독립 설치 경로에서도 깨지지 않고 동작한다.
- 시연·검수 영상 녹화 시에는 비밀번호·자격증명 입력과 OTP·계정 화면을 반드시 녹화에서 제외하거나 가린다.
