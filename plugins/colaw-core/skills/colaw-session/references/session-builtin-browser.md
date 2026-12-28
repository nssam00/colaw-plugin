# Windows 내장 브라우저 `colaw-session` 확인 절차

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 공식 내장 브라우저에서 코로(`https://colaw.co.kr/`) **세션 상태를 읽기 전용으로 확인**하는 절차다. 자격증명 입력·로그인 제출·저장·전송·삭제는 일절 수행하지 않는다.

> **절대 원칙**
> - **기존 세션 우선 재사용**: 이미 인증(`AUTHENTICATED`) 상태라면 다시 로그인하지 않고 현재 인증 탭을 그대로 재사용한다.
> - **자동 로그인 금지**: 미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`) 상태여도 이 스킬은 자동으로 로그인하지 않고 즉시 멈춰 사용자에게 알린다.
> - **사용자 승인 대신 클릭 금지**: OS·앱 권한/승인 버튼(`Allow`, `Approve`, `허용`, `승인`, `항상 허용`, `관리자 액세스 없이 계속`)이 보이면 즉시 중단한다.
> - **읽기 전용·민감정보 보호**: 화면 내 개인정보(주민등록번호·연락처·이메일·계좌번호 등)는 원문 그대로 노출하지 않고 가려서 요약하며, 저장·수정·삭제·전송·인쇄 버튼을 클릭하지 않는다.

---

## 1. 사전 화면 준비

- **Claude Desktop (`Code` 탭)**: `Code` 탭 선택 상태에서 **`브라우저 패널에서 열기`**로 가시 브라우저 패널을 열어 `https://colaw.co.kr/`가 전경 창에 보이게 한다.
- **ChatGPT Desktop (`Codex` 모드)**: `Codex` 모드에서 **`Ctrl+Shift+B`** 내장 브라우저 패널을 열어 `https://colaw.co.kr/`가 전경 창에 보이게 한다. (턴 종료 후 탭이 닫힐 수 있으므로 후속 작업이 있다면 단일 턴 안내와 패널 유지를 함께 적용한다.)
- 답변과 나란히 실제 내장 브라우저 결과를 확인할 수 있도록 우측 패널을 연 채 상태를 보고한다.

---

## 2. 스크립트 실행 (`scripts/colaw-browser-login.ps1 -Mode check`)

스킬 폴더 기준 상대 경로 `scripts/colaw-browser-login.ps1`을 **Windows PowerShell 5.1**(`powershell.exe`)로 실행한다.

