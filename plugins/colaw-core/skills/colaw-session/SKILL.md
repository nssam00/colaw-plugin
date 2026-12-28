---
name: colaw-session
description: "colaw.co.kr(코로) 로그인 세션을 확인한다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저에서는 PowerShell 5.1 UIA로 인증·미인증·만료·중복·OTP 상태를 읽기 전용으로 구분하고 기존 세션을 재사용하며(자동 로그인 금지), ego-browser CLI 환경에서는 로그인 여부·사용자·권한(고급관리자/일반사용자)·사무소·요금제·사건·고객·빠른비용·개인회생·파산 건수를 조회한다. '코로 로그인돼 있어?', 'colaw 세션 확인', '세션 만료 확인', 저장 없음 확인용 건수 비교에 쓴다."
---

# colaw-session

## 실행 환경 및 모드 분기

| 모드 | 대상 환경 | 지원 범위 | 쓰기·자동 로그인 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | `scripts/colaw-browser-login.ps1 -Mode check`로 **인증(`AUTHENTICATED`)·미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`)** 및 중복/OTP/캡차/승인창/잘못된 창·탭·출처 안전 구분 | **금지** (`submitted: false`, 저장·전송·삭제 없음) |
| **모드 2 — `ego-browser` CLI 모드** | `ego-browser`(ego lite) 설치 환경 (macOS·Windows Git Bash) | 사용자·권한·사무소·요금제·종료일·메뉴별 건수(`사건`/`고객`/`빠른비용`/`개인회생`/`개인파산`) 조회 | **금지** (읽기 전용) |

---

## 모드 1 — Windows 데스크톱 내장 브라우저

Node.js나 `ego-browser`가 없어도 스킬 폴더 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스: [session-builtin-browser.md](references/session-builtin-browser.md) — 상태·종료코드 표, 3분류 기준, 앱별 주의사항
- 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
# 모의 사전점검 (UIA 미호출)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check -DryRun

# 실제 UIA 세션 상태 점검 (입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 핵심 실행 규칙 (모드 1)

1. **인증·미인증·만료 명확 구분**:
   - `AUTHENTICATED` (`ALREADY_LOGGED_IN`, 종료코드 `0`): **기존 인증 탭을 재사용**한다. 재로그인하지 않는다.
   - `UNAUTHENTICATED` (`CHECK_NEEDS_LOGIN`, 종료코드 `0`): 미인증 상태다. 자동 로그인하지 않고, 사용자가 원할 때 `colaw-login`을 안내한다.
   - `EXPIRED` (`SESSION_EXPIRED`, 종료코드 `25`): 세션 만료(`/myPage/pleaseLoginAgain` 또는 만료 안내 문구) 상태다. 자동 로그인하지 않고 사용자 확인 후 `colaw-login`을 안내한다.
2. **안전 중단**:
   - `DUPLICATE_SESSION`(`23`), `NEED_HUMAN_OTP`(`20`), `NEED_HUMAN_CAPTCHA`(`22`), `APPROVAL_PROMPT_DETECTED`(`12`), 잘못된 창·탭·출처(`DESKTOP_LOCKED`, `WINDOW_NOT_FOREGROUND`, `TAB_NOT_SELECTED`, `UNTRUSTED_APP_PROCESS`, `PRECHECK_FAILED`, 종료코드 `10`)에서는 즉시 중단하고 창 상태를 보존한다.
   - **ChatGPT Desktop 좌측 목록(사이드바) 접힘 한계**: 사이드바가 접혀 `사이드바 보기` 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 약화나 자동 사이드바 클릭 없이 그대로 중단하며, 좌측 사이드바를 펼친 상태(`Codex` 모드 표시)에서 다시 실행한다.
   - 중복 로그인 감지는 만료보다 우선한다.
3. **답변 옆 내장 브라우저 표시**:
   - Claude Desktop은 `브라우저 패널에서 열기`, ChatGPT Desktop은 `Ctrl+Shift+B`로 가시 내장 브라우저 패널을 열어 결과 상태를 나란히 확인한다.
   - 화면 내 개인정보(주민등록번호·연락처·이메일·계좌번호 등)는 가려서 요약한다.

---

## 모드 2 — `ego-browser` CLI

```bash
"$COLAW" session          # JSON
"$COLAW" session --md     # 표
```

- 결과: `session: ok`, `user`, `grade`, `office`, `plan`, `endDate`, `members`, `point`, `credit`, `counts{사건,고객,빠른비용,개인회생,개인파산}`.
- 다른 colaw 스킬을 쓰기 전에 한 번 돌려 세션을 확인한다.
- **저장 없음 확인:** 작업 전후로 `counts`를 비교한다. 사무소 직원이 동시에 일하므로 늘어난 건이 있으면 작성자를 목록에서 확인한다(내 계정이 만든 건이 없어야 한다).

### 실행

이 스킬의 Base directory 기준 `../../bin/colaw` 가 CLI다(macOS·Linux 는 bash, Windows 는 Git Bash).

```bash
COLAW="<Base directory>/../../bin/colaw"
```

- 결과는 기본 JSON, `--md` 를 주면 마크다운 표. 사용자에게는 표로 정리해 보여 준다.
- 주민번호·연락처(끝 4자리만)·이메일은 기본 마스킹된다. `--raw` 는 사용자가 원본을 명시적으로 요청했을 때만 쓴다. 원본을 파일로 남기거나 커밋하지 않는다.
- 화면 이동(요청) 사이 3~6초를 도구가 스스로 지킨다. 반복 호출을 병렬로 돌리지 않는다.
- 처음 쓰는 기기면 `colaw-setup`(`"$COLAW" doctor`)부터.

### 멈춰야 할 때

| 종료코드 | 뜻 | 할 일 |
|---|---|---|
| 3 `COLAW_SESSION_LOST` | 세션이 끊겼다(중복 로그인·만료) | **자동으로 로그인하지 않는다.** 사용자에게 알리고 멈춘다. 사용자가 원하면 `colaw-login` |
| 4 `COLAW_DENIED` | 허용 목록 밖 경로·빈 seq(작성 폼) | 우회하지 않는다 |
| 5 `COLAW_WITH_USER` | 사용자가 ego 창을 쓰는 중(인증번호 입력 등) | 사용자가 끝냈다고 하면 같은 명령에 `--takeover` |
| 7 | ego-browser 없음 | Windows 내장 브라우저는 모드 1 사용, CLI는 `colaw-setup` |

### 금지

저장 버튼, 국세청 전송, 문자·팩스·메일 발송, 결제, 휴지통(삭제·복원), 작성 팝업 열기. 조회 도구는 화면을 클릭하지 않고 읽기만 한다.
