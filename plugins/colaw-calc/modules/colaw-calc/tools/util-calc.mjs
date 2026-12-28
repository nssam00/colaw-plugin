// Execute calculation on a colaw 각종계산 tab (bond, interest, vat, etc.).
import { ColawCalcError, output } from "../lib/errors.mjs";
import * as ui from "../lib/ui.mjs";
import { calcVariousTab, openVariousTab } from "../lib/various-runner.mjs";

const fs = await import("node:fs/promises");

export default async function utilCalcTool(args) {
  let raw = {};
  if (args.input) {
    try {
      raw = JSON.parse(await fs.readFile(args.input, "utf8"));
    } catch (e) {
      throw new ColawCalcError("COLAW_BAD_INPUT", `입력 JSON 읽기 실패(${args.input}): ${e.message}`);
    }
  }
  const tabId = String(args.tab || raw.tab || "").trim();
  if (!tabId) {
    throw new ColawCalcError("COLAW_BAD_ARG", "--tab <탭 ID> 가 필요하다 (예: bond, interest, vat)");
  }
  const merged = {
    ...raw,
    ...(args.set || {}),
  };
  const subTab = String(merged.subTab || "").trim();

  const { task, session } = await ui.openColaw({ takeover: Boolean(args.takeover) });
  const out = await ui.runWithTempPage(
    task,
    async (popupPage) => {
      const tab = await openVariousTab(popupPage, tabId, { subTab });
      const result = await calcVariousTab(popupPage, tab, merged);
      return { tab, result };
    },
    { keepOpen: Boolean(args["keep-open"]) },
  );

  output(
    {
      status: "ok",
      office: session.office,
      user: session.user,
      tab: out.tab.id,
      name: out.tab.name,
      ...(subTab ? { subTab } : {}),
      result: out.result,
    },
    args,
  );
}
