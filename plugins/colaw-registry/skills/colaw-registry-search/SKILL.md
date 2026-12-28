---
name: colaw-registry-search
description: "코로(colaw.co.kr)에 이미 존재하는 기발급 등기부 목록과 AI 법인등기부 분석 목록·상세를 무료 읽기 전용으로 검색하고 원문 병렬 보기로 확인한다. Windows 내장 브라우저 및 ego-browser CLI 모두 지원하며, 법인 식별 5분류와 미확인 구분을 적용한다. '기발급 등기부 검색해줘', '코로에 이미 분석된 법인등기부 찾아줘', '기존 등기부 원문 나란히 보여줘', '발급 이력 목록 조회해줘' 요청에 쓴다. 신규 유료 발급은 colaw-registry-issue, 로컬 파일 분석은 colaw-registry-analyze를 쓴다."
---

# 코로 · 등기부 — 기존 자료 검색·원문 확인 (`colaw-registry-search`)

코로(`https://colaw.co.kr/`)에 **이미 존재하는 기발급 목록과 AI 등기부 분석 이력**만 무료 읽기 전용으로 검색하고, 분석 요약과 원문을 나란히 확인하는 전용 스킬이다.

## 자연어 요청 예시

- "코로에 이미 분석된 법인 등기부를 조회해서 임원 만기 경고와 원문을 나란히 보여줘"
- "기발급 부동산 등기부 목록에서 가상구 주소 검색해줘"
- "주식회사 가상에이아이 기존 등기부 분석 이력이 몇 건인지 확인해줘"
- "resultId 97001 분석 상세와 원문 텍스트를 함께 보여줘"

## 필요한 입력과 누락 질문

| 입력 항목 | 필수 여부 | 설명 |
|---|---|---|
| 조회 범위 | 필수 | AI 분석 이력(`ai-list`/`ai-detail`) / 부동산 기발급(`issued-list --kind real_estate`) / 법인 기발급(`issued-list --kind corporate`) |
| 검색어 또는 기록 ID | 선택 | 상호·법인등록번호·소재지·고유번호 또는 양의 정수 `resultId`/`seq` |
| 실행 환경 | 자동 판별 | Windows 내장 브라우저(모드 1) / `ego-browser` CLI(모드 2) |

**누락 시 질문 규칙**:
- 조회 범위가 불명확하면 **한 번에 1~2개 질문**으로 "법인 AI 분석 이력인지, 부동산/법인 기발급 목록인지"와 "찾을 상호·고유번호(또는 주소)"만 묻는다.
- 자연인 주민등록번호·연락처·비밀번호는 채팅에 붙여 넣지 않도록 안내한다.

## 실행 경로

### 모드 1 — Windows 데스크톱 내장 브라우저 (`Code` / `Codex`)

- 필독 레퍼런스: [registry-builtin-browser.md](references/registry-builtin-browser.md)
- 공통 인증 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

1. `AUTHENTICATED`이면 기존 인증 탭을 재사용한다. 미인증·만료(`25`)·중복(`23`)·OTP(`20`)·캡차(`22`)·승인창(`12`)·`TAB_NOT_SELECTED`(`10`, ChatGPT 사이드바 접힘 등) 시 즉시 중단하고 자동 로그인하지 않는다.
2. 허용 경로만 읽기 전용으로 조회한다: `/caseManage/registryAiAnalysisList`, `/apiManage/ajaxLoadRegistryAnalysisHistory`, `/autoIssuanceRealEstateManage/autoIssuanceRealEstateList`, `/autoIssuanceCorporateRegistManage/autoIssuanceCorporateRegistList`.
3. `lib/registry-lookup.mjs` 규칙으로 엄격 ID(`^[1-9]\d*$`), 목록·상세 독립 검증, 법인 식별 5분류(`NO_MATCH` / `AMBIGUOUS_CORP_IDENTITY` / `UNCONFIRMED_IDENTITY` / `MULTIPLE_RECORDS` / `SINGLE_CONFIRMED`), 미확인 구분(`RAW_TEXT_MISSING`, 불일치, 임원 일자 미기재)을 적용한다.
4. Claude `브라우저 패널에서 열기`, ChatGPT `Ctrl+Shift+B` 가시 패널에 원문/상세 화면을 열어 좌측 요약과 나란히 표시한다.

### 모드 2 — `ego-browser` CLI (`macOS` / `Windows Git Bash`)

```bash
CR="<Base directory>/../../bin/colaw-registry"

"$CR" session --md
"$CR" ai-list --query "가상에이아이" --size 10 --md
"$CR" ai-detail --seq <resultId> --md
"$CR" issued-list --kind real_estate --size 10 --md
"$CR" issued-list --kind corporate --size 10 --md
```

- 세션 끊김(종료코드 `3`) 시 자동 로그인하지 않고 사용자 직접 로그인 후 재실행한다.
- 요청 간격 3~5초를 지키고 병렬 호출을 금지한다.

## 결과 형식

1. **식별·분류 표**: 분류 상태(`SINGLE_CONFIRMED` / `MULTIPLE_RECORDS` / `AMBIGUOUS_CORP_IDENTITY` / `UNCONFIRMED_IDENTITY` / `NO_MATCH`), 상호/소재지, `법인등록번호`/`고유번호`, `등기번호`, `관할등기소`, `resultId`/`fileSeq`/`seq`, 열람·분석일시.
2. **위험·권리 요약 표** (상세 조회 시): `riskLevel`, 경고, 유효 근저당/임원 만기 현황.
3. **확인 vs 미확인 구분표**: `confirmedFields`와 `unconfirmedItems`(원문 누락·값 불일치·일자 미기재) 분리 표기.
4. **안전 메타** (하단 필수):
   `readOnly: true`, `existingDataOnly: true`, `newPaidIssuanceBlocked: true`, `paidCharged: false`, `uploaded: false`, `saved: false`, `registered: false`, `submitted: false`, `printed: false`
5. 자연인 주민등록번호(`******-*******`), 전화번호(`***-****-XXXX`), 이메일(`a***@domain`)은 자동 마스킹하고 법인등록번호·부동산 고유번호만 보존한다.

## 지원 범위·경계 및 절대 금지

- 기존 자료가 없으면(`NO_MATCH`) 창작하거나 자동 유료 발급하지 않는다. 신규 열람·발급 준비가 필요하면 `colaw-registry-issue`로 안내하고, 보유 PDF가 있으면 `colaw-registry-analyze`로 안내한다.
- **법인·부동산 등기신청서 작성은 별도 업무**(`colaw-establish`, `colaw-change`, `colaw-officers`, `colaw-realestate`)다.
- **절대 금지**: 신규 유료 열람·발급(`#cteate_autoissuance*`, `.layer_autoissuance*`, `#raiAnalyzeBtn`, `/apiManage/ajaxAnalyzeLandRegisterCopy`, `/clientManage/ajaxUploadRegistryCertifiedCopyPdf`), 상시 실행, 서버 감시 등록(`.rai-watch-add`, `/clientManage/ajaxRegistryTermWatchAdd`), 외부 알림, 미요청 자동 저장, 고객등록·임기관리 쓰기·사건연계·삭제·인쇄·eForm·자동 로그인.
