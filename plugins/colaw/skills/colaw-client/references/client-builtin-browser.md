# Windows 내장 브라우저 `colaw-client` 고객 조회 절차

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 공식 내장 브라우저에서 코로(`https://colaw.co.kr/`) **고객(의뢰인·거래처)을 읽기 전용으로 검색하고, 동명이인·다건·미조회·단건을 구분해 상세를 옆 패널에 표시**하는 절차다. 고객 등록·수정·삭제·통합·발송·자동 로그인은 절대 수행하지 않는다.

> **절대 원칙**
> - **기존 세션 우선**: `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`로 세션 상태를 먼저 확인한다. `AUTHENTICATED`면 기존 인증 탭을 재사용한다.
> - **자동 로그인 금지**: 미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`)·중복(`DUPLICATE_SESSION`)·OTP(`NEED_HUMAN_OTP`)·캡차(`NEED_HUMAN_CAPTCHA`)·승인창(`APPROVAL_PROMPT_DETECTED`)·잘못된 창/출처 시 즉시 중단한다. 로그인은 사용자 명시 요청 시에만 `colaw-login`으로 안내한다.
> - **등록 금지**: 검색 결과가 0건(`NO_MATCH`)이거나 대상이 불분명해도 **고객을 신규 등록하지 않으며**, 빈 `client_seq=0` 작성 폼을 열지 않는다.
> - **승인창 대신 클릭 금지**: `Allow`, `Approve`, `허용`, `승인`, `항상 허용`, `관리자 액세스 없이 계속` 버튼이 보이면 즉시 중단한다.
> - **민감정보 마스킹**: 주민등록번호·13자리 법인등록번호는 `******-*******`, 전화·휴대폰·팩스는 끝 4자리(`***-1234`), 이메일은 `h***@domain`으로 가려서 표시한다.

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
| `AUTHENTICATED` / `0` | 기존 인증 탭 재사용 후 고객 검색 진행 |
| `UNAUTHENTICATED` / `0` (또는 `CONTROLS_OUTSIDE_VIEWPORT` / `10`) | 자동 로그인 금지. 미인증 사실을 알리고 명시 요청 시 `colaw-login` 안내 |
| `EXPIRED` (`SESSION_EXPIRED`) / `25` | 세션 만료. 자동 로그인 금지, 사용자 확인 후 `colaw-login` 안내 |
| `DUPLICATE_SESSION` / `23` | 중복 로그인 경고(만료보다 우선). 즉시 중단, 창 보존 |
| `NEED_HUMAN_OTP` / `20`, `NEED_HUMAN_CAPTCHA` / `22` | 즉시 중단, 사용자 직접 인증 후 재확인 |
| `APPROVAL_PROMPT_DETECTED` / `12` | 대신 클릭 금지, 사용자 확인 대기 |
| `DESKTOP_LOCKED`·`WINDOW_NOT_FOREGROUND`·`TAB_NOT_SELECTED`·`PRECHECK_FAILED` / `10` | 창·탭·주소창 조건을 바로잡은 뒤 재확인 |

- **ChatGPT Desktop 목록(사이드바) 접힘 한계 (`TAB_NOT_SELECTED`)**: 좌측 목록(사이드바)이 접혀 `사이드바 보기` 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 검증을 약화하거나 자동으로 사이드바를 클릭하지 않고 안전 중단을 유지하며, 사용자가 좌측 사이드바를 펼친 상태(`Codex` 모드 표시)에서 재실행한다.

---

## 2. 고객 검색 (`/clientManage/clientMainList`)

### 2.1 검색 폼 (`#searchForm`) 필드

| 필드 (`name`) | 의미 | 허용값 / 비고 |
|---|---|---|
| `searchgubun` | 검색 대상 | `의뢰인(상호)`(기본), `대표자`, `담당자`, `임원명`, `주소`, `전화`, `상호변경이력` |
| `searchword` | 검색어 | 사용자가 지정한 상호·대표자·키워드 (빈 값 전체 조회 금지) |
| `gubun` | 법인격 구분 | 선택적 필터 (`법인/비법인`, `자연인(사업자)`, `자연인` 등) |
| `category` | 고객 그룹 | 선택적 필터 |
| `forcePaging` | 페이지 크기 | `10`~`50` |
| `currentPage` | 페이지 번호 | 기본 `1` (`#pagingForm` 숨은 필드 유지) |

### 2.2 결과 추출

- 표: `table#dt-basic-example` (또는 `table.gridTable-tbl`)
- 총건수: `.grid-count-wrap strong`
- 페이지 정보: `.paging-wrap` (`li.active`, `제일 뒤로` 버튼의 마지막 페이지 번호)
- 행 식별자: 각 행 `[data-params]` JSON의 `clientseq`, `ref`, `reforder`
- 액션 열(`연계작업`, `이력`)은 결과 요약에서 제외하고 클릭하지 않는다.

---

## 3. 동명이인 · 다건 · 미조회 · 단건 4분류 규율

검색 결과를 받은 뒤 반드시 아래 4가지 중 하나로 먼저 분류한다. **추측으로 대상을 선택하거나 바로 사건 검색·등록으로 넘어가지 않는다.**

