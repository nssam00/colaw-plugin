# Windows 내장 브라우저 `colaw-change-officer` 임원 검토 연계 · 변경등기 6탭 초안 미리보기 절차 (저장 직전 중단)

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 공식 내장 브라우저에서 **`colaw-officers` 임원 검토 결과를 받아 대상 법인·임원·일자 3축 대조를 수행하고, 불일치를 차단한 뒤 변경등기 6탭 초안 미리보기를 검토 결과와 병렬로 표시하고 저장 직전에서 안전하게 중단(`STOP_BEFORE_SAVE`)**하는 절차다.

> **절대 원칙**
> - **기존 세션 우선**: `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`로 세션 상태를 먼저 확인한다. `AUTHENTICATED`면 기존 인증 탭을 재사용한다.
> - **자동 로그인 금지**: 미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`NEED_HUMAN_OTP`, `20`)·캡차(`NEED_HUMAN_CAPTCHA`, `22`)·승인창(`APPROVAL_PROMPT_DETECTED`, `12`)·잘못된 창/출처(`10`) 시 즉시 중단한다.
> - **불일치 차단**: 대상 사무소·법인·임원·일자 대조에서 하나라도 불일치하거나 말소 임원/미해소 검토 충돌이 남으면 `status: "MISMATCH_BLOCKED"`로 초안 진행을 즉시 차단한다.
> - **저장 직전 중단 (`STOP_BEFORE_SAVE`)**: 별도 사용자 승인 전에는 6개 탭 어떤 저장 버튼(`#btn-ins`, `#btn-upt`, `#btn-save`, `#save-change`, `#insert-change`, `#btn_Ins`, `#btn_Upt`)이나 저장 엔드포인트(`popupInsertChangeRegist*`/`popupUpdateChangeRegist*`/`ajaxInsertChangeRegist*`/`ajaxUpdateChangeRegist*`)도 호출·클릭하지 않는다.
> - **위험 동작 하드 차단**: eForm·전자신청·전자서명, 결제·CMS·위택스, 국세청 전송, 사건연계, 고객등록·유료발급·AI분석, 삭제, 실제 인쇄·출력, 문자·팩스·메일·알림톡, 자동 로그인을 모두 차단한다.
> - **민감정보 분리 및 마스킹**: 주민등록번호·연락처·이메일·계좌번호는 출력에서 자동 마스킹된다. 시연·검수·MP4/PNG 촬영에서는 합성 데이터만 사용한다.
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
| `AUTHENTICATED` / `0` | 기존 인증 탭 재사용 후 변경등기 초안 미리보기 진행 |
| `UNAUTHENTICATED` / `0` (또는 `CONTROLS_OUTSIDE_VIEWPORT` / `10`) | 자동 로그인 금지, 명시 요청 시 `colaw-login` 안내 |
| `EXPIRED` (`SESSION_EXPIRED`) / `25` | 세션 만료. 자동 로그인 금지, 사용자 확인 후 `colaw-login` 안내 |
| `DUPLICATE_SESSION` / `23` | 중복 로그인 경고(만료보다 우선). 즉시 중단, 창 보존 |
| `NEED_HUMAN_OTP` / `20`, `NEED_HUMAN_CAPTCHA` / `22` | 즉시 중단, 사용자 직접 인증 후 재확인 |
| `APPROVAL_PROMPT_DETECTED` / `12` | 대신 클릭 금지, 사용자 확인 대기 |
| `DESKTOP_LOCKED`·`WINDOW_NOT_FOREGROUND`·`TAB_NOT_SELECTED`·`PRECHECK_FAILED` / `10` | 창·탭·주소창 조건을 바로잡은 뒤 재확인 |

- **ChatGPT Desktop 목록(사이드바) 접힘 한계 (`TAB_NOT_SELECTED`)**: 좌측 사이드바 접힘 시 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 검증을 약화하지 않고 사용자가 사이드바를 펼친 상태에서 재실행한다.

---

## 2. `colaw-officers` 검토 → `colaw-change-officer` 3축 대조 및 불일치 차단

`prepareChangeDraft(draftInput, { officersReview })`는 내부적으로 `crossCheckReviewAndDraft()`와 기존 `runPreflight()`(읽기 전용 격리 원장 경로)를 실행한다.

