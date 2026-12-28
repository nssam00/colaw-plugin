# 코로 · 등기부 (`colaw-registry`)

- **마켓**: `colaw-plugin` (0.7.0 베타)
- **패키지 버전**: `0.7.0`

## 개요

코로(colaw.co.kr) 등기부 패키지(0.7.0 베타)입니다. 업무별 5종 스킬(검색 colaw-registry-search, 발급 준비만 colaw-registry-issue, 분석 colaw-registry-analyze, 두 시점 비교 colaw-registry-compare, 요청 시 1회 변동 확인 colaw-registry-watch)과 포괄 호환 진입점(colaw-registry)을 제공합니다. 신규 유료 열람·발급, 상시 감시, 서버 감시 등록, 외부 알림, 미요청 자동 저장은 코드 레벨에서 차단됩니다.

## 포함 스킬

- `colaw-registry`
- `colaw-registry-analyze`
- `colaw-registry-compare`
- `colaw-registry-issue`
- `colaw-registry-search`
- `colaw-registry-watch`

## 포함 CLI

`bin/colaw-registry`

- 각 원본 런타임은 `modules/<원본>/` 아래 격리되어 있어 패키지 간 CLI·모듈 경로 충돌 없이 동작합니다.

## 검증 범위 및 주의사항

로컬 PDF/텍스트 분석·두 시점 비교·요청 시 1회 변동 확인·신규 발급 준비 계획 및 유료 게이트 차단은 오프라인 검증됨. 신규 유료 열람·발급, 상시 감시, 서버 감시 등록, 외부 알림, 미요청 자동 저장은 지원하지 않으며 차단됩니다.

## 설치

Claude Code:

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw-registry@colaw-plugin
```

Codex:

```bash
codex plugin marketplace add nssam00/colaw-plugin
codex plugin add colaw-registry@colaw-plugin
```
