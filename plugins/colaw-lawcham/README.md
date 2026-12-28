# 코로 · 로챔 (`colaw-lawcham`)

- **마켓**: `colaw-plugin` (0.7.0 베타)
- **패키지 버전**: `0.7.0`

## 개요

코로(colaw.co.kr) 로챔(LawCham) 패키지(0.7.0 베타)입니다. 기존 교환 규격(corp.officer.colaw_exchange@v1)과 안전 경계를 그대로 재사용하면서 사용자 노출 명칭·명령(colaw-lawcham-import)·가이드를 로챔(LawCham) 기준으로 제공합니다. 실서비스 미검증 · 오프라인/합성 표본 검증 전용이며 실서비스 자동 연결·자동 반영·외부 원문 전송·원문 로그 기록·SEO 활용은 코드 레벨에서 전면 차단되어 있습니다.

## 포함 스킬

- `colaw-lawcham-import`

## 포함 CLI

`bin/colaw-lawcham-import`

- 각 원본 런타임은 `modules/<원본>/` 아래 격리되어 있어 패키지 간 CLI·모듈 경로 충돌 없이 동작합니다.

## 검증 범위 및 주의사항

**실서비스 미검증 · 오프라인/합성 표본 검증 전용.** 교환 규격(`corp.officer.colaw_exchange@v1`)과 기존 안전 경계를 재사용하며 실서비스 로챔(LawCham) HTTP API 연결, 실제 코로 접속·저장, 외부 전송은 코드 레벨에서 차단됩니다.

## 설치

Claude Code:

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw-lawcham@colaw-plugin
```

Codex:

```bash
codex plugin marketplace add nssam00/colaw-plugin
codex plugin add colaw-lawcham@colaw-plugin
```
