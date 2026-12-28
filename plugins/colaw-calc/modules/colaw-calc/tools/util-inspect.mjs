// Inspect controls on a colaw 각종계산 tab.
import { ColawCalcError, output } from "../lib/errors.mjs";
import * as ui from "../lib/ui.mjs";
import { inspectVariousTab, openVariousTab } from "../lib/various-runner.mjs";

export default async function utilInspectTool(args) {
  const tabId = String(args.tab || "").trim();
  if (!tabId) {
    throw new ColawCalcError("COLAW_BAD_ARG", "--tab <탭 ID> 가 필요하다 (예: bond, interest, vat, lawsuit, assessed)");
  }
  const subTab = args.set?.subTab || "";
  const { task, session } = await ui.openColaw({ takeover: Boolean(args.takeover) });
  const inspected = await ui.runWithTempPage(
    task,
    async (popupPage) => {
      const tab = await openVariousTab(popupPage, tabId, { subTab });
      const dom = await inspectVariousTab(popupPage, tab);
      return { tab, dom };
    },
    { keepOpen: Boolean(args["keep-open"]) },
  );

  output(
    {
      status: "ok",
      office: session.office,
      user: session.user,
      tab: inspected.tab.id,
      name: inspected.tab.name,
      url: inspected.dom.url,
      buttons: inspected.dom.buttons,
      controls: inspected.dom.controls,
    },
    args,
  );
}
