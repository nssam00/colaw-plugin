---
name: colaw-corp-establish
description: "대화형 문답 수집 또는 정형 JSON 입력으로 colaw.co.kr(코로) 주식회사 설립등기 1~6단계 초안(기초사항·설립기본항목·목적·임원·정관/의사록/조사보고·세금/첨부서면)을 검증·미리보기한다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저에서는 기존 세션을 확인하고 누락 질문·사전 검증·초안 미리보기 후 저장 직전에 안전 중단한다. 기존 ego-browser CLI 1~6단계 수기 화면 자동입력 및 열람/출력 서류 목록 확인도 그대로 지원한다. '법인 설립하려고 해', '법인설립 문답', '설립등기 정보 같이 정리해줘', '법인설립 초안 넣어줘', '법인설립 미리보기', '코로 설립등기 자동입력', '주식회사 설립 서류 초안 생성' 요청에 쓴다."
---

# colaw-establish

## 실행 환경 및 모드 분기

| 모드 | 대상 환경 | 지원 범위 | 저장·위험 동작·자동 로그인 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | 기존 세션 확인(`scripts/colaw-browser-login.ps1 -App <claude|chatgpt> -Mode check`), 대화 누락 질문·과밀억제권역/지배구조 파생 안내, 기존 `#14647` 사전 검증(`preflight`/`schema`/`region-tax`), **1~6단계 초안 미리보기 및 내장 위저드 병렬 표시**, **저장 직전 중단(`STOP_BEFORE_SAVE`)** | **절대 금지** (`draftOnly: true`, `stopBeforeSave: true`, `saved: false`, `submitted: false`, `printed: false`, `caseLinked: false`, `clientRegistered: false`, `deleted: false`, `eformSubmitted: false`, `paidCharged: false`, `sentMessage: false`, `autoLoggedIn: false`) |
| **모드 2 — 기존 `#14647` `ego-browser` CLI & `pii-gateway` 모드** | macOS·Windows Git Bash (`node` 또는 `ego-browser nodejs`) | `ingest`, `dropzone`, `preflight`, `validate`, `session`, `create`, `list-docs` | 사건연계·고객등록·삭제·실제인쇄·eForm·결제·발송·자동 로그인 금지 |
| **모드 3 — 10주차 발기설립 초안 일체 검토 (`review`)** | 오프라인 Node.js · 로컬 루프백 합성 서버(`127.0.0.1`) 전용 | `review` (기초사항·정관·발기인총회 의사록·창립 이사회 의사록·조사보고서·주주명부·신청서 7종 초안, 8개 `crossChecks`, 스냅샷 대조, 사무소/법인 격리, 원장 멱등성) | 실코로 접속·저장·`--no-draft-prefix`·인쇄·삭제·결제·발송·`page.fetch`·로챔(LawCham) 하드 차단 (`COLAW_DENIED`, exit `4`). **실화면 미검증** |

---

## 모드 1 — Windows 데스크톱 내장 브라우저 (저장 직전 중단)

Node.js나 `ego-browser`가 없어도 스킬 폴더 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스: [establish-builtin-browser.md](references/establish-builtin-browser.md) — 세션 확인, 누락 질문→사전 검증→미리보기 흐름, 저장 직전 차단 경계, 실코로 1단계 저장 의존성 한계, 병렬 보기, 신뢰 출처(`https://colaw.co.kr/`) vs 합성(`127.0.0.1:18739`) 경계
- 문답 체크리스트: [intake-guide.md](references/intake-guide.md)
- 공통 인증 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
# 실제 UIA 세션 확인 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 핵심 실행 규칙 (모드 1)

