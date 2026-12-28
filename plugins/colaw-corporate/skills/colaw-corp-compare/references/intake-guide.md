# 법인별 임원·주주·정관 대조표 문답 가이드

`docs/plugin-intake-convention.md` 공통 문답 규약을 따른다. 한 번에 1~2개 주제(질문 3~5개 이하)만 묻고, 실무 기본값을 먼저 제안하며, 원본 없는 항목은 추측하지 않는다.

## 1단계: 사무소·대상 법인 확정

1. 사무소 식별자(`officeId`): 같은 사무소 안의 다른 법인과 섞이지 않도록 필수 확인한다.
2. 대상 법인: `법인등록번호(13자리)` 우선, 없으면 `corpKey` 또는 `clientSeq`·상호로 확정한다.
   - 복수 법인이 조회되면 상호만 보고 추측하지 않고 `select` 후보 표를 보여준 뒤 사용자가 선택하게 한다.
3. 기준일(`asOfDate`, 기본값: 오늘) 및 대상 월(`targetMonth`, 기본값: 기준일 `YYYY-MM`).

## 2단계: 보유 자료 확인 (사건 등록 불필요)

아래 자료가 있는지 확인한다. 없는 자료는 **임의로 채우지 않는다**.

- `colaw`: 기존 `colaw client-search`/`client-detail` 조회 결과 (선택)
- `registry`: `colaw-registry` v1.0.0 법인등기부 분석 JSON (권장)
- `officers`: `colaw-officers` v1.0.0 대조 결과 또는 코로 임원임기만료 목록 (권장)
- `shareholders`: 주주명부 원본 JSON (없으면 `user_confirmation_required`로 남김)
- `articles`: 정관 원본 JSON (없으면 결산월·임기단축/연장·이사회·소집통지·서면결의를 추정하지 않고 `user_confirmation_required`로 남김)
- `proposedChanges`: 검토 중인 변경안(임원 중임/선임/퇴임, 본점/상호/자본금/목적, 정관 개정, 주주 변동 — 선택)

## 3단계: 민감정보 분리 입력

- 주민등록번호, 개인 거주지 상세주소, 계좌번호, 연락처는 채팅·이슈·저장소에 붙여 넣게 하지 않는다.
- 주주명부 등 원본 확인이 필요한 식별정보는 저장소 외부 로컬 보안 경로(`~/.local/state/orbit/colaw-corp-compare/`, 디렉터리 `0700`, 파일 `0600`)에서 관리한다.
- 대조표는 출력 시 주민등록번호·전화번호·이메일·계좌번호를 자동 마스킹한다.

## 4단계: 결과 확인 체크포인트

1. `isolation.blockedForeignCount`: 타 법인 행이 차단·격리되었는지 확인한다.
2. `fieldMatrix`: 각 필드의 기준일·출처·누락·불일치 상태를 확인한다.
3. `officerExpiryList`: 만료 경과(`expired`)·당월 만기(`due_this_month`)·법정 등기기한(+14일)·과태료 위험·충돌을 확인한다.
4. `beforeAfterTable`: 변경 전 원본이 검증되지 않았거나 의결기관이 맞지 않는 항목을 확인한다.
5. `userConfirmations`: 원본 없는 항목을 의뢰인 원본으로 확인한 뒤 후속 `NSM-15276`(주총·이사회 준비)로 넘긴다.
