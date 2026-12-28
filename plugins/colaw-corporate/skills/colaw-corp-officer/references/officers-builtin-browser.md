# Windows 내장 브라우저 `colaw-officers` 임원 임기만료 검토 및 변경등기 연계 절차

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 공식 내장 브라우저에서 코로 임원임기만료 화면(`/clientManage/clientBoardMembersList`)과 법인등기부 분석 JSON(`colaw-registry` v1.0.0)을 **읽기 전용**으로 대조하고, **대상 법인·임원·일자 충돌을 차단한 채 `colaw-change-officer` 변경등기 초안으로 연결**하는 절차다.

> **절대 원칙**
> - **기존 세션 우선**: `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`로 세션 상태를 먼저 확인한다. `AUTHENTICATED`면 기존 인증 탭을 재사용한다.
> - **자동 로그인 금지**: 미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`NEED_HUMAN_OTP`, `20`)·캡차(`NEED_HUMAN_CAPTCHA`, `22`)·승인창(`APPROVAL_PROMPT_DETECTED`, `12`)·잘못된 창/출처(`10`) 시 즉시 중단한다.
> - **발송·쓰기·인쇄 전면 차단**: 알림톡·문자·메일·팩스 발송(`MESSAGING_SEND_ENABLED = false`), 자동등록·미등록 분석 가져오기·등기부로 갱신·임기 쓰기·고객등록(`OFFICER_WRITE_ENABLED = false`), 라벨·안내문 인쇄(`PRINT_EXEC_ENABLED = false`), 삭제, 결제·유료발급, eForm·전자신청, 자동 로그인을 모두 차단한다.
> - **저장 금지 (`STOP_BEFORE_SAVE`)**: 검토 단계와 후속 변경등기 초안 연결 단계 모두 별도 사용자 승인 전 어떤 저장·쓰기·발송 동작도 수행하지 않는다.
> - **민감정보 분리 및 마스킹**: 자연인 주민등록번호·연락처·이메일은 출력에서 자동 마스킹(`******-*******`, `***-****-XXXX`, `a***@domain`)된다. 시연·검수·MP4/PNG 촬영에서는 합성 데이터만 사용한다.
> - **승인창 대신 클릭 금지**: `Allow`, `Approve`, `허용`, `승인`, `항상 허용`, `관리자 액세스 없이 계속` 버튼이 보이면 즉시 중단한다.

---

## 1. 사전 세션 확인 및 안전 중단

