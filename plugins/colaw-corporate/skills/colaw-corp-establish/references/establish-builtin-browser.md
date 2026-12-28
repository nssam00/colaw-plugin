# Windows 내장 브라우저 `colaw-establish` 법인설립 초안 검증·미리보기 절차 (저장 직전 중단)

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 공식 내장 브라우저에서 대화로 받은 설립 조건을 누락 질문으로 보완하고, 기존 `#14647` 사전 검증(`preflight`/`schema`/`region-tax`)을 통과시킨 뒤 **1~6단계 초안 미리보기를 내장 위저드 옆에 표시하고 저장 직전에서 안전하게 중단(`STOP_BEFORE_SAVE`)**하는 절차다.

> **절대 원칙**
> - **기존 세션 우선**: `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`로 세션 상태를 먼저 확인한다. `AUTHENTICATED`면 기존 인증 탭을 재사용한다.
> - **자동 로그인 금지**: 미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`NEED_HUMAN_OTP`, `20`)·캡차(`NEED_HUMAN_CAPTCHA`, `22`)·승인창(`APPROVAL_PROMPT_DETECTED`, `12`)·잘못된 창/출처(`10`) 시 즉시 중단한다. 로그인은 사용자 명시 요청 시에만 `colaw-login`으로 안내한다.
> - **저장 직전 중단 (`STOP_BEFORE_SAVE`)**: 별도 사용자 승인 전에는 1~6단계 어떤 저장 버튼(`#btn-ins`, `#btn-upt`, `#btn_Ins`, `#insert-establish`, `#insert-establish-2`, `#update-establish`, `#update-establish-2`)이나 저장 엔드포인트(`popupInsert*`/`popupUpdate*`/`ajaxInsert*`/`ajaxUpdate*`)도 절대 호출·클릭하지 않는다.
> - **위험 동작 하드 차단**: 사건연계(`.regist-case`), 고객등록(`.case_client_join`), 삭제(`#btn-del`, `#btn_Del`, `#delete-establish*`), 실제 인쇄(`#all_print`, `#select_print`, `report.colaw.co.kr`), eForm·전자신청·전자서명, 결제·납부, 문자·팩스·메일·에러전송, 자동 로그인을 모두 차단한다.
> - **민감정보 분리 및 마스킹**: 주민등록번호·생년월일·개인 주소 원문은 대화창에 받지 않는다. 출력·미리보기에서 주민번호(`******-*******`), 연락처(`***-****-XXXX`), 이메일(`a***@domain`)은 자동 마스킹된다. 시연·검수·MP4/PNG 촬영에서는 합성 데이터만 사용한다.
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
| `AUTHENTICATED` / `0` | 기존 인증 탭 재사용 후 법인설립 위저드 열기·미리보기 진행 |
| `UNAUTHENTICATED` / `0` (또는 `CONTROLS_OUTSIDE_VIEWPORT` / `10`) | 자동 로그인 금지, 명시 요청 시 `colaw-login` 안내 |
| `EXPIRED` (`SESSION_EXPIRED`) / `25` | 세션 만료. 자동 로그인 금지, 사용자 확인 후 `colaw-login` 안내 |
| `DUPLICATE_SESSION` / `23` | 중복 로그인 경고(만료보다 우선). 즉시 중단, 창 보존 |
| `NEED_HUMAN_OTP` / `20`, `NEED_HUMAN_CAPTCHA` / `22` | 즉시 중단, 사용자 직접 인증 후 재확인 |
| `APPROVAL_PROMPT_DETECTED` / `12` | 대신 클릭 금지, 사용자 확인 대기 |
| `DESKTOP_LOCKED`·`WINDOW_NOT_FOREGROUND`·`TAB_NOT_SELECTED`·`PRECHECK_FAILED` / `10` | 창·탭·주소창 조건을 바로잡은 뒤 재확인 |

- **ChatGPT Desktop 목록(사이드바) 접힘 한계 (`TAB_NOT_SELECTED`)**: 좌측 목록(사이드바)이 접혀 `사이드바 보기` 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 검증을 약화하거나 자동으로 사이드바를 클릭하지 않고 안전 중단을 유지하며, 사용자가 좌측 사이드바를 펼친 상태(`Codex` 모드 표시)에서 재실행한다.

---

## 2. 대화형 누락 질문 → 기존 `#14647` 사전 검증 흐름

