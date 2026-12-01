# colaw-plugin

주식회사 앤쌤의 colaw(코로, colaw.co.kr) Claude Code 플러그인 **배포 저장소**다.

- 이 저장소는 릴리스한 판만 담는다. 직접 고치지 않는다. 개발 원본은 별도 저장소에 있고, 버전마다 동기화 스크립트로 복사해 커밋·태그한다.
- 커밋 메시지 끝의 `(nssam <sha>)`가 원본 커밋이다.

## 설치

```bash
claude plugin marketplace add nssam00/colaw-plugin
claude plugin install colaw@colaw-plugin
claude plugin details colaw@colaw-plugin
```

갱신:

```bash
claude plugin marketplace update colaw-plugin
claude plugin update colaw@colaw-plugin
```

처음 설정(ego lite 설치, 비밀번호 등록)은 `plugins/colaw/README.md`의 「처음 설정」을 따른다. Claude Code에서는 "코로 설정 점검해줘"라고 하면 `colaw-setup` 스킬이 안내한다.

## 하지 않는 것

조회만 한다. 저장·전송·삭제, 국세청 전송, 문자·팩스·메일 발송, 결제는 하지 않는다.
