# 설치 · 업데이트 · 전환 가이드 (`colaw-plugin` 0.7.0 베타)

이 문서는 `colaw-plugin` 마켓(`0.7.0` 베타)의 **Claude Code** 및 **Codex** 설치 절차, 기존 `colaw` `0.2.1` 및 개발 원본 11종에서 신규 업무별 7종으로의 매핑, 패키지별 검증 범위, 공개/패키징 제약을 정리합니다.

---

## 처음 시작하기

- **Windows 내장 브라우저**를 지원하는 업무는 Claude Desktop의 Code 탭이나 ChatGPT Desktop의 Codex 모드에서 시작하세요. “코로 설정 점검해 줘”라고 요청하면 기존 세션을 먼저 확인합니다. ego lite 설치와 비밀번호 등록은 건너뛸 수 있습니다.
- **터미널에서 코로에 접속**하거나 회계 발행 목록·허용 API를 조회할 때는 ego-browser(ego lite)가 필요합니다. 설치는 동의한 경우에만 진행합니다.
- **오프라인 검토**는 브라우저 없이 진행할 수 있습니다. 필요한 실행 도구는 업무별 안내를 확인하세요.

## 1. 플랫폼별 설치 · 갱신 · 제거

### 1.1 Claude Code

```bash
# 마켓 등록 (기존 등록자는 marketplace update 사용)
claude plugin marketplace add nssam00/colaw-plugin

# 업무별 7종 중 필요한 패키지 설치
claude plugin install colaw-core@colaw-plugin
claude plugin install colaw-office@colaw-plugin
claude plugin install colaw-calc@colaw-plugin
claude plugin install colaw-registry@colaw-plugin
claude plugin install colaw-corporate@colaw-plugin
claude plugin install colaw-realestate@colaw-plugin
claude plugin install colaw-lawcham@colaw-plugin

# 설치 상태 및 구성 확인
claude plugin list
claude plugin details colaw-core@colaw-plugin

# 갱신
claude plugin marketplace update colaw-plugin
claude plugin update colaw-core@colaw-plugin

# 제거
claude plugin uninstall colaw-core@colaw-plugin
```

로컬 스테이징 디렉터리 검증 시에는 `nssam00/colaw-plugin` 대신 스테이징 경로를 사용합니다.

```bash
claude plugin validate <staging-dir>/.claude-plugin/marketplace.json
claude plugin validate <staging-dir>/plugins/<package-name>
```

### 1.2 Codex

```bash
# 마켓 등록 (또는 로컬 스테이징 경로 지정)
codex plugin marketplace add nssam00/colaw-plugin

# 설치 가능 목록 확인
codex plugin list --marketplace colaw-plugin --available

# 업무별 7종 중 필요한 패키지 설치
codex plugin add colaw-core@colaw-plugin
codex plugin add colaw-office@colaw-plugin
codex plugin add colaw-calc@colaw-plugin
codex plugin add colaw-registry@colaw-plugin
codex plugin add colaw-corporate@colaw-plugin
codex plugin add colaw-realestate@colaw-plugin
codex plugin add colaw-lawcham@colaw-plugin

# 제거
codex plugin remove colaw-core@colaw-plugin
```

---

## 2. 기존 `colaw` 0.2.1 사용자 호환 및 7종 전환 안내

마켓 ID(`colaw-plugin`)를 유지하고 호환 항목 `colaw`(`0.7.0`)를 함께 배포하므로, 기존 `colaw` `0.2.1` 사용자는 기존 스킬명(`colaw-setup`, `colaw-login`, `colaw-session`, `colaw-case`, `colaw-client`, `colaw-expense`, `colaw-accounting`, `colaw-call`) 그대로 `update` 할 수 있습니다.

업무별 7종으로 전환하려면:

1. 필요한 신규 패키지를 먼저 설치합니다(예: `colaw-core`, `colaw-office`, `colaw-calc`).
2. `colaw-setup`, `colaw-login`, `colaw-session`, `colaw-expense`, `colaw-accounting`, `colaw-call` 스킬 이름이 중복 활성화되는 것을 피하려면 기존 호환 항목 `colaw`를 제거합니다.
   - Claude Code: `claude plugin uninstall colaw@colaw-plugin`
   - Codex: `codex plugin remove colaw@colaw-plugin`
3. OS 자격증명 저장소(`colaw-login:<아이디>`)는 동일하게 공유하므로 비밀번호를 다시 등록할 필요가 없습니다.

---

## 3. 기존 → 신규 매핑표

### 3.1 구 `colaw` 0.2.1 스킬 → 신규 7종

| 기존 `colaw` 스킬 | 신규 패키지 | 신규 스킬명 |
|---|---|---|
| `colaw-setup` | `colaw-core` (`코로 · 기본설정`) | `colaw-setup` |
| `colaw-login` | `colaw-core` (`코로 · 기본설정`) | `colaw-login` |
| `colaw-session` | `colaw-core` (`코로 · 기본설정`) | `colaw-session` |
| `colaw-case` | `colaw-office` (`코로 · 사무관리`) | `colaw-case-search` |
| `colaw-client` | `colaw-office` (`코로 · 사무관리`) | `colaw-client-search` |
| `colaw-accounting` | `colaw-office` (`코로 · 사무관리`) | `colaw-accounting` |
| `colaw-call` | `colaw-office` (`코로 · 사무관리`) | `colaw-call` |
| `colaw-expense` | `colaw-calc` (`코로 · 비용계산`) | `colaw-expense` |

### 3.2 개발 원본 11종 → 신규 7종 + 호환 1종

| 개발 원본 (`plugins/*`) | 배포 패키지 | 포함 스킬 | 포함 CLI (`bin/`) | 비고 |
|---|---|---|---|---|
| `plugins/colaw` | `colaw-core`, `colaw-office`, `colaw-calc`, `colaw`(호환) | 위 3.1 참조 | `colaw`, `colaw-credential.ps1` | Windows 자격증명 스크립트 동봉 |
| `plugins/colaw-case` | `colaw-office` | `colaw-case-register` | `colaw-case` | 팝업 DOM 셀렉터 실서비스 미검증 |
| `plugins/colaw-calc` | `colaw-calc` | `colaw-calc` | `colaw-calc` | 내장 브라우저는 `G1002` 계산 전용 |
| `plugins/colaw-registry` | `colaw-registry` | `colaw-registry-search`, `colaw-registry-issue`, `colaw-registry-analyze`, `colaw-registry-compare`, `colaw-registry-watch`, `colaw-registry`(호환) | `colaw-registry` | 검색·발급 준비만·분석·비교·요청 시 1회 변동 확인(유료 발급·상시 감시·외부 알림 차단) |
| `plugins/colaw-establish` | `colaw-corporate` | `colaw-corp-establish` | `colaw-establish` | 설립 개인정보 가드 훅(`hooks/`) 포함 |
| `plugins/colaw-officers` | `colaw-corporate` | `colaw-corp-officer` | `colaw-officers` | — |
| `plugins/colaw-change` | `colaw-corporate` | `colaw-corp-change` | `colaw-change` | 본점이전·상호·목적 확장 경로 합성 검증 |
| `plugins/colaw-corp-compare` | `colaw-corporate` | `colaw-corp-compare` | `colaw-corp-compare` | 실서비스 미검증·합성 전용 |
| `plugins/colaw-meeting-prep` | `colaw-corporate` | `colaw-corp-meeting` | `colaw-meeting-prep` | 실서비스 미검증·합성 전용 |
| `plugins/colaw-realestate` | `colaw-realestate` | `colaw-mortgage-cancel`, `colaw-mortgage-setup`, `colaw-ownership-transfer` | `colaw-realestate` | `colaw-calc`·`colaw-registry` `lib/` 내장, 합성 전용 |
| 로챔(LawCham) 검토 결과 가져오기 | `colaw-lawcham` | `colaw-lawcham-import` | `colaw-lawcham-import` | 교환 규격(`corp.officer.colaw_exchange@v1`) 재사용, 실서비스 미검증·합성 전용 |

