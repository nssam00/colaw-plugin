# 등기사항 비교·변동 확인 공용 로컬 절차 (`compare` / `watch`)

`colaw-registry-compare`와 `colaw-registry-watch`가 **동일한 결정론적 로컬 비교 엔진(`lib/comparator.mjs`, CLI `bin/colaw-registry compare`)**을 공유하는 기준 문서다.

## 1. 핵심 원칙: 단정 금지 · 4단계 선검증

비교·변동 확인은 반드시 아래 4단계를 통과해야 확정 변경(`added` / `modified` / `explicitly_cancelled`)을 산출한다.

1. **대상 동일성 검증 (`identityCheck`)**
   - 등기부 종류(`corporate` vs `real_estate`) 불일치 → `UNCONFIRMED` (`KIND_MISMATCH`)
   - 법인: `법인등록번호`(`NNNNNN-NNNNNNN`) 누락/형식 오류 → `UNCONFIRMED` (`IDENTITY_MISSING` / `IDENTITY_INVALID`). 상호가 같아도 법인등록번호가 다르면 `HOMONYM_CORP_CONFLICT` + `DIFFERENT_TARGET`으로 차단. 동일 관할등기소에서 `등기번호`가 충돌하면 `REGISTRY_NO_CONFLICT`.
   - 부동산: `고유번호`(`NNNN-NNNN-NNNNNN`) 누락/형식 오류 → `UNCONFIRMED` (`IDENTITY_MISSING` / `IDENTITY_INVALID`). 주소가 같거나 유사해도 고유번호가 다르면 `SAME_ADDRESS_DIFFERENT_UNIQUE_NO` + `DIFFERENT_TARGET`으로 차단. 부동산 종류(`propertyKind`) 충돌도 `UNCONFIRMED`.
2. **시점 근거 및 순서 검증 (`timeCheck`)**
   - 명시 옵션(`--before-date`, `--after-date`)과 원문 헤더 시점이 충돌하면 `UNCONFIRMED` (`TIMESTAMP_CONFLICT`).
   - 어느 한쪽이라도 시점 근거 누락 → `UNCONFIRMED` (`TIMESTAMP_MISSING`).
   - `이전 시점 > 이후 시점` → `UNCONFIRMED` (`TIMESTAMP_REVERSED`). **절대 자동으로 두 문서를 맞바꾸지 않는다.**
   - 동일 시점인데 내용이 다르면 선후 입증 불가 → `UNCONFIRMED` (`TIMESTAMP_AMBIGUOUS_EQUAL`).
3. **근거 충분성 검증 (`evidenceCheck`)**
   - 빈 원문, 스캔 PDF 텍스트 미추출, 파싱 실패 → `UNCONFIRMED` (`RAW_TEXT_MISSING` / `RAW_TEXT_PARSE_FAILED`).
   - 핵심 섹션 전부 부재(부동산: 주소·갑구·을구 없음 / 법인: 기본정보·임원 없음) → `UNCONFIRMED` (`INSUFFICIENT_SECTION_EVIDENCE`).
   - `등기사항일부증명서` 또는 `현재 유효사항`(`includesCancelled: false`)은 표시해, 이후본에서 사라진 항목을 말소로 오판하지 않도록 한다.
4. **원문 근거별 5종 엄격 분류**
   | `changeType` | 의미 |
   |---|---|
   | `added` | 이후본 원문에 새로 등재된 항목(신규 순위, 신규 임원/목적/지점) |
   | `modified` | 동일 대상 항목의 값 변경(자본금·본점·상호·부기등기 변경 채권최고액·지분·임원 중임 등) |
   | `explicitly_cancelled` | 이전본에 유효했으나 **이후본 원문에 명시적 말소 근거**(`[말소]`/`(말소)`/후속 `N번...말소`/사임·퇴임·해임·폐지)가 있는 경우만 |
   | `absent_in_after` | 이전본에 유효했으나 **명시적 말소 근거 없이 이후본 기재에서 빠진 경우** (`현재 유효사항`, 발췌 누락 등). 말소로 단정 금지 + `unconfirmedItems`(`ABSENT_WITHOUT_CANCELLATION_EVIDENCE`) 동반 |
   | `unconfirmed` | 동명이인 충돌/모호(`HOMONYM_OFFICER_CONFLICT`, `HOMONYM_OFFICER_UNCONFIRMED`, `HOMONYM_HOLDER_CONFLICT`, `HOMONYM_HOLDER_UNCONFIRMED`) 등 판정 불가 |

## 2. 동명이인 판별 및 민감정보 가림

- 자연인 주민등록번호(6자리-7자리)는 **메모리 내 단방향 SHA-256 해시**로만 동명이인 대조에 쓰고, 반환 JSON·마크다운·로그에는 **해시조차 포함하지 않는다**.
- 최종 출력에는 항상 `mask()`를 적용한다: 자연인 주민등록번호 `******-*******`, 전화번호 `***-****-XXXX`, 이메일 `a***@domain`.
- 법인 식별용 `법인등록번호`와 부동산 식별용 `고유번호`만 보존한다.

## 3. `watch` 모드 판정 규칙 (요청 시 1회성 전용)

| `watchStatus` | 조건 | `hasConfirmedChanges` |
|---|---|---|
| `CHANGES_DETECTED` | 선검증 통과 + `added`/`modified`/`explicitly_cancelled` 1건 이상 | `true` |
| `NO_CHANGES_DETECTED` | 선검증 통과 + 확정 변경·미기재(`absent_in_after`)·미확인(`unconfirmed`) 모두 0건 | `false` |
| `UNCONFIRMED_CANNOT_VERIFY` | 선검증 실패(`UNCONFIRMED`) 또는 확정 변경 0건이면서 미기재/미확인 항목 존재 | `false` |

> **미기재·동명이인 미확인을 `변동 없음(NO_CHANGES_DETECTED)`으로 단정하지 않는다.**

## 4. 지원 범위 및 안전 메타 (고정)

- `readOnly: true`
- `onDemandOnly: true` (사용자가 실행을 요청할 때 1회만 수행)
- `alwaysOnMonitoring: false` (상시 실행·주기 스케줄링 미지원)
- `serverWatchRegistered: false` (코로 `.rai-watch-add` 등 서버 감시 등록 금지)
- `externalNotificationSent: false` (문자·메일·슬랙 등 외부 알림 발송 금지)
- `autoSaved: false` (사용자가 `--output`을 명시하지 않는 한 파일 자동 저장 금지)
- `paidCharged: false`, `newPaidIssuanceBlocked: true`
- **법인·부동산 등기신청서 작성은 별도 플러그인 업무**다.
