# Windows 내장 브라우저 `colaw-expense` 저장 견적 조회·비교 절차

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 공식 내장 브라우저에서 코로(`https://colaw.co.kr/`) **이미 저장된 비용내역서(단독 빠른비용 및 사건 비용내역서)를 읽기 전용으로 조회하고, 서로 다른 견적을 식별해 소계·부가세·합계를 검산하며 항목별로 비교**하는 절차다. 신규 계산·조건 변경 재계산·저장·수정·삭제·사건전환·전송·인쇄·자동 로그인은 절대 수행하지 않는다.

> **절대 원칙**
> - **기존 세션 우선**: `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`로 세션 상태를 먼저 확인한다. `AUTHENTICATED`면 기존 인증 탭을 재사용한다.
> - **자동 로그인 금지**: 미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`)·중복(`DUPLICATE_SESSION`)·OTP(`NEED_HUMAN_OTP`)·캡차(`NEED_HUMAN_CAPTCHA`)·승인창(`APPROVAL_PROMPT_DETECTED`)·잘못된 창/출처 시 즉시 중단한다. 로그인은 사용자 명시 요청 시에만 `colaw-login`으로 안내한다.
> - **신규 계산(`colaw-calc`)과 명확한 구분**: `colaw-expense`는 **이미 저장된 비용내역서 읽기·검산·비교 전용**이다. 조건을 바꿔 다시 계산하거나 신규 견적을 뽑아 달라는 요청은 `colaw-calc`로 구분 안내하고, `#expense-auto-calculate`/`빠른비용 계산하기`/`재계산`을 절대 누르지 않는다.
> - **저장 금지**: 조회·비교 중 `#insert-expense`(저장), `#update-expense`(수정), `#save-as-expense`(복제 저장), `#delete-expense`(삭제), 빈 `casebasicsseq=0` 작성 폼을 절대 열거나 누르지 않는다.
> - **승인창 대신 클릭 금지**: `Allow`, `Approve`, `허용`, `승인`, `항상 허용`, `관리자 액세스 없이 계속` 버튼이 보이면 즉시 중단한다.
> - **민감정보 마스킹 및 합성 데이터**: 주민번호·13자리 법인등록번호는 `******-*******`, 전화·휴대폰·팩스는 끝 4자리(`***-1234`), 이메일은 `h***@domain`으로 가린다. 시연·검수에서는 합성 저장 견적 데이터만 사용한다.

---

## 1. 사전 세션 확인 및 안전 중단

```powershell
# 모의 사전점검 (UIA 미호출)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App claude -Mode check -DryRun

# 실제 UIA 세션 확인 (입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<스킬폴더>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

| 상태 / 종료코드 | 대응 |
|---|---|
| `AUTHENTICATED` / `0` | 기존 인증 탭 재사용 후 저장 견적 목록·상세 조회 진행 |
| `UNAUTHENTICATED` / `0` (또는 `CONTROLS_OUTSIDE_VIEWPORT` / `10`) | 자동 로그인 금지, 명시 요청 시 `colaw-login` 안내 |
| `EXPIRED` (`SESSION_EXPIRED`) / `25` | 세션 만료. 자동 로그인 금지, 사용자 확인 후 `colaw-login` 안내 |
| `DUPLICATE_SESSION` / `23` | 중복 로그인 경고(만료보다 우선). 즉시 중단, 창 보존 |
| `NEED_HUMAN_OTP` / `20`, `NEED_HUMAN_CAPTCHA` / `22` | 즉시 중단, 사용자 직접 인증 후 재확인 |
| `APPROVAL_PROMPT_DETECTED` / `12` | 대신 클릭 금지, 사용자 확인 대기 |
| `DESKTOP_LOCKED`·`WINDOW_NOT_FOREGROUND`·`TAB_NOT_SELECTED`·`PRECHECK_FAILED` / `10` | 창·탭·주소창 조건을 바로잡은 뒤 재확인 |

- **ChatGPT Desktop 목록(사이드바) 접힘 한계 (`TAB_NOT_SELECTED`)**: 좌측 목록(사이드바)이 접혀 `사이드바 보기` 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 검증을 약화하거나 자동으로 사이드바를 클릭하지 않고 안전 중단을 유지하며, 사용자가 좌측 사이드바를 펼친 상태(`Codex` 모드 표시)에서 재실행한다.

---

## 2. 신규 계산(`colaw-calc`)과 저장 견적 조회(`colaw-expense`)의 구분

| 사용자 요청 유형 | 처리 경로 | 실행 규칙 |
|---|---|---|
| "저장된 견적 목록 보여줘", "기존 비용내역서 읽어줘", "소계·합계 검산해줘" | **`colaw-expense`** (`SAVED_EXPENSE_READ`) | 저장된 내역서만 읽기 전용 조회 + 4단계 산술 검산 |
| "견적 A랑 B 항목별로 비교해줘", "과밀·비과밀 저장 견적 차이 알려줘" | **`colaw-expense`** (`SAVED_EXPENSE_COMPARE`) | 서로 다른 `(division, casebasicsseq, diaryyear)` 2건 식별 → 각각 검산 → 항목별 비교 및 차액 검산 |
| "자본금 5천만으로 새로 계산해줘", "조건 바꿔서 재계산해줘", "G1002 비용 뽑아줘" | **`colaw-calc`** (`NEW_CALCULATION_REDIRECT`) | 본 스킬에서 계산 버튼 클릭 금지 → `colaw-calc`로 구분 안내 |
| "이 견적 저장해줘", "수정/삭제/사건등록/인쇄/국세청 전송해줘" | **차단** (`FORBIDDEN_MUTATION`) | 즉시 거부 및 안전 중단 |

---

## 3. 빠른비용내역 목록 조회 (`/caseManage/quickExpenseMainList`) 및 서로 다른 견적 식별

### 3.1 검색 폼 (`#searchForm`) 필드