1. **기존 세션 우선 · 자동 로그인 금지**: `AUTHENTICATED`면 기존 인증 탭을 재사용한다. 미인증·만료(`SESSION_EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`20`)·캡차(`22`)·승인창(`12`)·잘못된 창/출처(`10`)에서는 즉시 중단한다. ChatGPT 좌측 사이드바 접힘 시 `TAB_NOT_SELECTED`(`10`)로 안전 중단된다.
2. **누락 질문 및 민감정보 분리**: 이미 받은 조건은 다시 묻지 않고 누락된 필수 조건만 라운드별 최대 5개 질문한다. 본점 주소 수신 시 과밀억제권역 3배 중과 판별을, 자본금 10억 원 이상 시 `over10eok_min3` 필수 요건을 즉시 안내한다. 주민번호·생년월일·개인 주소 원문은 대화창에서 분리하고 마스킹한다.
3. **기존 `#14647` 사전 검증 재사용**: 자본금·액면가(`100원` 이상)·발기인 주식 합계·지배구조·조사보고자·`sido`/`gugun`·과밀중과·공고방법·사업목적·일정을 기존 `preflight`/`schema`/`region-tax` 기준으로 검증한다.
4. **초안 미리보기 및 저장 직전 중단 (`STOP_BEFORE_SAVE`)**: 별도 사용자 승인 전에는 1~6단계 저장 버튼(`#btn-ins`, `#btn-upt`, `#btn_Ins`, `#insert-establish*`, `#update-establish*`)과 저장 경로(`popupInsert*`/`popupUpdate*`/`ajaxInsert*`/`ajaxUpdate*`)를 절대 호출하지 않는다. 실코로는 1단계 저장 전까지 2~6단계 탭이 비활성이므로 1단계 저장 직전에 중단하고 1~6단계 전체 미리보기를 좌측 답변에 병렬 제시한다(다단계 위저드 검증은 로컬 합성 위저드 `127.0.0.1:18739`).
5. **신뢰 출처 경계 및 안전 차단**: 자연어 저장·출력·제출·인쇄·삭제 요청(`"초안을 저장해"`, `"저장은 하지 말고 출력해줘"`, `"저장한 뒤 인쇄해 주세요"`), 공백 포함 저장·출력 버튼(`"임시 저장"`, `"전체 출력"`, `"출력"`), 명시 동작(`save`/`insert`/`delete`/`print` 등), 최상위 `options`·중첩 파라미터(`{ options: { autoSave: true } }`)를 일관 차단하고 차단 오류에는 원문 입력값(`rawVal`)을 노출하지 않는다. `"저장하지 말고 미리보기만 보여줘"` 같은 부정 제한 미리보기와 `"설립등기 열람/출력"` 목록 열기는 허용한다. 공통 인증 스크립트의 신뢰 출처 게이트는 실제 `https://colaw.co.kr/`에만 적용한다.

---

## 모드 2 — 기존 `#14647` `ego-browser` CLI & `pii-gateway`

### 진입 분기 (문답 모드 vs 서류 토큰화 vs 바로 실행 모드)

Base directory 기준 `../../bin/colaw-establish`가 CLI다(macOS·Git Bash).

```bash
CE="<Base directory>/../../bin/colaw-establish"
```

- **경로 A — 입력 JSON이 없는 경우 (대화형 문답 수집 모드)**:
  사용자가 "법인 설립하려고 해", "설립 정보 같이 정리해서 초안 만들자"처럼 정형 JSON 없이 시작하면, 먼저 `references/intake-guide.md`를 읽고 5라운드 문답 → 로컬 PII 드롭존/파일 분리 입력(`dropzone` / `ingest` / `0600` JSON) → 요약표 확인 → `preflight` → `create` 순으로 진행한다.
- **경로 B — 의뢰인 사건 폴더·서류(등본 PDF·신분증·메모)가 있는 경우 (대안 2: 폴더-퍼스트 Zero-Config PII 토큰화)**:
  1. 사용자가 *"바탕화면 `앤쌤테크` 폴더 보고 초안 넣어줘"* 처럼 사건 폴더(또는 파일)를 지정하면 원본을 `Read`로 열지 말고 먼저 로컬 인제스트를 실행한다(원본은 OS 키체인 암호화 SQLite Vault에만 저장되고 `[[TYPE_0001]]` 토큰 + 법적·세무 `derived` 메타정보만 반환됨; 별도 브라우저 창이 필요할 때만 보조로 `dropzone` 사용):
     ```bash
     "$CE" ingest --input /path/to/client-folder --md
     # (필요 시 보조 업로드창) "$CE" dropzone --md
     ```
  2. `tokens[].derived`로 주소의 `sido`·`gugun`·과밀억제권역(`heavyTax`) 및 주민번호의 `isForeigner`·`isMinor`·`rrnFormatValid`를 확인해 문답·요약·법적 검토를 컨텍스트 손실 없이 진행하고, 반환된 `sessionId`와 `[[NAME_0001]]`, `[[RRN_0001]]`, `[[ADDRESS_0001]]` 토큰으로 JSON을 조립해 `preflight` / `create`에 넘긴다. (실제 값은 코로 입력 직전 로컬 메모리에서만 복원됨)
- **경로 C — 입력 JSON이 이미 있는 경우 (바로 실행 모드)**:
  아래 실행 절차에 따라 바로 검증·초안 생성을 수행한다.

## 실행 절차 (문답/토큰화 완료 후 및 바로 실행 모드)

1. **앞단 입력 검증·보완 (브라우저 불필요, `--pii-session` / `piiSession` 자동 복원·재토큰화 지원)**:
   ```bash
   "$CE" preflight --input /path/to/raw-establish.json --output /tmp/prepared.json --pii-session <sessionId> --md
   ```
2. **입력 JSON 사전 검증 (브라우저 불필요)**:
   ```bash
   "$CE" validate --input /tmp/prepared.json --md
   ```
3. **코로 로그인 세션 확인 (자동 로그인 금지)**:
   ```bash
   "$CE" session --md
   ```
4. **1~6단계 초안 자동입력 및 서류 목록 확인 (`--preflight` 연계 가능)**:
   ```bash
   "$CE" create --input /tmp/prepared.json --md
   "$CE" create --input /path/to/raw-establish.json --preflight --pii-session <sessionId> --md
   ```
5. **기존 초안의 생성 서류 목록만 다시 확인**:
   ```bash
   "$CE" list-docs --seq <casebasicsseq> --year <diaryyear> --md
   ```
6. **10주차 발기설립 7종 초안 일체 상호 일치·격리·재실행 검토 (오프라인/로컬 합성 루프백 전용, 실접속·저장 차단)**:
   ```bash
   "$CE" review --input /path/to/promoter-case.json --ledger /tmp/est-review-ledger.json --output /tmp/est-review-report.json --md
   ```

## 핵심 규칙

- **`[AI초안]` 기본 ON**: 상호/법인명 앞에 `[AI초안]`을 자동으로 붙인다. 사용자가 명시적으로 실무 제출용 원명을 원할 때만 `--no-draft-prefix`를 쓴다.
- **요청 간격 3~5초 유지**: 도구가 상태 파일(`~/.local/state/orbit/colaw/last-call`)로 간격을 지킨다. 병렬 호출 금지.
- **개인정보 보호**: 출력 JSON/Markdown에서 주민번호·생년월일·연락처·이메일은 자동 마스킹된다. `preflight --output`으로 생성한 파일(`0600` 권한)이나 실제 의뢰인 주민번호·출력 서류를 저장소나 이슈에 커밋하지 않는다.
- **재개 옵션**: 중단된 기존 초안을 2단계부터 이어서 입력하려면 `--from baseitem --seq <casebasicsseq> --year <diaryyear>`를 사용한다.

## 종료코드 및 중단 기준

| 종료코드 | 코드 | 의미 및 대응 |
|---|---|---|
| `0` | - | 정상 완료 |
| `2` | `COLAW_BAD_ARG` / `COLAW_BAD_INPUT` | 인자 또는 입력 JSON 정합성 오류. 누락/오류 필드를 수정한다 |
| `3` | `COLAW_SESSION_LOST` | 코로 세션 끊김. **자동 로그인 금지** — 사용자에게 로그인 요청 후 재실행 |
| `4` | `COLAW_DENIED` | 차단 가드 위반(삭제/인쇄/사건연계/고객등록/전송/결제/eForm). 우회 금지 |
| `5` | `COLAW_WITH_USER` | 사용자가 ego 창 사용 중. 사용자 완료 후 `--takeover` |
| `7` | `COLAW_NO_EGO` | `ego-browser` 미설치 |
| `8` | `COLAW_NO_PII_GATEWAY` | `pii-gateway` 미설치 (`ingest`/`dropzone`/토큰 복원 불가) |

## 절대 금지 동작

- **사건연계**(`사건연계`, `/caseManage/ajaxLinkedCaseWithOtherService`), **고객등록/연계**(`고객등록`, `case_client_join`)
- **삭제/전체삭제/선택삭제**(`#btn-del`, `#btn_Del`, `#delete-establish`, `#delete-establish-2`)
- **실제 인쇄 실행**(`#all_print`, `#select_print`, `report.colaw.co.kr`) — `#print_all`(서류 목록 확인 팝업 열기)만 허용
- **eForm 연동·전자신청 제출·전자서명·결제·문자·팩스·메일 발송·자동 로그인**
