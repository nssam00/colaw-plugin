---
name: colaw-corp-meeting
description: "법인 대조표(colaw-corp-compare, NSM-15275)에서 임원·기준일·회차·문서 버전을 재사용해 안건별 필요 입력과 통지·결의·첨부서류 준비 상태, 의결기관 불일치를 점검하고, 준비 완료 시 NSM-14106(colaw-change) 임원 변경등기 [AI초안]과 기존 ego-browser 6탭 위저드에 중복 없이 연결한다. 발송·서명·전자신청·결제·유료발급·자동로그인은 수행하지 않는다."
---

# colaw-meeting-prep — 주총·이사회 준비 및 임원 변경등기 초안 연결

## 진입 분기 (문답 모드 vs JSON 바로 실행 모드)

Base directory 기준 `../../bin/colaw-meeting-prep`가 CLI다.

```bash
CMP="<Base directory>/../../bin/colaw-meeting-prep"
```

- **경로 A — 입력 JSON이 없는 경우 (문답 모드)**:
  1. 먼저 [intake-guide.md](references/intake-guide.md)를 읽는다.
  2. 한 번에 1~2개 주제(질문 3~5개 이하)로 법인 대조표 파일 경로, 회의 일정(기준일·소집통지일·총회일·이사회일), 출석 예정 주식수, 준비된 첨부서류를 수집한다.
  3. 민감정보(주민등록번호·개인 연락처·계좌번호)는 대화에 받지 않고 `~/.local/state/orbit/colaw-meeting-prep/<case>.json`(`0700`/`0600`) 로컬 보안 파일 분리 규약을 따른다.
  4. 요약표 확인 후 `preflight` → `prepare` → `link` (또는 `wizard` dry-run) 순으로 실행한다.
- **경로 B — 법인 대조표 JSON(`colaw-corp-compare` 출력) 또는 번들 JSON이 있는 경우 (바로 실행 모드)**:
  1. `preflight`로 재사용 키(`officers`, `asOfDate`, `round`, `documentVersion`), 안건·의결기관 불일치, 통지·결의·첨부서류 누락, `colaw-change` 사전검증 결과를 확인한다.
  2. `prepare`로 5단계 파이프라인(`intake_compare` → `agenda_organ_check` → `notice_resolution_docs` → `change_preflight` → `change_draft_link`)을 실행한다. 중단 시 `--stop-after` 후 재실행하면 완료 단계를 건너뛰고 재개하며, 완료 건은 중복 생성 없이 `reused_existing`으로 재사용한다.
  3. 기존 `ego-browser` 6탭 위저드 연결은 `wizard`(기본 dry-run)로 수행하며 `[AI초안]` 접두사가 강제된다.

## 실행 절차

```bash
# 1. 오프라인 사전 점검 (법인 대조표 + 보충 입력 분리 또는 단일 번들)
"$CMP" preflight --compare-input /tmp/corp-compare.json --input /path/to/supplement.json --output /tmp/meeting-plan.json --md

# 2. 5단계 준비 파이프라인 실행 및 NSM-14106 원장 연결 (중복 방지)
"$CMP" prepare --input /path/to/bundle.json --change-output /tmp/change-input.json --cost-output /tmp/g3001.json --md

# 3. 단계 중단 및 재개 예시
"$CMP" prepare --input /path/to/bundle.json --stop-after notice_resolution_docs
"$CMP" prepare --input /path/to/bundle.json --resume

# 4. 원장 상태 및 정형 스키마 검증
"$CMP" ledger --office-id office_demo_01 --md
"$CMP" validate --input /tmp/meeting-plan.json --md

# 5. 실접속·실저장 차단 (로컬 합성 미리보기 전용 — 종료코드 4)
"$CMP" session --md   # LIVE_COLAW_ACCESS_BLOCKED
"$CMP" wizard --input /path/to/bundle.json --md   # LIVE_COLAW_ACCESS_BLOCKED
```

## 핵심 안전 경계

- **`[AI초안]` 가드 강제 (우회 불가)**: `draftPrefix: true` 및 건명 `[AI초안] ` 접두사를 항상 강제하며 `--no-draft-prefix`, `noDraftPrefix: true`, `draftPrefix: false` 우회를 차단한다.
- **로컬 합성 미리보기 전용 / 실접속·실저장·`page.fetch` 차단**: 이번 범위는 로컬 루프백(`127.0.0.1`) 합성 화면 미리보기와 합성 체크포인트만 허용한다. `session`, `inspect`, 실코로 `wizard`, `--save`는 모두 `COLAW_DENIED`(종료코드 `4`)로 차단되며, 화면 입력 전 `session.officeId` 미확인 시에도 즉시 차단한다.
- **중첩 행 단위 사무소·법인 격리 및 드리프트 차단**: `compareReport`(`officerExpiryList`, `beforeAfterTable`, `fieldMatrix`, `agendas`, `targets` 등 중첩 행 포함)·`caseInput`·`officersInput`·`meetingPrep`의 `officeId`·`corpKey`·`corpRegNo`·`businessNumber`·`companyName` 충돌과 `asOfDate`·`round`·`documentVersion` 불일치, 말소 임원 재유입, 만료일 불일치는 변환 전에 모두 차단한다.
- **절대 금지 동작**: 실로그인·실조회·실저장·`page.fetch`, 소집통지서/안내문 발송(문자·알림톡·팩스·메일), 전자서명·날인 대행, eForm·전자신청·인터넷등기소 제출, 결제·CMS·위택스·등록면허세 납부, 유료 등기부 열람·발급, 삭제·실제 인쇄, 로챔(LawCham) 연동.

## 종료코드

| 종료코드 | 코드 | 의미 |
|---|---|---|
| `0` | - | 정상 완료 또는 기존 완료 건 재사용(`reused_existing`) |
| `2` | `COLAW_BAD_ARG` / `COLAW_BAD_INPUT` | 인자 오류, 안건·의결기관 불일치, 자료 누락, 일정·정족수·임기 충돌 |
| `3` | `COLAW_SESSION_LOST` | 코로 세션 끊김(자동 로그인 금지) |
| `4` | `COLAW_DENIED` | 발송·서명·신청·결제·삭제·인쇄 차단 또는 사무소/법인 혼입·`[AI초안]` 가드 위반 |
| `5` | `COLAW_WITH_USER` | 사용자가 ego 창 사용 중 |
| `7` | `COLAW_NO_EGO` | `node`/`ego-browser` 미설치 |
