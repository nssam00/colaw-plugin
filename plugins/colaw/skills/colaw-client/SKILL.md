---
name: colaw-client
description: "colaw.co.kr(코로) 고객(의뢰인·거래처)을 검색하고 고객정보(상호·대표자·사업자번호·업태·종목·주소·연락처 마스킹)를 읽는다. '코로 고객 찾아줘', '이 회사 고객정보', '고객 관리번호' 요청에 쓴다. 조회 전용."
---

# colaw-client

```bash
"$COLAW" client-search --query 앤쌤 --md
"$COLAW" client-search --query 홍길동 --by 대표자 --size 30
"$COLAW" client-detail --seq <clientseq> [--ref <ref> --reforder <reforder>] --md
```

- `--by`: 의뢰인(상호)·대표자·담당자·임원명·주소·전화·상호변경이력 (기본 의뢰인(상호)). 그 밖의 조건(법인격 `gubun`, 그룹 `category` 등)은 `--set 이름=값`.
- 상세는 검색 결과의 `_ids`(clientseq·ref·reforder)를 쓴다. ref 를 생략하면 seq, reforder 는 0.
- 상세는 고객정보 탭만 읽는다. 담당자·임원·지점 탭과 등기부등본·파일은 1차 범위 밖이다(필요하면 `colaw-call`로 조회 경로를 찾아 쓴다).
- 법인등록번호도 13자리라 주민번호 규칙으로 가려진다(의도된 보수적 처리).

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
| 7 | ego-browser 없음 | `colaw-setup` |

## 금지

저장 버튼, 국세청 전송, 문자·팩스·메일 발송, 결제, 휴지통(삭제·복원), 작성 팝업 열기. 조회 도구는 화면을 클릭하지 않고 읽기만 한다.
