# Windows 내장 브라우저 `colaw-registry` 기존 등기부 조회·원문 병렬 보기 절차

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 공식 내장 브라우저에서 코로(`https://colaw.co.kr/`)에 **이미 존재하는 등기부 AI 분석 이력과 기발급 목록을 읽기 전용으로 조회하고, 법인 식별·미확인 항목 구분 및 분석 결과와 원문 병렬 보기**를 수행하는 절차다. 신규 유료 열람·발급·PDF 업로드 AI 분석·고객등록·임기관리 추가·사건연계·삭제·인쇄·전송·자동 로그인은 절대 수행하지 않는다.

> **절대 원칙**
> - **기존 세션 우선**: `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`로 세션 상태를 먼저 확인한다. `AUTHENTICATED`면 기존 인증 탭을 재사용한다.
> - **자동 로그인 금지**: 미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`NEED_HUMAN_OTP`, `20`)·캡차(`NEED_HUMAN_CAPTCHA`, `22`)·승인창(`APPROVAL_PROMPT_DETECTED`, `12`)·잘못된 창/출처(`10`) 시 즉시 중단한다. 로그인은 사용자 명시 요청 시에만 `colaw-login`으로 안내한다.
> - **신규 과금 차단**: 기발급·기존 AI 분석 이력과 로컬 기존 자료만 무료 읽기 전용으로 조회한다. 신규 유료 열람·발급 버튼/레이어 및 신규 PDF AI 분석 업로드·결제·포인트/크레딧 차감은 코드 레벨(`LIVE_PAID_EXECUTION_ENABLED = false`)에서 기본 차단된다.
> - **법인 식별 및 미확인 구분**: 상호만으로 법인을 단정하지 않고 `법인등록번호`·`등기번호`·`관할등기소`·`분석번호(resultId)`·`발급/열람일시`로 식별한다. 누락·형식 오류·원문 미추출·분석값과 원문 간 불일치는 절대 추정해 채우지 않고 `미확인` 항목으로 별도 구분한다.
> - **원문 병렬 보기**: 좌측 대화 답변(식별표·갑구/을구/임원 만기 위험 요약표·확인 vs 미확인 구분표) 옆 우측 가시 내장 브라우저 패널에 등기부 원문/AI 분석 상세 화면을 나란히 표시한다.
> - **승인창 대신 클릭 금지**: `Allow`, `Approve`, `허용`, `승인`, `항상 허용`, `관리자 액세스 없이 계속` 버튼이 보이면 즉시 중단한다.
> - **민감정보 마스킹 및 합성 데이터**: 자연인 주민등록번호(`******-*******`), 전화·휴대폰·팩스(끝 4자리 `***-****-XXXX`), 이메일(`a***@domain`)을 가린다. 공식 `법인등록번호`·`부동산고유번호`는 등기부 식별을 위해 보존한다. 시연·검수에서는 합성 데이터만 사용한다.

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
| `AUTHENTICATED` / `0` | 기존 인증 탭 재사용 후 기존 등기부 목록·상세 조회 진행 |
| `UNAUTHENTICATED` / `0` (또는 `CONTROLS_OUTSIDE_VIEWPORT` / `10`) | 자동 로그인 금지, 명시 요청 시 `colaw-login` 안내 |
| `EXPIRED` (`SESSION_EXPIRED`) / `25` | 세션 만료. 자동 로그인 금지, 사용자 확인 후 `colaw-login` 안내 |
| `DUPLICATE_SESSION` / `23` | 중복 로그인 경고(만료보다 우선). 즉시 중단, 창 보존 |
| `NEED_HUMAN_OTP` / `20`, `NEED_HUMAN_CAPTCHA` / `22` | 즉시 중단, 사용자 직접 인증 후 재확인 |
| `APPROVAL_PROMPT_DETECTED` / `12` | 대신 클릭 금지, 사용자 확인 대기 |
| `DESKTOP_LOCKED`·`WINDOW_NOT_FOREGROUND`·`TAB_NOT_SELECTED`·`PRECHECK_FAILED` / `10` | 창·탭·주소창 조건을 바로잡은 뒤 재확인 |

