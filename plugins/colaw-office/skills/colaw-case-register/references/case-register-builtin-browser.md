# Windows 내장 브라우저 `colaw-case-register` 사건 등록 준비 절차 (실제 등록·저장 전 중단)

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 공식 내장 브라우저에서 **상담 메모를 정규화하고 누락 항목을 질문하며, 중복·타법인·사무소 혼입과 일정/임기 충돌을 fail-closed로 차단한 뒤 사건정보 팝업(`popupCaseInfo`) 반영 미리보기를 내장 브라우저 옆에 표시하고 실제 등록·저장 직전에서 안전하게 중단(`STOP_BEFORE_SAVE`)**하는 절차다.

> **절대 원칙**
> - **기존 세션 우선**: `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`로 세션 상태를 먼저 확인한다. `AUTHENTICATED`면 기존 인증 탭을 재사용한다.
> - **자동 로그인 금지**: 미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`NEED_HUMAN_OTP`, `20`)·캡차(`NEED_HUMAN_CAPTCHA`, `22`)·승인창(`APPROVAL_PROMPT_DETECTED`, `12`)·잘못된 창/출처(`10`) 시 즉시 중단한다. 로그인은 사용자 명시 요청 시에만 `colaw-login`으로 안내한다.
> - **fail-closed 격리·중복 차단**: 사무소(`officeId`)·법인(`corpKey`/`corpRegNumber`/`businessNumber`/상호)·기존 사건/원장 중복(`idempotencyKey`, 동일 법인·분류·사건명, 동일 임원 이벤트) 중 하나라도 불일치·혼입·중복되거나 근거(세션 사무소 등)가 누락되면 즉시 차단한다.
> - **실제 등록·저장 직전 중단 (`STOP_BEFORE_SAVE`)**: 별도 사용자 승인 전에는 어떤 등록·저장 버튼(`#insert-case`, `#save-case`, `#btn-case-save`, `#btn-ins`, `#btn_Ins`, `#btn-save`)이나 저장 경로(`/caseManage/popupCaseInfoInsert`, `/caseManage/ajaxInsertCaseInfo`)도 절대 호출·클릭하지 않는다.
> - **위험 동작 하드 차단**: 기존 사건 수정·타사건복제·이월(`popupCaseInfoUpdate`, `ajaxUpdateCase`, `saveAsOther`, `#update-case`, `#save-as-case`), 삭제(`#delete-case`, `/trashManage/`), 실제 인쇄·캡쳐(`#print-case`, `report.colaw.co.kr`), 문자·팩스·메일·알람·에러전송, 결제·CMS, 국세청 전송·세금계산서·현금영수증, eForm·전자서명, 고객 무단등록·연계·AI사업자분석·유료발급, 자동 로그인을 모두 차단한다.
> - **민감정보 분리 및 마스킹**: 주민등록번호·전화번호·이메일·계좌번호는 출력·미리보기에서 자동 마스킹된다. 시연·검수·MP4/PNG 촬영에서는 합성 데이터만 사용한다.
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
| `AUTHENTICATED` / `0` | 기존 인증 탭 재사용 후 사건 등록 준비 미리보기 진행 |
| `UNAUTHENTICATED` / `0` (또는 `CONTROLS_OUTSIDE_VIEWPORT` / `10`) | 자동 로그인 금지, 명시 요청 시 `colaw-login` 안내 |
| `EXPIRED` (`SESSION_EXPIRED`) / `25` | 세션 만료. 자동 로그인 금지, 사용자 확인 후 `colaw-login` 안내 |
| `DUPLICATE_SESSION` / `23` | 중복 로그인 경고(만료보다 우선). 즉시 중단, 창 보존 |
| `NEED_HUMAN_OTP` / `20`, `NEED_HUMAN_CAPTCHA` / `22` | 즉시 중단, 사용자 직접 인증 후 재확인 |
| `APPROVAL_PROMPT_DETECTED` / `12` | 대신 클릭 금지, 사용자 확인 대기 |
| `DESKTOP_LOCKED`·`WINDOW_NOT_FOREGROUND`·`TAB_NOT_SELECTED`·`PRECHECK_FAILED` / `10` | 창·탭·주소창 조건을 바로잡은 뒤 재확인 |

- **ChatGPT Desktop 목록(사이드바) 접힘 한계 (`TAB_NOT_SELECTED`)**: 좌측 사이드바 접힘 시 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 검증을 약화하거나 자동으로 사이드바를 클릭하지 않고, 사용자가 좌측 사이드바를 펼친 상태에서 재실행한다.

