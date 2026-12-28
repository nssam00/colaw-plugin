# 주식회사 설립등기 대화형 문답 가이드 (`colaw-establish`)

공통 규약(`docs/plugin-intake-convention.md`)에 따라, 정형 JSON 없이 설립등기 초안 작성을 요청받았을 때 순서대로 진행하는 문답 체크리스트다.
모든 필드는 `lib/preflight.mjs` 및 `lib/schema.mjs` 스키마와 1:1로 맞물린다.

## 진행 순서 (5라운드 문답 → 민감정보 분리 입력 → 검증·실행)

> **규칙**: 사용자가 첫 메시지에서 이미 알려준 항목은 다시 묻지 않고 확인 요약에만 포함한다. 한 라운드에 질문 3~5개 이하로 묻고, 기본값을 함께 제안한다.

### Round 1. 상호·본점·지점
1. **상호 및 형태**: 희망 상호명(`firmName`)과 `주식회사` 위치(`prefix` 앞 / `suffix` 뒤 / `unfixed` 비정형). 영문 상호(`romanName`)는 필요 시만 입력(선택).
2. **본점 주소(`officeAddress`)**: 시·도 및 시·군·구 포함 전체 주소.
   - **즉시 안내**: 주소를 받자마자 수도권정비계획법상 **과밀억제권역 3배 중과(`tax.heavyTax`)** 예상 여부와 도/통합특별시 `gugun` 추출 결과를 바로 알려준다.
   - **즉시 안내**: 인터넷등기소(`iros.go.kr`)에서 동일 관할 내 중복상호 여부를 사전 확인했는지 물어보고, 미확인 시 확인 링크/안내를 제공한다.
3. **지점 설치 여부(`branchInstall`)**: 기본 `false` (본점만 설립).

### Round 2. 자본금·액면가·주식
1. **자본총액(`capitalTotal`) 및 1주 액면가(`parValue`)**:
   - 액면가 기본 제안: `500원` 또는 `1,000원` (최소 `100원` 이상 정수, 자본총액이 액면가로 나누어떨어져야 함).
2. **발행예정주식총수(`totalAuthorizedShares`)**:
   - 기본 제안: 설립 시 발행주식총수의 `10~20배` (예: 발행 `20,000주`면 `200,000주`).
3. **종류주식·부가옵션**:
   - 기본 제안: 보통주 100% (`preferredShares: 0`, `etcShares: 0`), 주식매수선택권(`stockOption: false`), 주식양도제한(`stockTransferRestriction: false`).
   - **분기 안내**: 자본총액이 **10억 원 이상**이면 `over10eok_min3`(이사 3인 이상·감사 필수·정관 공증 필수·잔고증명서 대체 불가)임을 즉시 알린다.

### Round 3. 사업목적·공고방법
1. **사업목적(`object.items`)**: 영위할 핵심 업종 3~5개(예: 소프트웨어 개발, 전자상거래 등).
   - 번호 중복/서식은 `preflight`가 자동 정리하며, 마지막 항목 `위 각 호에 관련된 부대사업 일체`도 자동 보완됨을 안내한다.
2. **공고방법(`publicMethod`)**:
   - 홈페이지 URL만 알려주면 `preflight`가 예비 일간신문 문구까지 자동 보완함을 안내한다(홈페이지가 없으면 본점 소재지 관할 일간신문명 지정).

### Round 4. 발기인·임원·지배구조·조사보고자
1. **발기인 구성 및 지분**: 발기인 인원수, 직책(`사내이사` / `대표이사` / `직책없음` 등), 각자 인수주식수(`shares`, 합계 = 설립 시 발행주식총수).
2. **이사회 및 대표권**:
   - 10억 미만 이사 1~2인: `under10eok_max2` + `inside_director` (이사회 없음)
   - 10억 미만 이사 3인 이상 또는 10억 이상: `under10eok_min3` / `over10eok_min3` + `ceo`(대표이사, `boardMeeting` 이사회 일시 필요)
   - 공동대표가 필요하면 `jointRepresentation: true` 확인
