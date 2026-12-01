---
name: colaw-session
description: "colaw.co.kr(코로) 로그인 세션을 확인한다: 로그인 여부, 사용자·권한(고급관리자/일반사용자), 사무소, 요금제·종료일, 사건·고객·빠른비용·개인회생·파산 건수. 코로 작업을 시작할 때, '코로 로그인돼 있어?', 'colaw 세션 확인', 저장 없음 확인용 건수 비교에 쓴다."
---

# colaw-session

```bash
"$COLAW" session          # JSON
"$COLAW" session --md     # 표
```

- 결과: `session: ok`, `user`, `grade`, `office`, `plan`, `endDate`, `members`, `point`, `credit`, `counts{사건,고객,빠른비용,개인회생,개인파산}`.
- 다른 colaw 스킬을 쓰기 전에 한 번 돌려 세션을 확인한다.
- **저장 없음 확인:** 작업 전후로 `counts`를 비교한다. 사무소 직원이 동시에 일하므로 늘어난 건이 있으면 작성자를 목록에서 확인한다(내 계정이 만든 건이 없어야 한다).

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
