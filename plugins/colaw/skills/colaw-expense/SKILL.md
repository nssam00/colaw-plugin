---
name: colaw-expense
description: "colaw.co.kr(코로) 빠른비용계산(빠른비용내역) 목록과 저장된 비용내역서(공과금·보수액·부가세·합계, 계산 근거)를 읽는다. '코로 빠른비용 내역', '코로가 계산한 등기비용', '비용내역서 금액 비교' 요청에 쓴다. 계산·저장은 하지 않는다. 금액 판단 기준은 페리티아 calculate."
---

# colaw-expense

```bash
"$COLAW" expense-list --md                                   # 최근 1년 작성분
"$COLAW" expense-list --query 부담부증여 --by 사건명 --size 20
"$COLAW" expense --seq <casebasicsseq> --year <diaryyear> --md   # 빠른비용 내역서
"$COLAW" expense --seq <casebasicsseq> --year <diaryyear> --case # 사건에 딸린 비용내역서
```

- 결과: `items.공과금[]`·`items.보수액[]`(name·money·code), `totals`(공과금소계·보수액소계·부가가치세·합계), `basis`(의뢰내용·과세표준·시가표준액·채권할인율 같은 입력값).
- 이미 저장된 내역서를 읽는다. 계산 패널에 값을 넣거나 `계산`·`저장`을 누르지 않는다. 새 금액이 필요하면 페리티아 `calculate`를 쓴다.

**금액 판단 기준:** 이 결과는 사무소가 코로에서 계산한 참고값이다. 맞는지 판단할 때는 페리티아 `calculate` 결과를 기준으로 삼는다. 코로 계산 로직 분석은 nssam `docs/colaw-fee-logic.md`·`docs/colaw-fee-review.md`에 있다.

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
