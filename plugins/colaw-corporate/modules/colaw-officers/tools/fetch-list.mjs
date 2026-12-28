// Read-only connector for /clientManage/clientBoardMembersList (list tab).
import { fetchBoardMembersList } from "../lib/colaw-screens.mjs";
import { output } from "../lib/errors.mjs";
import { openColaw, runWithTempPage } from "../lib/ui.mjs";
import { writeMaskedJson } from "./_io.mjs";

export default async function fetchList(args) {
  const { task, session: sess } = await openColaw({ takeover: Boolean(args.takeover) });
  const officeId = args["office-id"] || sess.companyCode || sess.office || "";

  const result = await runWithTempPage(
    task,
    (page) =>
      fetchBoardMembersList(page, {
        query: args.query || "",
        month: args.month || "",
        pageNo: Number(args.page) || 1,
        size: Number(args.size) || 30,
        officeId,
      }),
    { keepOpen: Boolean(args["keep-open"]) },
  );

  if (args.output) {
    await writeMaskedJson(args.output, result);
  }
  output(result, args);
}
