import { ColawRealEstateError } from "../lib/errors.mjs";

export default async function inspectTool() {
  throw new ColawRealEstateError(
    "COLAW_DENIED",
    "실제 코로 eForm DOM 조회는 이번 범위에서 차단되었다(LIVE_COLAW_ACCESS_BLOCKED). 로컬 합성 화면만 사용한다.",
    { code: "LIVE_COLAW_ACCESS_BLOCKED" },
  );
}
