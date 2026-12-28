---
name: colaw-lawcham-import
description: "로챔(LawCham) 비식별 검토 결과(corp.officer.colaw_exchange@v1)를 수동 검증하고, 사람 검토 승인 뒤 사건별 토큰 기반 로컬 전용 병합과 초안 대조를 수행한다. 실서비스 미검증·오프라인/합성 표본 검증 전용이며 자동 연결·자동 반영·외부 원문 전송·원문 로그·SEO 활용은 전면 차단한다."
---

# colaw-lawcham-import — 로챔(LawCham) 검토 결과 선택 가져오기와 로컬 문서 대조

## 진입 분기

Base directory 기준 `../../bin/colaw-lawcham-import`가 CLI다.

```bash
CLAW="<Base directory>/../../bin/colaw-lawcham-import"
```

- **경로 A — 입력 경로가 불명확한 경우**: [intake-guide.md](references/intake-guide.md)를 먼저 확인하고 로컬 파일 경로만 수동 지정받는다(원격 URL·실서비스 API·원문 식별정보를 대화로 받지 않는다).
- **경로 B — 로컬 교환 JSON과 사건 JSON이 있는 경우**: `standalone` → `validate` → `review` → (사람 승인) → `merge` / `reconcile` 순서로 실행한다.

## 실행 절차

```bash
# 1. 비연동 단독 경로 확인 (로챔(LawCham) 미사용)
"$CLAW" standalone --local-case <로컬 합성 표본 경로>/local-case-reappointment-01.json --md

# 2. 교환 패키지 검증 (규격·버전·체크섬·PII/첨부/사건번호·근거 보류)
"$CLAW" validate --exchange <로컬 합성 표본 경로>/shared-rag15274/valid_normal.json \
  --local-case <로컬 합성 표본 경로>/local-case-reappointment-01.json --stateless --md

# 3. 사람 검토 큐 생성 및 승인 바인딩 검증
"$CLAW" review --exchange <로컬 합성 표본 경로>/shared-rag15274/valid_normal.json \
  --local-case <로컬 합성 표본 경로>/local-case-reappointment-01.json \
  --review-approval <로컬 합성 표본 경로>/review-approval-01.json --md

# 4. 로컬 전용 병합 + 초안 대조 (원본 초안 미수정, 자동 반영 차단, stdout 원문 무유출)
"$CLAW" reconcile --exchange <로컬 합성 표본 경로>/shared-rag15274/valid_normal.json \
  --local-case <로컬 합성 표본 경로>/local-case-reappointment-01.json \
  --review-approval <로컬 합성 표본 경로>/review-approval-01.json \
  --stateless --md

# 5. 감사 원장 조회 (비식별 토큰·해시만 기록)
"$CLAW" ledger --office-id office_demo_01 --md
```

## 검증 상태 및 데이터 계약

- **실서비스 미검증 · 오프라인/합성 표본 검증 전용**: 실서비스 로챔(LawCham) API 연결, 실제 코로 접속·저장, 외부 전송은 코드 레벨에서 전면 차단되어 있습니다.
- **데이터 계약 재사용**: 교환 규격(`corp.officer.colaw_exchange@v1`)과 안전 경계를 재사용하며, CLI는 `../../bin/colaw-lawcham-import`로 호출합니다.

## 핵심 안전 경계

- **사건별 토큰 로컬 전용 병합**: `CORP-01.*`, `OFF-NN.*`, `CASE.*` 병합은 메모리 또는 `--allow-local-merge-write`가 명시된 비공개 로컬 파일(`0600`)에서만 수행한다. stdout·감사 원장·공개 웹/SEO 경로로의 출력은 코드 레벨에서 차단한다.
- **자동 반영·실서비스 연동 전면 차단**: 구버전·타 사건·누락·근거 보류·변조·PII 오염 패키지는 즉시 차단하며, 정상 패키지라도 사람 검토 승인(`caseRef` + `payloadSha256` 바인딩) 없이는 병합·대조를 확정하지 않는다.
- **종료코드**: `0` 정상, `1` 오류, `2` 인자/입력/검증 실패, `4` 보안 가드·격리·차단 거부, `7` `node` 없음.
