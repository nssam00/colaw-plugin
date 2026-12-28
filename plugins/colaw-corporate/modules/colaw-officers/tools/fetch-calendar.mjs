// Read-only connector for /clientManage/clientBoardMembersList (calendar tab).
import { fetchBoardMembersCalendar } from "../lib/colaw-screens.mjs";
import { output } from "../lib/errors.mjs";
import { openColaw, runWithTempPage } from "../lib/ui.mjs";
import { writeMaskedJson } from "./_io.mjs";

export default async function fetchCalendar(args) {
  const { task, session: sess } = await openColaw({ takeover: Boolean(args.takeover) });
  const officeId = args["office-id"] || sess.companyCode || sess.office || "";

  const result = await runWithTempPage(
    task,
    (page) =>
      fetchBoardMembersCalendar(page, {
        month: args.month || "",
        officeId,
      }),
    { keepOpen: Boolean(args["keep-open"]) },
  );

  if (args.output) {
    await writeMaskedJson(args.output, result);
  }
  output(result, args);
}