3. **감사제도 및 조사보고자 (핵심 법적 체크포인트)**:
   - **10억 미만 발기설립** 시 아래 둘 중 하나를 선택하도록 안내한다:
     - **선택 A (권장·일반적)**: 주식이 없는 비발기인 임원 1인(`발기인(청약인)아님` + `감사` 또는 `사내이사`) 선임 → `auditSystem: "auditor"`, `investigator.type: "officer"`
     - **선택 B**: 1인 발기인 단독(감사 없음 `auditSystem: "none"`)으로 가되 **공증인 조사보고** → `investigator: { type: "notary", notaryName, notaryAddress }`
   - **10억 이상** 또는 **모집설립(`subscription`)**: 감사 선임 필수(`auditSystem: "auditor"` 또는 `"audit_committee"`), 정관 공증 필수(`articles.notary: true`), 잔고증명서 대체 불가(`balanceCertificate: false`).
4. **외국인·미성년자 임원 여부**: 있으면 국적(`citizenship`), 여권/생년월일(`idType: "birth"`), 영문성명(`romanName`) 확인.

### Round 5. 일정·은행·대리인·초안표시
1. **결산기(`settlementMonth`)**: 기본 `12` (12월 말).
2. **주금납입 정보(`articles`)**: 납입은행(`paymentBank`), 지점명(`paymentBranch`), 납입예정일(`paymentCompleteDate`, `YYYY-MM-DD`).
   - 10억 미만 발기설립은 `balanceCertificate: true`(잔고증명서 대체) 기본 제안.
3. **창립/발기인총회 일시(`generalMeeting`)**: 시작·종료 날짜 및 시각(`YYYY-MM-DD`, `HH:mm`). 이사 3인 이상이면 이사회(`boardMeeting`) 일시도 함께 확인.
4. **정관 공증 여부(`notary`)**: 10억 미만 발기설립은 `false` 기본 제안(공증 시 `notaryOffice`, `notaryDate` 필요).
5. **신청 대리인(`foundation.agent`) 및 `[AI초안]` 표시(`draftPrefix`)**:
   - 대리인은 `sameAsCompany: true` 기본 제안.
   - 상호 앞 `[AI초안]` 접두사는 기본 `true` (실무 제출 확정본 요청 시에만 `false`).

---

## Step 6. 민감정보 분리 입력 (Zero-Config `pii-gateway` 우선)

주민등록번호(`rrn`)·생년월일(`birthDate`)·개인 주소(`address`)는 대화창에 받지 않는다(플러그인 훅 `hooks/pii-guard.sh`가 차단).

### 방법 A (권장 — 폴더-퍼스트 + 훅 클립보드 자동 치환): `pii-gateway` 토큰화
1. 의뢰인 등본·신분증·잔고증명서(PDF/이미지)나 메모 파일을 PC의 사건 폴더에 모아 두고, Claude가 폴더를 대상으로 `ingest`를 실행하게 한다(채팅창에 주민번호를 실수로 붙여 넣으면 `UserPromptSubmit` 훅이 차단 후 비식별 문장을 클립보드에 자동 복사해 줌):
   ```bash
   "$CE" ingest --input /path/to/client-folder --md
   # (선택: 파일 대신 브라우저 드래그&드롭 창이 필요할 때)
   "$CE" dropzone --md
   ```
2. 반환된 `tokens[].derived`에서 주소의 `sido`/`gugun`/`heavyTax`(과밀중과 여부) 및 임원의 `isForeigner`/`isMinor`/`rrnFormatValid`를 그대로 읽어 Round 1~4 법적·세무 판단을 원문 없이 정확히 수행한다.
3. `sessionId`와 `[[NAME_0001]]`, `[[RRN_0001]]`, `[[ADDRESS_0001]]` 토큰만 입력 JSON에 채우고 `piiSession: "<sessionId>"`를 함께 기록한다.
4. `preflight --output prepared.json` 및 `create` 시 로컬 메모리 안에서만 `pii-gateway restore`로 복원되어 법적 검증 및 코로 입력이 수행되며, 디스크(`prepared.json`)와 출력에는 원본 PII가 남지 않는다.

