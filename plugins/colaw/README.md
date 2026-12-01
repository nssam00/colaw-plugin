# colaw — 코로(colaw.co.kr) 조회 플러그인

Claude Code에서 코로(법무사·변호사 업무관리 SaaS)를 **읽기만** 하는 스킬 묶음이다. ego-browser(ego lite)에 로그인된 세션을 쓴다. 조회 도구는 화면을 클릭하지 않는다. 같은 세션으로 목록·조회 팝업·조회 ajax를 받아 표와 JSON으로 정리한다. MCP 서버는 없다(2026-11-25 결정).

## 스킬

| 스킬 | 명령 | 내용 |
|---|---|---|
| `colaw-setup` | `colaw doctor`, `colaw credential`, `colaw config` | 설치·자격증명·세션 점검, 비밀번호 등록(OS 자격증명 저장소) |
| `colaw-login` | `colaw login` | 사용자가 요청할 때만 로그인. 1회 시도, 휴대폰 인증번호·캡차는 사람에게 넘김 |
| `colaw-session` | `colaw session` | 로그인 여부, 사용자·권한·사무소·요금제, 사건·고객·빠른비용·회생·파산 건수 |
| `colaw-case` | `colaw case-search`, `colaw case-detail` | 사건 검색. 상세(사건정보·비용내역서·기일·사건회계) |
| `colaw-client` | `colaw client-search`, `colaw client-detail` | 고객 검색, 고객정보 |
| `colaw-expense` | `colaw expense-list`, `colaw expense` | 빠른비용내역 목록, 저장된 비용내역서(공과금·보수액·합계·근거) |
| `colaw-accounting` | `colaw accounting --kind tax\|cash\|receipt` | 세금계산서·현금영수증·영수증 발행 목록 |
| `colaw-call` | `colaw call <경로>` | 조회용 내부 호출 브리지(허용 목록 경로만) |

금액 판단은 **페리티아 `calculate`가 기준**이다. 코로 비용내역서 금액은 비교 대상인 참고값이다.

## 지원 OS

| OS | 상태 |
|---|---|
| macOS | 지원. 실기기 검증함 |
| Windows | 구현함(Git Bash + `bin/colaw-credential.ps1`). **실기기 미검증** |
| Linux | ego lite 설치본이 없어 브라우저 작업은 안 된다. 자격증명 저장(`secret-tool`)만 구현 |

Windows에서는 Git Bash에서 실행한다. Claude Code의 Bash 도구가 Git Bash다. PowerShell용 런처는 없다.

## 설치

운영(사무소 PC) — 배포 저장소 `nssam00/colaw-plugin`의 릴리스 판:

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw@colaw-plugin
claude plugin details colaw@colaw-plugin   # 스킬 8개 확인
# 갱신: claude plugin marketplace update colaw-plugin && claude plugin update colaw@colaw-plugin
```

개발 — 개발 저장소를 로컬 폴더 마켓으로 등록(고치면 바로 반영):

```bash
claude plugin marketplace add <nssam 저장소 경로>
claude plugin install colaw@nssam
```

두 마켓의 플러그인 이름이 모두 `colaw`라서 한 PC에는 하나만 설치한다.

CLI만 쓰려면 설치하지 않고 `plugins/colaw/bin/colaw <명령>`을 바로 실행해도 된다.

## 처음 설정

```bash
C=plugins/colaw/bin/colaw          # 설치본은 ~/.claude/plugins/cache/nssam/colaw/<버전>/bin/colaw
$C doctor --md                     # 무엇이 빠졌는지 본다
$C setup --install-ego             # ego lite 가 없으면: 계획 확인 → --yes 로 설치
$C config --account <아이디>        # 기본 계정(비밀값 아님): ~/.config/orbit/colaw/config.json
$C credential set --account <아이디> # 자기 터미널에서 실행. 숨김 입력으로 OS 자격증명 저장소에 저장
$C credential check --account <아이디>
$C login                           # 필요할 때만
```

1. **ego lite 설치:** `colaw setup --install-ego --yes`(macOS·Windows)로 설치한다. `--yes` 없이 실행하면 계획만 보여 준다.
   - 공식 `cdn.ego.app` 파일을 받아 서명자가 CITRO LABS PTE. LIMITED인지 먼저 확인한다. macOS는 Team ID `JGQLC6YQYJ`와 공증, Windows는 Authenticode 서명을 본다. 맞지 않으면 설치하지 않는다.
   - 설치 후 앱의 첫 실행 안내를 사람이 마쳐야 `ego-browser` 명령이 생긴다.
   - 명령이 없으면 `colaw`는 종료코드 7과 설치 안내를 낸다. 수동 설치는 https://lite.ego.app/ 에서 한다.
2. **비밀번호 저장소:**

   | OS | 저장소 | 항목 |
   |---|---|---|
   | macOS | 키체인 | service `colaw-login`, account `<아이디>` |
   | Windows | 자격 증명 관리자(Generic) | `colaw-login:<아이디>` |
   | Linux | Secret Service(`secret-tool`) | `service colaw-login account <아이디>` |

3. **ego 프로필(선택):** `config --profile <id>`. 새 `colaw` space를 만들 때만 적용된다. 정하지 않으면 ego 기본 프로필을 쓴다.
4. **호스트:** **www 없는 `https://colaw.co.kr`** 이다. `www.colaw.co.kr`은 세션이 다르다.

