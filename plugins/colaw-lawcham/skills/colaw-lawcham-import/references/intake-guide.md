# 선택 가져오기 확인 항목 (intake-guide)

1. **교환 JSON 로컬 경로(`--exchange`)**: 로챔(LawCham)에서 수동 내보내기한 `corp.officer.colaw_exchange@v1` 파일 경로를 지정한다. 원격 URL·API 주소는 금지된다.
2. **로컬 사건 JSON(`--local-case`)**: 사무소(`officeId`), 법인(`corpKey`), 사건 ID(`caseId`), 로컬 볼트(`localVault`), 코로 준비 번들(`colawBundle`)을 담은 비공개 로컬 파일(`0600`)을 지정한다. 실명·주민번호·연락처·주소 원문은 대화에 붙여 넣지 않는다.
3. **선택 범위(선택)**: `--select-docs`, `--select-officers`, `--select-issues`로 가져올 문서·임원·쟁점 토큰을 명시적으로 좁힐 수 있다.
4. **사람 검토 승인(`--review-approval`)**: 검토자·검토 시각·`decision: "approved"`·`caseRef`·`payloadSha256`이 일치할 때만 로컬 병합 및 대조가 확정된다. 보류·누락·근거 보류·제외 항목은 승인 목록에 넣어도 거부된다.
5. **로컬 병합 파일 저장(선택)**: `--local-merge-output`과 `--allow-local-merge-write`를 모두 명시한 경우에만 비공개 로컬 경로(`0600`)에 저장하며, `public/`, `static/`, `www/`, `seo/`, `sitemap`, `robots` 경로는 차단된다.