- **ChatGPT Desktop 목록(사이드바) 접힘 한계 (`TAB_NOT_SELECTED`)**: 좌측 목록(사이드바)이 접혀 `사이드바 보기` 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 검증을 약화하거나 자동으로 사이드바를 클릭하지 않고 안전 중단을 유지하며, 사용자가 좌측 사이드바를 펼친 상태(`Codex` 모드 표시)에서 재실행한다.

---

## 2. 무료 기존 자료 허용 경로 vs 신규 과금·쓰기 차단 경계

`#14104` 실화면 읽기 전용 조사로 확정한 경로·셀렉터를 그대로 재사용한다.

| 구분 | 경로 / 셀렉터 | 처리 |
|---|---|---|
| **허용 (무료 읽기 전용)** | `/caseManage/registryAiAnalysisList` (`#registryAiList table.gridTable-tbl`, `.rai-open`) | 기존 AI 법인등기부등본 분석 목록 조회 (`resultId`, `fileSeq` 추출, 모달/로딩 행 제외) |
| **허용 (무료 읽기 전용)** | `/apiManage/ajaxLoadRegistryAnalysisHistory` (`POST { resultid }`) | 기분석 상세 및 `extractedText`·`certifiedCopyData`·`boardMembersData`·`branchData` 조회 |
| **허용 (무료 읽기 전용)** | `/autoIssuanceRealEstateManage/autoIssuanceRealEstateList` (`#dt-basic-example`) | 부동산 기발급 목록 읽기 전용 조회 |
| **허용 (무료 읽기 전용)** | `/autoIssuanceCorporateRegistManage/autoIssuanceCorporateRegistList` (`#dt-basic-example`) | 법인 기발급 목록 읽기 전용 조회 |
| **차단 (신규 유료 열람·발급)** | `#cteate_autoissuancerealestate`, `.layer_autoissuancerealestate`, `#cteate_autoissuancecorporateregist`, `.layer_autoissuancecorporateregist`, `/autoIssuance*Layer`, `/autoIssuance*View`, `/autoAccountManage` | **하드 차단 (`COLAW_DENIED`)** — 클릭·열기 금지 |
| **차단 (신규 AI 분석·업로드·과금)** | `#raiAnalyzeBtn`, `/apiManage/ajaxAnalyzeLandRegisterCopy`, `/apiManage/ajaxLoadUnsavedRegistryAnalysis`, `/clientManage/ajaxUploadRegistryCertifiedCopyPdf` | **하드 차단 (`COLAW_DENIED`)** — 업로드·분석 과금 금지 |
| **차단 (고객등록·임기관리 쓰기)** | `.rai-prereg`, `.rai-watch-add`, `.rai-client`, `/clientManage/ajaxRegistryTermWatchAdd`, `/clientManage/*` | **하드 차단 (`COLAW_DENIED`)** |
| **차단 (기타 쓰기·외부 전송)** | 삭제, 인쇄, 캡쳐, 문자·팩스·메일·에러전송, `eForm`, 전자신청, `www.iros.go.kr` 직접 접속 | **하드 차단 (`COLAW_DENIED`)** |

- 기발급·로컬 PDF가 없어 신규 유료 열람·발급이 반드시 필요한 경우에도 자동 실행하지 않고 `issue-plan`(참고 수수료 열람 700원 / 발급 1,000원 + 코로 포인트/크레딧 별도 확인, SHA-256 확인 토큰) 안내만 제공한다.
- **자연어 신규 발급·유료 요청, 명시 동작, 중첩 파라미터 일관 차단**: `"새 등기부를 발급해 주세요"` 같은 자연어 신규 발급·유료 요청, 명시 동작(`action: "pay"`·`"issue"`·`"upload"` 등), 중첩 파라미터(`params.options.pay=true`, 배열 내부 금지 키 등)는 의도 분류와 안전 가드 양쪽에서 모두 거부한다. 기존 기발급 목록·이력 조회(`"기발급 목록 조회해줘"`, `"이미 발급된 등기부 조회해줘"`, `"열람일시 확인해줘"`)는 그대로 허용된다.

