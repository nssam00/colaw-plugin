---
name: colaw-calc
description: "코로(colaw.co.kr) 빠른비용계산 및 각종계산을 지원한다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저에서는 검증된 G1002 발기설립 비용계산(계산 전용, 저장·전송 금지)과 명시적 요청 시 PowerShell 5.1 UIA 1회 로그인 연결을 수행하고, ego-browser CLI 환경에서는 기존 255종 빠른비용계산(14종 핵심 프리셋 + ~241종 범용 inspect/calc)·각종계산·선택적 [AI초안] 저장을 실행한다. '등기비용 계산해줘', '발기설립 비용 계산', 'G1002 견적', '취득세/채권 얼마야', '법무사 견적 뽑아줘', '근저당 비용 계산', '소장 인지·송달료 계산', '코로 각종계산', '이자 계산해줘', '코로 로그인해줘' 요청에 쓴다."
---

# colaw-calc

## 실행 환경 및 모드 분기

이 스킬은 **두 가지 실행 모드**를 제공한다. 현재 환경과 요청 업무에 맞는 모드를 선택한다.

| 모드 | 대상 환경 | 지원 범위 | 저장·전송 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | **검증 완료 업무 `G1002` 발기설립 빠른비용계산** (13개 필드 정규화·계산·항목 검산) + 명시적 요청 시 UIA 1회 로그인 연결 | **절대 금지** (`saved: false`, `submitted: false`, `printed: false`) |
| **모드 2 — `ego-browser` CLI 모드** | `ego-browser`(ego lite) 설치 환경 (macOS·Windows Git Bash) | **기존 255종 빠른비용계산**(14종 핵심 프리셋 + ~241종 범용 `inspect`/`calc`) + **각종계산**(`bond`/`interest`/`vat`/`lawsuit`/`assessed`) + §8.3 버그 방어 | 기본 저장 안 함 (`--save` 명시 시에만 `[AI초안]` 단독 초안 저장) |

---

## 모드 1 — Windows 데스크톱 내장 브라우저 (`G1002` 발기설립 전용)

Node.js나 `ego-browser`가 없어도 Claude Desktop·ChatGPT Desktop 공식 내장 브라우저와 이 스킬 폴더의 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스 (스킬 상대 경로):
  - `references/g1002-builtin-browser.md` — 13개 필드·DOM ID 매핑, 수도권 과밀억제권역 판별 표, 같은 턴 실행 절차, 4단계 산술 검산, 앱별 주의사항
  - `references/login-and-credentials.md` — `scripts/colaw-browser-login.ps1` 실행 규율, 상태·종료코드 대응, 기존 Windows 자격증명(`colaw-login:<아이디>`) 설정 방법 3가지
  - `scripts/colaw-browser-login.ps1` — Windows PowerShell 5.1 UIA 단일 프로세스 코로 로그인 스크립트

### 핵심 실행 규칙 (모드 1)

1. **기존 예제 무단 기본입력 금지**:
   - `capital`(자본금)과 본점 주소(또는 `overcrowdedArea` 과밀억제권역 여부)가 없으면 **절대 기존 예제(`examples/g1002-corp-establish.json`) 값을 기본 입력으로 채우지 않는다.** 누락된 필수 값을 먼저 사용자에게 질문한다.
   - 사용자가 "예시/더미로 테스트해줘"라고 명시 요청한 경우에만 예제 값을 사용한다.
2. **기존 세션 우선 및 명시적 1회 로그인**:
   - 먼저 내장 브라우저에서 `https://colaw.co.kr/` 인증 상태를 확인한다. 이미 로그인되어 있으면 로그인을 시도하지 않는다.
   - 미인증 상태면 **자동 로그인하지 않고 즉시 중단**해 사용자에게 알린다.
   - 사용자가 **명시적으로 로그인을 요청한 경우에만** `references/login-and-credentials.md` 절차대로 `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode login -ConfirmExplicitUserRequest`를 **정확히 1회** 실행한다.
   - **사용자 승인(Allow/Approve/허용/승인) 버튼을 대신 클릭하지 않는다.**
   - **인증 후 재개**: OTP(`NEED_HUMAN_OTP`)·캡차(`NEED_HUMAN_CAPTCHA`)로 사용자에게 넘긴 뒤 인증이 완료되면, 기존 인증 탭을 우선 재사용해 인증 여부를 재확인한 다음 `G1002` 계산을 이어서 실행한다.
