---
name: colaw-corp-compare
description: "기존 코로 조회 결과(colaw client-search/detail), 법인등기부 분석 JSON(colaw-registry v1.0.0), 임원 임기만료 결과(colaw-officers v1.0.0)와 선택적 주주명부·정관·변경안을 사건 등록 없이 선택한 고객 법인 기준으로 대조한다. 한 사무소의 복수 법인 혼입을 차단하고 필드별 기준일·출처·누락·불일치·임원 만료 목록·변경 전후 대조표를 생성하며, 원본 없는 항목은 추측하지 않고 사용자 확인으로 남긴다. '법인 대조표 만들어줘', '임원·주주·정관 대조해줘', '변경 전후 대조표 뽑아줘', '임원 만료 목록과 정관 같이 비교해줘' 요청에 쓴다."
---

# colaw-corp-compare

## 안전 경계 (읽기 전용 · 쓰기 권한 무확장)

- 사건 등록 없이 기존 조회·분석 결과를 **읽기 전용**으로 대조한다.
- 기존 조회 전용 플러그인(`plugins/colaw/`)의 쓰기 권한을 늘리지 않으며, 코로 본체·DB를 변경하지 않는다.
- 코드 레벨 가드(`lib/guard.mjs`): 저장·수정·삭제·사건생성·고객등록·임기쓰기·알림톡/문자/메일/팩스 발송·결제·유료발급·인쇄·eForm·자동로그인을 모두 전면 차단(`COLAW_DENIED`, 종료코드 `4`)한다.
- **원본 없는 항목 추측 금지**: 주주명부·정관 원본이 없거나 `verifiedOriginal: false`이면 상법 기본값으로 "일치" 처리하지 않고 반드시 `user_confirmation_required` 및 `userConfirmations[]`로 남긴다.

## 진입 분기 (문답 모드 vs 바로 실행 모드)

Base directory 기준 `../../bin/colaw-corp-compare`가 CLI다(macOS·Git Bash).

```bash
CCC="<Base directory>/../../bin/colaw-corp-compare"
```

- **경로 A — 입력 JSON이 없는 경우 (대화형 문답 수집 모드)**:
  1. 먼저 [intake-guide.md](references/intake-guide.md)를 읽는다.
  2. 한 번에 1~2개 주제(질문 3~5개 이하)로 `officeId`, 대상 법인 식별자(`corpRegNo`/`corpKey`/`clientSeq`), 기준일(`asOfDate`), 보유 자료(코로 조회·등기부·임원·주주명부·정관·변경안)를 확인한다.
  3. 복수 법인이 있으면 `select`로 대상을 먼저 확정한 뒤 `preflight` → `compare --md`를 실행한다.
- **경로 B — 입력 JSON이 있는 경우 (바로 실행 모드)**:
  1. `"$CCC" preflight --input /path/to/bundle.json --md`로 사무소 격리·법인 선택·원본 유무를 확인한다.
  2. `"$CCC" compare --input /path/to/bundle.json --output /tmp/corp-compare.json --md`로 전체 대조표와 `NSM-15276` 연계 JSON을 생성한다.
  3. `"$CCC" diff --input /path/to/bundle.json --md`로 변경 전후 대조표·임원 만료 목록만 요약 확인한다.
  4. `"$CCC" validate --input /tmp/corp-compare.json --md`로 `schemaVersion: "1.0.0"`을 검증한다.

## 주요 CLI 명령

```bash
# 1. 한 사무소 내 법인 후보 목록 / 선택 확인
"$CCC" select --input /path/to/bundle.json --office-id office_demo_01 --corp-reg-no 110111-9000001 --md

# 2. 오프라인 사전 점검
"$CCC" preflight --input /path/to/bundle.json --md

# 3. 전체 대조표 생성 (필드별 기준일·출처·누락·불일치 + 임원 만료 + 변경 전후 대조표 + 사용자 확인 목록)
"$CCC" compare --input /path/to/bundle.json --as-of 2026-12-28 --round 1 --output /tmp/corp-compare.json --md

# 4. 개별 플러그인 산출물 조합 실행 (사건 등록 불필요)
"$CCC" compare \
  --office-id office_demo_01 \
  --colaw /tmp/client-detail.json \
  --registry /tmp/corp-registry.json \
  --officers /tmp/officers.json \
  --shareholders /tmp/shareholders.json \
  --articles /tmp/articles.json \
  --changes /tmp/changes.json \
  --stateless \
  --md

# 5. 변경 전후 대조표 & 임원 만료 목록 요약
"$CCC" diff --input /path/to/bundle.json --stateless --md

# 6. 정형 스키마 검증 (schemaVersion: 1.0.0)
"$CCC" validate --input /tmp/corp-compare.json --md
```

## 핵심 규칙

- **한 사무소 복수 법인 혼입 차단**: `officeId`가 다르면 즉시 거부(`COLAW_DENIED`), 같은 사무소 내 복수 법인 후보가 있는데 선택 조건이 없으면 추측하지 않고 `AMBIGUOUS_CORP_SELECTION`으로 중단한다. 다중 행 소스(`colaw.clients`, `officers.records`, `shareholders.shareholders`)에 섞인 타 법인 행은 자동 격리 제외한다.
- **재실행 중복 방지**: `officeId + corpKey + asOfDate + targetMonth + round + 대조 스냅샷` 기반 `idempotencyKey`로 동일 재실행은 `reused_existing`, 내용 변경은 `superseded_new_version`(`documentVersion` 증가)으로 관리한다.
- **민감정보 자동 마스킹**: 주민등록번호·전화번호·이메일·계좌번호는 자동 마스킹되며, 법인등록번호·사업자등록번호·등기번호·`corpKey`·`officeId`는 보존된다.

## 종료코드

| 종료코드 | 에러 코드 | 의미 및 대응 |
|---|---|---|
| `0` | - | 정상 완료 |
| `2` | `COLAW_BAD_ARG` / `COLAW_BAD_INPUT` | 인자·입력 JSON 오류, 법인 미선택/복수 후보 모호, 스키마 오류 |
| `4` | `COLAW_DENIED` | 타 사무소/타 법인 혼입 차단 또는 쓰기·사건생성·발송·유료 가드 위반 |
| `7` | `COLAW_NO_EGO` | `node` 및 `ego-browser` 미설치 |
