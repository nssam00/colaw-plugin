---
name: colaw-case-search
description: "colaw.co.kr(코로) 사건을 검색하고 사건 상세(사건정보·의뢰인·상대방, 비용내역서 공과금·보수액, 기일, 사건회계 입출금)를 읽는다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저에서는 같은 고객의 사건 검색, 후속 조건 필터링 범위 유지, 동명이인·다건·미조회·단건 구분, 사건 상세 옆 패널 표시를 수행한다(등록 금지). '코로에서 사건 찾아줘', '이 의뢰인 사건 목록', '사건 비용내역 보여줘', '기일 확인' 요청에 쓴다. 조회 전용."
---

# colaw-case

## 실행 환경 및 모드 분기

| 모드 | 대상 환경 | 지원 범위 | 등록·저장·자동 로그인 |
|---|---|---|---|
| **모드 1 — 내장 브라우저 모드** | Windows Claude Desktop `Code` 탭 / ChatGPT Desktop `Codex` 모드 (Node.js·`ego-browser` 미설치 포함) | 기존 세션 확인(`scripts/colaw-browser-login.ps1 -Mode check`), 같은 고객 사건 검색(`/caseManage/caseMainList`), **후속 조건 필터링 범위 유지**, **동명이인·다건·미조회·단건 구분**, 사건 상세(합성/조회) 옆 패널 표시 | **절대 금지** (`registered: false`, `saved: false`, `submitted: false`, `printed: false`) |
| **모드 2 — `ego-browser` CLI 모드** | `ego-browser`(ego lite) 설치 환경 (macOS·Windows Git Bash) | `colaw case-search`, `colaw case-detail` (`info`, `expense`, `limitday`, `account` 탭 읽기 전용 조회, 기본 마스킹) | **절대 금지** (읽기 전용) |

---

## 모드 1 — Windows 데스크톱 내장 브라우저

Node.js나 `ego-browser`가 없어도 스킬 폴더 상대 경로 리소스만으로 동작한다.

- 필독 레퍼런스: [case-builtin-browser.md](references/case-builtin-browser.md) — 세션 확인, 기본 1년 기간 주의, 4분류 구분표, 범위 유지 멀티턴 규율, 옆 패널 표시, 금지 목록, 앱별 주의사항
- 공통 인증 스크립트: `scripts/colaw-browser-login.ps1` (`-App <claude|chatgpt> -Mode check`)

```powershell
# 실제 UIA 세션 확인 (자격증명 입력·제출 없음)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App claude -Mode check
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "<Base directory>\scripts\colaw-browser-login.ps1" -App chatgpt -Mode check
```

### 핵심 실행 규칙 (모드 1)

1. **기존 세션 우선 · 자동 로그인 금지**: `AUTHENTICATED`면 기존 인증 탭을 재사용한다. 미인증·만료(`SESSION_EXPIRED`, `25`)·중복(`DUPLICATE_SESSION`, `23`)·OTP(`20`)·캡차(`22`)·승인창(`12`)·잘못된 창/출처(`10`)에서는 즉시 중단한다.
2. **ChatGPT 목록(사이드바) 접힘 한계**: 좌측 목록이 접혀 `사이드바 보기` 상태이면 `TAB_NOT_SELECTED`(종료코드 `10`, `sessionState: UNKNOWN`)로 안전 중단된다. 보안 약화·자동 클릭 없이 사이드바를 펼친 뒤 재실행한다.
3. **범위 유지 및 기간 주의**: 검색어만 있고 명시 기간이 없으면 `datefrom=2000-01-01`로 확장한다. 후속 필터("상업등기만", "진행/보정만" 등)는 고정 고객 범위에 AND 병합하며, 고객 조건을 비워 사무소 전체 사건으로 확장하지 않는다. 매 턴 `현재 범위`를 한 줄로 명시한다.
4. **동명이인·다건·미조회·단건 구분**:
   - `NO_MATCH`(0건): 창작·신규 등록·자동 범위 완화 금지, 적용 조건을 알리고 완화 여부 질문.
   - `HOMONYM_AMBIGUOUS`(동일 의뢰인명에 다른 고객 식별자 혼재): 상세 열기 중단, 고객 확정 요청.
   - `MULTIPLE_MATCHES`(다건 또는 `lastPage > 1`): 총건수·페이지·마스킹 요약표 제시 후 선택 또는 후속 조건 필터링 안내.
   - `SINGLE_MATCH`(단건): `casebasicsseq > 0` AND `diaryyear > 0` 확인 후 허용 4개 탭(`info`, `expense`, `limitday`, `account`)만 조회.