| 대조 축 | 차단 코드 | 의미 |
|---|---|---|
| **인계 상태** | `REVIEW_HANDOFF_BLOCKED` | 임원 검토 단계에서 인계 금지(`handoffAllowed: false`) — 초안 차단 |
| **대상 사무소·법인** | `REVIEW_MISSING_OFFICE_ID` / `DRAFT_MISSING_OFFICE_ID` | 사무소 식별자(`officeId`) 누락 — 대조 근거 부재로 차단 |
| **대상 사무소·법인** | `REVIEW_MISSING_CORP_IDENTITY` / `DRAFT_MISSING_CORP_IDENTITY` | 법인 식별자(`corpKey`/`corpRegNo`) 누락 — 대조 근거 부재로 차단 |
| **대상 사무소·법인** | `REVIEW_DRAFT_OFFICE_MISMATCH` | 검토 결과와 초안의 `officeId` 불일치 |
| **대상 사무소·법인** | `REVIEW_DRAFT_CORP_KEY_MISMATCH` | 검토 결과와 초안의 `corpKey` 불일치 |
| **대상 사무소·법인** | `REVIEW_DRAFT_CORP_REGNO_MISMATCH` | 검토 결과와 초안의 법인등록번호 불일치 |
| **대상 사무소·법인** | `REVIEW_DRAFT_COMPANY_NAME_MISMATCH` | 검토 결과와 초안의 상호 불일치 |
| **임원** | `REVIEW_DRAFT_OFFICER_NOT_FOUND` | 중임·퇴임·대표권변경 임원이 검토 결과에 없음 |
| **임원** | `REVIEW_DRAFT_OFFICER_POSITION_MISMATCH` | 동일 성명 임원의 직위가 검토 결과와 불일치 |
| **임원** | `REVIEW_DRAFT_CONFLICTING_DUPLICATE_OFFICER` | 동일 성명·직위의 상충 중복 행(활성/만료일 불일치) — **순서 무관 차단** |
| **임원** | `REVIEW_DRAFT_CANCELLED_OFFICER_BLOCKED` | 검토 결과상 말소·퇴임 임원을 초안에 포함 시도 |
| **임원** | `REVIEW_DRAFT_UNRESOLVED_REVIEW_CONFLICT` | 검토 결과의 미해소 충돌이 남아 있음 |
| **일자** | `REVIEW_DRAFT_MISSING_TERM_END_DATE` | 중임 대상 임원의 기존 임기만료일(`termEndDate`) 누락 |
| **일자** | `REVIEW_DRAFT_MISSING_REVIEW_EXPIRY_DATE` | 검토 결과에 유효 만료일(`effectiveExpiryDate`) 누락 — 일자 대조 근거 부재로 차단 |
| **일자** | `REVIEW_DRAFT_EXPIRY_DATE_MISMATCH` | 초안 `termEndDate`가 검토 결과 `effectiveExpiryDate`와 불일치 |
| **일자** | `REVIEW_DRAFT_CONFLICTING_DATE_USED` | 코로/등기부 만료일 충돌 시 보수적(이른) 날짜 대신 늦은 날짜 사용 |

- **fail-closed 원칙 및 정상 흐름 보존**: 인계 금지(`handoffAllowed: false`)·대조 근거 부재(사무소/법인 식별자 또는 검토 만료일 `null`)·상충하는 동일 성명·직위 중복 행은 입력 배열 순서와 무관하게 일치 판정을 금지하고 `MISMATCH_BLOCKED`로 차단한다. 반면 정상 중임, 신규 취임(`appointment`), 동일인 겸직(서로 다른 직위: 예 `대표이사`+`사내이사`)은 정상 보존한다.

- **상법 사전 검증(`runPreflight`) 연계 차단**: 만료일 도과 후 중임(`REAPPOINTMENT_AFTER_EXPIRY_VIOLATION`), 조기 중임(`REAPPOINTMENT_TOO_EARLY_VIOLATION`), 상법 제317조 2주 등기기한 초과(`REGISTRATION_DEADLINE_EXCEEDED`), 자본금 10억 원 이상 이사회·이사 3인·감사 1인 요건 위반, 소규모 법인 이사회 지정(`NONEXISTENT_BOARD_ORGAN_CONFLICT`), 주총/이사회 순서 역전, 타 법인 임원 혼입을 그대로 차단(`VALIDATION_FAILED`)한다.

---

## 3. 허용 열람 범위 vs 저장 직전 차단·위험 동작 하드 차단

| 구분 | 경로 / 셀렉터 / 동작 | 처리 |
|---|---|---|
| **허용 (열기·읽기·초안 미리보기)** | `/documentManage/documentChangeRegistList`, `/changeregistManage/popupChangeRegistFoundation`, `popupChangeRegistScale`, `popupChangeRegistBaseItem`, `popupChangeRegistItem`, `popupChangeRegistMinutes`, `popupChangeRegistTax`, `popupChangeRegistPrint`(목록 열기만) | 허용 (저장 미실행) |
| **차단 (저장 직전 중단: `SAVE_APPROVAL_REQUIRED`)** | `#btn-ins`, `#btn-upt`, `#btn-save`, `#save-change`, `#insert-change`, `#btn_Ins`, `#btn_Upt`, `/changeregistManage/popupInsertChangeRegist*`, `popupUpdateChangeRegist*`, `ajaxInsertChangeRegist*`, `ajaxUpdateChangeRegist*` | 별도 사용자 승인 전 하드 차단 |
| **차단 (위험 동작: `COLAW_DENIED`)** | `eFormManage`/전자신청/전자서명, 결제·CMS·위택스, 국세청 전송, 사건연계(`ajaxLinkedCaseWithOtherService`), 고객등록·유료발급·AI분석(`changeregistContactClientLayer`, `/clientManage/`), 삭제(`#btn-del`, `#btn_Del`, `popupDeleteChangeRegist*`), 실제 인쇄(`#all_print`, `#select_print`, `report.colaw.co.kr`), 문자·팩스·메일·알림톡, `/login`, `#pwd` | 절대 차단 |

