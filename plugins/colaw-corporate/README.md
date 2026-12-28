# 코로 · 법인등기 (`colaw-corporate`)

- **마켓**: `colaw-plugin` (0.7.0 베타)
- **패키지 버전**: `0.7.0`

## 개요

코로(colaw.co.kr) 법인등기 패키지(0.7.0 베타)입니다. 법인 설립 초안(colaw-corp-establish), 임원 임기만료 검토(colaw-corp-officer), 변경등기 초안(colaw-corp-change), 법인 대조표(colaw-corp-compare), 주총·이사회 준비(colaw-corp-meeting)와 설립 개인정보 가드 훅(hooks/pii-guard.sh)을 제공합니다. 각 원본 CLI·모듈은 modules/ 아래 격리 배치되어 교차 참조와 경로 충돌 없이 동작합니다. 주의: colaw-corp-compare·colaw-corp-meeting 및 본점이전/상호/목적 변경등기 확장 경로는 실서비스 미검증·로컬 합성/오프라인 검증 전용입니다.

## 포함 스킬

- `colaw-corp-establish`
- `colaw-corp-officer`
- `colaw-corp-change`
- `colaw-corp-compare`
- `colaw-corp-meeting`

## 포함 CLI

`bin/colaw-establish`, `bin/colaw-officers`, `bin/colaw-change`, `bin/colaw-corp-compare`, `bin/colaw-meeting-prep`

- 각 원본 런타임은 `modules/<원본>/` 아래 격리되어 있어 패키지 간 CLI·모듈 경로 충돌 없이 동작합니다.

## 개인정보 가드 훅

- `hooks/hooks.json` / `hooks/pii-guard.sh`가 Claude Code의 `UserPromptSubmit` 및 `PreToolUse(Read)`에서 원문 주민등록번호·금융정보 유입과 민감 문서 직접 읽기를 차단합니다.
- 훅 구현은 `modules/colaw-establish/hooks/pii-guard.mjs`를 상대 경로로 호출하므로 설치 위치와 무관하게 동작합니다.

## 검증 범위 및 주의사항

설립·임원·변경·대조·결의 준비 모두 오프라인 사전 검증과 격리 가드를 포함합니다. 특히 `colaw-corp-compare`, `colaw-corp-meeting`, 변경등기 9주차(본점이전·상호·목적) 경로는 **실서비스 미검증 · 로컬 합성/오프라인 검증 전용**입니다. 설립 개인정보 가드 훅(`hooks/pii-guard.sh`)은 Claude Code 훅으로 동작합니다.

## 설치

Claude Code:

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw-corporate@colaw-plugin
```

Codex:

```bash
codex plugin marketplace add nssam00/colaw-plugin
codex plugin add colaw-corporate@colaw-plugin
```