| 필드 (`name`) | 의미 | 기본 / 주의 |
|---|---|---|
| `searchnameoption` | 검색 대상 | `의뢰인`, `상대방`, `사건명` |
| `searchword` | 검색어 | 의뢰인명 또는 사건명 |
| `datefrom` / `dateto` | 작성일 범위 | **주의**: 코로 기본값이 **최근 1년**이다. 검색어만 주어지고 명시 기간이 없으면 `datefrom=2000-01-01`로 확장해 과거 저장 견적 누락을 방지한다. |
| `forcePaging` / `currentPage` | 페이지 크기 / 번호 | `10`~`50`, 기본 `1` (`#pagingForm` 유지) |

### 3.2 서로 다른 견적 식별 규율

각 견적은 아래 복합 키와 요약 정보로 고유 식별한다.

- **고유 식별 키**: `(division, casebasicsseq, diaryyear)` — 예: `single:96001:2026`, `case:96003:2026`
- **구분(`division`)**:
  - `single`: 빠른비용내역(사건 없이 만든 단독 비용내역서)
  - `case`: 사건 비용내역서(사건에 딸린 비용내역서)
- **식별 표시 항목**: `사건명`, `의뢰인`, `상대방`, `작성일`, `비용합계`, `구분(single/case)`, `casebasicsseq`, `diaryyear`
- **동일 견적 중복 비교 차단**: 비교 대상 A와 B의 `(division, casebasicsseq, diaryyear)`가 같으면 비교하지 않고 `COLAW_SAME_EXPENSE`로 중단해 서로 다른 2건을 선택하도록 안내한다.
- 목록의 `사건등록`(사건으로 전환) 열과 `빠른비용 계산하기` 버튼은 요약에서 제외하고 **절대 클릭하지 않는다**.

### 3.3 목록 4분류 규율

| 분류 | 판별 기준 | 필수 행동 |
|---|---|---|
| **미조회 (`NO_MATCH`)** | 결과 0건 | 창작·**신규 계산·저장 금지**. 적용된 검색어·기간을 표시하고 조건 완화 여부를 질문한다. |
| **제목 중복 모호 (`AMBIGUOUS_DUPLICATE_TITLE`)** | 정규화 `사건명` 또는 `의뢰인+사건명`이 겹치는 서로 다른 `quoteKey` 2건 이상 | 혼동 방지를 위해 작성일·구분·금액·`casebasicsseq` 구분표를 먼저 제시하고 사용자 확정을 요청한다. |
| **다건 (`MULTIPLE_MATCHES`)** | 행 2건 이상, 또는 `total > 1`, 또는 `lastPage > 1` | 총건수·페이지·마스킹 요약표를 제시해 상세 조회 1건 또는 비교할 서로 다른 2건을 지정하도록 안내한다. |
| **단건 (`SINGLE_MATCH`)** | 정확히 1건(`total <= 1`, `lastPage <= 1`) | 허용 읽기 전용 경로(`/caseManage/popupExpenseView`)로 상세를 읽고 4단계 검산 후 옆 패널에 표시한다. |

---

## 4. 저장 견적 상세 (`/caseManage/popupExpenseView`) 읽기 및 4단계 소계·합계 검산

### 4.1 ID · 구분 가드