## 사용 예

```bash
$C session --md
$C case-search --query 홍길동 --by 의뢰인 --md
$C case-detail --seq <casebasicsseq> --year <diaryyear> --tabs info,expense
$C client-search --query 앤쌤 --md
$C expense --seq <casebasicsseq> --year <diaryyear> --md
$C accounting --kind tax --exact --md
$C call /mainManage/ajaxMainQuickMenuCounts --json '{}'
$C close                            # 다 쓰면 ego space 정리
```

- 공통 옵션: `--md`(표), `--raw`(마스킹 해제), `--page N`, `--size 10~50`, `--set 검색필드=값`, `--takeover`(사용자에게 넘긴 space 되찾기)
- 종료코드: `0` 정상, `1` 오류, `2` 인자, `3` 세션 끊김, `4` 가드 거부, `5` 사람 차례(사용자가 ego 창 사용 중), `6` 자격증명 없음, `7` ego-browser 없음

## 지키는 것

**금지 동작 — 도구가 하지 않는다**
- 저장·수정·삭제 버튼, 휴지통 복원·영구삭제
- 국세청 전송(세금계산서·현금영수증), 발행·취소, 메일 재발송
- 문자·팩스·메일 발송, 결제(카드·CMS·포인트), 민원서류 자동발급, 채권 신청
- 작성 팝업 열기(빈 seq로 조회 팝업 열기 포함)
- 자동 로그인. 조회 도구는 세션이 끊기면 종료코드 3으로 멈춘다.
  - 로그인은 사용자가 요청할 때 `colaw login`으로만 한다. 1회만 시도하고, 거절되면 다시 하지 않는다.
  - 코로는 중복 로그인을 감시한다. 새로 로그인하면 같은 계정의 다른 세션이 끊길 수 있다.

**어떻게 막는가**
- 조회 도구에는 `click`·`fill`·`press`가 없다. `page.fetch` 읽기만 한다. 예외는 `tools/login.mjs`뿐이다. 이 도구는 로그인 칸 두 개에 입력하고 Enter를 누른다.
- `lib/colaw.mjs`의 `guardPath`는 **허용 목록(`ALLOW`)** 에 있는 조회 전용 경로만 통과시킨다. 모든 도구와 `call` 브리지에 같이 적용된다.
  - 메서드는 기본 GET이다. POST는 `post: true` 항목만 된다.
  - 조회 팝업은 seq > 0일 때만 연다(빈 seq는 작성 폼).
  - 2차 방어로 쓰기·전송 성격 이름(save·insert·update·delete·send·regist·issu·pay·proc·exec·approve·confirm·edit·upd …)을 한 번 더 거른다.