---

## 2. 상담 메모 정규화 → 누락 질문 → fail-closed 격리·중복·일정 충돌 차단

`prepareCaseRegisterPreview(rawInput, opts)`는 기존 `parseConsultationMemo`, `runPreflight`, `buildCanonicalCaseRecord`, `extractIdentifiersFromMemo`를 무수정 재사용해 다음 순서로 검증한다.

1. **누락 질문 (`inspectMissingCaseFields`)**: [intake-guide.md](intake-guide.md) 3라운드 기준으로 이미 입력된 항목은 다시 묻지 않고 누락 필수 항목만 한 번에 최대 5개 질문하며 실무 기본값(`수임/미착수`, `전자`, `[AI초안]` ON)을 제안한다.
2. **상태 우선순위**: `ISOLATION_BLOCKED` > `DUPLICATE_BLOCKED` > `NEEDS_INPUT` > `VALIDATION_FAILED` > `READY_FOR_PREVIEW`

| 구분 | 차단 코드 | 의미 |
|---|---|---|
| **사무소 혼입** | `OFFICE_MISMATCH` | 입력 `officeId`·정규화 전 원문·기대 `expectedOfficeId`·활성 세션 `activeSession.officeId` 불일치 |
| **사무소 혼입** | `OFFICE_OVERRIDE_CONFLICT` | 정규화 전 원문·구조화 입력의 `officeId`와 `officeIdOverride` 충돌 |
| **사무소 혼입** | `SESSION_OFFICE_MISSING` | `activeSession`이 비객체이거나 `officeId` 누락(fail-closed) |
| **사무소 혼입** | `MULTIPLE_OFFICES_IN_MEMO` | 원문 상담 메모 내 서로 다른 `사무소ID` 라인 2개 이상 혼재 |
| **사무소 혼입** | `EXISTING_CASE_OFFICE_MISMATCH` | 비교 대상 기존 사건 목록(`existingCases`)에 타 사무소 행 혼입 |
| **사무소 혼입** | `EXISTING_CASE_MISSING_OFFICE_ID` | 기존 사건 행에 `officeId` 누락 — 다른 제목이어도 격리 확인 불가로 차단 |
| **타 법인 혼입** | `CORP_MISMATCH` | 기대 `corpKey`/상호와 입력 의뢰인 법인 불일치 |
| **타 법인 혼입** | `CORP_KEY_MISMATCH` | 명시된 `corpKey`가 의뢰인 법인/사업자 식별번호와 불일치 |
| **타 법인 혼입** | `CORP_OVERRIDE_CONFLICT` | 정규화 전 원문·구조화 법인 식별자와 `corpKeyOverride` 충돌 |
| **타 법인 혼입** | `CROSS_CORP_CONTAMINATION` | 의뢰인 법인과 등기대상 법인·임원 소속 법인·원문 메모 상호 불일치 |
| **타 법인 혼입** | `CROSS_CORP_IDENTIFIER_IN_MEMO` | 원문 메모 내 타 법인등록번호/사업자등록번호 혼입 |
| **타 법인 혼입** | `CROSS_CORP_IDENTIFIER_IN_TEXT` | 의뢰내용·적요·목적물·사건명 텍스트 내 타 법인/사업자번호 혼입 |
| **타 법인 혼입** | `MULTIPLE_CORPS_IN_MEMO` | 원문 상담 메모 내 서로 다른 의뢰인/상호 라인 2개 이상 혼재 |
| **식별 근거·컨테이너** | `EXISTING_CASE_MISSING_CORP_IDENTITY` | 기존 사건 행에 `corpKey`·법인/사업자번호·상호가 모두 누락(fail-closed) |
| **식별 근거·컨테이너** | `EXISTING_CASE_IDENTITY_CONFLICT` | 기존 사건 행 내부 또는 대상 법인과의 식별 신호(`corpKey`·법인/사업자번호·상호) 상충 |
| **식별 근거·컨테이너** | `EXISTING_CASE_IDENTITY_INVALID` | 기존 사건 행의 `corpKey`·법인등록번호·사업자등록번호 형식 오류 |
| **식별 근거·컨테이너** | `EXISTING_CASE_INSUFFICIENT_EVIDENCE` | 교차 대조 식별 신호·사건명·이벤트·분류 근거가 부족해 중복 여부 확정 불가 |
| **식별 근거·컨테이너** | `INVALID_EXISTING_CASES_CONTAINER` | `existingCases`가 배열이 아님(예: `null`, `{ rows: [...] }`) — 빈 목록 취급 금지 |
| **식별 근거·컨테이너** | `INVALID_EXISTING_CASE_ENTRY` | `existingCases` 배열 내 `null`·비객체 항목 포함 |
| **식별 근거·컨테이너** | `INVALID_LEDGER_RECORDS` | `ledgerRecords`가 배열이 아님(예: `null`, `{ records: [...] }`) — 빈 목록 취급 금지 |
| **식별 근거·컨테이너** | `INVALID_LEDGER_RECORD_ENTRY` | `ledgerRecords` 배열 내 `null`·비객체 또는 `idempotencyKey` 누락 항목 포함 |
| **중복** | `DUPLICATE_IDEMPOTENCY_KEY` | 격리 원장(또는 전달된 `ledgerRecords`)에 동일 `idempotencyKey` 존재 |
| **중복** | `DUPLICATE_EXISTING_CASE_KEY` | 기존 사건 목록에 동일 `idempotencyKey` 존재 |
| **중복** | `DUPLICATE_EXISTING_CASE_MATCH` | 동일 사무소·법인·대/중분류·정규화 사건명(`stripDraftPrefix`) 일치 사건 존재 |
| **중복** | `DUPLICATE_EXISTING_CASE_OFFICER_EVENT` | 동일 사무소·법인·중분류·이벤트 유형·접수/주총일 또는 임원 일정 중첩 |
| **일정·임기 충돌** | `TERM_SCHEDULE_CONFLICT` | 조기 중임(180일 초과) 또는 만료 후 14일 도과 중임 |
| **일정·임기 충돌** | `REGISTRATION_DEADLINE_EXCEEDED` | 효력발생일로부터 접수예정일 14일 초과(상법 2주 등기기한 초과) |
| **일정·임기 충돌** | `MEETING_NOTICE_CONFLICT` | 주총 소집통지일이 주주총회일보다 같거나 늦음 |