| 분류 | 판별 기준 | 필수 행동 |
|---|---|---|
| **미조회 (`NO_MATCH`)** | 결과 0건 | 결과를 지어내지 않는다. **고객 등록 금지.** 사용한 검색조건(`searchgubun`, `searchword`, 법인격·그룹)을 그대로 알리고 철자 확인 또는 `대표자`·`상호변경이력` 재검색을 제안한다. |
| **동명이인 (`HOMONYM_AMBIGUOUS`)** | 서로 다른 `clientseq` 2건 이상이 동일한 `상호` 또는 동일한 `대표자`명을 공유 | **상세 열기 및 후속 사건 검색 즉시 중단.** 아래 마스킹 구분표를 제시하고 사용자가 정확한 고객(`clientseq`·관리번호)을 고르게 한다. |
| **다건 (`MULTIPLE_MATCHES`)** | 동명이인은 아니지만 행 2건 이상, 또는 `total > 1`, 또는 `lastPage > 1` | 총건수·현재 페이지/마지막 페이지와 마스킹 요약표를 제시하고 대상 지정 또는 법인격·그룹·검색어 축소를 요청한다. |
| **단건 (`SINGLE_MATCH`)** | 정확히 1건(`total <= 1`, `lastPage <= 1`) | 고객 범위(`clientScope`: `clientseq`, `ref`, `reforder`, `상호`, `대표자`)를 고정하고 `clientInfo` 상세를 옆 패널에 표시하거나, 요청 시 동일 고객 범위로 `colaw-case` 사건 검색에 인계한다. |

### 동명이인·다건 마스킹 구분표 필수 열

| 순번 | 관리번호 | 상호 | 대표자 | 법인격 | 주소(시/군/구) | 연락처(끝 4자리) | 사건수 | `clientseq` |
|---:|---|---|---|---|---|---|---:|---:|

---

## 4. 고객 상세 (`/clientManage/clientInfo`) 및 옆 패널 표시

1. **ID 가드 필수**: `client_seq`(`clientseq`, `client_ref`)는 `1` 이상의 안전한 십진 정수일 때만 연다(소수 `1.5`, `Infinity`, `0`, 빈 값, 비숫자, 안전 정수 초과 차단). `client_reforder`는 `0` 이상의 안전한 십진 정수만 허용한다. `client_seq`가 `0`이거나 비어 있으면 **절대 열지 않는다**(작성 폼 진입 방지). 초기 검색·후속 필터의 추가 조건(`extra`/`--set`)에서도 쓰기·등록·삭제 키를 차단하며, 빈 초기 범위에서 고객을 처음 지정하면 즉시 해당 고객 범위로 고정한다.
2. **읽기 범위**: 1차 조회는 `고객정보` 탭만 읽는다. 담당자·임원·지점·등기부등본·파일 탭 변경이나 다운로드는 하지 않는다.
3. **옆 패널 병렬 표시**:
   - **Claude Desktop (`Code` 탭)**: **`브라우저 패널에서 열기`**로 가시 패널에 고객 상세 화면을 열고, 좌측 답변에 마스킹 요약을 나란히 정리한다.
   - **ChatGPT Desktop (`Codex` 모드)**: **`Ctrl+Shift+B`** 가시 내장 브라우저 패널에 고객 상세 화면을 열고, 좌측 답변과 나란히 표시한다.
4. **응답 안전 메타**: 보고 끝에 `readOnly: true`, `registered: false`, `saved: false`, `submitted: false`, `printed: false`를 명시한다.

---

## 5. 절대 금지 동작

- **고객 신규 등록**: 직접 입력 등록, AI 법인등기부등본/사업자등록증 고객등록, 빈 `client_seq=0` 작성 폼 열기
- **수정·저장·삭제·통합**: 고객정보 저장/수정/삭제, `중복고객통합`, 휴지통 이동·복원·영구삭제
- **연계작업·생성**: 행의 `연계작업`(사건 생성·빠른비용 생성·변경등기 생성)
- **출력·발송·결제**: `만기안내문 출력`, 화면인쇄, 엑셀 다운로드, 문자(`smsTextView`)·메일·팩스 발송, 카드결제
- **우회**: 승인/권한 버튼 대신 클릭, 무단 자동 로그인, `colaw-client` 단독 복사 환경에서의 외부 쓰기 경로 호출

---

## 6. 앱별 주의사항 및 한계

- **Claude Desktop (`Code` 탭)**: 기본 AXTree 읽기 도구(`read_page`, `find`)는 HTML `id`·숨은 필드·`data-params`를 가릴 수 있다. 필요한 식별자는 읽기 전용 `javascript_tool`로 추출하되 입력값·쿠키·저장소는 읽지 않는다. 실 코로가 `window.open` 새 팝업을 띄워 패널이 분리되면 우회 등록하지 말고 한계를 안내한 뒤 가시 패널 내 확인 가능한 경로만 사용한다.
- **ChatGPT Desktop (`Codex` 모드)**: **턴 간 탭 미유지**가 관찰되었으므로 고객 검색 → 결과 판별 → (단건 시) 상세 확인까지 한 턴 안에서 수행하고, 후속 턴에서 상세나 사건 검색을 이어갈 때는 고정된 `clientScope`(`clientseq`, `상호`)로 재진입해 범위를 유지한다. **페이지 전역 JS 함수 직접 호출 불가** 환경이므로 UI 폼 입력과 검색 버튼 클릭으로 조작한다.
- **합성 데이터 우선 및 실제 인증·합성 조회 경계**: 공통 인증 스크립트(`scripts/colaw-browser-login.ps1`)의 신뢰 출처 게이트는 **실제 `https://colaw.co.kr/`(HTTPS 단일 문서 + 외부 주소창 일치)에만 적용**된다. 로컬 합성 조회 픽스처(`http://127.0.0.1`)를 신뢰 출처로 예외 허용하거나 보안 검증을 완화하지 않는다. 실증·시연·캡처 시에는 합성 조회 환경의 합성 데이터만 사용하고, 실제 인증 세션의 실고객·실사건·개인정보·계정·인증 화면을 노출하지 않는다.
