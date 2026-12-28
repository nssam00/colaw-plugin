---
name: colaw-expense
description: "colaw.co.kr(코로) 빠른비용계산(빠른비용내역) 목록과 저장된 비용내역서(공과금·보수액·부가세·합계, 계산 근거)를 읽고 항목별로 비교한다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저에서는 기존 세션을 확인하고 서로 다른 견적을 식별해 소계·부가세·합계를 검산·비교하며 신규 계산(colaw-calc)과 구분한다(저장 금지). '코로 빠른비용 내역', '코로가 계산한 등기비용', '비용내역서 금액 비교', '저장 견적 비교' 요청에 쓴다. 계산·저장은 하지 않는다."
---

# colaw-expense

## 실행 환경 및 모드 분기

| 모드 | 대상 환경 | 지원 범위 | 계산·저장·자동 로그인 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | 기존 세션 확인(`scripts/colaw-browser-login.ps1 -Mode check`), 빠른비용내역 목록(`/caseManage/quickExpenseMainList`), **서로 다른 견적 식별(`division`, `casebasicsseq`, `diaryyear`)**, 저장 비용내역서(`/caseManage/popupExpenseView`) 읽기, **4단계 소계·부가세·합계 검산**, **항목별 비교**, **신규 계산(`colaw-calc`) 구분**, 옆 패널 표시 | **절대 금지** (`readOnly: true`, `recalculated: false`, `saved: false`, `submitted: false`, `printed: false`, `registered: false`) |
| **모드 2 — `ego-browser` CLI 모드** | `ego-browser`(ego lite) 설치 환경 (macOS·Windows Git Bash) | `colaw expense-list`, `colaw expense` (읽기 전용 조회, 기본 마스킹) | **절대 금지** (읽기 전용) |

---

## 모드 1 — Windows 데스크톱 내장 브라우저

Node.js나 `ego-browser`가 없어도 스킬 폴더 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스: [expense-builtin-browser.md](references/expense-builtin-browser.md) — 세션 확인, 기본 1년 기간 주의, 신규 계산 구분, 서로 다른 견적 식별, 4단계 산술 검산, 항목별 비교표, 옆 패널 표시, 금지 목록, 앱별 주의사항
- 공통 인증 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
# 실제 UIA 세션 확인 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 핵심 실행 규칙 (모드 1)

