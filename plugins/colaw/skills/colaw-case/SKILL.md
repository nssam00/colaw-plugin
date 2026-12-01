---
name: colaw-case
description: "colaw.co.kr(코로) 사건을 검색하고 사건 상세(사건정보·의뢰인·상대방, 비용내역서 공과금·보수액, 기일, 사건회계 입출금)를 읽는다. '코로에서 사건 찾아줘', '이 의뢰인 사건 목록', '사건 비용내역 보여줘', '기일 확인' 요청에 쓴다. 조회 전용."
---

# colaw-case

## 검색

```bash
"$COLAW" case-search --query 홍길동 --by 의뢰인 --md
"$COLAW" case-search --from 2026-01-01 --to 2026-11-30 --status 접수/제출 --size 50 --page 2
```

- `--by`: 의뢰인·상대방·사건명·사건일지번호·의뢰담당자·진행담당자 (기본 의뢰인)
- 날짜는 코로 기본이 **최근 1년 등록일자**다. `--query`만 주면 2000-01-01부터 찾는다.
- `--status`(진행상태), `--category`(대분류: 부동산등기·상업(법인)등기·민사소송…), `--mandatary`(수임자). 그 밖의 검색 폼 필드는 `--set 이름=값`(잘못된 이름이면 가능한 이름을 알려 준다).
- 각 행의 `_ids.casebasicsseq`·`_ids.diaryyear`로 상세를 연다.

## 상세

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

**금액 판단 기준:** 비용내역서 금액은 사무소가 코로에서 입력·계산한 값이다. 세액·수수료가 맞는지 판단할 때는 페리티아 `calculate` 결과를 기준으로 하고, 코로 값은 비교 대상으로만 쓴다.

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