```powershell
# 모의 사전점검 (UIA 미호출)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App claude -Mode check -DryRun

# 실제 UIA 세션 확인 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

| 상태 / 종료코드 | 대응 |
|---|---|
| `AUTHENTICATED` / `0` | 기존 인증 탭 재사용 후 `/clientManage/clientBoardMembersList` 읽기 전용 조회 |
| `UNAUTHENTICATED` / `0` (또는 `CONTROLS_OUTSIDE_VIEWPORT` / `10`) | 자동 로그인 금지, 명시 요청 시 `colaw-login` 안내 |
| `EXPIRED` (`SESSION_EXPIRED`) / `25` | 세션 만료. 자동 로그인 금지, 사용자 확인 후 `colaw-login` 안내 |
| `DUPLICATE_SESSION` / `23` | 중복 로그인 경고(만료보다 우선). 즉시 중단, 창 보존 |
| `NEED_HUMAN_OTP` / `20`, `NEED_HUMAN_CAPTCHA` / `22` | 즉시 중단, 사용자 직접 인증 후 재확인 |
| `APPROVAL_PROMPT_DETECTED` / `12` | 대신 클릭 금지, 사용자 확인 대기 |
| `DESKTOP_LOCKED`·`WINDOW_NOT_FOREGROUND`·`TAB_NOT_SELECTED`·`PRECHECK_FAILED` / `10` | 창·탭·주소창 조건을 바로잡은 뒤 재확인 |

- **ChatGPT Desktop 목록(사이드바) 접힘 한계 (`TAB_NOT_SELECTED`)**: 좌측 사이드바가 접힌 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 검증을 약화하지 않고 안전 중단을 유지하며, 사용자가 사이드바를 펼친 상태에서 재실행한다.

---

## 2. 허용 읽기 전용 범위 vs 하드 차단

| 구분 | 경로 / 셀렉터 / 동작 | 처리 |
|---|---|---|
| **허용 (읽기 전용)** | `/`, `/myPage/ajaxMyLoginInfoView`, `/clientManage/clientBoardMembersList`, `/clientManage/ajaxClientBoardMembersList`, `/clientManage/ajaxClientBoardMembersCalendar`, `/boardManage/boardSummary` | 허용 (쓰기·발송 없음) |
| **차단 (발송: `COLAW_DENIED`)** | `alimtalk`, `kakao`, `sms`, `mms`, `lms`, `fax`, `mail`, `email`, `notify`, `boardMembersAlim`, `termAlim` | 전면 차단 |
| **차단 (쓰기·저장: `SAVE_APPROVAL_REQUIRED` / `COLAW_DENIED`)** | `autoRegist`, `importAnalysis`, `renewFromRegistry`, `boardMembersInsert/Update/Save/Write/Sync`, `ajaxRegistryTermWatchAdd`, `clientRegist`, `#btn-ins`, `#btn-upt`, `임시 저장`, `등기부로 갱신` | 별도 승인 전 전면 차단 |
| **차단 (인쇄·삭제·결제·eForm·인증: `COLAW_DENIED`)** | `labelPrint`, `noticePrint`, `#all_print`, `#select_print`, `report.colaw.co.kr`, `전체 출력`, `출력`, `라벨 출력`, `안내문 출력`, 삭제, 결제·유료발급, eForm·전자신청, `/login`, `#pwd` | 전면 차단 |

- **자연어 · 명시 동작 · 공백 포함 버튼 · 최상위 `options`/중첩 파라미터 일관 차단 및 `rawVal` 비노출**:
  - `"알림톡 보내줘"`, `"문자로 발송해"`, `"발송은 하지 말고 등기부로 갱신해줘"`, `"임시 저장"`, `"라벨 출력"`, `"안내문 출력"`, `"출력"`, `"삭제해줘"` 등을 차단한다.
  - 명시 `action`, 최상위 `options`(`{ options: { send: true } }`, `{ options: { autoSave: true } }`), 최상위 금지 키(`{ autoSave: true }`), 중첩 파라미터(`params.options.send=true`)를 모두 차단하며, 오류 `reason`에는 금지 플래그의 원문 입력값(`rawVal`)을 포함하지 않는다.
  - 부정 범위 분리 원칙에 따라 `"발송하지 말고 안내문 초안만 보여줘"`, `"저장하지 말고 만기 검토만 해줘"`는 오탐 없이 허용한다.

---

## 3. 대상 법인·임원·일자 대조 및 불일치 차단

`prepareOfficersReview()`는 기존 `reconcileOfficers(..., { stateless: true })`를 재사용해 아래 불일치·충돌을 판정하고, 미해소 충돌이 있으면 `handoffAllowed: false`로 `colaw-change-officer` 연계를 차단한다.