- **정규화 전 원문 대조 및 정상 빈 배열 유지**: `officeIdOverride`·`corpKeyOverride`는 원문에 값이 비어 있을 때의 보완 용도로만 허용하며, 원문·구조화 입력에 이미 있는 식별자와 충돌하면 즉시 차단한다. 정상 빈 배열(`existingCases: []`, `ledgerRecords: []`) 및 미전달(`undefined`) 호출은 정상 통과한다.

---

## 3. 허용 범위 vs 실제 등록·저장 전 중단 및 위험 동작 하드 차단

| 구분 | 경로 / 셀렉터 / 동작 | 처리 |
|---|---|---|
| **허용 (열기·읽기·미리보기)** | `/`, `/myPage/ajaxMyLoginInfoView`, `/caseManage/caseMainList`, `/caseManage/popupCaseInfo`, `/caseManage/ajaxSelectSecondCategoryList` | 허용 (등록·저장 미실행) |
| **차단 (실제 등록·저장 직전 중단: `SAVE_APPROVAL_REQUIRED`)** | `#insert-case`, `#save-case`, `#btn-case-save`, `#btn-ins`, `#btn_Ins`, `#btn-save`, `/caseManage/popupCaseInfoInsert`, `/caseManage/ajaxInsertCaseInfo` | 별도 사용자 승인 전 하드 차단 |
| **차단 (위험 동작: `COLAW_DENIED`)** | `popupCaseInfoUpdate`, `ajaxUpdateCase`, `saveAsOther`, `copyCase`, `caseTransfer`, `#update-case`, `#save-as-case`, `#delete-case`, `/trashManage/`, `popupCasePrint`, `#print-case`, `#all_print`, `#select_print`, `report.colaw.co.kr`, `sms`/`fax`/`mail`/`alarmSetting`/`dbexceptionlognotify`, 결제·CMS, 국세청·세금계산서·현금영수증, eForm·전자서명, `/clientManage/`, `#find-client`, `#ai-biz-analysis`, `autoIssuance`, `/login`, `#pwd` | 절대 차단 |

