# Windows 내장 브라우저 `colaw-case` 사건 조회 절차

Claude Desktop `Code` 탭 또는 ChatGPT Desktop `Codex` 모드의 공식 내장 브라우저에서 코로(`https://colaw.co.kr/`) **같은 고객의 사건을 읽기 전용으로 검색하고, 후속 조건 필터링 시 고객 범위를 유지하며, 동명이인·다건·미조회·단건을 구분해 사건 상세를 옆 패널에 표시**하는 절차다. 사건 등록·수정·저장·삭제·전송·인쇄·자동 로그인은 절대 수행하지 않는다.

> **절대 원칙**
> - **기존 세션 우선**: `scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`로 세션 상태를 먼저 확인한다. `AUTHENTICATED`면 기존 인증 탭을 재사용한다.
> - **자동 로그인 금지**: 미인증(`UNAUTHENTICATED`)·만료(`EXPIRED`)·중복(`DUPLICATE_SESSION`)·OTP(`NEED_HUMAN_OTP`)·캡차(`NEED_HUMAN_CAPTCHA`)·승인창(`APPROVAL_PROMPT_DETECTED`)·잘못된 창/출처 시 즉시 중단한다. 로그인은 사용자 명시 요청 시에만 `colaw-login`으로 안내한다.
> - **범위 유지**: 후속 필터링("상업등기만", "진행/보정만", "2026년만")을 적용할 때 **기존 고정 고객 범위를 절대 비우거나 사무소 전체 사건으로 확장하지 않는다.**
> - **등록 금지**: 0건(`NO_MATCH`)이 나와도 **사건을 신규 등록하지 않으며**, 빈 `casebasicsseq=0` 작성 팝업을 열지 않는다.
> - **승인창 대신 클릭 금지**: `Allow`, `Approve`, `허용`, `승인`, `항상 허용`, `관리자 액세스 없이 계속` 버튼이 보이면 즉시 중단한다.
> - **민감정보 마스킹 및 합성 데이터**: 주민번호·13자리 법인등록번호는 `******-*******`, 전화·휴대폰·팩스는 끝 4자리(`***-1234`), 이메일은 `h***@domain`으로 가린다. 시연·검수에서는 합성 사건 데이터만 사용한다.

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
| `AUTHENTICATED` / `0` | 기존 인증 탭 재사용 후 사건 검색 진행 |
| `UNAUTHENTICATED` / `0` (또는 `CONTROLS_OUTSIDE_VIEWPORT` / `10`) | 자동 로그인 금지, 명시 요청 시 `colaw-login` 안내 |
| `EXPIRED` (`SESSION_EXPIRED`) / `25` | 세션 만료. 자동 로그인 금지, 사용자 확인 후 `colaw-login` 안내 |
| `DUPLICATE_SESSION` / `23` | 중복 로그인 경고(만료보다 우선). 즉시 중단, 창 보존 |
| `NEED_HUMAN_OTP` / `20`, `NEED_HUMAN_CAPTCHA` / `22` | 즉시 중단, 사용자 직접 인증 후 재확인 |
| `APPROVAL_PROMPT_DETECTED` / `12` | 대신 클릭 금지, 사용자 확인 대기 |
| `DESKTOP_LOCKED`·`WINDOW_NOT_FOREGROUND`·`TAB_NOT_SELECTED`·`PRECHECK_FAILED` / `10` | 창·탭·주소창 조건을 바로잡은 뒤 재확인 |

- **ChatGPT Desktop 목록(사이드바) 접힘 한계 (`TAB_NOT_SELECTED`)**: 좌측 목록(사이드바)이 접혀 `사이드바 보기` 상태이면 Codex 모드 전환 버튼이 UIA 트리에 노출되지 않아 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 검증을 약화하거나 자동으로 사이드바를 클릭하지 않고 안전 중단을 유지하며, 사용자가 좌측 사이드바를 펼친 상태(`Codex` 모드 표시)에서 재실행한다.

---

## 2. 사건 검색 (`/caseManage/caseMainList`)

### 2.1 검색 폼 (`#searchForm`) 필드

| 필드 (`name`) | 의미 | 기본 / 주의 |
|---|---|---|
| `searchnameoption` | 검색 대상 | `의뢰인`(기본), `상대방`, `사건명`, `사건일지번호`, `의뢰담당자`, `진행담당자` |
| `fquery` | 검색어 | 고정 고객명 또는 사용자 지정 검색어 |
| `datefrom` / `dateto` | 등록·조회 일자 범위 | **주의**: 코로 기본값이 **최근 1년**이다. 검색어만 주어지고 명시 기간이 없으면 `datefrom=2000-01-01`로 확장해 과거 사건 누락을 방지한다. |
| `firstcategory` | 대분류 | `부동산등기`, `상업(법인)등기`, `민사소송` 등 |
| `progressstatusfilter` | 진행상태 | `수임/미착수`, `착수/검토`, `접수/제출`, `진행/보정`, `종국/완료`, `판결수령`, `교부`, `철회`, `보류` |
| `mandatary` | 수임자 | 선택적 필터 |
| `forcePaging` / `currentPage` | 페이지 크기 / 번호 | `10`~`50`, 기본 `1` (`#pagingForm` 유지) |

