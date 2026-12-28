---
name: colaw-client-search
description: "colaw.co.kr(코로) 고객(의뢰인·거래처)을 검색하고 고객정보(상호·대표자·사업자번호·업태·종목·주소·연락처 마스킹)를 읽는다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저에서는 기존 세션을 먼저 확인하고 동명이인·다건·미조회·단건을 구분해 확정 고객 범위를 고정하며 상세를 옆 패널에 표시한다(등록 금지). '코로 고객 찾아줘', '이 회사 고객정보', '고객 관리번호' 요청에 쓴다. 조회 전용."
---

# colaw-client

## 실행 환경 및 모드 분기

| 모드 | 대상 환경 | 지원 범위 | 등록·저장·자동 로그인 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | 기존 세션 확인(`scripts/colaw-browser-login.ps1 -Mode check`), 고객 검색(`/clientManage/clientMainList`), **동명이인·다건·미조회·단건 구분**, 확정 `clientScope` 고정, 단건 고객 상세 옆 패널 표시 | **절대 금지** (`registered: false`, `saved: false`, `submitted: false`, `printed: false`) |
| **모드 2 — `ego-browser` CLI 모드** | `ego-browser`(ego lite) 설치 환경 (macOS·Windows Git Bash) | `colaw client-search`, `colaw client-detail` (`고객정보` 탭 읽기 전용 조회, 기본 마스킹) | **절대 금지** (읽기 전용) |

---

## 모드 1 — Windows 데스크톱 내장 브라우저

Node.js나 `ego-browser`가 없어도 스킬 폴더 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스: [client-builtin-browser.md](references/client-builtin-browser.md) — 세션 확인, 4분류 구분표(동명이인·다건·미조회·단건), 옆 패널 표시, 금지 목록, 앱별 주의사항
- 공통 인증 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
# 실제 UIA 세션 확인 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 핵심 실행 규칙 (모드 1)

1. **기존 세션 우선 · 자동 로그인 금지**: `AUTHENTICATED`면 기존 인증 탭을 재사용한다. 미인증·만료(`SESSION_EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`20`)·캡차(`22`)·승인창(`12`)·잘못된 창/출처(`10`)에서는 즉시 중단한다.
2. **ChatGPT 목록(사이드바) 접힘 한계**: 좌측 목록이 접혀 `사이드바 보기` 상태이면 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 약화·자동 클릭 없이 사이드바를 펼친 뒤 재실행한다.
3. **동명이인·다건·미조회·단건 구분**:
   - `NO_MATCH`(0건): 창작·신규 등록 금지, 사용한 검색조건 표시 및 재검색 제안.
   - `HOMONYM_AMBIGUOUS`(동일 상호 또는 동일 대표자, 다른 `clientseq` 2건 이상): 상세 열기·사건 검색 중단, 마스킹 구분표로 선택 요청.
   - `MULTIPLE_MATCHES`(다건 또는 `lastPage > 1`): 총건수·페이지·마스킹 요약표 제시 후 대상 지정 또는 조건 축소 요청.
   - `SINGLE_MATCH`(단건): 고객 범위(`clientseq`, `ref`, `reforder`, `상호`, `대표자`)를 고정하고 `clientInfo`(`client_seq > 0` 필수) 상세를 옆 패널에 표시하거나 `colaw-case`로 인계.
4. **답변 옆 내장 브라우저 표시**: Claude `브라우저 패널에서 열기`, ChatGPT `Ctrl+Shift+B` 가시 패널에 고객 상세 화면을 열어 마스킹 요약 답변과 나란히 표시한다.
5. **식별자·파라미터·인증 경계**: `clientseq`/`client_seq`는 `1` 이상의 안전한 십진 정수만 허용한다(소수 `1.5`, `Infinity`, `0`, 빈 값, 비숫자 차단). 빈 초기 범위에서 고객을 지정하면 즉시 고정하고(전체 범위 방치 금지), 초기 검색·후속 필터의 추가 조건(`extra`/`--set`)에서도 쓰기·등록·삭제 키를 차단한다. 공통 인증 스크립트의 신뢰 출처 게이트는 실제 `https://colaw.co.kr/`에만 적용하며 합성 조회(`127.0.0.1`)를 신뢰 출처로 예외 허용하지 않는다.
6. **등록 금지**: 고객 신규 등록, 빈 `client_seq=0` 작성 폼, 수정·저장·삭제, `중복고객통합`, `연계작업`, 안내문 출력·인쇄·문자·메일·팩스·결제를 절대 금지한다.

---

## 모드 2 — `ego-browser` CLI

```bash
"$COLAW" client-search --query 앤쌤 --md
"$COLAW" client-search --query 홍길동 --by 대표자 --size 30
"$COLAW" client-detail --seq <clientseq> [--ref <ref> --reforder <reforder>] --md
```

- `--by`: 의뢰인(상호)·대표자·담당자·임원명·주소·전화·상호변경이력 (기본 의뢰인(상호)). 그 밖의 조건(법인격 `gubun`, 그룹 `category` 등)은 `--set 이름=값`.
- 상세는 검색 결과의 `_ids`(clientseq·ref·reforder)를 쓴다. ref 를 생략하면 seq, reforder 는 0.
- 상세는 고객정보 탭만 읽는다. 담당자·임원·지점 탭과 등기부등본·파일은 1차 범위 밖이다(필요하면 `colaw-call`로 조회 경로를 찾아 쓴다).
- 법인등록번호도 13자리라 주민번호 규칙으로 가려진다(의도된 보수적 처리).

### 실행

이 스킬의 Base directory 기준 `../../bin/colaw` 가 CLI다(macOS·Linux 는 bash, Windows 는 Git Bash).

```bash
COLAW="<Base directory>/../../bin/colaw"
```

- 결과는 기본 JSON, `--md` 를 주면 마크다운 표. 사용자에게는 표로 정리해 보여 준다.
- 주민번호·연락처(끝 4자리만)·이메일은 기본 마스킹된다. `--raw` 는 사용자가 원본을 명시적으로 요청했을 때만 쓴다. 원본을 파일로 남기거나 커밋하지 않는다.
- 화면 이동(요청) 사이 3~6초를 도구가 스스로 지킨다. 반복 호출을 병렬로 돌리지 않는다.
- 처음 쓰는 기기면 `colaw-setup`(`"$COLAW" doctor`)부터.

### 멈춰야 할 때

| 종료코드 | 뜻 | 할 일 |
|---|---|---|
| 3 `COLAW_SESSION_LOST` | 세션이 끊겼다(중복 로그인·만료) | **자동으로 로그인하지 않는다.** 사용자에게 알리고 멈춘다. 사용자가 원하면 `colaw-login` |
| 4 `COLAW_DENIED` | 허용 목록 밖 경로·빈 seq(작성 폼) | 우회하지 않는다 |
| 5 `COLAW_WITH_USER` | 사용자가 ego 창을 쓰는 중(인증번호 입력 등) | 사용자가 끝냈다고 하면 같은 명령에 `--takeover` |
| 7 | ego-browser 없음 | Windows 내장 브라우저는 모드 1 사용, CLI는 `colaw-setup` |

### 금지

저장 버튼, 국세청 전송, 문자·팩스·메일 발송, 결제, 휴지통(삭제·복원), 작성 팝업 열기. 조회 도구는 화면을 클릭하지 않고 읽기만 한다.
