# 등기부 분석 입력 수집 가이드 (`colaw-registry-analyze`)

제공된 로컬 등기사항증명서 PDF·텍스트 또는 이미 확보된 기분석 자료를 분석할 때 따르는 입력 수집 및 예외 대응 가이드다.

## 1. 입력 확인 (한 번에 1~2개 주제만 질문)

1. **입력 경로**: 로컬 `.pdf` / `.txt` / `.md` / `.json` 파일 경로(단건) 또는 폴더·쉼표 구분 목록(일괄).
2. **기준일(`--as-of YYYY-MM-DD`)**: 임원 임기만료·증명서 경과일 판별 기준일(생략 시 오늘).
3. **등기부 종류(`--kind`)**: 보통 자동 판별되며, 모호할 때만 `real_estate` 또는 `corporate` 지정.
4. **저장 여부**: 사용자가 명시적으로 파일 저장을 요청하지 않으면 `--output`을 쓰지 않고 화면 출력만 반환한다.

## 2. 스캔 PDF 및 민감정보 원칙

- `pdftotext -layout` 우선 + `node:zlib` 순수 Node `FlateDecode`/`ToUnicode` CMap 폴백으로 텍스트를 추출한다.
- 이미지 스캔 PDF여서 텍스트가 추출되지 않으면(종료코드 `2`, `COLAW_BAD_INPUT`) 내용을 추정해 채우지 말고 **미확인(`RAW_TEXT_MISSING`)**으로 고지한 뒤 텍스트 복사본(`.txt`) 또는 로컬 OCR 결과를 요청한다.
- 자연인 주민등록번호(`******-*******`), 전화번호(`***-****-XXXX`), 이메일(`a***@domain`)은 출력·저장 시 자동 마스킹된다(법인등록번호·부동산 고유번호는 식별을 위해 보존).
- 의뢰인 실등기부 PDF·분석 JSON은 저장소에 커밋하지 않는다.

## 3. 후속 업무 연계 힌트 (`downstreamHints`, v1.0.0)

분석 결과 JSON의 `downstreamHints`는 아래 별도 플러그인 업무의 입력 참고용으로만 제공된다(이 스킬이 등기신청서를 직접 작성하지 않는다):

- **법인 임기만료·임원변경(`colaw-officers`, `colaw-change`)**: `week4_officerExpiry`, `week7_officerChange`
- **법인 변경등기(`colaw-change`)**: `week9_corpChange`
- **부동산 근저당 말소·설정·소유권이전 매매(`colaw-realestate`)**: `week5_mortgageCancel`, `week6_mortgageSetup`, `week8_ownershipTransfer`

## 4. 다른 등기부 스킬과의 연계

- 코로 기발급·AI 분석 이력을 먼저 찾아야 하면 → `colaw-registry-search`
- 두 시점 등기부 변경사항을 대조하려면 → `colaw-registry-compare`
- 이전 기준본 대비 요청 시 1회 변동을 확인하려면 → `colaw-registry-watch`
- 신규 유료 열람·발급 준비가 필요하면 → `colaw-registry-issue`
