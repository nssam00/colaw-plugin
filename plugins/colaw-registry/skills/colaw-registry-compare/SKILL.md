---
name: colaw-registry-compare
description: "동일 법인 또는 부동산의 두 시점 등기사항증명서(PDF·TXT·MD·분석 JSON)를 로컬에서 대조해 추가·변경·명시적 말소·미기재·미확인 항목을 구분한다. 대상 동일성·시점 근거·동명이인·순서 뒤바뀜·근거 부족 시 단정하지 않고 미확인 처리하며 민감정보를 자동 가린다. '두 등기부 비교해줘', '이전과 변경된 등기사항 대조해줘', '갑구 을구 변경점 뽑아줘', '임원·본점·자본금 바뀐 것 확인해줘' 요청에 쓴다. 기준본 대비 요청 시 1회 변동 확인은 colaw-registry-watch를 쓴다."
---

# 코로 · 등기부 — 두 시점 등기사항 변경 대조 (`colaw-registry-compare`)

이전 시점과 이후 시점의 두 등기사항증명서(로컬 PDF/TXT/MD 또는 `colaw-registry` v1.0.0 분석 JSON)를 오프라인으로 결정론적 대조하는 전용 스킬이다.

## 자연어 요청 예시

- "작년 법인등기부와 오늘 법인등기부 비교해서 본점·자본금·임원 바뀐 것만 정리해줘"
- "매매 전후 부동산 등기부 두 건을 대조해서 근저당 말소·신규 설정·가압류 추가 여부를 알려줘"
- "이전 등기부와 현재 유효사항 등기부를 비교할 때 단순 미기재와 명시적 말소를 구분해줘"

## 필요한 입력과 누락 질문

- 필독 가이드: [compare-and-watch-guide.md](references/compare-and-watch-guide.md)
- 필수 입력:
  1. 이전 시점 파일(`--before` 또는 `--before-text`)
  2. 이후 시점 파일(`--after` 또는 `--after-text`)
- 선택 입력: `--kind real_estate|corporate`, `--before-date YYYY-MM-DD`, `--after-date YYYY-MM-DD`, `--as-of YYYY-MM-DD`, `--output <경로>`(**사용자 명시 요청 시에만**).

**누락 시 질문 규칙**:
- 두 문서 중 하나라도 빠졌으면 누락된 문서 경로(또는 시점 근거)만 한 번에 1~2개 질문으로 요청한다.
- 시점 순서가 뒤바뀌어 있어도 자동으로 맞바꾸지 않고 `UNCONFIRMED(TIMESTAMP_REVERSED)`를 보고한 뒤 사용자에게 올바른 이전/이후 지정을 확인한다.
- 자연인 주민등록번호·연락처는 채팅에 붙여 넣지 말고 로컬 파일 경로로 전달하도록 안내한다.

## 실행 경로

```bash
CR="<Base directory>/../../bin/colaw-registry"

# 두 시점 등기사항 변경 대조 (--output 미지정 시 파일 자동 저장 없음)
"$CR" compare --before /path/to/before.pdf --after /path/to/after.pdf --md

# v1.0.0 분석 JSON 입력 또는 시점 보조 지정
"$CR" compare --before /path/to/before.json --after /path/to/after.json --before-date 2025-12-01 --after-date 2026-12-15 --md
```

## 결과 형식

1. **선검증 요약**: `comparisonStatus`(`CONFIRMED` / `UNCONFIRMED`), `identityCheck`, `timeCheck`, `evidenceCheck`
2. **변경 대조표** (`CONFIRMED`일 때만 산출):
   - 구분(`added` 추가 / `modified` 변경 / `explicitly_cancelled` 명시적 말소 / `absent_in_after` 말소 근거 없는 미기재 / `unconfirmed` 동명이인·판정 불가)
   - 섹션·항목·이전 값·이후 값·원문 근거·`riskFlag`
3. **미확인 항목 목록 (`unconfirmedItems`)**: 다른 대상, 식별자 누락/형식 오류, 동명이인, 시점 누락/뒤바뀜/충돌, 스캔 미추출, 단순 미기재 경고
4. **안전 메타** (하단 필수):
   `readOnly: true`, `onDemandOnly: true`, `alwaysOnMonitoring: false`, `serverWatchRegistered: false`, `externalNotificationSent: false`, `autoSaved: false`, `paidCharged: false`, `newPaidIssuanceBlocked: true`
5. 자연인 주민등록번호(`******-*******`), 전화번호(`***-****-XXXX`), 이메일(`a***@domain`) 자동 마스킹(동명이인 비교용 메모리 해시도 출력 금지).

## 지원 범위·경계 및 절대 금지

- **법인·부동산 등기신청서 작성은 별도 업무**(`colaw-establish`, `colaw-change`, `colaw-officers`, `colaw-realestate`)다.
- **절대 금지**: 다른 대상·동명이인·근거 부족 항목 임의 단정, 순서 뒤바뀐 두 문서 자동 맞바꾸기, 단순 미기재를 말소로 단정, 상시 실행, 서버 감시 등록, 외부 알림, 미요청 자동 저장, 신규 유료 발급.
