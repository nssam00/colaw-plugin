// Read-only fetch of colaw AI corporate registry analysis list (/caseManage/registryAiAnalysisList).
import { fetchAiAnalysisList } from "../lib/colaw-screens.mjs";
import { output } from "../lib/errors.mjs";
import { openColaw, runWithTempPage } from "../lib/ui.mjs";

export default async function aiListTool(args) {
  const { task } = await openColaw({ takeover: Boolean(args.takeover) });
  const result = await runWithTempPage(
    task,
    (tempPage) =>
      fetchAiAnalysisList(tempPage, {
        query: args.query || "",
        pageNo: args.page ? Number(args.page) : 1,
        size: args.size ? Number(args.size) : 20,
      }),
    { keepOpen: Boolean(args["keep-open"]) },
  );
  output(result, args);
}