```powershell
# 모의 사전점검 (UIA 미호출, 경로·모듈 동작 확인)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App claude -Mode check -DryRun

# 실제 UIA 세션·사전조건 점검 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

출력 JSON의 주요 필드:
- `sessionState`: `AUTHENTICATED` | `UNAUTHENTICATED` | `EXPIRED` | `DUPLICATE_SESSION` | `NEED_HUMAN_OTP` | `NEED_HUMAN_CAPTCHA` | `UNKNOWN`
- `status` / `reasonCode` / `exitCode`: 세부 판정 사유 및 종료코드
- `submitted`: `colaw-session`에서는 항상 `false`
- `checks`: 개별 사전조건 boolean 맵

참고: 로그인 직후 열리는 신뢰 알림 팝업 iframe(`/adminManage/colawNotifyMessagePopup`, 암호 필드 없음)은 주 문서 중복 판정에서 자동 제외된다. 실제 `colaw.co.kr` 탭이 2개 이상 열려 있으면 안전을 위해 `AMBIGUOUS_DOCUMENT`로 중단한다.

---

## 3. 인증 · 미인증 · 만료 3분류 및 안전 중단 표

| 분류 (`sessionState`) | 대표 `status` / `reasonCode` | 종료코드 | 의미 및 다음 행동 |
|---|---|---:|---|
| **인증** (`AUTHENTICATED`) | `ALREADY_LOGGED_IN` | `0` | 이미 로그인된 상태(조회·계산 화면 확인, 로그인/만료 배너 없음). **재로그인 없이 기존 인증 탭 재사용** |
| **미인증** (`UNAUTHENTICATED`) | `CHECK_NEEDS_LOGIN` / `READY_FOR_EXPLICIT_LOGIN` | `0` | 로그인 폼(`#id`, `#pwd`, 버튼) 확인 및 사전조건 충족. **자동 로그인 금지** — 사용자가 원할 때 `colaw-login` 안내 |
| **미인증** (`UNAUTHENTICATED`) | `PRECHECK_FAILED` / `CONTROLS_OUTSIDE_VIEWPORT` | `10` | 신뢰 게이트는 통과했으나 로그인 폼이 현재 뷰포트 밖에 있음(`-Mode check`는 스크롤 비허용). 미인증으로 보고하고 사용자가 로그인을 요청하면 `colaw-login`으로 진행 |
| **만료** (`EXPIRED`) | `SESSION_EXPIRED` | `25` | `/myPage/pleaseLoginAgain` 등 재로그인/세션 만료 안내 화면 감지. **자동 로그인 금지** — 만료 사실을 알리고 사용자 명시 요청 시에만 `colaw-login` 안내 |
| **중복** (`DUPLICATE_SESSION`) | `DUPLICATE_SESSION` / `DUPLICATE_SESSION_DETECTED` | `23` | 중복 로그인·다른 기기 접속 경고 감지(만료보다 우선). **즉시 중단** — 재로그인 강제 금지, 사용자 확인 대기 |
| **OTP** (`NEED_HUMAN_OTP`) | `NEED_HUMAN_OTP` / `PRE_OTP_VISIBLE` | `20` | 휴대폰 인증번호(OTP) 모달 표시. **창 보존** → 사용자 인증 완료 후 동일 탭에서 다시 `colaw-session` 확인 |
| **캡차** (`NEED_HUMAN_CAPTCHA`) | `NEED_HUMAN_CAPTCHA` / `CAPTCHA_VISIBLE` | `22` | 가시 자동입력 방지 문자(`#colawCaptchaAnswer`) 감지. **즉시 중단** — 사용자가 브라우저에서 직접 로그인 |
| **승인창** (`UNKNOWN`) | `APPROVAL_PROMPT_DETECTED` | `12` | 권한·승인 다이얼로그 감지. **즉시 중단** — 대신 클릭 금지, 사용자가 직접 결정 |
| **잘못된 창·탭·출처** (`UNKNOWN`) | `DESKTOP_LOCKED` / `APP_NOT_RUNNING` / `UNTRUSTED_APP_PROCESS` / `WINDOW_NOT_FOREGROUND` / `TAB_NOT_SELECTED` / `PRECHECK_FAILED` (`DOCUMENT_NOT_FOUND`, `AMBIGUOUS_DOCUMENT`, `UNTRUSTED_DOCUMENT_URI`, `ADDRESS_BAR_NOT_FOUND`, `AMBIGUOUS_ADDRESS_BAR`, `ADDRESS_BAR_INSIDE_DOCUMENT`, `ADDRESS_BAR_MISMATCH`) | `10` | 대상 앱/전경 창/선택 탭/주소창/단일 HTTPS 문서 검증 실패. **신뢰 불가 상태이므로 `UNKNOWN` 처리** 후 창·패널·주소를 바로잡고 재확인 |
| **모의 점검** (`UNKNOWN`) | `DRY_RUN_READY` / `DRY_RUN` | `0` | `-DryRun` 정상 종료(UIA 미실행) |

---

## 4. 앱별 주의사항 및 한계

- **Claude Desktop (`Code` 탭)**: 사이드바가 접혀 탭 버튼이 안 보이는 최신 버전에서는 정품 `https://claude.ai` 루트 `RootWebArea`(이름 끝 `Claude Code`)만 제한적으로 코드 모드 근거로 인정한다. 주소창은 명시적 `https://` 스킴 일치를 요구하므로 반드시 **`브라우저 패널에서 열기`**로 가시 패널을 사용한다.
- **ChatGPT Desktop (`Codex` 모드)**: 주소창의 `https://` 생략 표시(`colaw.co.kr`)를 허용하며, `ToolBar` 밖 크롬 `ComboBox`는 정확 라벨(`검색어 또는 URL 입력` 등)과 기하·비암호·단일 후보 조건을 모두 통과할 때만 인정한다. 턴 종료 시 탭이 닫힐 수 있으므로 패널 유지(`Ctrl+Shift+B`)를 권장한다.
- **ChatGPT Desktop 목록(사이드바) 접힘 한계 (`TAB_NOT_SELECTED`)**: 좌측 목록(사이드바)이 접혀 `사이드바 보기` 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 검증을 약화하거나 자동으로 사이드바를 클릭하지 않고 안전 중단을 유지하며, 사용자가 좌측 사이드바를 펼친 상태(`Codex` 모드 표시)에서 재실행한다.
- **잠금 상태**: 데스크톱이 잠겨 있으면(`LogonUI`) `DESKTOP_LOCKED`(종료코드 `10`)로 즉시 중단하며 입력을 보내지 않는다.
- **중복 vs 만료 구분**: 중복 접속 경고와 재로그인 경로가 동시에 보이면 항상 `DUPLICATE_SESSION`을 우선 반환한다.