1. **누락 질문 (`inspectMissingConditions`)**: [intake-guide.md](intake-guide.md) 5라운드 기준으로 아직 받지 않은 필수 항목만 한 번에 최대 5개 질문하고 기본값을 함께 제안한다.
   - 본점 주소를 받으면 즉시 `sido`/`gugun` 추출 결과와 **과밀억제권역 3배 중과(`tax.heavyTax`)** 판별 힌트를 안내한다.
   - 자본총액이 **10억 원 이상**이면 즉시 `over10eok_min3`(이사 3인 이상·감사 필수·정관 공증 필수·잔고증명서 대체 불가) 조건을 안내한다.
   - 주민등록번호(`rrn`)·생년월일·개인 주소 원문은 대화창 질문에서 분리해 로컬 보안 입력(`0600` JSON / `pii-gateway` 토큰)으로 안내한다.
2. **기존 `#14647` 사전 검증 (`runPreflight` / `validateAndNormalizeInput`)**:
   - 자본금·액면가(`100원` 이상)·발행주식·발행예정주식·발기인 주식 합계 검증
   - 지배구조(이사·감사·집행임원·대표자) 및 10억 미만 발기설립 **조사보고자**(비발기인 임원 또는 공증인) 검증
   - `sido`/`gugun` 정규화(경기도 광주시 오판 방지 포함), 수도권 과밀억제권역 3배 중과 판별 및 예외 확인 안내
   - 상호 `[AI초안]` 기본 ON, 사업목적 번호 정리·중복 제거·부대사업 자동 보완, 공고방법(홈페이지+예비 일간신문) 보완, 잔고증명서 조건, 날짜/시간 순서 검증
3. **1~6단계 초안 미리보기 (`prepareEstablishDraft`)**:
   - `status`: `NEEDS_INPUT` | `VALIDATION_FAILED` | `READY_FOR_PREVIEW`
   - `stopPoint`: `STOP_BEFORE_SAVE`
   - 모든 민감정보가 마스킹된 1~6단계 미리보기표와 단계별 차단 저장 버튼(`blockedSaveButton`)을 구성한다.

---

## 3. 내장 브라우저 허용 범위 vs 저장 직전 차단·위험 동작 하드 차단

| 구분 | 경로 / 셀렉터 / 동작 | 처리 |
|---|---|---|
| **허용 (열기·읽기·입력 미리보기)** | `/documentManage/documentEstablishList`, `/establishManage/popupEstablishFoundation`, `popupEstablishBaseItem`, `popupEstablishObject`, `popupEstablishExecutives`, `popupArticlesIncorporation`, `popupEstablishTax`, `popupEstablishPrint`(목록 열기만) | 허용 (저장 미실행) |
| **차단 (저장 직전 중단: `SAVE_APPROVAL_REQUIRED` / `COLAW_DENIED`)** | `#btn-ins`, `#btn-upt`, `#btn_Ins`, `#insert-establish`, `#insert-establish-2`, `#update-establish`, `#update-establish-2`, `/establishManage/popupInsert*`, `/establishManage/popupUpdate*`, `/establishManage/ajaxInsert*`, `/establishManage/ajaxUpdate*` | **별도 사용자 승인 전 하드 차단** |
| **차단 (위험 동작: `COLAW_DENIED`)** | `#all_print`, `#select_print`, `report.colaw.co.kr`, `#btn-del`, `#btn_Del`, `#delete-establish*`, `.regist-case`, `.case_client_join`, `/clientManage/*`, `eForm`, 전자신청, 전자서명, 결제·납부, 문자·팩스·메일·에러전송, `/login`, `#pwd` | **절대 차단** |

