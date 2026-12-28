# 코로 · 기존 호환(구 colaw) (`colaw`)

- **마켓**: `colaw-plugin` (0.7.0 베타)
- **패키지 버전**: `0.7.0`

> **호환 항목 안내**: 기존 `colaw` 0.2.1 설치 환경의 업데이트 경로를 보존하기 위한 호환 패키지입니다. 신규 설치나 업무별 전환 시에는 `colaw-core`, `colaw-office`, `colaw-calc` 등 업무별 7종 사용을 권장합니다.

## 개요

[호환 항목 · 기존 colaw 0.2.1 사용자용] 기존 colaw 0.2.1 설치 환경이 마켓 갱신 시 끊기지 않도록 원본 8개 스킬명과 bin/colaw, bin/colaw-credential.ps1을 그대로 보존한 호환 패키지(0.7.0 베타)입니다. 신규 사용자 또는 업무별 전환 시 colaw-core(기본설정), colaw-office(사무관리), colaw-calc(비용계산) 등 업무별 7종 패키지를 설치하세요.

## 포함 스킬

- `colaw-setup`
- `colaw-login`
- `colaw-session`
- `colaw-case`
- `colaw-client`
- `colaw-expense`
- `colaw-accounting`
- `colaw-call`

## 포함 CLI

`bin/colaw`, `bin/colaw-credential.ps1`

- 각 원본 런타임은 `modules/<원본>/` 아래 격리되어 있어 패키지 간 CLI·모듈 경로 충돌 없이 동작합니다.

## 검증 범위 및 주의사항

기존 `colaw` 0.2.1 설치 사용자의 업데이트/호환 경로 보존용 항목입니다. 업무별 7종으로 전환 시 중복 스킬 활성화를 피하기 위해 전환 가이드(`INSTALL.md`)에 따라 기존 `colaw` 제거 여부를 결정하세요.

## 설치

Claude Code:

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw@colaw-plugin
```

Codex:

```bash
codex plugin marketplace add nssam00/colaw-plugin
codex plugin add colaw@colaw-plugin
```
