---
name: colaw-registry-analyze
description: "제공된 로컬 등기사항증명서 PDF·TXT·MD·JSON 또는 이미 확보된 기분석 자료를 분석한다. 표제부·갑구·을구 요약, 말소·부기등기 추적, 근저당·가압류·가처분·경매·신탁·가등기·임원 임기만료 위험 경고, 정형 JSON 스키마 v1.0.0 검증을 수행한다. '이 등기부 PDF 분석해줘', '갑구 을구 요약해줘', '근저당 가압류 확인해줘', '법인등기부 임원 만기 확인해줘', '표본 5건 일괄 요약해줘' 요청에 쓴다. 두 시점 대조는 colaw-registry-compare, 코로 검색은 colaw-registry-search를 쓴다."
---

# 코로 · 등기부 — 제공 PDF·텍스트/기존 자료 분석 (`colaw-registry-analyze`)

로컬 파일(`.pdf`, `.txt`, `.md`, `.json`), 인라인 텍스트, 또는 이미 확보한 코로 기분석 데이터를 무료 오프라인으로 분석하는 전용 스킬이다.

## 자연어 요청 예시

- "첨부한 아파트 등기부 PDF 분석해서 갑구·을구와 유효 근저당 합계 알려줘"
- "법인 등기부 텍스트에서 임기 만료 경과·임박 임원을 확인해줘"
- "폴더에 있는 등기부 표본 5건을 2026-12-15 기준으로 일괄 요약해줘"
- "기존에 만든 등기부 분석 JSON이 v1.0.0 스키마에 맞는지 검증해줘"

## 필요한 입력과 누락 질문

- 필독 가이드: [intake-guide.md](references/intake-guide.md)
- 필수 입력: 분석할 **파일 경로/폴더** 또는 **등기부 원문 텍스트**(이미 확보한 기분석 JSON 포함).
- 선택 입력: `--as-of YYYY-MM-DD`(기본 오늘), `--kind real_estate|corporate`(기본 자동 판별), `--include-cancelled`, `--raw-text`, `--output <경로>`(**사용자 명시 요청 시에만**).

**누락 시 질문 규칙**:
- 입력 파일/텍스트가 없으면 한 번에 1~2개 질문으로 "로컬 파일 경로(PDF/TXT) 여부"와 "분석 목적(근저당·제한권리 / 임원 만기)"만 묻는다.
- 코로에 있는 기존 자료를 찾아야 하면 `colaw-registry-search`를, 신규 발급 준비가 필요하면 `colaw-registry-issue`를 안내한다.
- 민감정보(자연인 주민등록번호·연락처)는 채팅에 붙여 넣지 말고 로컬 파일 경로로 전달하도록 안내한다.

## 실행 경로

```bash
CR="<Base directory>/../../bin/colaw-registry"

# 단건 분석 (사용자 미요청 시 --output 생략 → 자동 저장 없음)
"$CR" analyze --input /path/to/registry.pdf --as-of 2026-12-15 --md
"$CR" analyze --input /path/to/registry.txt --md

# 복수 파일/폴더 일괄 요약
"$CR" batch --input /path/to/folder --as-of 2026-12-15 --md

# 정형 JSON 스키마 v1.0.0 검증
"$CR" validate --input /path/to/analysis.json --md
```

- 사용자가 **명시적으로 저장을 요청한 경우에만** `--output <지정 경로>`를 붙인다.
- 스캔 이미지 PDF(텍스트 미추출, 종료코드 `2`)는 추정하지 않고 미확인으로 알린 뒤 텍스트 복사본/로컬 OCR 결과를 요청한다.

## 결과 형식

1. **기본 식별·요약표**: 종류(`real_estate`/`corporate`), 고유번호/`법인등록번호`, 소재지/상호, 소유자 또는 자본금·현행 임원 수, `riskLevel`
2. **부동산**: 갑구 제한권리(경매·가압류·압류·가처분·신탁·가등기), 을구 유효 근저당(부기등기 반영·중복 합산 방지)·전세/임차권, 말소 제외 목록
3. **법인**: 현행 임원·취임/중임일·만료 추정일·경과/임박(90일 이내) 판별, 사임/말소 제외, 자본금 10억 원 이상 지배구조 경고
4. **미확인·주의사항**: 스캔/미추출, 지분 합계 불일치, 증명서 경과(`STALE_CERTIFICATE`), 정관 단축 가능성
5. **정형 스키마 힌트**: `schemaVersion: "1.0.0"`, `downstreamHints` (요청 시 JSON 출력)
6. **안전 메타**: `readOnly: true`, `autoSaved: false`(미저장 시), `paidCharged: false`
7. 자연인 주민등록번호(`******-*******`), 전화번호(`***-****-XXXX`), 이메일(`a***@domain`) 자동 마스킹.

## 지원 범위·경계 및 절대 금지

- **법인·부동산 등기신청서 작성은 별도 업무**(`colaw-establish`, `colaw-change`, `colaw-officers`, `colaw-realestate`)다.
- **절대 금지**: 사용자 미요청 파일 자동 저장, 신규 유료 열람·발급·결제, 코로 신규 AI 업로드 과금(`#raiAnalyzeBtn`), 상시 실행, 서버 감시 등록, 외부 알림, 실자료 커밋.