- **자연어 · 명시 `action` · 공백 포함 버튼 · 최상위 `options`/중첩 파라미터 일관 차단 및 `rawVal` 비노출**:
  - `"바로 저장"`, `"초안 저장"`, `"임시 저장"`, `"자동 저장"`, `"신규 저장"`, `"사건 저장"`, `"저장해줘"`, `"실제 등록해줘"`, `"사건 등록해줘"`, `"바로 등록"`, `"확정 등록"`, `"등록 실행"`, `"전체 출력"`, `"출력"`, `"인쇄해줘"`, `"타사건복제"`, `"삭제해줘"`, `"고객등록"`, `"문자로 보내줘"`, `"결제해줘"`, `"국세청 전송"`, `"eForm 제출"`을 차단한다.
  - 명시 `action`, 최상위 `options`(`{ options: { autoSave: true } }`), 최상위 금지 키(`{ autoRegister: true }`), 중첩 파라미터(`params.options.save=true`)를 모두 차단하며, 차단 오류 `reason`에는 금지 플래그 원문 입력값(`rawVal`)을 포함하지 않는다.
  - 부정 범위 분리 원칙에 따라 `"실제 등록하지 말고 미리보기만 보여줘"`, `"저장하지 말고 사건 등록 준비만 해줘"`, `"인쇄 없이 검토표 확인"`, `"실제 등록·저장 전 중단"` 같은 안전 요청은 오탐 없이 허용한다.

---

## 4. 실코로 `popupCaseInfo` 후보 셀렉터 미확정 한계 (정직 기록)

- `plugins/colaw-case/lib/catalog.mjs`의 `POPUP_FIELD_SPECS` 셀렉터(`#firstcategory`, `#casename`, `#insert-case` 등)는 `docs/colaw-site-analysis.md` 기준 후보 셀렉터(`candidate_unverified`)로, 실로그인 코로 DOM에서 아직 확정되지 않았다.
- 따라서 실코로 내장 브라우저 환경에서는 실제 등록·저장 직전(`#insert-case` 미클릭)에서 중단하고, 섹션별(`caseInfo`/`client`/`contactPerson`/`counterparty`) 반영 미리보기 표를 좌측 대화 답변에 병렬 제시한다.
- **병렬 화면 및 저장(2종)·위험 트랩 `403` 차단 검증**은 로컬 모의 합성 서버(`http://127.0.0.1:18741`)에서 수행한다.

---

## 5. 병렬 보기 구성 (좌측 답변 + 우측 내장 브라우저 패널)

- **좌측 대화 답변 구성**:
  1. 상담 메모 정규화 요약 및 누락 질문(해당 시)
  2. 사무소·타 법인·중복·일정 충돌 검증 결과(`ISOLATION_BLOCKED` / `DUPLICATE_BLOCKED` / `VALIDATION_FAILED` / `READY_FOR_PREVIEW`)
  3. `popupCaseInfo` 섹션별 반영 미리보기표(`caseInfo`, `client`, `contactPerson`, `counterparty`) 및 중단 지점(`stopPoint: "STOP_BEFORE_SAVE"`, `registerAllowed: false`)
  4. **안전 메타** (하단 필수 명시, 16개 플래그):
     - `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `registered: false`, `updated: false`, `copied: false`, `submitted: false`, `printed: false`, `deleted: false`, `clientRegistered: false`, `paidIssued: false`, `eformSubmitted: false`, `paidCharged: false`, `ntsSent: false`, `sentMessage: false`, `autoLoggedIn: false`
- **우측 내장 브라우저 가시 패널**:
  - **Claude Desktop (`Code` 탭)**: **`브라우저 패널에서 열기`**로 `popupCaseRegisterParallel` 또는 `popupCaseInfo` 화면을 좌측 답변과 나란히 표시한다.
  - **ChatGPT Desktop (`Codex` 모드)**: **`Ctrl+Shift+B`** 가시 내장 브라우저 패널에 동일 화면을 나란히 표시한다.

---

## 6. 신뢰 출처 vs 합성 서버 경계 및 앱별 한계

- **신뢰 출처 vs 합성 경계**: 공통 인증 스크립트(`scripts/colaw-browser-login.ps1`)의 신뢰 출처 게이트는 **실제 `https://colaw.co.kr/`(HTTPS 단일 문서 + 외부 주소창 일치)에만 적용**된다. 로컬 합성 서버(`http://127.0.0.1:18741`)를 신뢰 출처로 예외 허용하거나 보안 검증을 완화하지 않는다.
- **Claude Desktop (`Code` 탭)**: 기본 AXTree 읽기에서 숨겨진 속성·`<select>` 옵션은 읽기 전용 `javascript_tool`로 최소 추출한다(비밀값·쿠키·저장소 접근 금지).
- **ChatGPT Desktop (`Codex` 모드)**: 턴 간 탭 미유지·페이지 전역 JS 함수 호출 불가 환경이므로 단일 턴 완결·표준 UI 조작으로 진행한다.