- `casebasicsseq`와 `diaryyear`는 목록·상세·비교 모두에서 **선행 0 없는 `1` 이상의 안전한 십진 정수(`/^[1-9]\d*$/`)**만 허용한다(`096001`·`02026`·소수 `1.5`·`Infinity`·`0`·빈 값·비숫자·안전 정수 초과 거부). 동일 견적을 `96001`과 `096001`로 우회 비교하거나 빈 `casebasicsseq=0` 작성 폼을 여는 동작을 **절대 금지**한다.
- `division`은 생략 시에만 `"single"`을 기본 적용한다. 명시적으로 전달된 `"draft"`·빈 값(`""`)·`null`·대소문자 불일치 등 명시된 비허용 구분(허용: `"single"`, `"case"`)은 목록·상세·비교 모두에서 `"single"`로 임의 보정하지 않고 즉시 차단한다.

### 4.2 DOM 추출 대상 및 금액·자리표시 행 구분 원칙

- 공과금 항목: `input[name="gongMoneyList[i].name"]`, `input[name="gongMoneyList[i].money"]` (`code` 선택)
- 보수액 항목: `input[name="boMoneyList[i].name"]`, `input[name="boMoneyList[i].money"]` (`code` 선택)
- 합계 입력란: `#gongsumvalue`(공과금 소계), `#bosumvalue`(보수액 소계), `#dcsumvalue`(부가가치세), `#totalsumvalue`(총합계)
- 계산 근거(`basis`): 의뢰내용, 과세표준, 시가표준액, 채권할인율, 지역/과밀 여부 등 화면 입력값(비밀번호·hidden 제외)
- **금액 형식 엄격 파싱**: 순수 정수 또는 정확한 3자리 천단위 쉼표 형식(`463,400`, `463,400원`, `0`, `0원`)만 허용한다. 잘못된 쉼표(`12,34원`, `1,2345`), 숫자 내부 공백(`1 2 3`, `1 000원`), 선행 0(`0100`), 소수(`12.5`)는 즉시 거부(`COLAW_BAD_AMOUNT`)한다.
- **실제 금액 미확인 vs 정상 `0원` vs 빈 화면 자리표시 행**:
  - **정상 `0원`**: 항목명 또는 코드가 있고 금액이 명시적으로 `0`/`"0"`/`"0원"`인 경우(예: 공증료 `0원`) 정상 확인 행으로 처리한다.
  - **실제 금액 미확인**: 항목명 또는 코드가 존재하는데 금액이 비어 있거나 누락된 행(예: `{ name: "누락" }`, `{ name: "인지대", money: "" }`)은 절대 `0원`으로 치환하지 않고 `UNCONFIRMED_ITEM_AMOUNT` 경고와 함께 **검산 성공(`ok: true`)을 금지**한다. 비교표에서는 `amount: null`, `diff: null`, `status: "UNCONFIRMED"`로 표시한다.
  - **빈 화면 자리표시 행**: 항목명과 코드가 **모두 비어 있고** 금액도 비어 있거나 정상 `0원`인 빈 슬롯만 근거 있게 자리표시 행(`EMPTY_PLACEHOLDER`)으로 구분해 합산·비교에서 제외하고 개수를 기록한다. 항목명이 비어 있어도 금액이 양수이면 제외하지 않고 합산에 포함하며 `UNNAMED_NONZERO_ITEM` 경고를 낸다.

### 4.3 4단계 산술 검산 (필수)

1. **공과금 소계 검산**: `Σ gongMoneyList[i].money` vs `#gongsumvalue` (차액 `0` 확인, 불일치 시 경고)
2. **보수액 소계 검산**: `Σ boMoneyList[i].money` vs `#bosumvalue` (차액 `0` 확인, 불일치 시 경고)
3. **부가세 10% 교차 검산**: `#dcsumvalue` vs `round(보수액 소계 × 10%)` (면세·할인·수기조정으로 차이가 날 수 있으므로 화면 원문을 유지하고 경고로 표시)
4. **총합계 교차 검산**: `#totalsumvalue` vs `공과금 소계 + 보수액 소계 + 부가세` 및 `공과금 항목 합 + 보수액 항목 합 + 부가세` (차액 `0` 확인, 불일치 시 경고)

- **금액 판단 기준**: 이 결과는 사무소가 코로에 저장·계산한 참고값이며, 산술 검산 외 법정 요율·적정성 판단은 사람이 확인한다.

---

## 5. 항목별 비교표 규율 (서로 다른 견적 A vs B)

서로 다른 2건의 저장 견적을 비교할 때는 아래 5개 표를 순서대로 정리한다.