개인회생 관련 원본·스킬은 배포 대상에서 제외됩니다.

---

## 4. 격리 구조 및 훅 동작 방식

- 각 패키지는 원본 런타임 파일(`bin/`, `lib/`, `tools/`, 필요 시 `hooks/`)을 `modules/<원본>/` 아래 격리 배치합니다.
- 패키지 루트의 `bin/<cli>`는 해당 모듈의 `bin/<원본cli>`를 호출하는 얇은 래퍼이므로:
  - 스킬 문서의 `<Base directory>/../../bin/<cli>` 경로가 설치 후에도 그대로 동작합니다.
  - 여러 원본을 묶은 패키지(`colaw-office`, `colaw-calc`, `colaw-corporate`)에서 `lib/main.mjs`·`lib/guard.mjs`·`tools/`가 서로 충돌하지 않습니다.
- 교차 플러그인 상대 import(`../../<dep>/lib/*.mjs`)를 쓰는 `colaw-corporate`, `colaw-realestate`, `colaw-lawcham`은 필요한 의존 모듈의 `lib/`를 형제 디렉터리로 함께 내장합니다.
- `colaw-corporate`의 설립 개인정보 가드 훅(`hooks/hooks.json` → `hooks/pii-guard.sh` → `modules/colaw-establish/hooks/pii-guard.sh` → `pii-guard.mjs`)은 `${CLAUDE_PLUGIN_ROOT}` 기준으로 설치 위치와 무관하게 동작합니다.

---

## 5. 패키징 · 공개 시 유의사항

1. **`claude.ai` 웹 디렉터리 제약 (`bin/`)**: Claude Code 로컬/마켓 설치는 `bin/` 디렉터리를 정상 로드하지만, `claude.ai` 웹 디렉터리는 `bin/`이 포함된 플러그인을 거부합니다. 웹 디렉터리 제출이 필요하면 별도 구조 전환이 필요합니다.
2. **아이콘 미포함 (`ICON_MISSING`)**: 현재 모든 패키지에 `.claude-plugin/icon.png`(512~2048px 정사각형 PNG)가 없어 디렉터리 검증에서 경고가 발생합니다.
3. **네트워크 호스트 미선언 (`network.hosts`)**: `claude plugin validate`가 `skills`·`bin`·`hooks`의 외부 호스트 선언 부재를 안내합니다.
4. **Windows 환경 의존성**: 내장 브라우저 PowerShell 5.1 UIA 스크립트 및 `bin/colaw-credential.ps1`는 Windows 데스크톱 환경에서만 동작합니다. macOS에서는 온라인 조회에 ego-browser를 사용합니다. Linux용 ego lite 설치본은 제공되지 않습니다.
5. **실서비스 미검증 범위**: `colaw-realestate`, `colaw-lawcham`, `colaw-corp-compare`, `colaw-corp-meeting`, `colaw-case-register` 팝업 셀렉터, `colaw-corp-change` 확장 경로는 **실서비스 미검증 · 오프라인/합성 표본 검증 전용**입니다.
6. **배포 스테이징 생성 절차 (비파괴·새 빈 디렉터리 전용)**:

```bash
# 반드시 존재하지 않거나 완전히 빈 새 디렉터리를 지정한다.
# 기존 파일·수정 파일·비관리 파일·symlink 손실을 막기 위해 비어 있지 않은 대상은 거부된다.
STAGE=$(mktemp -d)
scripts/plugin/sync-colaw-plugin.sh "$STAGE"
```

자동 공개·커밋·푸시는 수행하지 않으며, 사람이 새 스테이징 산출물과 검증 결과를 확인한 뒤 배포 저장소(`nssam00/colaw-plugin`)에 반영합니다.
