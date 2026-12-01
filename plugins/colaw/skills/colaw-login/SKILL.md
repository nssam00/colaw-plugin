---
name: colaw-login
description: "colaw.co.kr(코로)에 로그인한다. OS 자격증명 저장소(macOS 키체인·Windows 자격 증명 관리자·Linux Secret Service)의 비밀번호를 값 노출 없이 넣고, 휴대폰 인증번호·캡차가 나오면 사용자에게 넘긴다. 사용자가 '코로 로그인해줘'처럼 명시적으로 요청할 때만 쓴다. 다른 colaw 도구가 세션 끊김(종료코드 3)을 냈다고 자동으로 부르지 않는다."
---

# colaw-login

## 실행

```bash
COLAW="<Base directory>/../../bin/colaw"
```

```bash
"$COLAW" login                      # 설정의 기본 계정(colaw config --account)
"$COLAW" login --account <아이디>
```

## 언제 쓰나

- **사용자가 로그인을 요청했을 때만.** 코로는 중복 로그인을 감시해서, 새로 로그인하면 같은 계정으로 다른 곳에 열린 세션이 끊길 수 있다. 실행 전에 이 점을 한 줄로 알린다.
- 다른 colaw 명령이 종료코드 3을 내면 사용자에게 알리고 멈춘다. 그 자리에서 이 스킬을 자동으로 부르지 않는다.

## 결과

| status | 뜻 | 할 일 |
|---|---|---|
| `already_logged_in` | 이미 로그인됨 | 아무것도 안 했다 |
| `logged_in` | 로그인 성공 | `colaw session`으로 이어서 작업 |
| `need_human` (`reason: login_auth`) | 휴대폰 인증번호 창이 떴다 | 화면을 사용자에게 넘겼다(종료코드 0, ego space는 사용자 소유). 사용자가 ego lite 창에서 인증을 마쳤다고 하면 `"$COLAW" session --takeover` |
| `need_human` (`reason: captcha`) | 자동입력 방지 문자가 보인다 | 사용자가 ego lite 창에서 직접 로그인하고, 끝나면 `--takeover` |
| `rejected` | 경고창으로 거절됐다(message에 사이트 문구) | **다시 시도하지 않는다.** 사용자에게 아이디·비밀번호 확인을 요청 |
| `unknown` | 결과를 확인하지 못했다 | 다시 시도하지 말고 화면을 확인 |

오류 `COLAW_NO_CREDENTIAL`(종료코드 6): 계정이나 비밀번호가 등록되지 않았다. `colaw-setup`의 자격증명 등록을 안내한다.

## 비밀번호를 다루는 규칙

- 비밀번호는 OS 자격증명 저장소에만 있다. 도구가 꺼내 로그인 칸(`#pwd`)에만 넣는다. 출력·오류·로그에는 나오지 않는다.
- 에이전트는 비밀번호를 묻거나 대화로 받지 않는다. 등록은 사용자가 자기 터미널에서 숨김 입력으로 한다(`colaw-setup`).
- 한 번만 시도한다. 계정 잠금 위험이 있으니 반복하지 않는다.