---

## 3. 법인 식별 및 미확인 구분 규율

### 3.1 엄격 식별자·구분 가드

- `resultId`, `fileSeq`, `seq`는 **선행 0 없는 `1` 이상의 안전한 십진 정수(`/^[1-9]\d*$/`)**만 허용한다(`"097001"`, `"0"`, `0`, `1.5`, `Infinity`, `""`, `null`, 비숫자 즉시 거부).
- **목록·상세 각각 독립 검증 및 별칭 충돌 차단**: `listRow`와 `detailPayload`를 병합 전 각각 검증하고, 상위 및 `_ids` 내부 별칭(`resultId`/`resultid`/`result_id`, `fileSeq`/`fileseq`/`file_seq`, `seq`/`autoissuancerealestateseq`/`autoissuancecorporateregistseq`) 간 충돌을 모두 차단한다. 양측 간 `resultId`/`fileSeq`/`seq`가 다르거나 공통 일치 ID가 없으면 병합하지 않고 `COLAW_DENIED`로 차단한다.
- **미확인 자료 병합 금지**: 목록 행이나 상세 `certifiedCopyData`의 식별자(`법인등록번호`·`고유번호`)가 누락/빈 값/형식 오류인 경우 다른 출처 값으로 조용히 덮어써 확정 처리하지 않고 `LIST_ROW_IDENTITY_UNCONFIRMED`·`DETAIL_IDENTITY_UNCONFIRMED`로 `UNCONFIRMED`(`fullyConfirmed: false`) 유지한다.
- `kind`는 생략 시에만 기본값(`corporate`)을 적용하며, 명시적으로 전달된 비허용 구분(`""`, `null`, `"CORPORATE"`, `"draft"` 등, 허용: `"corporate"`, `"real_estate"`)은 임의 보정하지 않고 `COLAW_DENIED`로 차단한다.
- `법인등록번호`는 정확히 `NNNNNN-NNNNNNN` 형식만 유효 식별자로 인정한다. `부동산고유번호`는 정확히 `NNNN-NNNN-NNNNNN` 형식만 인정한다.

### 3.2 법인 식별 키 및 5분류

- **법인 식별 키**: `법인등록번호`, `등기번호`, `관할등기소`, `분석번호(resultId)`, `발급/열람일시`

| 분류 | 판별 기준 | 필수 행동 |
|---|---|---|
| **미조회 (`NO_MATCH`)** | 결과 0건 | 창작·**자동 유료발급 금지**. 검색어·종류를 표시하고 기보유 로컬 PDF 또는 조건 완화를 확인한다. |
| **동일·유사 상호 충돌 (`AMBIGUOUS_CORP_IDENTITY`)** | 정규화 상호가 같으나 서로 다른 `법인등록번호`/`등기번호`/`관할등기소`가 2개 이상이거나 확정·미확인 행이 혼재 | 상호만으로 단정하지 않고 `법인등록번호`·`등기번호`·`관할등기소`·`resultId` 구분표를 제시해 사용자 확정을 요청한다. |
| **미확인 (`UNCONFIRMED_IDENTITY`)** | `법인등록번호` 누락 또는 형식 오류 등 식별 불가 상태(단건 포함) | **절대 확정(`SINGLE_CONFIRMED`)으로 취급하지 않고** 미확인 사유(`CORP_REG_NO_MISSING`, `CORP_REG_NO_INVALID` 등)를 명시한다. |
| **다건/복수 시점 (`MULTIPLE_RECORDS`)** | 동일 법인의 복수 시점 분석본 또는 2건 이상(`total > 1`, `lastPage > 1`) | 날짜·`resultId`·관할·식별 상태 요약표를 제시해 열람할 1건을 지정하도록 안내한다. |
| **단건 확정 (`SINGLE_CONFIRMED`)** | 정확히 1건(`total <= 1`, `lastPage <= 1`)이고 유효 식별자 확인 완료 | 원문 병렬 보기 및 위험 경고 요약을 진행한다. |

### 3.3 `미확인` 구분 항목 (추정 금지)

