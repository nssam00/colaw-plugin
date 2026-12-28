# 코로 · 비용계산 (`colaw-calc`)

- **마켓**: `colaw-plugin` (0.7.0 베타)
- **패키지 버전**: `0.7.0`

## 개요

코로(colaw.co.kr) 비용계산 패키지(0.7.0 베타)입니다. 255종 빠른비용계산 카탈로그(14종 프리셋 + 범용 inspect/calc)·각종계산·사전 검증(colaw-calc)과 저장된 비용내역서 읽기·검산·항목별 비교(colaw-expense)를 제공합니다. Windows 내장 브라우저 모드는 G1002 발기설립 계산 전용(저장·전송 금지)이며, 나머지 254종 업무와 각종계산은 ego-browser CLI 모드에서 지원합니다.

## 포함 스킬

- `colaw-calc`
- `colaw-expense`

## 포함 CLI

`bin/colaw-calc`, `bin/colaw`, `bin/colaw-credential.ps1`

- 각 원본 런타임은 `modules/<원본>/` 아래 격리되어 있어 패키지 간 CLI·모듈 경로 충돌 없이 동작합니다.

## 검증 범위 및 주의사항

오프라인 카탈로그·사전 검증·지역 판별 및 저장 견적 비교 로직 검증됨. Windows 내장 브라우저 모드는 `G1002` 발기설립 계산 전용이며 나머지 업무 코드·각종계산은 CLI 모드 대상입니다(실서비스 화면 대조는 지속 검증 필요).

## 설치

Claude Code:

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw-calc@colaw-plugin
```

Codex:

```bash
codex plugin marketplace add nssam00/colaw-plugin
codex plugin add colaw-calc@colaw-plugin
```
