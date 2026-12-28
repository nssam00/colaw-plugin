// Live colaw DOM inspection is blocked in this scope; only local loopback synthetic inspection is allowed.
import { ColawMeetingPrepError } from "../lib/errors.mjs";

export default async function inspectTool(_args, _deps = {}) {
  throw new ColawMeetingPrepError(
    "COLAW_DENIED",
    "이번 범위는 실제 코로(colaw.co.kr) 접속·실조회를 금지하며 로컬 합성 미리보기만 허용한다(LIVE_COLAW_ACCESS_BLOCKED).",
    { code: "LIVE_COLAW_ACCESS_BLOCKED" },
  );
}