아래 항목은 절대 추정값이나 `0`·`정상`으로 채우지 않고 `unconfirmedItems`로 별도 표기한다.

- `RAW_TEXT_MISSING`: 원문 텍스트(`extractedText`) 누락 또는 이미지 스캔본(텍스트 미추출)
- `CORP_REG_NO_MISSING` / `CORP_REG_NO_INVALID`: 법인등록번호 누락 또는 형식 오류
- `CORP_NAME_MISMATCH` / `CORP_REG_NO_MISMATCH` / `CAPITAL_MISMATCH`: AI 분석 요약과 원문 파싱 값 불일치
- `OFFICER_DATE_UNCONFIRMED`: 임원 취임일·중임일 또는 임기만료일 미기재
- `OFFICER_COUNT_MISMATCH`: AI `boardMembersData` 현행 임원 수와 원문 파싱 현행 임원 수 불일치

---

## 4. 분석 결과와 원문 병렬 보기 규율

- **좌측 대화 답변 구성**:
  1. **법인/부동산 식별표** (`상호`, `법인등록번호`/`고유번호`, `등기번호`, `관할등기소`, `resultId`, `fileSeq`, `분석/열람일시`, `식별 상태`)
  2. **갑구·을구 / 임원 만기 위험 요약표** (`riskLevel`, `warnings[]`, 유효 근저당/만료 경과·임박 임원, 말소·부기등기 추적 결과)
  3. **확인 vs 미확인 구분표** (`confirmedFields` vs `unconfirmedItems`, 불일치 항목은 양쪽 값 병기)
  4. **안전 메타** (반드시 하단 명시):
     - `readOnly: true`, `existingDataOnly: true`, `newPaidIssuanceBlocked: true`, `paidCharged: false`, `uploaded: false`, `saved: false`, `registered: false`, `submitted: false`, `printed: false`
- **우측 내장 브라우저 가시 패널**:
  - **Claude Desktop (`Code` 탭)**: **`브라우저 패널에서 열기`**로 가시 패널에 기존 등기부 AI 분석 상세 또는 원문 병렬 보기 화면을 열어 좌측 답변과 나란히 표시한다.
  - **ChatGPT Desktop (`Codex` 모드)**: **`Ctrl+Shift+B`** 가시 내장 브라우저 패널에 동일 화면을 열어 좌측 답변과 나란히 표시한다.

---

## 5. 앱별 한계 및 신뢰 출처·합성 경계

- **한계 정직 안내**:
  - 실 코로가 `window.open` 새 팝업을 띄워 가시 패널 밖으로 분리되는 경우 우회하지 않고 한계를 알린다.
  - 스캔 이미지 PDF 뷰어는 텍스트가 추출되지 않을 수 있으므로 `RAW_TEXT_MISSING` / `미확인`으로 처리한다.
  - **Claude Desktop (`Code` 탭)**: 기본 AXTree 읽기 도구는 `data-params` 등 속성을 숨길 수 있으므로 필요한 비민감 메타(`resultid`, `fileseq`)만 읽기 전용 `javascript_tool`로 추출한다(비밀값·쿠키·저장소 접근 금지).
  - **ChatGPT Desktop (`Codex` 모드)**: **턴 간 탭 미유지** 특성을 고려해 목록 검색 → 법인 식별 → 상세·원문 병렬 조회를 가능한 한 단일 턴 안에 완결한다. **페이지 전역 JS 함수 직접 호출 불가** 환경이므로 UI 검색·클릭·링크 이동으로 조작한다.
- **신뢰 출처 vs 합성 경계**:
  - 공통 인증 스크립트(`scripts/colaw-browser-login.ps1`)의 신뢰 출처 게이트는 **실제 `https://colaw.co.kr/`(HTTPS 단일 문서 + 외부 주소창 일치)에만 적용**된다. 로컬 합성 등기부 픽스처(`http://127.0.0.1`)를 신뢰 출처로 예외 허용하거나 보안 검증을 완화하지 않는다.
  - 시연·검수·MP4/PNG 촬영 시에는 합성 등기부 데이터만 사용하고, 실사건·개인정보·계정·인증 화면을 노출하지 않는다.
