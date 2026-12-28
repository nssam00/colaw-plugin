# colaw-plugin (0.7.0 베타)

주식회사 앤쌤의 코로(`colaw.co.kr`) 업무별 **7종** Claude Code · Codex 플러그인 **배포 마켓**입니다.

- 마켓 ID: `colaw-plugin`
- 버전: **`0.7.0` 베타** (개인회생 관련 기능 제외)
- 기존 `colaw` `0.2.1` 사용자의 업데이트 경로 보존을 위해 **기존 호환 항목 `colaw`(`0.7.0`)**를 별도로 제공합니다.
- 이 저장소는 빌드 스크립트(`scripts/plugin/sync-colaw-plugin.sh`)로 생성한 릴리스 산출물만 담습니다. 개발 원본은 별도 저장소에서 관리합니다.

**[0.7.0 업무별 스킬 사용 설명서 PDF · 24쪽](docs/COLAW-Skills-0.7.0.pdf)** · [설치 및 업데이트](INSTALL.md) · [시연 영상](#시연-영상)

PDF 2쪽에서 업무를 선택하면 요청 예시, 필요한 자료, 결과 확인법과 중단 조건을 볼 수 있습니다.

| 하려는 일 | 설명서 |
|---|---|
| 설치, 로그인, 기존 사용자 전환 | 3–4쪽 |
| 고객 구분, 사건 조회와 등록 준비, 회계 | 5–7쪽 |
| 발기설립 비용 계산, 저장 견적 차액 검산 | 8–9쪽 |
| 등기부 검색, 발급 준비, 분석, 비교, 1회 변동 확인 | 10–14쪽 |
| 법인설립, 자료 대조, 임원 만기와 회의, 변경등기 초안 | 15–19쪽 |
| 근저당 말소·설정, 소유권이전, 로챔 합성 자료 실습 | 20–23쪽 |
| 오류와 인증 중단 후 재개 | 24쪽 |

이전 버전을 사용 중이면 [0.2.1 조회 설명서](docs/COLAW-Skills-0.2.1.pdf)를 참고하세요.

## 처음 시작하기

- **Windows 내장 브라우저**를 지원하는 업무는 Claude Desktop의 Code 탭이나 ChatGPT Desktop의 Codex 모드에서 시작하세요. “코로 설정 점검해 줘”라고 요청하면 기존 세션을 먼저 확인합니다. ego lite 설치와 비밀번호 등록은 건너뛸 수 있습니다.
- **터미널에서 코로에 접속**하거나 회계 발행 목록·허용 API를 조회할 때는 ego-browser(ego lite)가 필요합니다. 설치는 동의한 경우에만 진행합니다.
- **오프라인 검토**는 브라우저 없이 진행할 수 있습니다. 필요한 실행 도구는 업무별 안내를 확인하세요.

## 업무별 7종 패키지 구성

| 표시명 | 패키지 ID | 포함 스킬 (`colaw-` 접두사) | 검증 상태 |
|---|---|---|---|
| **코로 · 기본설정** | `colaw-core` | `colaw-setup`, `colaw-login`, `colaw-session` | ego-browser CLI·오프라인 점검 검증 / Windows 내장 브라우저 UIA는 실환경 확인 필요 |
| **코로 · 사무관리** | `colaw-office` | `colaw-case-search`, `colaw-case-register`, `colaw-client-search`, `colaw-accounting`, `colaw-call` | 조회는 기존 CLI 기준 / **`colaw-case-register` DOM 셀렉터 실서비스 미검증** |
| **코로 · 비용계산** | `colaw-calc` | `colaw-calc`, `colaw-expense` | 오프라인 카탈로그·검산 검증 / Windows 내장 브라우저에서는 새 계산은 **`G1002`만 지원**하며 저장 견적 비교도 가능 |
| **코로 · 등기부** | `colaw-registry` | `colaw-registry-search`(검색), `colaw-registry-issue`(발급 준비만), `colaw-registry-analyze`(분석), `colaw-registry-compare`(비교), `colaw-registry-watch`(요청 시 1회 변동 확인), `colaw-registry`(호환 진입점) | 로컬 분석·비교·1회 변동 확인·발급 준비 계획·유료 게이트 오프라인 검증 / 신규 유료 발급·상시 감시·서버 감시 등록·외부 알림 차단 |
| **코로 · 법인등기** | `colaw-corporate` | `colaw-corp-establish`, `colaw-corp-officer`, `colaw-corp-change`, `colaw-corp-compare`, `colaw-corp-meeting` | 설립 개인정보 가드 훅 포함 / **대조표·결의 준비·변경등기 확장 기능는 실서비스 미검증(합성 전용)** |
| **코로 · 부동산등기** | `colaw-realestate` | `colaw-mortgage-cancel`, `colaw-mortgage-setup`, `colaw-ownership-transfer` | **실서비스 미검증 · 로컬 합성/오프라인 검증 전용** |
| **코로 · 로챔** | `colaw-lawcham` | `colaw-lawcham-import` | **실서비스 미검증 · 오프라인/합성 표본 검증 전용** |

### 호환 항목 (기존 `colaw` 0.2.1 사용자용)

| 표시명 | 패키지 ID | 포함 스킬 | 비고 |
|---|---|---|---|
| 코로 · 기존 호환(구 `colaw`) | `colaw` | `colaw-setup`, `colaw-login`, `colaw-session`, `colaw-case`, `colaw-client`, `colaw-expense`, `colaw-accounting`, `colaw-call` | `0.2.1` → `0.7.0` 업데이트 호환 보존용. 신규 설치는 위 7종 사용 권장 |

## 빠른 설치

### Claude Code

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw-core@colaw-plugin
claude plugin install colaw-office@colaw-plugin
claude plugin install colaw-calc@colaw-plugin
claude plugin install colaw-registry@colaw-plugin
claude plugin install colaw-corporate@colaw-plugin
claude plugin install colaw-realestate@colaw-plugin
claude plugin install colaw-lawcham@colaw-plugin
```

기존 `colaw` `0.2.1` 갱신:

```bash
claude plugin marketplace update colaw-plugin
claude plugin update colaw@colaw-plugin
```

### Codex

```bash
codex plugin marketplace add nssam00/colaw-plugin
codex plugin add colaw-core@colaw-plugin
```

필요한 업무 패키지(`colaw-office`, `colaw-calc`, `colaw-registry`, `colaw-corporate`, `colaw-realestate`, `colaw-lawcham`)를 동일한 형식으로 추가합니다. 상세 절차·기존→신규 매핑·공개 제약은 [INSTALL.md](INSTALL.md)를 참고하세요.

## 하지 않는 것 (안전 경계)

- **자동 로그인 금지**: 로그인은 사용자가 명시적으로 요청할 때만 1회 시도하며, 추가 인증·캡차·OTP는 사람에게 넘깁니다.
- **무단 저장·전송·제출·결제 금지**: 조회 스킬은 읽기 전용입니다. 초안 스킬은 `[AI초안]` 접두사를 강제하고 기본 동작이 저장 직전 중단입니다.
- **부동산등기·로챔(LawCham) 실서비스 차단**: `colaw-realestate`와 `colaw-lawcham`은 실서비스 접속·저장·외부 전송·원문 로그·SEO 활용이 코드 레벨에서 전면 차단되어 있습니다.
- **등기부 안전 경계**: `colaw-registry`는 검색·발급 준비만·분석·비교·요청 시 1회 변동 확인을 제공하며, 신규 유료 열람·발급, 상시 감시, 서버 감시 등록, 외부 알림, 미요청 자동 저장은 차단됩니다.
- **개인회생 제외**: 개인회생 관련 플러그인과 스킬은 이 마켓에 포함되지 않습니다.

## 시연 영상

> Windows의 ChatGPT 내장 브라우저에서 합성 자료로 녹화한 개발판 시연입니다. 설치 환경에 따라 화면 구성이 다를 수 있습니다.

### 고객을 찾고 사건 상세 확인하기

이름이 같은 고객을 구분하고, 선택한 고객의 사건 중 진행 중인 임원 변경등기 한 건을 확인합니다.

[![고객 검색에서 사건 상세로 이동하는 화면](docs/case.webp)](https://raw.githubusercontent.com/nssam00/colaw-plugin/main/docs/case.webp)

[사건 조회 영상 열기 · MP4 · 11초](docs/case.mp4) · [화면 크게 보기](https://raw.githubusercontent.com/nssam00/colaw-plugin/main/docs/case.webp)

### 저장된 두 견적의 차액 확인하기

왼쪽의 비교표와 오른쪽의 저장 내역을 대조합니다. 두 견적의 합계는 1,156,400원과 899,400원으로 257,000원 차이가 납니다.

[![두 견적의 공과금과 보수액, 부가가치세 비교표 및 저장 내역](docs/expense.webp)](https://raw.githubusercontent.com/nssam00/colaw-plugin/main/docs/expense.webp)

[견적 비교 영상 열기 · MP4 · 11초](docs/expense.mp4) · [화면 크게 보기](https://raw.githubusercontent.com/nssam00/colaw-plugin/main/docs/expense.webp)

두 영상은 전체 화면을 1920×1080으로 담아 3배속으로 편집했습니다. 미리보기가 재생되지 않으면 영상 링크에서 파일을 내려받으세요.
