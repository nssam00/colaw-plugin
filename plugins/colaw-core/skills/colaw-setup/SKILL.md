---
name: colaw-setup
description: "코로 첫 설정에서 Windows 내장 브라우저를 우선 안내한다. CLI 사용 시 ego-browser(ego lite) 설치 여부, OS 자격증명 저장소, 기본 계정, 선택적 비밀번호 등록, 코로 세션을 점검한다. 처음 쓰는 기기, 온보딩, '처음 시작', '새 PC 설정', 'colaw 설정', 'colaw 설치', '코로 비밀번호 등록', doctor 요청, 종료코드 6·7이 났을 때 쓴다. macOS·Windows 지원, Linux는 ego lite 설치본이 없어 자격증명 저장만 된다."
---

# colaw-setup

## 첫 설정에서 실행 방식 선택

먼저 현재 앱과 요청 업무를 확인한다. 불분명할 때만 사용자에게 사용 환경을 묻는다.

- **오프라인 작업**은 해당 스킬의 로컬 실행 요건만 안내하고 설정을 마친다.
- **Windows Claude Desktop의 Code 탭 또는 ChatGPT Desktop의 Codex 모드**에서 해당 업무가 내장 브라우저를 지원하면 내장 브라우저를 우선한다. 기존 ego-browser를 사용하겠다는 선택도 존중한다.
- **내장 브라우저**에서는 `colaw-session`의 내장 모드로 세션만 확인한다. 인증됐으면 기존 세션을 재사용한다. 미인증이면 사용자가 직접 로그인할 수 있다. 명시적으로 로그인 요청을 받은 경우에만 `colaw-login` 절차를 따른다. OTP·캡차·승인창은 사용자에게 넘긴다. 확인 실패 시 원인을 알리고 멈춘다. 이 경로에서는 CLI 점검, ego lite 설치, 비밀번호 등록을 건너뛰고 여기서 설정을 마친다.
- **터미널에서 코로 접속 또는 CLI 전용 업무**(회계 발행 목록, 허용 API 조회 등)에는 ego-browser가 필요하다. 사용자가 선택한 경우 아래 절차로 진행한다. 설치를 거절하면 해당 기능의 제한을 안내하고 멈춘다.

## ego-browser CLI 설정

```bash
COLAW="<Base directory>/../../bin/colaw"
```

## 1. 점검

```bash
"$COLAW" doctor --md
```

`checks`의 항목 중 선택한 기능에 필요한 항목만 점검한다. 비밀번호 미등록은 직접 로그인에 문제가 되지 않는다. ego-browser가 없으면 doctor 대신 종료코드 7과 설치 명령 안내가 나온다.

## 2. ego lite 설치 (ego-browser 명령이 없을 때)

**사용자에게 설치해도 되는지 먼저 묻는다.** 동의를 받은 뒤에만 `--yes`로 실행한다. 다른 명령이나 doctor는 스스로 설치하지 않는다.

```bash
"$COLAW" setup --install-ego              # 계획만 출력(받을 주소·설치 위치·확인 항목)
"$COLAW" setup --install-ego --yes        # 받기 → 서명 확인 → 설치 → 앱 실행
"$COLAW" setup --install-ego --verify-only  # 받아서 서명만 확인하고 설치하지 않음
```

| OS | 받는 파일(공식 cdn.ego.app) | 설치 전 확인 | 설치 |
|---|---|---|---|
| macOS | `setup/macos/{arm64,x64}/egolite.dmg` | `codesign --verify --deep`(Team ID `JGQLC6YQYJ` = CITRO LABS PTE. LIMITED 요건), `spctl` 공증 | `/Applications`(권한이 없으면 `~/Applications`), 확인을 마친 뒤에만 격리 속성 제거, 앱 실행 |
| Windows | `setup/windows/x64/egoliteSetup.exe` | `Get-AuthenticodeSignature` Valid + 서명자 `O=CITRO LABS PTE. LIMITED` | 설치 프로그램 실행. 화면 진행과 SmartScreen 허용("추가 정보 → 실행")은 사용자가 한다 |
| Linux | 없음 | — | 설치본이 없다고 알린다(사이트에 로드맵에만 있음) |

