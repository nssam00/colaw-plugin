# 코로 · 사무관리 (`colaw-office`)

- **마켓**: `colaw-plugin` (0.7.0 베타)
- **패키지 버전**: `0.7.0`

## 개요

코로(colaw.co.kr) 사무관리 패키지(0.7.0 베타)입니다. 사건 조회(colaw-case-search), 사건 등록 준비(colaw-case-register), 고객 조회(colaw-client-search), 사건회계 조회(colaw-accounting), 허용 목록 읽기 호출(colaw-call)을 묶었습니다. 조회 스킬은 읽기 전용이며, 사건 등록 준비는 중복·타법인·사무소 혼입을 차단하고 저장 직전 중단합니다. 주의: colaw-case-register의 popupCaseInfo 셀렉터는 실서비스 미검증 후보값입니다.

## 포함 스킬

- `colaw-case-search`
- `colaw-case-register`
- `colaw-client-search`
- `colaw-accounting`
- `colaw-call`

## 포함 CLI

`bin/colaw`, `bin/colaw-case`, `bin/colaw-credential.ps1`

- 각 원본 런타임은 `modules/<원본>/` 아래 격리되어 있어 패키지 간 CLI·모듈 경로 충돌 없이 동작합니다.

## 검증 범위 및 주의사항

사건·고객·회계·허용 API 조회는 기존 ego-browser CLI 기준. `colaw-case-register`의 popupCaseInfo DOM 셀렉터는 실서비스 미검증(candidate_unverified) 상태이며 기본 동작은 오프라인 검증/저장 직전 중단입니다.

## 설치

Claude Code:

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw-office@colaw-plugin
```

Codex:

```bash
codex plugin marketplace add nssam00/colaw-plugin
codex plugin add colaw-office@colaw-plugin
```
