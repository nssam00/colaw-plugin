---
name: colaw-case-register
description: "상담 메모·의뢰인 정보를 정규화·검증(preflight)하고 colaw.co.kr(코로) 사건정보 팝업(popupCaseInfo)의 사건·의뢰인·담당 칸을 채워 [AI초안] 사건으로 등록한다. 임원 중임(NSM-14106·NSM-15276 연계), 부동산등기, 민사소송 사건 등록 및 중복·타법인·사무소 혼입 차단 요청에 쓴다."
---

# colaw-case-register

## 실행 환경 및 모드 분기

| 모드 | 대상 환경 | 지원 범위 | 등록·저장·위험 동작·자동 로그인 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | 기존 세션 확인(`scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`), 상담 메모 정규화·누락 질문, **중복·타법인·사무소 혼입 fail-closed 차단**, **`popupCaseInfo` 반영 미리보기 및 내장 브라우저 병렬 표시**, **실제 등록·저장 직전 중단(`STOP_BEFORE_SAVE`)** | **절대 금지** (`draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `registered: false`, `updated: false`, `copied: false`, `submitted: false`, `printed: false`, `deleted: false`, `clientRegistered: false`, `paidIssued: false`, `eformSubmitted: false`, `paidCharged: false`, `ntsSent: false`, `sentMessage: false`, `autoLoggedIn: false`) |
| **모드 2 — 기존 `ego-browser` CLI 모드** | macOS·Windows Git Bash (`node` 또는 `ego-browser nodejs`) | `catalog`, `parse`, `validate`, `preflight`, `draft`, `ledger`, `session`, `inspect`, `create` | 수정·타사건복제·삭제·실제인쇄·고객등록·유료발급·전송·결제·국세청·eForm·자동 로그인 금지 |

---

## 모드 1 — Windows 데스크톱 내장 브라우저 (실제 등록·저장 전 중단)

Node.js나 `ego-browser`가 없어도 스킬 폴더 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스: [case-register-builtin-browser.md](references/case-register-builtin-browser.md) — 세션 확인, 격리·중복 차단 코드표, 저장 직전 중단 경계, `popupCaseInfo` 후보 셀렉터 미확정 한계, 병렬 보기, 신뢰 출처(`https://colaw.co.kr/`) vs 합성(`127.0.0.1:18741`) 경계
- 문답 체크리스트: [intake-guide.md](references/intake-guide.md)
- 공통 인증 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
# 실제 UIA 세션 확인 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 핵심 실행 규칙 (모드 1)

1. **기존 세션 우선 · 자동 로그인 금지**: `AUTHENTICATED`면 기존 인증 탭을 재사용한다. 미인증·만료(`SESSION_EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`20`)·캡차(`22`)·승인창(`12`)·잘못된 창/출처(`10`)에서는 즉시 중단한다. ChatGPT 좌측 사이드바 접힘 시 `TAB_NOT_SELECTED`(`10`)로 안전 중단된다.
2. **fail-closed 격리·중복·일정 충돌 차단**: 사무소(`officeId`·정규화 전 원문 vs `officeIdOverride`/세션 충돌·세션 누락 `SESSION_OFFICE_MISSING`·메모 복수 사무소)·타 법인(`corpKey`·`corpKeyOverride` 충돌·상호·메모/텍스트 식별자 혼입·복수 상호)·기존 사건/원장 식별 근거 누락/상충/잘못된 컨테이너(`existingCases`·`ledgerRecords` 비배열·`null`·`officeId`/법인 식별 누락·신호 상충)·중복(`idempotencyKey`·동일 사건·동일 임원 이벤트)·임기/2주 등기기한 충돌을 하나라도 감지하면 즉시 차단한다.
3. **실제 등록·저장 직전 중단 (`STOP_BEFORE_SAVE`)**: 별도 사용자 승인 전에는 저장/등록 버튼(`#insert-case`, `#save-case`, `#btn-case-save`, `#btn-ins`, `#btn_Ins`, `#btn-save`)과 저장 경로(`popupCaseInfoInsert`, `ajaxInsertCaseInfo`)를 절대 호출하지 않는다. 좌측 반영 미리보기 표와 우측 가시 패널(Claude `브라우저 패널에서 열기` / ChatGPT `Ctrl+Shift+B`)을 병렬 표시한다(합성 병렬·트랩 403 검증은 `http://127.0.0.1:18741`).
4. **자연어·명시 `action`·`options` 일관 차단 & `rawVal` 비노출**: `"바로 저장"`, `"실제 등록해줘"`, `"임시 저장"`, `"전체 출력"`, `"출력"` 및 `{ options: { autoSave: true } }` 등 위험 파라미터를 차단하되 오류에 원문 입력값(`rawVal`)을 노출하지 않는다. `"실제 등록하지 말고 미리보기만 보여줘"` 같은 부정 제한 미리보기는 허용한다.

---

## 모드 2 — 기존 `ego-browser` CLI

## 진입 분기 (문답 모드 vs 상담 메모/JSON 바로 실행 모드)

Base directory 기준 `../../bin/colaw-case`가 CLI다(macOS·Git Bash).

```bash
CCASE="<Base directory>/../../bin/colaw-case"
```

- **경로 A — 입력 JSON 또는 정리된 상담 메모가 없는 경우 (대화형 문답 수집 모드)**:
  1. 먼저 `references/intake-guide.md`를 읽는다.
  2. 한 번에 1~2개 주제(질문 3~5개 이하)로 사건분류·핵심 일정·의뢰인·담당 정보를 수집한다.
  3. 민감정보(주민등록번호·개인 연락처 등)는 대화에 받지 않고 `~/.local/state/orbit/colaw-case/<case>.json`(`0700`/`0600`) 로컬 보안 파일 분리 규약을 따른다.
  4. 요약표 확인 후 `preflight` → `draft` (또는 `--save` 포함 `create`) 순으로 실행한다.
- **경로 B — 상담 메모 파일(`.txt`/`.md`) 또는 정형 JSON이 있는 경우 (바로 실행 모드)**:
  1. 텍스트 메모는 `parse`로 구조화한 뒤 `preflight`로 필수 항목·사무소/타 법인 혼입·임기/일정 충돌·중복 여부를 검증한다.
  2. 오프라인 `[AI초안]` 패키지·원장 기록은 `draft`, 코로 실화면 입력은 `session` → `inspect` → `create` 순으로 실행한다.

## 실행 절차

```bash
# 1. 카탈로그 확인 (오프라인)
"$CCASE" catalog --query "임원변경" --md

# 2. 비정형 상담 메모 파싱 & 사전 검증 (오프라인)
"$CCASE" parse --input /path/to/memo.txt --office-id OFFICE-A --output /tmp/parsed-case.json --md
"$CCASE" preflight --input /tmp/parsed-case.json --output /tmp/prepared-case.json --md
"$CCASE" draft --input /tmp/prepared-case.json --md

# 3. 코로 로그인 세션 확인 (자동 로그인 금지)
"$CCASE" session --md

# 4. 실화면 입력 (기본 dry-run: 저장 버튼 클릭 안 함)
"$CCASE" create --input /tmp/prepared-case.json --md

# 5. 사용자가 명시적으로 코로 저장을 요청한 경우에만 --save 사용 ([AI초안] 기본 ON)
"$CCASE" create --input /tmp/prepared-case.json --save --md
```

## 핵심 규칙

- **`[AI초안]` 기본 ON**: 사건명 앞에 `[AI초안]`을 자동으로 붙인다. 사용자가 실무 확정 사건명을 명시 요청한 경우에만 `--no-draft-prefix`를 쓴다.
- **기본은 dry-run**: `create`는 `--save` 없이 실행하면 저장 버튼을 누르지 않고 입력까지만 수행한다(가드 차단).
- **사무소·법인 격리 및 중복 방지**: `officeId`·`corpKey`·`idempotencyKey`로 타 사무소/타 법인 혼입과 동일 사건 중복 생성을 차단한다.
- **요청 간격 3~5초 유지**: 도구가 `~/.local/state/orbit/colaw/last-call`로 간격을 지킨다. 병렬 호출 금지.
- **개인정보 보호**: 출력 JSON/Markdown에서 주민번호·전화번호·이메일·계좌번호는 자동 마스킹된다.

## 종료코드 및 중단 기준

| 종료코드 | 코드 | 의미 및 대응 |
|---|---|---|
| `0` | - | 정상 완료 |
| `2` | `COLAW_BAD_ARG` / `COLAW_BAD_INPUT` | 인자 오류, 필수 필드 누락, 임기·일정·등기기한 충돌 |
| `3` | `COLAW_SESSION_LOST` | 코로 세션 끊김. **자동 로그인 금지** — 사용자에게 로그인 요청 후 재실행 |
| `4` | `COLAW_DENIED` | 안전 가드 위반(삭제/복제/인쇄/전송/결제/국세청/eForm/고객등록) 또는 사무소·법인 혼입 차단 |
| `5` | `COLAW_WITH_USER` | 사용자가 ego 창 사용 중. 완료 후 `--takeover` |
| `7` | `COLAW_NO_EGO` | `ego-browser` 미설치 |

## 절대 금지 동작

- **삭제·타사건복제·기존사건수정·이월**(`#delete-case`, `#save-as-case`, `#update-case`)
- **고객 무단등록·연계·AI사업자분석·유료발급**(`/clientManage/`, `#find-client`, `autoIssuance`)
- **실제 인쇄·캡쳐·SMS·팩스·메일·쪽지·알람·에러전송**
- **결제·CMS·국세청 전송·세금계산서·현금영수증·eForm·전자서명·자동 로그인**
