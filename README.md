# 코로 조회 플러그인 · COLAW

Claude Code에서 코로에 등록된 사건과 고객을 찾고, 저장된 비용내역서와 회계 발행 목록을 조회합니다. 공개판 **0.2.1**은 ego lite를 통해 8개 스킬을 제공합니다.

**[사용 설명서 PDF 보기 · 10쪽](docs/COLAW-Skills-0.2.1.pdf)**  ·  [설치와 초기 설정](#설치와-초기-설정)  ·  [시연 영상](#시연-영상)  ·  [스킬별 명령어](plugins/colaw/README.md)

## 처음 써 보기

PDF 2쪽에서 업무명을 누르면 해당 설명으로 이동합니다. 아래 예시의 고객명과 조회 기간은 필요한 조건으로 바꿔 주세요.

| 업무 | Claude Code에 이렇게 요청해 보세요 | 설명서 |
|---|---|---|
| 설정과 로그인 | 코로 설정을 점검하고 지금 어느 사무소로 로그인돼 있는지 알려줘. | 3–4쪽 |
| 사건과 고객 | 한빛가상테크의 진행 중인 사건을 찾아줘. 같은 이름의 고객이 여러 명이면 먼저 목록을 보여줘. | 5–6쪽 |
| 비용내역서 | 방금 고른 두 견적에서 공과금과 보수액이 얼마나 다른지 비교해 줘. | 7쪽 |
| 회계 | 지난달에 발행한 세금계산서 목록을 보여줘. | 8쪽 |
| 고급 조회와 문제 해결 | 조회 경로를 직접 지정하거나 오류 코드에 맞는 조치를 확인할 때 참고하세요. | 9–10쪽 |

## 설치와 초기 설정

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw@colaw-plugin
claude plugin details colaw@colaw-plugin
```

[처음 설정 안내](plugins/colaw/README.md)를 따라 ego lite를 설치하고 비밀번호를 운영체제 자격증명 저장소에 등록하세요. Claude Code에 “코로 설정 점검해 줘”라고 요청하면 준비 상태를 확인할 수 있습니다. 비밀번호나 인증번호를 대화창에 입력하지 마세요.

기존 설치를 갱신하려면 다음 두 명령을 실행하세요.

```bash
claude plugin marketplace update colaw-plugin
claude plugin update colaw@colaw-plugin
```

조회 전용으로 사용합니다. 저장·삭제·국세청 전송·문자·팩스·메일 발송·결제는 지원하지 않습니다.

## 시연 영상

> Windows의 ChatGPT 내장 브라우저에서 개발판을 실행한 녹화입니다. 가상 고객과 합성 견적을 사용했습니다. 공개판 0.2.1은 Claude Code와 ego lite에서 사용하며 화면 구성은 아래와 다릅니다.

### 고객을 찾고 사건 상세 확인하기

이름이 같은 고객을 구분하고, 선택한 고객의 사건 중 진행 중인 임원 변경등기 한 건을 확인합니다.

[![고객 검색에서 사건 상세로 이동하는 화면](docs/case.webp)](https://raw.githubusercontent.com/nssam00/colaw-plugin/main/docs/case.webp)

[사건 조회 영상 열기 · MP4 · 11초](docs/case.mp4) · [화면 크게 보기](https://raw.githubusercontent.com/nssam00/colaw-plugin/main/docs/case.webp)

### 저장된 두 견적의 차액 확인하기

왼쪽의 비교표와 오른쪽의 저장 내역을 대조합니다. 두 견적의 합계는 1,156,400원과 899,400원으로 257,000원 차이가 납니다.

[![두 견적의 공과금과 보수액, 부가가치세 비교표 및 저장 내역](docs/expense.webp)](https://raw.githubusercontent.com/nssam00/colaw-plugin/main/docs/expense.webp)

[견적 비교 영상 열기 · MP4 · 11초](docs/expense.mp4) · [화면 크게 보기](https://raw.githubusercontent.com/nssam00/colaw-plugin/main/docs/expense.webp)

두 영상은 전체 화면을 1920×1080으로 담아 3배속으로 편집했습니다. 미리보기가 재생되지 않으면 영상 링크에서 파일을 내려받으세요.

---

주식회사 앤쌤이 관리하는 배포 저장소입니다. 개발 원본에서 검증한 파일을 동기화합니다.
