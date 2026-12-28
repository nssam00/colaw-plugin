// Live colaw session checks (page.fetch) are blocked in this scope; only local synthetic verification is allowed.
import { ColawMeetingPrepError } from "../lib/errors.mjs";

export default async function sessionTool(_args, _deps = {}) {
  throw new ColawMeetingPrepError(
    "COLAW_DENIED",
    "이번 범위는 실로그인·실조회·page.fetch를 금지하며 로컬 합성 미리보기만 허용한다(LIVE_COLAW_ACCESS_BLOCKED).",
    { code: "LIVE_COLAW_ACCESS_BLOCKED" },
  );
}