- **자연어 · 명시 동작 · 공백 포함 버튼 · 최상위 `options`/중첩 파라미터 일관 차단 및 입력값 비노출**:
  - `"저장해줘"`, `"초안을 저장해"`, `"바로 저장"`, `"초안 저장"`, `"자동 저장"`, `"임시 저장"`, `"저장한 뒤 인쇄해 주세요"`, `"저장은 하지 말고 출력해줘"`, `"btn-ins 클릭"`, `"전체인쇄해줘"`, `"전체 출력"`, `"출력"`, `"삭제해줘"`, `"사건연계해줘"`, `"고객등록해줘"`, `"전자신청 제출해줘"`, `"결제해줘"`, `"문자로 보내줘"` 같은 요청/버튼 텍스트를 모두 거부한다.
  - 명시 동작(`action: "save"|"insert"|"update"|"commit"|"delete"|"print"|"submit"|"eform"|"pay"|"send"`), 최상위 `options`(`{ options: { autoSave: true } }`), 최상위 금지 키(`{ autoSave: true }`), 중첩 파라미터(`params.options.save=true` 등)를 모두 차단하며, 차단 오류 `reason`에는 금지 플래그의 원문 입력값(`rawVal`)을 직렬화하지 않아 민감정보 누출을 방지한다.
  - 반면 부정 범위 분리 원칙에 따라 `"저장하지 말고 미리보기만 보여줘"`, `"저장 직전까지만 입력"`, `"인쇄 없이 초안 확인"`처럼 부정 표현으로 제한된 미리보기 요청과 읽기 전용 `"설립등기 열람/출력"` 목록 열기 버튼은 오탐 없이 정상 허용한다.

---

## 4. 실코로 자동저장·다단계 의존성 한계 (정직 기록)

- **실코로(`https://colaw.co.kr/`) 1단계 의존성**: 실코로 설립등기 위저드는 **1단계 `기초사항` 저장(`#btn-ins`)으로 `casebasicsseq`·`establishfoundationseq`가 발급된 뒤에야 2~6단계 탭이 활성화**된다.
- 따라서 **내장 브라우저 실코로 환경에서는 1단계 저장 직전(`#btn-ins` 미클릭)에서 중단**하고, 2~6단계 전체 초안 미리보기와 사전 검증 결과를 좌측 대화 답변에 병렬 제시한다.
- **다단계(1~6단계) 위저드 상호작용 및 저장 직전 중단 검증**은 서버 저장 트랩을 `403`으로 하드 차단한 **로컬 모의 합성 위저드(`http://127.0.0.1:18739`)**에서 수행한다.

---

## 5. 병렬 보기 구성 (좌측 답변 + 우측 내장 브라우저 패널)

- **좌측 대화 답변 구성**:
  1. 누락 질문(해당 시) 또는 `[AI초안]` 상호·1~6단계 초안 미리보기 요약표
  2. 과밀억제권역 3배 중과(`heavyTax`) 판별 근거 및 자동보완·경고 목록
  3. 사전 검증 결과(`READY_FOR_PREVIEW` / `VALIDATION_FAILED` / `NEEDS_INPUT`) 및 저장 직전 중단 안내(`stopPoint: "STOP_BEFORE_SAVE"`)
  4. **안전 메타** (반드시 하단 명시):
     - `draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `submitted: false`, `printed: false`, `caseLinked: false`, `clientRegistered: false`, `deleted: false`, `eformSubmitted: false`, `paidCharged: false`, `sentMessage: false`, `autoLoggedIn: false`
- **우측 내장 브라우저 가시 패널**:
  - **Claude Desktop (`Code` 탭)**: **`브라우저 패널에서 열기`**로 가시 패널에 위저드 또는 합성 통합 미리보기 화면을 열어 좌측 답변과 나란히 표시한다.
  - **ChatGPT Desktop (`Codex` 모드)**: **`Ctrl+Shift+B`** 가시 내장 브라우저 패널에 동일 화면을 열어 좌측 답변과 나란히 표시한다.

---

## 6. 앱별 한계 및 신뢰 출처·합성 경계

- **Claude Desktop (`Code` 탭)**: 기본 AXTree 읽기 도구는 비가시 속성이나 `<select>` 옵션을 숨길 수 있으므로 필요한 비민감 메타만 읽기 전용 `javascript_tool`로 추출한다(비밀값·쿠키·저장소 접근 금지).
- **ChatGPT Desktop (`Codex` 모드)**: **턴 간 탭 미유지** 특성을 고려해 조건 확인·검증·미리보기 표시를 가능한 한 단일 턴 안에 완결한다. **페이지 전역 JS 함수 직접 호출 불가** 환경이므로 UI 입력·선택·링크 이동으로 조작한다.
- **신뢰 출처 vs 합성 경계**: 공통 인증 스크립트(`scripts/colaw-browser-login.ps1`)의 신뢰 출처 게이트는 **실제 `https://colaw.co.kr/`(HTTPS 단일 문서 + 외부 주소창 일치)에만 적용**된다. 로컬 합성 위저드(`http://127.0.0.1:18739`)를 신뢰 출처로 예외 허용하거나 보안 검증을 완화하지 않는다.