3. **같은 턴 유지**:
   - ChatGPT Desktop 등에서는 턴 종료 후 내장 브라우저 탭이 닫힐 수 있으므로, `G1002` 화면 진입 → 13개 필드 입력 → `#expense-auto-calculate` 클릭 → 결과 읽기 → 산술 검산까지 **단일 턴 안에 완결**한다.
4. **결과 항목 검산 필수**:
   - 공과금 세부 항목 합계 == `#gongsumvalue`
   - 보수액 세부 항목 합계 == `#bosumvalue`
   - 부가세 `#dcsumvalue` vs 보수액의 10% (차이 시 화면 원문과 함께 경고)
   - 총합계 `#totalsumvalue` == 공과금 합계 + 보수액 합계 + 부가세
   - 법정 요율 적정성은 별도 검토 대상임을 한 줄로 명시한다.
5. **내장 경로 저장·전송 절대 금지**:
   - `#insert-expense`(저장), `#update-expense`(수정), `#save-as-expense`(복제), `#delete-expense`(삭제), `#using-expense-make-case`(사건전환), `#find-client`(고객조회), `#print-expense`·`#print-expense-imgsave`(인쇄·캡쳐), SMS·메일·팩스·에러전송·결제·eForm·전자신청을 **절대 클릭·호출하지 않는다.**
   - 보고 시 안전 플래그(`saved: false`, `submitted: false`, `printed: false`)를 함께 명시한다.