5. **답변 옆 내장 브라우저 표시**: Claude `브라우저 패널에서 열기`, ChatGPT `Ctrl+Shift+B` 가시 패널에 사건 상세 화면을 열어 좌측 마스킹 요약 답변과 나란히 표시한다. 시연·검수는 합성 사건 데이터만 사용한다.
6. **식별자·파라미터·인증 경계**: `clientseq`/`casebasicsseq`/`diaryyear`는 `1` 이상의 안전한 십진 정수만 허용한다(소수 `1.5`, `Infinity`, `0`, 빈 값, 비숫자 차단). 빈 초기 범위에서 고객을 지정하면 즉시 고정하고(전체 범위 방치 금지), 초기 검색·후속 필터의 추가 조건(`extra`/`--set`)에서도 쓰기·등록·삭제 키를 차단한다. 공통 인증 스크립트의 신뢰 출처 게이트는 실제 `https://colaw.co.kr/`에만 적용하며 합성 조회(`127.0.0.1`)를 신뢰 출처로 예외 허용하지 않는다.
7. **등록 금지**: 사건 등록, 빈 `casebasicsseq=0` 작성 팝업, `다른사건으로 저장`, 수정·저장·삭제, `사건부 자동생성`, `입금체크`, `사건이전`, 인쇄·엑셀·국세청 전송·문자·팩스·메일·결제를 절대 금지한다.

---

## 모드 2 — `ego-browser` CLI

### 검색

```bash
"$COLAW" case-search --query 홍길동 --by 의뢰인 --md
"$COLAW" case-search --from 2026-01-01 --to 2026-11-30 --status 접수/제출 --size 50 --page 2
```

- `--by`: 의뢰인·상대방·사건명·사건일지번호·의뢰담당자·진행담당자 (기본 의뢰인)
- 날짜는 코로 기본이 **최근 1년 등록일자**다. `--query`만 주면 2000-01-01부터 찾는다.
- `--status`(진행상태), `--category`(대분류: 부동산등기·상업(법인)등기·민사소송…), `--mandatary`(수임자). 그 밖의 검색 폼 필드는 `--set 이름=값`(잘못된 이름이면 가능한 이름을 알려 준다).
- 각 행의 `_ids.casebasicsseq`·`_ids.diaryyear`로 상세를 연다.

### 상세

```bash
"$COLAW" case-detail --seq <casebasicsseq> --year <diaryyear> --md
"$COLAW" case-detail --seq <casebasicsseq> --year <diaryyear> --tabs info,expense,limitday,account
```

| 탭 | 내용 | 코로 화면 |
|---|---|---|
| info (기본) | 사건·의뢰인·담당자·상대방·소송대리인 입력값 | 사건정보 |
| expense (기본) | 공과금·보수액 항목, 소계·부가세·합계, 계산 근거(의뢰내용·시가표준액 등) | 비용내역서 |
| limitday (기본) | 사건 기본정보, 법원 연동 기일, 송무기일 | 기일정보 |
| account | 사건지출·사건입금 목록, 입금상태 | 사건회계 |

탭마다 요청 1회(3~6초)다. 필요한 탭만 고른다.

**금액 판단 기준:** 비용내역서 금액은 사무소가 코로에서 입력·계산한 값이다. 조회 결과로만 전하고, 금액이 맞는지는 사람이 판단한다.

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
