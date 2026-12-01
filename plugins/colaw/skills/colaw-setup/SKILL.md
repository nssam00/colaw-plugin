---
name: colaw-setup
description: "colaw 플러그인 사용 환경을 점검하고 준비한다: ego-browser(ego lite) 설치 여부, OS 자격증명 저장소, 기본 계정, 비밀번호 등록, 코로 세션. 처음 쓰는 기기, 'colaw 설정', 'colaw 설치', '코로 비밀번호 등록', doctor 요청, 종료코드 6·7이 났을 때 쓴다. macOS·Windows 지원, Linux는 ego lite 설치본이 없어 자격증명 저장만 된다."
---

# colaw-setup

## 실행

```bash
COLAW="<Base directory>/../../bin/colaw"
```

## 1. 점검

```bash
"$COLAW" doctor --md
```

`checks`의 각 항목에서 `ok: false`인 것의 `fix`를 순서대로 처리한다. ego-browser가 없으면 doctor 대신 종료코드 7과 설치 명령 안내가 나온다.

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

## 3. 계정과 비밀번호 등록

1. 기본 계정을 정한다(비밀값 아님, `~/.config/orbit/colaw/config.json`).

   ```bash
   "$COLAW" config --account <아이디>
   ```

2. **비밀번호는 사용자가 직접 자기 터미널에서 등록한다.** 숨김 입력이라 에이전트의 Bash나 `!` 접두 명령으로는 입력 창이 뜨지 않을 수 있다. 아래 명령을 사용자에게 건네고, 끝났다고 하면 `credential check`로 확인한다.

   ```bash
   <plugin>/bin/colaw credential set --account <아이디>
   ```

   | OS | 저장 위치 |
   |---|---|
   | macOS | 키체인 `colaw-login` / 아이디 (`security`가 숨김 입력을 두 번 묻는다) |
   | Windows | 자격 증명 관리자 Generic `colaw-login:<아이디>` (`bin/colaw-credential.ps1`이 숨김 입력) |
   | Linux | Secret Service `service=colaw-login account=<아이디>` (`secret-tool`, `libsecret-tools` 필요) |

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