6. **미지원 업무 정확 안내**:
   - 내장 브라우저 모드에서 `G1002` 외 업무(예: `F1015` 주택 매매, `F2001` 근저당, `G3001` 임원변경, `I1001` 소장, 각종계산 등)를 요청받으면 **내장 브라우저 경로의 검증 지원 범위는 `G1002` 발기설립 계산 전용**임을 정확히 안내하고, 미검증 화면을 임의로 조작하지 않는다.
   - `ego-browser`가 설치된 환경이면 아래 모드 2(255종 CLI) 경로를 안내하고, 미설치 환경이면 `ego lite`(https://lite.ego.app/) 설치 후 CLI 모드 사용 또는 코로 웹 직접 이용을 안내한다.

---

## 모드 2 — `ego-browser` CLI (기존 255종 빠른비용계산 + 각종계산 + 선택적 `[AI초안]`)

플러그인 전체 설치 + `ego-browser` 설치 환경에서 사용한다. Base directory 기준 `../../bin/colaw-calc`가 CLI다(macOS·Git Bash).

```bash
CC="<Base directory>/../../bin/colaw-calc"
```

### 진입 분기 (문답 모드 vs 바로 실행 모드 vs 각종계산 모드)

- **경로 A — 입력 JSON이 없는 경우 (대화형 문답 수집 모드)**:
  1. 먼저 `references/intake-guide.md`를 읽는다.
  2. `$CC catalog --query <키워드> --md`로 255개 업무 중 정확한 업무 코드(`hasPreset` 여부 포함)를 찾는다.
  3. 한 번에 1~2개 주제(질문 3~5개 이하)로 필수 값을 수집하고, 주소를 받으면 즉시 `preflight`의 지역/과밀/조정대상/채권구분 및 §8.3 버그 영향을 안내한다.
  4. 요약표 확인 후 `preflight` → `session` → `calc` 순으로 실행한다.
- **경로 B — 입력 JSON 또는 직접 파라미터가 있는 경우 (바로 실행 모드)**:
  1. 14종 프리셋은 바로 `preflight` → `session` → `calc`.
  2. 나머지 ~241종 범용 화면은 먼저 `$CC inspect --code <CODE> --md`로 실제 입력 컨트롤을 확인한 뒤 `calc --code <CODE> --set ...` 또는 `fields` JSON으로 실행한다.
- **경로 C — 각종계산 유틸리티 (`util-list` / `util-inspect` / `util-calc`)**:
  - 채권매입(`bond`), 이자 평년/윤년(`interest`), 부가세 역산(`vat`), 소가(`lawsuit`), 시가표준액(`assessed`) 계산은 `$CC util-list --md` → `$CC util-inspect --tab <TAB> --md` → `$CC util-calc --tab <TAB> ...` 순으로 실행한다.

### 실행 절차

```bash
# 1. 카탈로그 확인 & 오프라인 검증 (브라우저 불필요; Node.js 또는 ego-browser nodejs)
"$CC" catalog --query "<업무명>" --md
"$CC" preflight --input /path/to/calc.json --output /tmp/prepared-calc.json --md

# 2. 코로 로그인 세션 확인 (자동 로그인 금지)
"$CC" session --md

# 3. 계산 실행 (기본: 저장 안 함)
"$CC" calc --input /tmp/prepared-calc.json --md

# 4. 사용자가 초안 저장을 명시 요청한 경우에만 --save 사용 ([AI초안] 기본 ON)
"$CC" calc --input /tmp/prepared-calc.json --save --md
```

### 핵심 규칙 (모드 2)

- **기본은 저장 안 함**: `--save` 없이 실행하면 코로 DB에 아무것도 저장하지 않고 계산 결과만 반환한다. 사용자가 저장을 명시 요청한 경우에만 `--save`를 붙이며, `[AI초안]` 접두사가 기본 ON이다(실무 확정명 요청 시에만 `--no-draft-prefix`).
- **§8.3 알려진 버그 필수 안내**:
  - `F1003`·`F1007`·`F1008`에 주택 건을 넣으면 `preflight`가 전용 주택 화면(`F1015`/`F1022`/`F1017`)으로 자동 라우팅하거나 차단한다.
  - 출력의 `colawBugWarnings`가 비어 있지 않으면 계산 금액과 함께 주의사항을 사용자에게 반드시 함께 보고한다.
- **요청 간격 3~5초 유지**: 도구가 `~/.local/state/orbit/colaw/last-call`로 간격을 지킨다. 병렬 호출 금지.
- **민감정보 보호**: 주민등록번호·연락처 등 개인정보는 채팅이나 저장소에 받지 않는다. 출력의 주민번호·전화번호·이메일은 자동 마스킹된다.

### 종료코드 및 중단 기준 (모드 2 CLI)

| 종료코드 | 코드 | 의미 및 대응 |
|---|---|---|
| `0` | - | 정상 완료 |
| `2` | `COLAW_BAD_ARG` / `COLAW_BAD_INPUT` | 인자·입력 오류 또는 주택/비주택 치명 버그 차단 |
| `3` | `COLAW_SESSION_LOST` | 코로 세션 끊김. **자동 로그인 금지** — 사용자에게 로그인 요청 후 재실행 |
| `4` | `COLAW_DENIED` | 차단 가드 위반(사건전환/고객등록/삭제/인쇄/결제/문자/메일/eForm) |
| `5` | `COLAW_WITH_USER` | 사용자가 ego 창 사용 중. 완료 후 `--takeover` |
| `7` | `COLAW_NO_EGO` | `ego-browser` 미설치 (`G1002`는 모드 1 내장 브라우저 안내) |

---

## 절대 금지 동작 (공통)

- **사건등록/전환**(`#using-expense-make-case`), **고객등록/연계**(`/clientManage/`, `#find-client`)
- **기존 내역 수정/복제/삭제**(`#update-expense`, `#save-as-expense`, `#delete-expense`)
- **실제 인쇄·캡쳐**(`#print-expense`, `#print-expense-imgsave`, `report.colaw.co.kr`)
- **SMS카드결제·문자·팩스·메일·에러전송·eForm·전자신청**
- **무단 자동 로그인**(모드 2 CLI `lib/guard.mjs`는 로그인 경로를 항상 차단하며, 모드 1에서도 사용자의 명시적 요청 없이 `scripts/colaw-browser-login.ps1 -Mode login`을 실행하지 않는다)
- **자격증명 노출**(아이디·비밀번호·원문을 출력·인자·로그·클립보드·채팅·AI 컨텍스트·스크립트 파일·HTTP로 전달 금지)
