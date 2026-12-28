---
name: colaw-registry-watch
description: "이전 기준본 등기부 대비 최신 제공본에 변동이 있는지 사용자 요청 시 1회만 확인한다(colaw-registry-compare와 동일 로컬 비교 절차 공유). 상시 실행·백그라운드 스케줄링·코로/외부 서버 감시 등록·외부 알림(문자·메일·슬랙)·미요청 자동 저장·신규 유료 자동 재발급은 지원하지 않으며 금지된다. '기준본 대비 등기부 변동 있는지 확인해줘', '권리 변동 생겼는지 체크해줘', '지난번과 달라진 거 있나 봐줘' 요청에 쓴다."
---

# 코로 · 등기부 — 기준본 대비 요청 시 변동 확인 (`colaw-registry-watch`)

> **지원 범위 정직 고지**: 이 스킬은 **이전 기준본과 최신 제공본을 사용자 요청 시 1회(on-demand)만 비교**해 변동 여부를 확인한다.
> **상시 백그라운드 실행, 주기 스케줄링, 코로/외부 서버 감시 등록(`.rai-watch-add`, `/clientManage/ajaxRegistryTermWatchAdd`), 외부 알림(문자·메일·슬랙), 미요청 자동 저장, 신규 유료 자동 재발급**은 지원하지 않으며 절대 수행하지 않는다. 사용자가 상시 감시나 자동 알림을 요청하면 미지원 사실을 명확히 알리고, 원할 때 수동 1회 확인 방법만 안내한다.

## 자연어 요청 예시

- "저장해 둔 기준 등기부 대비 오늘 받은 최신 등기부에 변동이 있는지 1회 확인해줘"
- "지난달 기준본 이후 근저당이나 가압류가 새로 생겼는지 체크해줘"
- "기준본과 최신본을 비교해서 변동 없음인지 미확인인지 판별해줘"

## 필요한 입력과 누락 질문

- 필독 가이드: [compare-and-watch-guide.md](references/compare-and-watch-guide.md)
- 필수 입력:
  1. 이전 **기준본** 파일(`--before` 또는 `--before-text`)
  2. 비교할 **최신 제공본** 파일(`--after` 또는 `--after-text`)
- 선택 입력: `--kind real_estate|corporate`, `--before-date YYYY-MM-DD`, `--after-date YYYY-MM-DD`, `--as-of YYYY-MM-DD`, `--output <경로>`(**사용자 명시 요청 시에만**).

**누락 시 질문 규칙**:
- 기준본 또는 최신본이 없으면 한 번에 1~2개 질문으로 누락된 문서 경로만 요청한다(코로에 이미 있는 기존 자료는 `colaw-registry-search`, 신규 발급 준비는 `colaw-registry-issue`로 안내).
- 기준본 대비 상시 모니터링·알림 등록을 요청받으면 **미지원**임을 즉시 설명하고, 최신본 파일이 준비될 때마다 이 스킬을 다시 호출하는 1회성 방식만 안내한다.

## 실행 경로

```bash
CR="<Base directory>/../../bin/colaw-registry"

# 이전 기준본 대비 최신본 요청 시 1회 변동 확인 (--watch 플래그)
"$CR" compare --before /path/to/baseline.pdf --after /path/to/latest.pdf --watch --as-of 2026-12-15 --md
```

- `colaw-registry-compare`와 동일한 `lib/comparator.mjs` 공용 비교 절차를 실행하며, `mode: "watch"`와 `watchStatus` 3분류를 추가로 산출한다.
- 사용자가 명시적으로 저장을 요청하지 않으면 `--output`을 사용하지 않는다.

## 결과 형식

1. **변동 판정 요약**:
   - `watchStatus`: `CHANGES_DETECTED`(확정 변동 있음) / `NO_CHANGES_DETECTED`(변동·미기재·미확인 모두 0건) / `UNCONFIRMED_CANNOT_VERIFY`(선검증 실패 또는 미기재·동명이인 미확인 존재 — 변동 없음으로 단정 금지)
   - `hasConfirmedChanges`: `true` / `false`
   - `riskFlagCount` 및 위험 변동 요약(신규 가압류·경매·가처분·근저당·소유자 변경·임원 변경·해산 등)
2. **변동 상세표** (`added` / `modified` / `explicitly_cancelled` / `absent_in_after` / `unconfirmed`)
3. **미확인 항목 목록 (`unconfirmedItems`)**: 단순 미기재·동명이인·다른 대상·시점 뒤바뀜·원문 누락 사유 분리
4. **안전 메타** (하단 필수):
   `readOnly: true`, `onDemandOnly: true`, `alwaysOnMonitoring: false`, `serverWatchRegistered: false`, `externalNotificationSent: false`, `autoSaved: false`, `paidCharged: false`, `newPaidIssuanceBlocked: true`
5. 자연인 주민등록번호(`******-*******`), 전화번호(`***-****-XXXX`), 이메일(`a***@domain`) 자동 마스킹.

## 지원 범위·경계 및 절대 금지

- **법인·부동산 등기신청서 작성은 별도 업무**(`colaw-establish`, `colaw-change`, `colaw-officers`, `colaw-realestate`)다.
- **절대 금지**: 상시 실행, 백그라운드/크론 스케줄링, 서버 감시 등록(`.rai-watch-add`, `/clientManage/ajaxRegistryTermWatchAdd`), 외부 알림 발송(문자·팩스·메일·슬랙), 미요청 자동 저장, 신규 유료 자동 재발급·결제.