- `/myPage/ajaxMyLoginInfoView`는 `internal` 항목이다. 응답에 비밀번호 해시와 주민번호가 섞여 있어 `loginStatus()`가 필요한 값만 골라 낸다. `call` 브리지에서는 거부한다.
- 허용 목록에 경로를 더하는 절차는 `skills/colaw-call/SKILL.md`의 「허용 목록에 경로를 더할 때」에 있다. 조회 전용임을 확인한 뒤에만 넣는다.
- 명령 이름은 `lib/main.mjs`의 고정 목록으로만 고른다.

**비밀번호**
- OS 자격증명 저장소에만 둔다. 플러그인 폴더, 저장소, 설정 파일, 환경변수, 명령 인자에는 두지 않는다. `config`는 `password` 같은 키를 거부한다.
- 등록은 사용자가 자기 터미널에서 숨김 입력으로 한다. 에이전트는 대화로 받지 않는다.
- `login`은 값을 꺼내 `#pwd`에만 넣는다. 결과는 고정 키(status·account·user·spaceId·message)만 낸다. 입력 단계 예외는 고정 문구로 바꾼다.
- 계정 이름은 영문·숫자로 시작하는 `[A-Za-z0-9_.@+-]` 64자 이내만 받는다. `-w` 같은 옵션 주입을 막기 위해서다.

**호출 간격**
- 모든 요청 사이 3~6초. 마지막 요청 시각은 `~/.local/state/orbit/colaw/last-call`에 둔다.
- 병렬로 돌리지 않는다.

**개인정보**
- 기본으로 가린다.
  - 주민등록번호: `******-*******`
  - 연락처: 끝 4자리만(`***-1234`)
  - 현금영수증 신분확인번호: 끝 4자리만
  - 이메일: `h***@domain`
- 칸 이름으로 한 번, 출력 직전에 모든 문자열의 값 패턴(13자리 주민번호형, 0으로 시작하는 전화번호형)으로 한 번 더 가린다. 법인등록번호도 13자리라 함께 가려진다.
- `--raw`는 사용자가 원본을 명시적으로 원할 때만 쓴다. 조회 결과·스크린샷은 커밋하지 않는다.

## 구조

```
plugins/colaw/
  .claude-plugin/plugin.json
  bin/colaw                 # bash 런처(macOS·Linux·Git Bash). credential 은 쉘에서, 나머지는 ego-browser nodejs -e 부트로
  bin/colaw-credential.ps1  # Windows 자격 증명 관리자(CredRead/CredWrite). ASCII 전용(PowerShell 5.1 인코딩)
  lib/main.mjs              # 진입점: 인자 파일(NUL 구분 UTF-8)을 읽고 고정 목록의 tools/<명령>.mjs 실행
  lib/colaw.mjs             # 공간·탭, 허용 목록 가드, 호출 간격, 추출기, 마스킹, 출력, 설정, 인자 파싱
  lib/creds.mjs             # OS 자격증명 조회(security / colaw-credential.ps1 / secret-tool)
  tools/*.mjs               # 명령별 모듈(export default (C, ARGS) => ...)
  skills/colaw-*/SKILL.md
  test/*.test.mjs           # 가드·마스킹·자격증명 명령·로그인 흐름(가짜 page) 단위 시험
```

- 단위 시험: `node --test plugins/colaw/test/`(브라우저 없음)
- 인자는 스크립트 본문에 싣지 않고 임시 파일로 넘긴다. Windows PowerShell의 stdin·명령줄 인코딩 문제 때문이다. 파일은 읽은 뒤 바로 지운다.
- 페이징은 응답의 `pagingForm` 숨은 필드(`queryPage` 등)를 다시 보내고 `currentPage`만 바꾼다.
- 선택 상자 값은 서버가 `selected`를 찍지 않는다. 화면 인라인 스크립트의 `$("#id").val("…")`에서 읽는다.
- 화면·경로 조사는 nssam `docs/colaw-site-analysis.md`에 있다.
