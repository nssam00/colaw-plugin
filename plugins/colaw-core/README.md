# 코로 · 기본설정 (`colaw-core`)

- **마켓**: `colaw-plugin` (0.7.0 베타)
- **패키지 버전**: `0.7.0`

## 개요

코로(colaw.co.kr) 기본설정 패키지(0.7.0 베타)입니다. 환경 점검(colaw-setup), 세션 상태 확인(colaw-session: 인증·미인증·만료·중복·OTP 구분), 명시적 사용자 요청 시 1회 로그인(colaw-login)을 제공합니다. Windows Claude Desktop Code·ChatGPT Desktop Codex 내장 브라우저 PowerShell 5.1 UIA 스크립트와 기존 ego-browser CLI 및 OS 자격증명 저장소(colaw-credential.ps1 포함)를 함께 포함합니다. 자동 로그인·저장·전송·삭제는 수행하지 않습니다.

## 포함 스킬

- `colaw-setup`
- `colaw-login`
- `colaw-session`

## 포함 CLI

`bin/colaw`, `bin/colaw-credential.ps1`

- 각 원본 런타임은 `modules/<원본>/` 아래 격리되어 있어 패키지 간 CLI·모듈 경로 충돌 없이 동작합니다.

## 검증 범위 및 주의사항

기존 ego-browser CLI 및 오프라인 점검은 검증됨. Windows 내장 브라우저 UIA 로그인/세션 흐름은 실환경(Windows 데스크톱 앱) 환경 의존적이므로 사전 점검 후 사용하세요.

## 설치

Claude Code:

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw-core@colaw-plugin
```

Codex:

```bash
codex plugin marketplace add nssam00/colaw-plugin
codex plugin add colaw-core@colaw-plugin
```
