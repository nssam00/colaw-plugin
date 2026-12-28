---
name: colaw-registry
description: "코로 · 등기부(colaw-registry) 호환 진입점·업무 라우터. 사용자가 'colaw-registry'를 명시적으로 호출했거나 구체 업무가 아직 정해지지 않은 포괄 요청일 때만 쓴다. 구체 요청은 전용 스킬을 우선 선택한다: 기존 기발급·AI 분석 검색 및 원문 병렬 확인은 colaw-registry-search, 신규 열람·발급 준비만(과금 차단)은 colaw-registry-issue, 제공 PDF·텍스트/기존 자료 분석은 colaw-registry-analyze, 두 시점 등기사항 변경 대조는 colaw-registry-compare, 이전 기준본 대비 요청 시 1회 변동 확인은 colaw-registry-watch. 법인·부동산 등기신청서 작성은 별도 플러그인 업무다."
---

# 코로 · 등기부 (`colaw-registry` 호환 진입점)

> **라우팅 우선 규칙**: 아래 5종 구체 업무에 해당하는 요청이면 전용 스킬을 우선 사용한다. 이 진입점은 명시적 `colaw-registry` 호출 또는 업무가 정해지지 않은 포괄 요청의 호환 경로로 유지한다.

| 사용자 의도 | 우선 선택 스킬 | 실행 요약 |
|---|---|---|
| 기존 기발급 목록·코로 AI 분석 목록/상세 검색 및 원문 나란히 보기 | `colaw-registry-search` | 모드 1 내장 브라우저 / 모드 2 `session`, `ai-list`, `ai-detail`, `issued-list` |
| 신규 유료 열람·발급 **준비만** (비용·토큰 안내, 실제 실행 차단) | `colaw-registry-issue` | `issue-plan` (자동 과금·결제 차단) |
| 제공된 로컬 PDF·TXT·MD·JSON 또는 기확보 자료 분석 | `colaw-registry-analyze` | `analyze`, `batch`, `validate` (`--output` 미지정 시 저장 안 함) |
| 동일 대상의 두 시점 등기사항증명서 변경 대조 | `colaw-registry-compare` | `compare --before <이전> --after <이후>` |
| 이전 기준본 대비 **요청 시 1회** 변동 확인 | `colaw-registry-watch` | `compare --before <기준본> --after <최신본> --watch` (상시 감시·알림 금지) |

**별도 업무 경계**:
- 법인등기 신청서 작성(`colaw-establish`, `colaw-change`, `colaw-officers`) 및 부동산등기 신청서 작성(`colaw-realestate`)은 별도 플러그인 업무다.
- 사용자가 명시하지 않은 **상시 실행, 서버 감시 등록(`.rai-watch-add`, `/clientManage/ajaxRegistryTermWatchAdd`), 외부 알림(문자·메일·슬랙), 미요청 자동 저장, 신규 유료 자동 발급**은 절대 수행하지 않는다.

---

## 실행 환경 및 모드 분기 (호환 유지)

| 모드 | 대상 환경 | 지원 범위 | 신규 과금·쓰기·감시·자동 로그인 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | 기존 세션 확인(`scripts/colaw-browser-login.ps1 -Mode check`), 코로 기존 AI 분석 목록(`/caseManage/registryAiAnalysisList`)·상세(`/apiManage/ajaxLoadRegistryAnalysisHistory`)·기발급 목록(`#dt-basic-example`) 읽기 전용 조회, **법인 식별(5분류)·미확인 구분**, **분석 결과와 원문 병렬 보기**, **신규 유료 열람·발급 차단** | **절대 금지** (`readOnly: true`, `existingDataOnly: true`, `newPaidIssuanceBlocked: true`, `paidCharged: false`, `uploaded: false`, `saved: false`, `registered: false`, `submitted: false`, `printed: false`) |
| **모드 2 — 로컬 분석·비교 및 `ego-browser` CLI 모드** | macOS·Windows Git Bash (`node` 또는 `ego-browser nodejs`) | `analyze`, `batch`, `validate`, `compare`(및 `--watch`), `issue-plan`(준비만), `session`, `ai-list`, `ai-detail`, `issued-list` | **절대 금지** (읽기 전용 / `LIVE_PAID_EXECUTION_ENABLED=false`) |

---

## 모드 1 — Windows 데스크톱 내장 브라우저

- 필독 레퍼런스: [registry-builtin-browser.md](references/registry-builtin-browser.md) — 세션 확인, 무료 기존 자료 vs 유료 차단 경계, 법인 식별 5분류 및 미확인 구분, 원문 병렬 보기, 앱별 한계, 신뢰 출처(`https://colaw.co.kr/`) vs 합성(`127.0.0.1`) 경계
- 공통 인증 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 핵심 실행 규칙 (모드 1)

