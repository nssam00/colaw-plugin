---
name: colaw-call
description: "colaw.co.kr(코로) 내부 조회 경로(목록 화면·조회 팝업·ajax 조회)를 로그인된 브라우저 세션으로 직접 불러 결과를 마스킹해 받는 브리지. 허용 목록에 있는 조회 전용 경로만 부른다. 다른 colaw 스킬에 없는 표·필드를 읽거나 새 조회 도구를 만들 때 쓴다."
---

# colaw-call

```bash
"$COLAW" call /mainManage/ajaxMainQuickMenuCounts --json '{}'
"$COLAW" call /caseManage/caseBookMainList --as list --md
"$COLAW" call /caseManage/popupCaseCounselList --form 'casebasicsseq=<seq>&diaryyear=<year>&tabname=counsel&division=case' --as tables --tables 'table.gridTable-tbl'
"$COLAW" call /boardManage/boardSummary --as text --limit 3000
```

- 경로는 `/`로 시작하는 상대 경로만 받는다. 호스트는 `https://colaw.co.kr`로 고정된다.
- `--json`이면 JSON POST, `--form`이면 폼 POST, 둘 다 없으면 GET. `--method`로 바꿀 수 있다.
- `--as`: `json`(응답이 JSON이면 기본) · `text`(HTML이면 기본: 보이는 글자만, `--limit` 자) · `list`(목록 표·총건수·페이지) · `fields`(입력칸 라벨=값) · `tables`(`--tables` CSS 선택자의 표).
- 화면 구조·경로 목록은 nssam `docs/colaw-site-analysis.md`에 있다. 화면 JS가 쓰는 조회 ajax는 `call <화면> --as text`가 아니라 원본 스크립트에서 `url: '/...'`를 찾아 확인한다.

## 가드 (허용 목록)

- **허용 목록에 있는 경로만 부른다.** 목록은 `lib/colaw.mjs`의 `ALLOW`이고, 없으면 종료코드 4(`COLAW_DENIED`)다. 이름이 조회처럼 보여도 목록에 없으면 거부한다.
- 메서드는 기본 GET만이다. POST는 `post: true`로 표시된 조회용 경로(검색 폼·조회 팝업·조회 ajax)에만 허용한다.
- 조회 팝업(`seq` 표시 항목)은 seq > 0일 때만 연다. 빈 seq는 작성 폼이다.
- `internal` 항목(`/myPage/ajaxMyLoginInfoView`)은 session 도구 전용이라 브리지에서는 거부한다.
- 2차 방어로 쓰기·전송 성격 이름(save·insert·update·delete·send·regist·issu·pay·proc·exec·approve·confirm·edit·upd …)을 한 번 더 거른다.
- 응답도 마스킹된다. 원본은 `--raw`이고, 사용자가 명시적으로 원할 때만 쓴다.

### 허용 목록에 경로를 더할 때

1. 화면 스크립트(`url: '/...'`)와 그 경로를 부르는 버튼을 읽어 **저장·전송·삭제·발급·결제를 하지 않는 조회 경로임을 확인**한다. 확인이 안 되면 넣지 않는다.
2. `ALLOW`에 한 줄을 넣는다: GET만이면 `{}`, POST 조회면 `{ post: true }`, 빈 값이면 작성 폼이 되는 팝업이면 `seq: ["키"]`. 옆에 무슨 화면인지 주석을 단다.
3. `test/guard.test.mjs`의 통과 목록에 그 경로를 더하고 `node --test plugins/colaw/test/`를 돌린다.
4. 실제 세션에서 한 번 부르고, `colaw session`의 건수가 전후로 같은지 본다.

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