1. **기존 세션 우선 · 자동 로그인 금지**: `AUTHENTICATED`면 기존 인증 탭을 재사용한다. 미인증·만료(`SESSION_EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`20`)·캡차(`22`)·승인창(`12`)·잘못된 창/출처(`10`)에서는 즉시 중단한다.
2. **ChatGPT 목록(사이드바) 접힘 한계**: 좌측 목록이 접혀 `사이드바 보기` 상태이면 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 약화·자동 클릭 없이 사이드바를 펼친 뒤 재실행한다.
3. **신규 계산(`colaw-calc`)과 명확한 구분**: 조건을 바꿔 새로 계산하거나 신규 견적을 산출해 달라는 요청은 `colaw-calc`로 구분 안내하고, `#expense-auto-calculate`·`빠른비용 계산하기`·재계산을 절대 누르지 않는다. 본 스킬은 **이미 저장된 비용내역서 읽기·검산·비교 전용**이다.
4. **서로 다른 견적 식별 및 중복 비교 차단**: 검색어만 있고 명시 기간이 없으면 `datefrom=2000-01-01`로 확장한다. 각 견적을 `(division, casebasicsseq, diaryyear)`와 사건명·의뢰인·작성일·비용합계로 식별하며 `single`(빠른비용)과 `case`(사건 비용내역서)를 구분한다. 제목 중복 다건(`AMBIGUOUS_DUPLICATE_TITLE`)은 구분표로 확정하고, 동일 견적끼리의 비교는 차단한다.
5. **소계·부가세·합계 4단계 검산 및 항목별 비교**: `gongMoneyList` 합계 vs `#gongsumvalue`, `boMoneyList` 합계 vs `#bosumvalue`, `#dcsumvalue` vs `round(보수액 소계 × 10%)`(차이 시 원문 유지+경고), `#totalsumvalue` vs `공과금+보수액+부가세`를 검산한다. 비교 시 공과금·보수액 항목별 차액, 소계·부가세·합계 차액 합계 검산, 계산근거(`basis`) 차이를 함께 표시한다. 금액은 순수 정수 또는 3자리 천단위 쉼표 형식만 허용하며 잘못된 쉼표(`12,34원`)·내부 공백(`1 2 3`)은 거부한다. 항목명·코드가 있으나 금액이 누락된 행은 **실제 금액 미확인**으로 정상 `0원`과 구분해 검산 성공(`ok: true`)을 금지하고, 항목명·코드가 모두 비어 있고 금액도 비었거나 `0`인 빈 슬롯만 **빈 화면 자리표시 행**으로 근거 있게 구분한다.
6. **답변 옆 내장 브라우저 표시 및 식별자·인증 경계**: Claude `브라우저 패널에서 열기`, ChatGPT `Ctrl+Shift+B` 가시 패널에 비교 대상 저장 견적 화면을 열어 마스킹 비교·검산 답변과 나란히 표시한다. `casebasicsseq`·`diaryyear`는 목록·상세·비교 모두에서 **선행 0 없는 `1` 이상의 안전한 십진 정수(`/^[1-9]\d*$/`)**만 허용한다(`096001`·`02026`·소수 `1.5`·`Infinity`·`0`·빈 값·비숫자 거부, 동일 견적 우회 비교 차단). `division`은 생략 시 `single`, 명시 시 `single`/`case`만 허용하며 명시된 비허용 구분(`draft`·빈 값 등)은 `single`로 임의 보정하지 않고 즉시 차단한다. 공통 인증 스크립트의 신뢰 출처 게이트는 실제 `https://colaw.co.kr/`에만 적용하며 합성 조회(`127.0.0.1`)를 신뢰 출처로 예외 허용하지 않는다.
7. **저장 금지**: `#insert-expense`(저장), `#update-expense`(수정), `#save-as-expense`(복제), `#delete-expense`(삭제), `#using-expense-make-case`/`사건등록`(사건전환), 빈 `casebasicsseq=0` 작성 폼, `#print-expense`/`#print-expense-imgsave`(인쇄·캡쳐), 엑셀, 국세청 전송, 문자·메일·팩스·결제를 절대 금지한다.

---

## 모드 2 — `ego-browser` CLI

```bash
"$COLAW" expense-list --md                                   # 최근 1년 작성분
"$COLAW" expense-list --query 부담부증여 --by 사건명 --size 20
"$COLAW" expense --seq <casebasicsseq> --year <diaryyear> --md   # 빠른비용 내역서
"$COLAW" expense --seq <casebasicsseq> --year <diaryyear> --case # 사건에 딸린 비용내역서
```

- 결과: `items.공과금[]`·`items.보수액[]`(name·money·code), `totals`(공과금소계·보수액소계·부가가치세·합계), `basis`(의뢰내용·과세표준·시가표준액·채권할인율 같은 입력값).
- 이미 저장된 내역서를 읽는다. 계산 패널에 값을 넣거나 `계산`·`저장`을 누르지 않는다.

**금액:** 이 결과는 사무소가 코로에서 계산한 값이다. 그대로 전하고, 맞는지는 사람이 판단한다.

## 실행

이 스킬의 Base directory 기준 `../../bin/colaw` 가 CLI다(macOS·Linux 는 bash, Windows 는 Git Bash).

```bash
COLAW="<Base directory>/../../bin/colaw"
```

- 결과는 기본 JSON, `--md` 를 주면 마크다운 표. 사용자에게는 표로 정리해 보여 준다.
- 주민번호·연락처(끝 4자리만)·이메일은 기본 마스킹된다. `--raw` 는 사용자가 원본을 명시적으로 요청했을 때만 쓴다. 원본을 파일로 남기거나 커밋하지 않는다.
- 화면 이동(요청) 사이 3~6초를 도구가 스스로 지킨다. 반복 호출을 병렬로 돌리지 않는다.
- 처음 쓰는 기기면 `colaw-setup`(`"$COLAW" doctor`)부터.

## 멈춰야 할 때

| 종료코드 | 뜻 | 할 일 |
|---|---|---|
| 3 `COLAW_SESSION_LOST` | 세션이 끊겼다(중복 로그인·만료) | **자동으로 로그인하지 않는다.** 사용자에게 알리고 멈춘다. 사용자가 원하면 `colaw-login` |
| 4 `COLAW_DENIED` | 허용 목록 밖 경로·빈 seq(작성 폼) | 우회하지 않는다 |
| 5 `COLAW_WITH_USER` | 사용자가 ego 창을 쓰는 중(인증번호 입력 등) | 사용자가 끝냈다고 하면 같은 명령에 `--takeover` |
| 7 | ego-browser 없음 | Windows 내장 브라우저는 모드 1 사용, CLI는 `colaw-setup` |

## 금지

저장 버튼, 국세청 전송, 문자·팩스·메일 발송, 결제, 휴지통(삭제·복원), 작성 팝업 열기. 조회 도구는 화면을 클릭하지 않고 읽기만 한다.
