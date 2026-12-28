---
name: colaw-accounting
description: "colaw.co.kr(코로) 회계 목록을 조회한다: 세금계산서발행(국세청 상태·진행상태), 현금영수증발행(신분확인번호 마스킹), 영수증발행(수취인·합계·입금 상태). '코로 세금계산서 목록', '이번 달 현금영수증', '미입금 영수증' 요청에 쓴다. 발행·국세청 전송은 하지 않는다."
---

# colaw-accounting

```bash
"$COLAW" accounting --kind tax --md                          # 세금계산서(코로 기본: 최근 3개월)
"$COLAW" accounting --kind cash --from 2026-11-01 --to 2026-11-30 --exact
"$COLAW" accounting --kind receipt --query 홍길동 --size 50
```

| kind | 화면 | 기간 기본값 |
|---|---|---|
| tax | 세금계산서발행 `/taxManage/taxMainList` | 최근 3개월(작성일) |
| cash | 현금영수증발행 `/cashManage/cashMainList` | 최근 3개월 |
| receipt | 영수증발행 `/receiptManage/receiptMainList` | 작년 1월 1일 ~ 올해 말 |

- 이 목록들은 화면에 총건수가 없다. `--exact`를 주면 마지막 페이지까지 세어 `total`을 낸다(요청 1회 추가).
- 단독 발행분(division=single) 목록이다. 사건에 딸린 세금계산서는 사건 상세에서 본다.
- **국세청 전송·발행·취소·메일 재발송은 하지 않는다.** `/taxManage/sendTaxNtsMainList` 같은 전송 화면도 가드가 막는다.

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
