---
name: colaw-corp-change
description: "주식회사 변경등기(임원 중임·취임·퇴임·대표권변경, 본점이전 관내·관외, 상호변경, 목적변경) 사안을 사전 검증(preflight)하고, 의사록·첨부서면 체크리스트 및 colaw-calc G3001/G2001/G2002/G3003/G3004/G5001 비용 연계 페이로드를 생성하며, colaw.co.kr 변경등기 6단계 위저드(popupChangeRegistFoundation) 초안을 준비한다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저에서는 colaw-officers 검토 결과와 대상 법인·임원·일자를 3축 대조해 불일치를 차단하고 검토 결과와 초안을 병렬로 표시한 뒤 저장 직전에 안전 중단한다."
---

# colaw-change-officer

## 실행 환경 및 모드 분기

| 모드 | 대상 환경 | 지원 범위 | 저장·위험 동작·자동 로그인 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | 기존 세션 확인(`scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`), **`colaw-officers` 검토 결과 → 변경등기 초안 3축 대조 및 불일치 차단**, 기존 `preflight` 검증, **6탭 초안 미리보기 및 검토 결과 병렬 표시**, **저장 직전 중단(`STOP_BEFORE_SAVE`)** | **절대 금지** (`draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `submitted: false`, `printed: false`, `caseLinked: false`, `clientRegistered: false`, `deleted: false`, `eformSubmitted: false`, `paidCharged: false`, `ntsSent: false`, `sentMessage: false`, `autoLoggedIn: false`) |
| **모드 2 — 기존 `ego-browser` CLI 모드** | macOS·Windows Git Bash (`node` 또는 `ego-browser nodejs`) | `catalog`, `preflight`, `validate`, `cost-payload`, `draft`, `ledger`, `session`, `inspect`, `create` | `--save` 미지정 시 저장 차단; eForm·결제·국세청·삭제·인쇄·전송·고객등록·자동 로그인 금지 |

---

## 모드 1 — Windows 데스크톱 내장 브라우저 (검토 연계 · 불일치 차단 · 저장 직전 중단)

Node.js나 `ego-browser`가 없어도 스킬 폴더 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스: [change-builtin-browser.md](references/change-builtin-browser.md) — 세션 확인, 3축 대조·불일치 차단 코드, 저장 직전 중단 경계, 실코로 1탭 저장 의존성 한계, 병렬 보기, 신뢰 출처(`https://colaw.co.kr/`) vs 합성(`127.0.0.1:18740`) 경계
- 문답 체크리스트: [intake-guide.md](references/intake-guide.md)
- 공통 인증 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
# 실제 UIA 세션 확인 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 핵심 실행 규칙 (모드 1)

1. **기존 세션 우선 · 자동 로그인 금지**: `AUTHENTICATED`면 기존 인증 탭을 재사용한다. 미인증·만료(`SESSION_EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`20`)·캡차(`22`)·승인창(`12`)·잘못된 창/출처(`10`)에서는 즉시 중단한다. ChatGPT 좌측 사이드바 접힘 시 `TAB_NOT_SELECTED`(`10`)로 안전 중단된다.
2. **3축 대조 및 불일치 차단 (fail-closed)**: `colaw-officers` 검토 결과의 인계 금지(`handoffAllowed: false`), 대조 근거 부재(사무소/법인 식별자 또는 검토 만료일 누락), 동일 성명·직위 상충 중복 행(순서 무관), 불일치·말소 임원·미해소 충돌이 있으면 `status: "MISMATCH_BLOCKED"`로 즉시 차단한다(정상 중임·신규 취임·동일인 겸직은 보존).
3. **저장 직전 중단 (`STOP_BEFORE_SAVE`)**: 별도 사용자 승인 전에는 6탭 저장 버튼(`#btn-ins`, `#btn-upt`, `#btn-save`, `#save-change`, `#insert-change`, `#btn_Ins`, `#btn_Upt`)과 저장 경로(`popupInsertChangeRegist*`/`popupUpdateChangeRegist*`/`ajaxInsertChangeRegist*`/`ajaxUpdateChangeRegist*`)를 절대 호출하지 않는다. 실코로는 1탭 저장 전까지 2~6탭이 비활성이므로 1탭 저장 직전에 중단하고 검토 결과와 6탭 전체 미리보기를 좌측 답변에 병렬 제시한다(병렬 화면·저장 트랩 403 검증은 `http://127.0.0.1:18740`).
4. **자연어·버튼·중첩 파라미터 차단 및 `rawVal` 비노출**: `"초안을 저장해"`, `"임시 저장"`, `"저장은 하지 말고 출력해줘"`, `"저장한 뒤 인쇄해 주세요"`, `"출력"`, `"전체 출력"`, 최상위 `options`·금지 키·중첩 파라미터를 일관 차단하며 오류 사유에 원문 입력값을 노출하지 않는다. `"저장하지 말고 미리보기만 보여줘"`와 읽기 전용 `"변경등기 열람/출력"` 목록 열기는 허용한다.
5. **신뢰 출처 경계**: 공통 인증 스크립트의 신뢰 출처 게이트는 실제 `https://colaw.co.kr/`에만 적용한다.

---

## 모드 2 — 기존 `ego-browser` CLI

## 진입 분기 (문답 모드 vs JSON 바로 실행 모드)

Base directory 기준 `../../bin/colaw-change`가 CLI다(macOS·Git Bash).

```bash
CCHG="<Base directory>/../../bin/colaw-change"
```

- **경로 A — 입력 JSON이 없는 경우 (대화형 문답 수집 모드)**:
  1. 먼저 `references/intake-guide.md`를 읽는다.
  2. 한 번에 1~2개 주제(질문 3~5개 이하)로 등기사유(임원·본점이전·상호·목적)·법인 체제(자본금 10억 기준)·변경 상세·의결기관/일정 정보를 수집한다.
  3. 민감정보(주민등록번호·개인 주소·연락처)는 대화에 받지 않고 `~/.local/state/orbit/colaw-change/<case>.json`(`0700`/`0600`) 로컬 보안 파일 분리 규약을 따른다.
  4. 요약표 확인 후 `preflight` → `cost-payload` → `draft` (또는 `--save` 포함 `create`) 순으로 실행한다.
- **경로 B — 정형 JSON 또는 3주(`colaw-case`)·4주(`colaw-officers`) 출력 JSON이 있는 경우 (바로 실행 모드)**:
  1. `preflight`로 필수 항목, 사무소/타 법인 혼입, 자본금 10억 체제·의결기관, 관내/관외 본점이전 관할·과밀 3배 중과, 상호 법인표기/목적 인허가 키워드, 특별결의 1/3 정족수, 대표이사/사내이사 임기, 중임 가능일, 상법 2주 등기기한, 중복 여부를 검증한다.
  2. `cost-payload`로 1주차 `colaw-calc` 비용 연계 입력(`G3001`/`G2001`/`G2002`/`G3003`/`G3004`/`G5001`)을 확인하고, `draft`로 오프라인 `[AI초안]` 원장 기록 및 `NSM-15276` 연계 출력을 생성한다.
  3. 실화면 입력 시 `session` → `inspect` → `create`(dry-run) → `create --save` 순으로 실행한다.

## 실행 절차

```bash
# 1. 변경등기 사유 카탈로그 조회 (오프라인)
"$CCHG" catalog --md

# 2. 3주(colaw-case) / 4주(colaw-officers) 연계 포함 사전 검증 (오프라인)
"$CCHG" preflight --input /path/to/change.json --output /tmp/prepared-change.json --md
"$CCHG" preflight --case-input /path/to/case.json --officers-input /path/to/officers.json --input /path/to/supplement.json --md

# 3. 1주차 colaw-calc G3001 비용 연계 페이로드 & 오프라인 초안 원장 기록
"$CCHG" cost-payload --input /tmp/prepared-change.json --cost-output /tmp/g3001-input.json --md
"$CCHG" draft --input /tmp/prepared-change.json --md

# 4. 코로 세션 확인 및 위저드 입력 (실화면 검증용)
"$CCHG" session --md
"$CCHG" inspect --tab foundation --md
"$CCHG" create --input /tmp/prepared-change.json --md          # dry-run (저장 안 함)
"$CCHG" create --input /tmp/prepared-change.json --save --md   # [AI초안] 6단계 위저드 임시저장
```

## 핵심 규칙

- **`[AI초안]` 기본 ON**: 건명 앞에 `[AI초안]`을 자동으로 붙인다(`--no-draft-prefix`로 해제).
- **합성 미리보기 범위 및 9주차 저장 전면 차단 (`WEEK9_SAVE_BLOCKED`)**:
  - 9주차 등기사유(`head_office_transfer`, `firm_name_change`, `purpose_change`)는 **단독·복합(`officer_change` 혼합 포함) 모두** 오프라인 검증·비용 연계·미리보기(`STOP_BEFORE_SAVE`)·dry-run까지만 지원한다.
  - `create --save`는 브라우저를 열기 전에 종료코드 `4`(`WEEK9_SAVE_BLOCKED`, `browserOpened: false`)로 거부되며, `runChangeWizard(..., { allowSave: true })` 직접 호출 및 중간 재개(`fromStep`·`resumeCheckpoint`)도 첫 동작 전에 차단된다.
  - 기존 임원변경(`officer_change`) 단독 CLI `--save`는 유지되지만, 탭 내 미매칭 후보 셀렉터(`unmatchedFields`)가 1건이라도 있으면 저장을 차단한다(`UNMATCHED_FIELDS_SAVE_BLOCKED`).
- **기본은 dry-run + 미확정 필드 누락 명시**: `create`는 `--save` 없이 실행하면 저장 경로·버튼을 호출하지 않으며, 오프라인 후보 셀렉터(`candidate_unverified_offline`) 기준 누락된 필드를 `unmatchedFieldKeys` 및 `dryRunNotice`에 명시한다.
- **사무소·법인 격리 및 중단 재개**: `officeId`·`corpKey`·`idempotencyKey`로 혼입과 중복 생성을 차단하며, 원장의 `resumeCheckpoint`로 중단된 탭(`--from-step`)부터 재개한다(9주차 저장 재개는 차단).
- **요청 간격 3~5초 유지**: `~/.local/state/orbit/colaw/last-call`로 간격을 지킨다. 병렬 호출 금지.
- **개인정보 보호**: 출력 JSON/Markdown에서 주민번호·전화번호·이메일·계좌번호는 자동 마스킹된다.
- **실험 데이터 정리법**: 합성 검증 후 `rm -f ~/.local/state/orbit/colaw-change/ledger-OFFICE-SYNTH-*.json` 및 임시 JSON/분리 입력 파일(`/tmp/*.json`, `~/.local/state/orbit/colaw-change/<case>.json`)을 삭제한다. 추후 실화면 검증으로 만든 `[AI초안]` 건은 코로 `서식작성 > 변경등기`에서 담당자가 수동 삭제 후 `휴지통 > 변경등기`에서 정리한다(자동 삭제 금지).

## 종료코드 및 중단 기준

| 종료코드 | 코드 | 의미 및 대응 |
|---|---|---|
| `0` | - | 정상 완료 |
| `2` | `COLAW_BAD_ARG` / `COLAW_BAD_INPUT` | 인자 오류, 필수 필드 누락, 체제·의결기관·임기·2주 기한 충돌 |
| `3` | `COLAW_SESSION_LOST` | 코로 세션 끊김. **자동 로그인 금지** — 사용자에게 로그인 요청 후 재실행 |
| `4` | `COLAW_DENIED` | 안전 가드 위반(eForm/결제/국세청/삭제/인쇄/전송/고객등록) 또는 사무소·법인 혼입 차단 |
| `5` | `COLAW_WITH_USER` | 사용자가 ego 창 사용 중. 완료 후 `--takeover` |
| `7` | `COLAW_NO_EGO` | `ego-browser` 미설치 |

## 절대 금지 동작

- **인터넷등기소 eForm 연동·전자신청 제출·전자서명**(`eFormManage`, `eform`, `efiling`, `iros`)
- **결제·CMS·세금납부·국세청 전송·세금계산서·현금영수증**
- **삭제·사건연계 무단쓰기·고객 무단등록·유료발급·실제 인쇄·문자/팩스/메일/알림톡 발송·자동 로그인**