1. **견적 식별표 (A vs B)**: `구분(single/case)`, `casebasicsseq`, `diaryyear`, `사건명`, `의뢰인`, `작성일`, `검산 결과`
2. **공과금 항목별 비교표**: `항목 | 견적 A (원) | 견적 B (원) | 차액 B-A (원) | 상태` (`SAME` / `INCREASED` / `DECREASED` / `ONLY_IN_A` / `ONLY_IN_B`)
3. **보수액 항목별 비교표**: `항목 | 견적 A (원) | 견적 B (원) | 차액 B-A (원) | 상태`
4. **소계·부가세·총합계 비교 및 차액 합계 검산표**:
   - `공과금 소계 차액 == Σ 공과금 항목 차액`
   - `보수액 소계 차액 == Σ 보수액 항목 차액`
   - `공과금 소계 차액 + 보수액 소계 차액 + 부가세 차액 == 총합계 차액`
5. **계산근거(`basis`) 차이표**: 변경·추가·삭제된 근거 필드만 마스킹해 표시

- 동일 항목명이 여러 행으로 존재하는 경우에도 행 인덱스로 구분해 누락 없이 비교한다.

---

## 6. 답변 옆 내장 브라우저 표시 및 안전 메타

- **Claude Desktop (`Code` 탭)**: **`브라우저 패널에서 열기`**로 가시 패널에 비교 대상 저장 견적 화면(`/caseManage/popupExpenseView`)을 열고 좌측 비교·검산 답변과 나란히 표시한다.
- **ChatGPT Desktop (`Codex` 모드)**: **`Ctrl+Shift+B`** 가시 내장 브라우저 패널에 저장 견적 화면을 열어 좌측 답변과 나란히 표시한다.
- 실 코로가 `window.open` 새 팝업을 띄워 패널 밖으로 분리되는 경우, 우회 등록 없이 한계를 알리고 가시 패널 내 확인 가능한 경로만 사용한다.
- 보고 끝에 항상 아래 안전 메타를 명시한다:
  - `readOnly: true`, `recalculated: false`, `saved: false`, `submitted: false`, `printed: false`, `registered: false`

---

## 7. 절대 금지 동작

- **저장·수정·복제·삭제**: `#insert-expense`(저장), `#update-expense`(수정), `#save-as-expense`(복제 저장), `#delete-expense`(삭제), 휴지통 삭제·복원·영구삭제
- **신규 계산·재계산**: `#expense-auto-calculate`, `빠른비용 계산하기`, 조건 변경 재계산 (`colaw-calc`로 안내)
- **사건전환·등록**: `#using-expense-make-case`, `사건등록`, 빈 `casebasicsseq=0` 작성 팝업 열기
- **출력·발송·전송·결제**: `#print-expense`, `#print-expense-imgsave`(인쇄·캡쳐), 엑셀 다운로드, 국세청 전송, 문자·메일·팩스 발송, 카드결제
- **우회**: 승인/권한 버튼 대신 클릭, 무단 자동 로그인

---

## 8. 앱별 주의사항 및 신뢰 출처·합성 경계

- **Claude Desktop (`Code` 탭)**: AXTree 기본 읽기 도구는 `input[name]`·`data-params` 속성을 숨길 수 있으므로 필요한 비민감 금액·항목명은 읽기 전용 `javascript_tool`로 추출한다(비밀값·쿠키·저장소 접근 금지).
- **ChatGPT Desktop (`Codex` 모드)**: **턴 간 탭 미유지** 특성을 고려해 목록 검색 → 서로 다른 2건 식별 → 상세 읽기 → 검산·비교를 가능한 한 단일 턴 안에 완결하고, 후속 턴 재진입 시 식별 키(`division`, `casebasicsseq`, `diaryyear`)를 다시 지정한다. **페이지 전역 JS 함수 직접 호출 불가** 환경이므로 UI 폼 입력과 검색 버튼 클릭·링크 이동으로 조작한다.
- **실제 인증과 합성 조회의 경계**: 공통 인증 스크립트(`scripts/colaw-browser-login.ps1`)의 신뢰 출처 게이트는 **실제 `https://colaw.co.kr/`(HTTPS 단일 문서 + 외부 주소창 일치)에만 적용**된다. 로컬 합성 견적 픽스처(`http://127.0.0.1`)를 신뢰 출처로 예외 허용하거나 보안 검증을 완화하지 않는다. 시연·검수·MP4/PNG 촬영 시에는 합성 저장 견적 데이터만 사용하고, 실사건·개인정보·계정·인증 화면을 노출하지 않는다.
