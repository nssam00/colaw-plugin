// Live DOM control inspector for any of the 255 colaw quick-expense screens.
import { getBugWarnings } from "../lib/bugs.mjs";
import { getCatalogEntry } from "../lib/catalog.mjs";
import { ColawCalcError, output } from "../lib/errors.mjs";
import { inspectExpenseControls, openExpenseScreen } from "../lib/expense-runner.mjs";
import * as ui from "../lib/ui.mjs";

export default async function inspectTool(args) {
  const code = String(args.code || "").trim().toUpperCase();
  if (!code) {
    throw new ColawCalcError("COLAW_BAD_ARG", "--code <업무코드> 가 필요하다 (예: F4001, P1001:01)");
  }
  const entry = getCatalogEntry(code);
  if (!entry) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `카탈로그에 없는 코드다: ${code}`);
  }

  const { task, session } = await ui.openColaw({ takeover: Boolean(args.takeover) });
  const result = await ui.runWithTempPage(
    task,
    async (popupPage) => {
      await openExpenseScreen(popupPage, entry.code);
      return inspectExpenseControls(popupPage);
    },
    { keepOpen: Boolean(args["keep-open"]) },
  );

  output(
    {
      status: "ok",
      office: session.office,
      user: session.user,
      code: entry.code,
      name: entry.name,
      tab: entry.tab,
      category: entry.category,
      hasPreset: entry.hasPreset,
      colawBugWarnings: getBugWarnings(entry.code),
      headCode: result.headCode,
      headSub: result.headSub,
      controls: result.controls,
      publicChargeItems: result.publicChargeItems,
      remunerationItems: result.remunerationItems,
    },
    args,
  );
}
