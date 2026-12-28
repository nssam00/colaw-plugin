---
name: colaw-corp-officer
description: "코로(colaw.co.kr) 임원임기만료 화면(clientManage/clientBoardMembersList) 읽기 전용 조회 및 법인등기부 분석 JSON(colaw-registry v1.0.0) 대조로 이번 달 만기 대상·법정 등기기한(2주)·상법상 과태료 위험 목록과 의뢰인 안내문 초안을 생성한다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저에서는 기존 세션을 확인하고 대상 법인·임원·일자 충돌을 차단한 채 colaw-change 변경등기 초안으로 안전하게 연결한다. '이번 달 임원 만기 목록 뽑아줘', '임원 임기만료 대조해줘', '임원 중임 대상 확인해줘', '만기 안내문 초안 써줘', '과태료 위험 임원 확인', '임원 검토해서 변경등기 초안 준비해줘' 요청에 쓴다."
---

# colaw-officers

## 실행 환경 및 모드 분기

| 모드 | 대상 환경 | 지원 범위 | 발송·저장·쓰기·자동 로그인 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | 기존 세션 확인(`scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`), `/clientManage/clientBoardMembersList` 읽기 전용 검토, 법인·임원·일자 대조 및 충돌 차단, 안내문 초안 생성, **`colaw-change-officer` 변경등기 초안 연계 및 병렬 보기** | **절대 금지** (`readOnly: true`, `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `written: false`, `sentMessage: false`, `printed: false`, `deleted: false`, `caseLinked: false`, `clientRegistered: false`, `paidCharged: false`, `eformSubmitted: false`, `autoLoggedIn: false`) |
| **모드 2 — 기존 `ego-browser` CLI 모드** | macOS·Windows Git Bash (`node` 또는 `ego-browser nodejs`) | `preflight`, `reconcile`, `validate`, `notice`, `session`, `fetch-list`, `fetch-calendar` | 알림톡·문자·메일·팩스 발송 및 실데이터 쓰기·인쇄·결제·자동 로그인 금지 |

---

## 모드 1 — Windows 데스크톱 내장 브라우저 (읽기 전용 검토 · 변경등기 연계)

Node.js나 `ego-browser`가 없어도 스킬 폴더 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스: [officers-builtin-browser.md](references/officers-builtin-browser.md) — 세션 확인, 허용 읽기 범위 vs 하드 차단, 불일치·충돌 차단 코드, `colaw-change-officer` 연계 및 병렬 보기, 신뢰 출처(`https://colaw.co.kr/`) vs 합성(`127.0.0.1:18740`) 경계
- 문답 체크리스트: [intake-guide.md](references/intake-guide.md)
- 공통 인증 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
# 실제 UIA 세션 확인 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 핵심 실행 규칙 (모드 1)

1. **기존 세션 우선 · 자동 로그인 금지**: `AUTHENTICATED`면 기존 인증 탭을 재사용한다. 미인증·만료(`SESSION_EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`20`)·캡차(`22`)·승인창(`12`)·잘못된 창/출처(`10`)에서는 즉시 중단한다. ChatGPT 좌측 사이드바 접힘 시 `TAB_NOT_SELECTED`(`10`)로 안전 중단된다.
2. **읽기 전용 검토 · 발송/쓰기 전면 차단**: `/clientManage/clientBoardMembersList` 목록·캘린더만 읽는다. 알림톡·문자·메일·팩스 발송, 자동등록·미등록 분석 가져오기·등기부로 갱신·임기 쓰기·고객등록, 라벨/안내문 출력, 삭제, 결제·유료발급, eForm을 모두 차단한다.
3. **법인·임원·일자 대조 및 충돌 차단**: 사무소/법인 혼입, 코로-등기부 만료일 불일치, 말소 임원 재유입, 대표이사-사내이사 임기 충돌, 일자 누락, 동일 성명·직위의 상충 중복 행(`CONFLICTING_DUPLICATE_OFFICER_ROW`, 순서 무관 차단)이 있으면 `handoffAllowed: false`로 `colaw-change-officer` 연계를 차단한다(동일인 겸직은 서로 다른 직위로 정상 보존).
4. **병렬 보기 및 안전 메타**: 좌측 대화 답변(검토 요약표·충돌 내역·안내문 초안·연계 상태·안전 메타)과 우측 내장 브라우저 가시 패널(`브라우저 패널에서 열기` / `Ctrl+Shift+B`)을 나란히 표시한다.
5. **신뢰 출처 경계**: 공통 인증 스크립트의 신뢰 출처 게이트는 실제 `https://colaw.co.kr/`에만 적용한다. 자연어 발송·쓰기·저장·출력 요청, 공백 포함 버튼, 최상위 `options`·중첩 파라미터를 차단하고 오류 사유에 원문 입력값(`rawVal`)을 노출하지 않는다.

---

## 모드 2 — 기존 `ego-browser` CLI

## 진입 분기 (문답 모드 vs 바로 실행 모드)

Base directory 기준 `../../bin/colaw-officers`가 CLI다(macOS·Git Bash).

```bash
CO="<Base directory>/../../bin/colaw-officers"
```

- **경로 A — 입력 JSON이 없는 경우 (대화형 문답 수집 모드)**:
  1. 먼저 `references/intake-guide.md`를 읽는다.
  2. 한 번에 1~2개 주제(질문 3~5개 이하)로 `officeId`·대상 법인(`corpRegNo` 또는 `companyName`)·기준일(`asOfDate`)·결산월(`fiscalMonth`)·정관 임기 단축 여부를 확인한다.
  3. 필요 시 코로 세션 확인(`session`) → 읽기 전용 목록 조회(`fetch-list`)로 데이터를 확보하거나 등기부 분석 JSON(`colaw-registry`)과 함께 요약표 확인 후 `preflight` → `reconcile` → `notice` 순으로 실행한다.
- **경로 B — 입력 JSON이 있는 경우 (바로 실행 모드)**:
  1. `"$CO" preflight --input /path/to/input.json --md`로 스키마·사무소/법인 격리·입력값 이상 여부를 오프라인 검증한다.
  2. `"$CO" reconcile --input /path/to/input.json --output /tmp/reconciled.json --md`로 대조 결과 및 `NSM-14106`·`NSM-15276` 연계 JSON을 생성한다.
  3. `"$CO" notice --input /tmp/reconciled.json --md`로 의뢰인 안내문 초안을 생성한다.

## 실행 절차

```bash
# 1. 오프라인 사전 검증 (브라우저 불필요)
"$CO" preflight --input /path/to/bundle.json --md

# 2. 대조 실행 (코로 임기목록 + 등기부 v1.0.0 JSON)
"$CO" reconcile --colaw /path/to/colaw.json --registry /path/to/registry.json --office-id office_01 --as-of 2026-12-15 --output /tmp/reconciled.json --md

# 3. 정형 스키마 검증 (schemaVersion 1.0.0)
"$CO" validate --input /tmp/reconciled.json --md

# 4. 의뢰인용 만기 안내문 초안 생성 (발송은 코드 레벨에서 전면 차단)
"$CO" notice --input /tmp/reconciled.json --md

# 5. (선택) 코로 실화면 읽기 전용 조회 (사용자 로그인 완료 상태에서만)
"$CO" session --md
"$CO" fetch-list --month 2026-12 --office-id office_01 --output /tmp/colaw-list.json --md
```

## 핵심 규칙

- **알림톡·문자·메일·팩스 발송 절대 금지**: `notice`는 검토용 초안(Markdown/Text)만 생성하며, 코드 레벨 가드(`MESSAGING_SEND_ENABLED = false`)로 모든 외부 발송 경로를 차단한다.
- **읽기 전용 및 쓰기·결제 차단**: `clientBoardMembersList`에서 자동등록·미등록 분석 가져오기·등기부로 갱신·임기 쓰기·삭제·라벨/안내문 인쇄 실행·결제·eForm·자동 로그인은 전면 차단된다.
- **사무소·법인 간 혼입 차단**: `officeId`가 다르면 즉시 거부(`COLAW_DENIED`)하며, 다른 법인(`corpKey`/`corpRegNo`) 행이 섞이면 자동 격리 제외한다.
- **재실행 중복 방지**: 동일 `officeId`·`corpKey`·기준일·임원 스냅샷으로 재실행하면 `idempotencyKey`로 중복 실행(`isDuplicateRun: true`, `duplicateNoticeSuppressed: true`)을 탐지한다.
- **요청 간격 3~5초 유지**: 온라인 조회는 `~/.local/state/orbit/colaw/last-call`로 간격을 지킨다. 병렬 호출 금지.
- **민감정보 보호**: 자연인 주민등록번호·연락처·이메일은 출력에서 자동 마스킹되며, 법인등록번호·등기번호·`corpKey`·`officeId`만 보존된다.

## 종료코드

| 종료코드 | 코드 | 의미 및 대응 |
|---|---|---|
| `0` | - | 정상 완료 |
| `2` | `COLAW_BAD_ARG` / `COLAW_BAD_INPUT` | 인자·입력 JSON 오류 또는 `officeId`/`corpKey` 누락 |
| `3` | `COLAW_SESSION_LOST` | 코로 세션 끊김. **자동 로그인 금지** — 사용자에게 직접 로그인 요청 후 재실행 |
| `4` | `COLAW_DENIED` | 발송·쓰기·인쇄·유료 가드 위반 또는 타 사무소·타 법인 혼입 차단 |
| `5` | `COLAW_WITH_USER` | 사용자가 ego 창 사용 중. 완료 후 `--takeover` |
| `7` | `COLAW_NO_EGO` | `node` 또는 `ego-browser` 미설치 |