- **자연어 · 공백 포함 버튼 · 최상위 `options`/중첩 파라미터 일관 차단 및 `rawVal` 비노출**:
  - `"초안을 저장해"`, `"임시 저장"`, `"저장은 하지 말고 출력해줘"`, `"저장한 뒤 인쇄해 주세요"`, `"발송은 하지 말고 저장해줘"`, `"출력"`, `"전체 출력"`, `"eForm 제출"`, `"국세청 전송"`, `"알림톡 보내줘"`를 차단한다.
  - 명시 `action`, 최상위 `options`(`{ options: { autoSave: true } }`), 최상위 금지 키(`{ autoSave: true }`), 중첩 파라미터(`params.options.save=true`)를 모두 차단하며, 차단 오류 `reason`에는 금지 플래그 원문 입력값(`rawVal`)을 포함하지 않는다.
  - 부정 범위 분리 원칙에 따라 `"저장하지 말고 미리보기만 보여줘"`, `"인쇄 없이 초안 확인"`과 읽기 전용 목록 라벨 `"변경등기 열람/출력"`은 오탐 없이 허용한다.

---

## 4. 실코로 1탭 저장 의존성 한계 (정직 기록)

- **실코로(`https://colaw.co.kr/`) 1단계 의존성**: 실코로 변경등기 위저드는 **1탭 `기초사항` 저장으로 `casebasicsseq`·`changeregistseq`가 발급된 뒤에야 2~6탭이 활성화**된다.
- 따라서 **내장 브라우저 실코로 환경에서는 1탭 저장 직전(`#btn-ins` 미클릭)에서 중단**하고, 검토 결과와 6탭 전체 초안 미리보기를 좌측 대화 답변에 병렬 제시한다.
- **검토 결과 + 6탭 변경등기 초안 병렬 화면 및 저장·발송·위험 트랩 `403` 검증**은 로컬 모의 합성 위저드(`http://127.0.0.1:18740`)에서 수행한다.

---

## 5. 병렬 보기 구성 (좌측 답변 + 우측 내장 브라우저 패널)

- **좌측 대화 답변 구성**:
  1. `colaw-officers` 검토 요약 ↔ `colaw-change` 6탭 초안 3축 대조표(대상 법인·임원·일자)
  2. 불일치/충돌 차단 사유(해당 시) 또는 `[AI초안]` 6탭 미리보기 요약·의사록/첨부서면 체크리스트·`G3001` 정액 등록면허세 참고(40,200원 + 지방교육세 8,040원, 과밀억제권역 3배 중과 미적용)
  3. 중단 지점(`stopPoint: "STOP_BEFORE_SAVE"`)
  4. **안전 메타** (하단 필수 명시):
     - `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `submitted: false`, `printed: false`, `caseLinked: false`, `clientRegistered: false`, `deleted: false`, `eformSubmitted: false`, `paidCharged: false`, `ntsSent: false`, `sentMessage: false`, `autoLoggedIn: false`
- **우측 내장 브라우저 가시 패널**:
  - **Claude Desktop (`Code` 탭)**: **`브라우저 패널에서 열기`**로 병렬 확인 화면(`popupOfficersChangeParallel`) 또는 위저드 1탭 열기.
  - **ChatGPT Desktop (`Codex` 모드)**: **`Ctrl+Shift+B`** 가시 내장 브라우저 패널에 동일 화면 병렬 표시.

---

## 6. 신뢰 출처 vs 합성 서버 경계 및 앱별 한계

- **신뢰 출처 vs 합성 경계**: 공통 인증 스크립트(`scripts/colaw-browser-login.ps1`)의 신뢰 출처 게이트는 **실제 `https://colaw.co.kr/`(HTTPS 단일 문서 + 외부 주소창 일치)에만 적용**된다. 로컬 합성 위저드(`http://127.0.0.1:18740`)를 신뢰 출처로 예외 허용하거나 보안 검증을 완화하지 않는다.
- **Claude Desktop (`Code` 탭)**: 기본 AXTree 읽기에서 숨겨진 속성·`<select>` 옵션은 읽기 전용 `javascript_tool`로 최소 추출한다(비밀값·쿠키·저장소 접근 금지).
- **ChatGPT Desktop (`Codex` 모드)**: 턴 간 탭 미유지·페이지 전역 JS 함수 호출 불가 환경이므로 단일 턴 완결·표준 UI 조작으로 진행한다.