### 2.2 결과 추출

- 표: `table#dt-basic-example` (또는 `table.gridTable-tbl`)
- 총건수: `.grid-count-wrap strong`
- 페이지 정보: `.paging-wrap` (`li.active`, `제일 뒤로` 마지막 페이지 번호)
- 행 식별자: 각 행 `[data-params]`의 `casebasicsseq`, `diaryyear` (있을 경우 `clientseq` 포함)
- 액션 열(`인쇄/요약/업로드`, `파일`, `비용/영수증/TAX/사건부`)은 요약에서 제외하고 클릭하지 않는다.

---

## 3. 동명이인 · 다건 · 미조회 · 단건 4분류 규율

| 분류 | 판별 기준 | 필수 행동 |
|---|---|---|
| **미조회 (`NO_MATCH`)** | 결과 0건 | 창작·**사건 신규 등록 금지**. 고정 고객 범위와 적용된 기간·대분류·상태를 그대로 표시하고, 어떤 조건을 완화할지 질문한다(자동 완화 금지). |
| **동명이인 (`HOMONYM_AMBIGUOUS`)** | 동일 `의뢰인` 이름에 서로 다른 고객 식별자(`clientseq`/대표자/관리번호) 2개 이상이 섞이거나 `colaw-client` 선행 조회에서 동명이인 감지 | **상세 열기 즉시 중단.** 고객 확정(또는 `사건일지번호`·`상대방` 지정)을 요청하고 마스킹 구분표를 제시한다. |
| **다건 (`MULTIPLE_MATCHES`)** | 동일 고객 범위에서 행 2건 이상, 또는 `total > 1`, 또는 `lastPage > 1` | 총건수·페이지·현재 범위를 표시하고 마스킹 요약표를 제시해 상세 확인 대상 선택 또는 후속 조건 필터링을 안내한다. |
| **단건 (`SINGLE_MATCH`)** | 정확히 1건(`total <= 1`, `lastPage <= 1`) | 허용 읽기 전용 탭으로 사건 상세를 확인하고 옆 패널에 표시한다. |

### 다건 요약표 필수 열

| 순번 | 사건일지번호 | 사건명 | 대분류 | 진행상태 | 의뢰인 | 상대방 | 접수일 | 담당자 |
|---:|---|---|---|---|---|---|---|---|

---

## 4. 후속 조건 필터링 및 범위 유지 규율 (멀티턴)

1. **현재 범위 명시**: 매 턴 답변 상단에 현재 고정 범위를 한 줄로 표시한다.
   - 예: `현재 범위: 의뢰인=한빛가상테크(주) (clientseq=9101) · 기간=2000-01-01~전체 · 대분류=상업(법인)등기 · 진행상태=진행/보정`
2. **AND 병합 원칙**: 후속 요청("상업등기만", "진행/보정 상태만", "2026년 접수 건만")은 기존 고정 고객(`clientScope`/`fquery`/`by`)과 누적 조건에 **AND 병합**한다.
3. **범위 이탈 금지**: 고객 조건을 비워 사무소 전체 사건으로 넓히거나, 사용자 확인 없이 다른 고객으로 바꾸지 않는다.
4. **후속 필터 0건 처리**: 후속 필터 결과가 `0건`이면 고정 고객 범위는 유지한 채 0건임을 알리고, **방금 추가한 필터만 해제/완화할지** 묻는다.
5. **명시적 고객 전환**: 사용자가 다른 고객 조회를 분명히 요청한 경우에만 `"새 고객 범위로 전환"`을 표시하고 이전 누적 필터를 초기화한다. 빈 초기 범위에서 고객을 처음 지정한 경우에도 전체 범위로 남기지 않고 즉시 해당 고객 범위로 고정한다.
6. **ChatGPT 턴 간 탭 재진입**: ChatGPT Desktop에서 다음 턴에 탭이 닫혀 있으면 `/caseManage/caseMainList`로 재진입해 **고정 고객 범위 + 누적 필터 전체**를 한 턴에 다시 적용한다.
7. **추가 조건(`extra`/`--set`) 쓰기 키 차단**: 초기 검색과 후속 필터 모두에서 `save`/`register`/`insert`/`update`/`delete`/`submit`/`print`/`send` 등 쓰기·등록 키(중첩 포함)를 허용하지 않는다.

