import { ColawRealEstateError } from "../lib/errors.mjs";

export default async function sessionTool() {
  throw new ColawRealEstateError(
    "COLAW_DENIED",
    "실제 코로 세션 접속은 이번 범위에서 차단되었다(LIVE_COLAW_ACCESS_BLOCKED). 로컬 합성·오프라인 검증만 허용한다.",
    { code: "LIVE_COLAW_ACCESS_BLOCKED" },
  );
}