### 방법 B (대체): 로컬 JSON 파일(`0600`) 직접 입력
1. 저장소 외부에 디렉터리(`0700`)와 파일(`0600`)을 생성해 Round 1~5에서 확정된 비민감 값 + 민감정보 플레이스홀더를 기록한다:
   - 권장 경로: `~/.local/state/orbit/colaw-establish/<case-slug>.json`
   - 예: `"rrn": "<직접 입력: YYMMDD-XXXXXXX>"`, `"address": "<직접 입력: 주민등록상 주소>"`
2. 사용자에게 로컬 파일 경로를 안내하고 민감정보 칸만 직접 채운 뒤 회신해 달라고 요청한다.
3. **테스트/더미 요청 예외**: 사용자가 "임의(더미) 데이터로 테스트 초안 만들어줘"라고 명시한 경우에만 가상 더미 데이터로 채워 진행한다.

---

## Step 7. 요약표 확인 → `preflight` → `create`

1. 사용자의 로컬 입력(토큰 또는 `0600` 파일)이 완료되면, 실행 전 요약표(상호·과밀중과 여부·자본금/주식·지배구조/조사보고자·일정)를 보여주고 확인을 받는다.
2. 오프라인 사전 검증 실행:
   ```bash
   "$CE" preflight --input /path/to/case.json \
     --output ~/.local/state/orbit/colaw-establish/<case-slug>.prepared.json --md
   ```
   - `exit 2` 차단 오류가 있으면 원인을 설명하고 수정 후 재실행한다.
3. 코로 세션 확인 후 1~6단계 초안 생성 및 서류 목록 확인:
   ```bash
   "$CE" session --md
   "$CE" create --input ~/.local/state/orbit/colaw-establish/<case-slug>.prepared.json --md
   ```
4. 생성된 `casebasicsseq`·상호(`[AI초안] ...`)·`#print_all` 서류 목록을 보고하고, 실무 입력이 끝난 로컬 개인정보 파일(`*.json`) 삭제를 안내한다.

---

## JSON 필드 매핑 치트시트

| 문답 라운드 | 입력 JSON 경로 | 비고 |
|---|---|---|
| 초안 표시 | `draftPrefix` | 기본 `true` (`[AI초안]` 자동 부착) |
| 상호·본점·지점 | `foundation.{firmStyle,firmName,branchInstall}`, `baseitem.{romanName,officeAddress}` | `sido`/`gugun`은 `preflight`가 주소에서 자동 추출 |
| 지배구조·대리인 | `foundation.{establishForm,capitalScale,auditSystem,executiveOfficer,representativeType,stockIssueMethod,stockOption,stockTransferRestriction,agent}` | 자본금·임원 수와 정합성 검증 |
| 자본금·주식 | `baseitem.{parValue,totalAuthorizedShares,capitalTotal,commonShares,preferredShares,etcShares,etcShareName}` | `capitalTotal`만 줘도 `preflight`가 `commonShares` 역산 |
| 공고방법 | `baseitem.publicMethod` | URL만 넣으면 예비 신문 문구 자동 보완 |
| 사업목적 | `object.{mode,items}` | 기본 `mode: "textarea"`, 번호/중복/부대사업 자동 정리 |
| 발기인·임원·감사 | `executives[i].{sponsorRole,position,name,idType,rrn,birthDate,citizenship,address,hasRepresentation,jointRepresentation,shares}` | `rrn`/`birthDate`는 로컬 파일로만 입력 |
| 결산·납입·총회·조사 | `articles.{settlementMonth,notary,notaryOffice,notaryDate,paymentBank,paymentBranch,paymentCompleteDate,balanceCertificate,generalMeeting,boardMeeting,investigator}` | `boardMeeting`은 이사 3인 이상일 때 사용 |
| 중과세 | `tax.{heavyTax,registApplicantTaxBankNumber,attachDocs}` | `heavyTax`는 `preflight`가 본점 주소로 자동 판정 |