---

## 5. 사건 상세 확인 및 옆 패널 표시

1. **ID 가드 필수**: `casebasicsseq`와 `diaryyear`는 모두 `1` 이상의 안전한 십진 정수일 때만 연다(소수 `1.5`, `Infinity`, `0`, 빈 값, 비숫자, 안전 정수 초과 차단). 빈 `casebasicsseq`(`0`/빈 값) 작성 팝업 열기는 **절대 금지**한다.
2. **허용 읽기 전용 탭 4종만 조회**:

| 탭 | 경로 | 내용 |
|---|---|---|
| `info` | `/caseManage/popupCaseInfo` | 사건·의뢰인·담당자·상대방·소송대리인 입력값 (`사건정보`) |
| `expense` | `/caseManage/popupExpenseView` | 공과금·보수액·소계·부가세·합계·계산근거 (`비용내역서`) |
| `limitday` | `/caseManage/popupCaseLimitDayList` | 법원 연동 기일·송무기일 (`기일정보`) |
| `account` | `/caseManage/popupCaseAccountList` | 사건지출·사건입금 목록·입금상태 (`사건회계`) |

   - **금액 판단 기준**: 비용내역서 금액은 사무소가 코로에서 입력·계산한 값이다. 조회 결과로만 전하고 적정성은 사람이 판단한다.
3. **옆 패널 병렬 표시**:
   - **Claude Desktop (`Code` 탭)**: **`브라우저 패널에서 열기`**로 가시 패널에 사건 상세(합성/조회) 화면을 열고 좌측 답변에 마스킹 요약을 나란히 표시한다.
   - **ChatGPT Desktop (`Codex` 모드)**: **`Ctrl+Shift+B`** 가시 내장 브라우저 패널에 사건 상세 화면을 열어 좌측 답변과 나란히 표시한다.
   - 실 코로가 `window.open` 새 팝업을 띄워 패널 밖으로 분리되는 경우, 우회 등록 없이 한계를 알리고 가시 패널 내 확인 가능한 경로만 사용한다.
4. **응답 안전 메타**: 보고 끝에 `readOnly: true`, `registered: false`, `saved: false`, `submitted: false`, `printed: false`를 명시한다.

---

## 6. 절대 금지 동작

- **사건 등록·복제**: `사건등록` 버튼, 빈 `casebasicsseq=0` 작성 팝업, `다른사건으로 저장`, 빠른비용 `사건전환`
- **수정·저장·삭제**: 사건정보 저장/수정, `선택삭제`/`삭제`, 휴지통 이동·복원·영구삭제
- **일괄·연계 처리**: `사건부 자동생성`, `입금체크`, `사건이전(연도 이월)`, 대법원 연동 해제/종결 변경
- **출력·발송·전송·결제**: 인쇄·엑셀·출력, 파일 업로드, 국세청 전송, 문자·팩스·메일·알람(쪽지) 발송, 카드결제
- **우회**: 승인/권한 버튼 대신 클릭, 무단 자동 로그인

---

## 7. 앱별 주의사항 및 한계

- **Claude Desktop (`Code` 탭)**: AXTree 기본 읽기 도구는 HTML `id`·`data-params`를 숨길 수 있으므로 필요한 비민감 식별자는 읽기 전용 `javascript_tool`로 추출한다(입력값·쿠키·저장소 접근 금지).
- **ChatGPT Desktop (`Codex` 모드)**: **턴 간 탭 미유지** 특성을 고려해 검색 → 필터 적용 → 상세 확인을 가능한 한 단일 턴으로 실행하고, 후속 턴 재진입 시 고정 범위를 재적용한다. **페이지 전역 JS 함수 직접 호출 불가** 환경이므로 UI 폼 입력과 검색 버튼 클릭으로 조작한다.
- **실사건·민감정보 보호 및 실제 인증·합성 조회 경계**: 공통 인증 스크립트(`scripts/colaw-browser-login.ps1`)의 신뢰 출처 게이트는 **실제 `https://colaw.co.kr/`(HTTPS 단일 문서 + 외부 주소창 일치)에만 적용**된다. 로컬 합성 조회 픽스처(`http://127.0.0.1`)를 신뢰 출처로 예외 허용하거나 보안 검증을 완화하지 않는다. 시연·검수·MP4/PNG 촬영 시에는 합성 조회 환경과 합성 사건 데이터만 사용하고, 실제 인증 세션의 실사건·개인정보·계정·인증 화면을 노출하지 않는다.
