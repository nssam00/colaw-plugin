# 코로 · 부동산등기 (`colaw-realestate`)

- **마켓**: `colaw-plugin` (0.7.0 베타)
- **패키지 버전**: `0.7.0`

## 개요

코로(colaw.co.kr) 부동산등기 패키지(0.7.0 베타)입니다. 근저당권 말소(F2007), 근저당권 설정(F2001), 소유권이전(매매)(F1015/F1003) [AI초안] 사전 검증 및 colaw-calc 공과금 연계 페이로드 생성을 제공합니다. 실서비스 미검증 · 로컬 합성/오프라인 검증 전용이며 실서비스 접속·임시저장·인터넷등기소 eForm 연동·제출·결제·유료발급·발송은 코드 레벨에서 전면 차단되어 있습니다.

## 포함 스킬

- `colaw-mortgage-cancel`
- `colaw-mortgage-setup`
- `colaw-ownership-transfer`

## 포함 CLI

`bin/colaw-realestate`

- 각 원본 런타임은 `modules/<원본>/` 아래 격리되어 있어 패키지 간 CLI·모듈 경로 충돌 없이 동작합니다.

## 검증 범위 및 주의사항

**실서비스 미검증 · 로컬 합성/오프라인 검증 전용.** `LIVE_COLAW_ACCESS_ENABLED=false`, `LIVE_COLAW_SAVE_ENABLED=false`로 실서비스 접속·임시저장·eForm 연동·결제·발송이 코드 레벨에서 차단됩니다. 모든 셀렉터는 `synthetic_candidate_unverified_on_live_colaw` 후보값입니다.

## 설치

Claude Code:

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw-realestate@colaw-plugin
```

Codex:

```bash
codex plugin marketplace add nssam00/colaw-plugin
codex plugin add colaw-realestate@colaw-plugin
```