1. **기존 세션 우선 · 자동 로그인 금지**: `AUTHENTICATED`면 기존 인증 탭을 재사용한다. `SESSION_EXPIRED`(`25`)·`DUPLICATE_SESSION`(`23`)·`NEED_HUMAN_OTP`(`20`)·`NEED_HUMAN_CAPTCHA`(`22`)·`APPROVAL_PROMPT_DETECTED`(`12`)·잘못된 창/출처(`10`)에서는 즉시 중단한다.
2. **ChatGPT 목록(사이드바) 접힘 한계**: 좌측 목록이 접혀 있으면 `TAB_NOT_SELECTED`(종료코드 `10`)로 안전 중단된다. 사용자가 사이드바를 펼친 뒤 재실행한다.
3. **법인 식별(5분류) 및 미확인 구분**: `resultId`·`fileSeq`·`seq`는 선행 0 없는 `1` 이상의 십진 정수(`/^[1-9]\d*$/`)만 허용한다. 목록·상세를 독립 검증해 ID 충돌 및 공통 ID 없는 병합을 차단하고, `AMBIGUOUS_CORP_IDENTITY`·`UNCONFIRMED_IDENTITY`·`NO_MATCH`·`MULTIPLE_RECORDS`·`SINGLE_CONFIRMED`와 `RAW_TEXT_MISSING`·불일치·임원 일자 미기재를 구분한다.
4. **분석 결과와 원문 병렬 보기**: Claude `브라우저 패널에서 열기`, ChatGPT `Ctrl+Shift+B` 가시 패널에 원문/상세 화면을 열고 좌측에 식별표·위험 요약표·확인 vs 미확인 구분표·안전 메타를 나란히 표시한다.
5. **신규 과금·쓰기 차단**: `#cteate_autoissuancerealestate`, `.layer_autoissuance*`, `#cteate_autoissuancecorporateregist`, `#raiAnalyzeBtn`, `/apiManage/ajaxAnalyzeLandRegisterCopy`, `/clientManage/ajaxUploadRegistryCertifiedCopyPdf`, `.rai-prereg`, `.rai-watch-add`, 삭제·인쇄·전송·eForm을 하드 차단한다.

---

## 모드 2 — 로컬 분석·비교 및 `ego-browser` CLI

Base directory 기준 `../../bin/colaw-registry`가 CLI다(macOS·Git Bash, Windows Zero-Node 폴백 지원).

```bash
CR="<Base directory>/../../bin/colaw-registry"
```

- **경로 A — 입력 파일·텍스트가 없는 경우**: 먼저 [references/intake-guide.md](references/intake-guide.md)를 읽고 한 번에 1~2개 주제만 질문해 보유 자료·등기부 종류·업무 목적을 파악한다.
- **경로 B — 로컬 PDF/텍스트 분석 (`colaw-registry-analyze`)**: `"$CR" analyze --input /path/to/registry.pdf --md`, `batch`, `validate` (사용자 요청 시에만 `--output` 지정).
- **경로 C — 코로 기발급·AI 분석 조회 (`colaw-registry-search`)**: `"$CR" session --md`, `ai-list`, `ai-detail --seq <resultId>`, `issued-list`.
- **경로 D — 두 시점 변경 대조 / 요청 시 1회 변동 확인 (`colaw-registry-compare` / `colaw-registry-watch`)**: `"$CR" compare --before <이전> --after <이후> [--watch] --md`.
- **경로 E — 신규 유료 열람·발급 준비만 (`colaw-registry-issue`)**: `"$CR" issue-plan --kind real_estate|corporate --mode view|issue --target <대상> --md`.

## 종료코드 및 절대 금지

| 종료코드 | 코드 | 의미 |
|---|---|---|
| `0` | - | 정상 완료 |
| `2` | `COLAW_BAD_ARG` / `COLAW_BAD_INPUT` | 인자·입력·스키마 오류 또는 스캔 PDF(텍스트 미추출) |
| `3` | `COLAW_SESSION_LOST` | 코로 세션 끊김 (자동 로그인 금지) |
| `4` | `COLAW_DENIED` | 유료 발급 차단 또는 금지된 쓰기/감시/전송 가드 위반 |
| `5` | `COLAW_WITH_USER` | 사용자가 ego 창 사용 중 (`--takeover` 필요) |
| `7` | `COLAW_NO_EGO` | `ego-browser` 및 `node` 미설치 |

- **절대 금지**: 유료 열람·발급·결제 자동 실행, 상시 실행, 서버 감시 등록(`.rai-watch-add`), 외부 알림(문자·팩스·메일·슬랙), 미요청 자동 저장, 고객등록·사건연계·삭제·인쇄·eForm·자동 로그인.
