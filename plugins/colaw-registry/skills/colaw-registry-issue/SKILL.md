---
name: colaw-registry-issue
description: "신규 등기사항증명서(부동산·법인) 유료 열람·발급을 실행하지 않고 준비 계획만 만든다(기존 issue-plan 활용). 대상·종류·열람/발급 구분·부수·참고 수수료(열람 700원/발급 1,000원 + 코로 포인트 별도)·SHA-256 확인 토큰·체크리스트를 생성하며, 실제 유료 열람·발급·결제 자동 실행은 코드 레벨에서 차단되어 지원하지 않음을 명시한다. '등기부 새로 발급 준비해줘', '등기부 열람 비용 확인해줘', '신규 발급 체크리스트 만들어줘', '발급 토큰 계획 뽑아줘' 요청에 쓴다."
---

# 코로 · 등기부 — 신규 열람·발급 준비 (`colaw-registry-issue`)

> **중요 한계 고지**: 이 스킬은 **신규 열람·발급 준비 계획(`issue-plan`)만** 수행한다. 실제 유료 열람·발급·결제·포인트/크레딧 차감 자동 실행은 코드 레벨(`LIVE_PAID_EXECUTION_ENABLED = false`)에서 기본 차단되어 지원하지 않는다. 지원하지 않는 자동 실행을 절대 약속하지 않는다.

## 자연어 요청 예시

- "가상구 아파트 등기부등본 신규 열람 준비 계획과 예상 비용 알려줘"
- "주식회사 가상에이아이 법인등기부 2통 발급 준비 체크리스트 만들어줘"
- "신규 등기부 발급 전에 확인해야 할 수수료와 확인 토큰만 정리해줘"

## 필요한 입력과 누락 질문

- 필독 가이드: [issue-prep-guide.md](references/issue-prep-guide.md)
- 필수 입력:
  1. 등기부 종류(`--kind`): `real_estate`(부동산) 또는 `corporate`(법인)
  2. 구분(`--mode`): `view`(열람) 또는 `issue`(발급)
  3. 대상(`--target`): 부동산 고유번호·소재지번 또는 법인 상호·법인등록번호·등기번호
  4. 부수(`--set copies=N`): `1`~`20` 정수(기본 `1`)

**누락 시 질문 규칙**:
- 먼저 **무료 확인 우선**을 안내한다(로컬 PDF → `colaw-registry-analyze`, 코로 기발급/기분석 → `colaw-registry-search`).
- 한 번에 1~2개 주제만 묻고, 자연인 주민등록번호·결제 수단 정보는 채팅에 입력받지 않는다.

## 실행 경로

```bash
CR="<Base directory>/../../bin/colaw-registry"

# 신규 열람·발급 준비 계획만 생성 (과금·실행 없음)
"$CR" issue-plan --kind real_estate --mode view --target "1144-2021-000101" --md
"$CR" issue-plan --kind corporate --mode issue --target "주식회사 가상에이아이" --set copies=2 --md
```

- `--confirm-paid` 및 `--confirm-paid-token`을 전달하더라도 코드 레벨 안전잠금으로 `COLAW_DENIED`(종료코드 `4`)가 반환되며 실제 과금은 발생하지 않는다.

## 결과 형식

1. **준비 상태 요약**: `status: confirmation_required`, `executed: false`, `paidBlockedByDefault: true`
2. **대상·구분·부수 표**: 등기부 종류, 열람/발급 구분, 대상(민감정보 마스킹), 부수
3. **참고 수수료 안내**: 인터넷등기소 기본 참고치(열람 700원 / 발급 1,000원 × 부수) + "코로 포인트/크레딧·부가 수수료 별도 확인" 명시
4. **SHA-256 확인 토큰 (`confirmToken`) 및 사용자 체크리스트**
5. **수동 진행 안내**: 실제 열람·발급은 사용자가 코로 또는 인터넷등기소에서 직접 실행해야 하며, 확보한 PDF는 `colaw-registry-analyze` 또는 `colaw-registry-compare`로 이어갈 수 있음을 안내.
6. **안전 메타**: `readOnly: true`, `executed: false`, `paidBlockedByDefault: true`, `paidCharged: false`, `autoSaved: false`

## 지원 범위·경계 및 절대 금지

- **법인·부동산 등기신청서 작성은 별도 업무**(`colaw-establish`, `colaw-change`, `colaw-officers`, `colaw-realestate`)다.
- **절대 금지**: 유료 열람·발급 자동 실행, 결제·포인트·크레딧 차감, 코로 유료 레이어(`#cteate_autoissuance*`, `.layer_autoissuance*`)·신규 AI 분석(`#raiAnalyzeBtn`)·업로드(`/clientManage/ajaxUploadRegistryCertifiedCopyPdf`) 호출, 상시 실행, 서버 감시 등록, 외부 알림, 미요청 자동 저장.