| 코드 | 상태 | 의미 및 처리 |
|---|---|---|
| `OFFICE_ISOLATION_VIOLATION` | `ISOLATION_BLOCKED` | `officeId` 불일치 — 즉시 차단 |
| `CORP_MISMATCH_BLOCKED` | `ISOLATION_BLOCKED` | 대상 법인과 일치하는 행이 없고 타 법인 행만 존재 — 즉시 차단 |
| `CROSS_CORP_MIXING_BLOCKED` | 경고 + 자동 제외 | 일부 타 법인 행 혼입 — 대상 목록·안내문에서 자동 격리 제외 |
| `COLAW_REGISTRY_EXPIRY_MISMATCH` | `REVIEW_CONFLICTS_BLOCKED` | 코로 만료일과 등기부 법정 산정 만료일 불일치 — 보수적(이른) 날짜 채택 + 수동 확인 전 연계 차단 |
| `CANCELLED_OFFICER_REINTRODUCED` | `REVIEW_CONFLICTS_BLOCKED` | 등기부상 말소·퇴임 임원이 코로 현행 목록에 재유입 — 안내문/중임 대상 제외 + 연계 차단 |
| `CEO_DIRECTOR_TERM_CONFLICT` | `REVIEW_CONFLICTS_BLOCKED` | 동일인 대표이사·사내이사 만료일 충돌 — 더 이른 날짜로 보정 + 연계 차단 |
| `MISSING_TERM_DATA` | `REVIEW_CONFLICTS_BLOCKED` | 취임일·중임일·만료일 누락 — 연계 차단 |
| `CONFLICTING_DUPLICATE_OFFICER_ROW` | `REVIEW_CONFLICTS_BLOCKED` | 동일 성명·직위의 상충 중복 행(활성/만료일/취임일/사임일 불일치) — **순서 무관 차단** (`handoffAllowed: false`). 단, 동일인 겸직(서로 다른 직위: 예 `대표이사`+`사내이사`)은 정상 보존 |

- **인계 금지 준수**: `handoffAllowed: false`인 검토 결과는 후속 `colaw-change-officer`의 `prepareChangeDraft` 단계에서도 `REVIEW_HANDOFF_BLOCKED`로 재차 차단된다.

---

## 4. `colaw-change-officer` 연계 및 병렬 보기

1. `status: "READY_FOR_CHANGE_HANDOFF"`(`handoffAllowed: true`)일 때만 `changeHandoffPayload`(`week7_officerChange_NSM14106` + `sourceReviewSummary`)를 `colaw-change-officer`의 `prepareChangeDraft(input, { officersReview })`로 넘긴다.
2. **병렬 보기 구성**:
   - **좌측 대화 답변**: 만기 버킷 요약표, 법정 등기기한(2주)·상법 제635조 과태료 위험, 충돌/격리 현황, 의뢰인 안내문 초안(발송 차단), `colaw-change` 연계 가능 여부(`handoffAllowed`), 하단 안전 메타.
   - **우측 내장 브라우저 가시 패널**:
     - **Claude Desktop (`Code` 탭)**: **`브라우저 패널에서 열기`**로 임원목록 또는 병렬 확인 화면 표시.
     - **ChatGPT Desktop (`Codex` 모드)**: **`Ctrl+Shift+B`** 가시 내장 브라우저 패널로 동일 화면 표시.
3. **안전 메타 (필수 명시)**:
   - `readOnly: true`, `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `written: false`, `sentMessage: false`, `printed: false`, `deleted: false`, `caseLinked: false`, `clientRegistered: false`, `paidCharged: false`, `eformSubmitted: false`, `autoLoggedIn: false`

---

## 5. 신뢰 출처 vs 합성 서버 경계 및 앱별 한계

- **신뢰 출처 vs 합성 경계**: 공통 인증 스크립트(`scripts/colaw-browser-login.ps1`)의 신뢰 출처 게이트는 **실제 `https://colaw.co.kr/`(HTTPS 단일 문서 + 외부 주소창 일치)에만 적용**된다. 로컬 합성 임원검토·변경등기 병렬 서버(`http://127.0.0.1:18740`)는 신뢰 출처 예외로 허용하지 않는다.
- **Claude Desktop (`Code` 탭)**: 기본 AXTree 읽기에서 숨겨진 속성·테이블 메타는 읽기 전용 `javascript_tool`로 최소 추출한다(비밀값·쿠키·저장소 접근 금지).
- **ChatGPT Desktop (`Codex` 모드)**: 턴 간 탭 미유지·페이지 전역 JS 함수 호출 불가 한계에 따라 단일 턴 완결·표준 UI 조작으로 진행한다.
