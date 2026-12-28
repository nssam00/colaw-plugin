---
name: colaw-mortgage-cancel
description: 2주차 colaw-registry 부동산 등기부 분석 결과(v1.0.0)를 활용해 근저당권 말소 eForm [AI초안]과 colaw-calc F2007 공과금 연계 페이로드를 사전 검증·작성한다(로컬 합성·오프라인 검증 전용).
---

# 근저당 말소 eForm 초안 (`colaw-mortgage-cancel`)

## 진입 분기

- **경로 A (입력 JSON·등기부 분석 파일 없음 — 문답 모드)**: 먼저 [문답 가이드](references/intake-guide.md)를 읽고 한 번에 1~2개 주제씩 확인한 뒤, 로컬 보안 경로(`~/.local/state/orbit/colaw-realestate/<case>.json`, `0700`/`0600`)에 입력을 준비해 실행한다.
- **경로 B (입력 JSON 또는 `colaw-registry` 결과 있음 — 바로 실행 모드)**: 아래 CLI 순서로 `preflight` → `validate` → `cost-payload` → `draft`를 실행한다.

## 절대 안전 경계

- 모든 초안에는 **`[AI초안]` 접두사가 강제**된다(`--no-draft-prefix`, `draftPrefix: false` 차단, 종료코드 `4`).
- **실서비스 접속·임시저장(`--save`)·인터넷등기소 eForm 연동·로그인 아이디 확인·제출·전자서명·결제/위택스/이택스·유료 발급·문자/알림톡/팩스/메일 발송·삭제·실제 인쇄·자동 로그인은 전면 차단**된다.
- 공과금 계산 결과는 **법정 요율 기반 참고 검산값**이며, 최종 공과금은 사람이 코로 화면(`F2007`)에서 확인한다.
- 모든 DOM 셀렉터는 `synthetic_candidate_unverified_on_live_colaw` 상태(실화면 미검증 후보값)다.

## CLI 실행 순서

```bash
CR="<Base directory>/../../bin/colaw-realestate"

# 1. 카탈로그·규칙 확인
"$CR" catalog --md

# 2. 사전 검증 및 검토서 출력 (+ 초안 계획 / F2007 페이로드 저장)
"$CR" preflight --input path/to/input.json --output ~/.local/state/orbit/colaw-realestate/plan.json --cost-output ~/.local/state/orbit/colaw-realestate/f2007.json --md

# 3. 초안 계획 JSON 검증
"$CR" validate --input ~/.local/state/orbit/colaw-realestate/plan.json --md

# 4. colaw-calc F2007 교차 검증
<colaw-calc 설치 경로>/bin/colaw-calc preflight --input ~/.local/state/orbit/colaw-realestate/f2007.json --md

# 5. 오프라인 4단계 초안 원장 기록(중단·재개·중복 방지)
"$CR" draft --input path/to/input.json --stop-after matter_draft --md
"$CR" draft --input path/to/input.json --resume --md
"$CR" ledger --office-id office_demo_01 --md
```