- 서명이 하나라도 맞지 않으면 설치하지 않고 멈춘다. 받기가 실패하면 https://lite.ego.app/ 에서 직접 설치하도록 안내한다.
- 이미 설치돼 있으면 받지 않고, 설치된 앱의 서명만 확인한다.
- **설치 뒤에는 사람이 할 일이 남는다:** 열린 ego lite 앱에서 첫 실행 안내(onboarding)를 마쳐야 `ego-browser` 명령이 PATH에 등록된다. 그다음 **새 터미널**에서 `colaw doctor`를 실행한다. 에이전트는 이 단계를 기다리며 반복 확인하지 않는다. 사용자가 끝냈다고 하면 이어 간다.

## 3. (선택) 계정과 비밀번호 등록

기존 로그인 세션을 사용하거나 사용자가 직접 로그인하면 이 단계를 생략한다. 자격증명 저장을 요청한 경우에만 진행한다.

1. 기본 계정을 정한다(비밀값 아님, `~/.config/orbit/colaw/config.json`).

   ```bash
   "$COLAW" config --account <아이디>
   ```

2. **비밀번호는 새 터미널 창에서 사용자가 입력한다.** 에이전트가 아래 명령을 실행하면 사용자 화면에 터미널 창이 새로 뜨고, 한국어 안내에 따라 아이디와 비밀번호(두 번)를 한 창에서 입력한다. 실행 전에 사용자에게 "새로 뜨는 터미널 창에 코로 비밀번호를 입력해 주세요. 입력해도 글자가 보이지 않는 게 정상입니다"라고 먼저 알린다. 명령은 창에서 끝날 때까지(최대 5분) 기다렸다가 결과를 돌려준다.

   ```bash
   "$COLAW" credential set --window                    # 창에서 아이디·비밀번호를 같이 받는다(기본 계정이 있으면 Enter 기본값)
   "$COLAW" credential set --window --account <아이디>  # 그 아이디를 Enter 기본값으로 보여 준다
   ```

   - 종료코드 0 저장됨(기본 계정도 그 아이디로 바뀐다), 1 취소·실패·시간 초과, 2 아이디 형식 오류.
   - 창을 띄울 수 없는 환경(원격 SSH 등)이면 사용자가 자기 터미널에서 `--window` 없이 실행한다. 숨김 입력이라 에이전트의 Bash나 `!` 접두 명령으로는 입력 칸이 뜨지 않을 수 있다.

     ```bash
     <plugin>/bin/colaw credential set
     ```

   | OS | 저장 위치 |
   |---|---|
   | macOS | 키체인 `colaw-login` / 아이디 (새 창: 터미널 앱) |
   | Windows | 자격 증명 관리자 Generic `colaw-login:<아이디>` (새 창: Git Bash `mintty`, 저장은 `bin/colaw-credential.ps1`) |
   | Linux | Secret Service `service=colaw-login account=<아이디>` (`secret-tool`, `libsecret-tools` 필요. 새 창: `x-terminal-emulator`·`gnome-terminal`) |

3. 확인과 삭제:

   ```bash
   "$COLAW" credential check --account <아이디>    # 0 있음, 6 없음. 값은 출력하지 않는다
   <plugin>/bin/colaw credential delete --account <아이디>
   ```

에이전트는 비밀번호를 대화로 받거나, 명령 인자·파일·환경변수에 쓰지 않는다. 다른 금고(Bitwarden 등)의 값을 대신 옮겨 넣지도 않는다.

## 4. (선택) ego 프로필

여러 ego 프로필을 쓰는 사람만 정한다. 새 `colaw` space를 만들 때 적용된다.

```bash
"$COLAW" config --profile <ego 프로필 id>
```

## 5. 세션

doctor의 "코로 세션"이 false면 사용자에게 알린다. 사용자가 원하면 `colaw-login`으로 로그인한다.
