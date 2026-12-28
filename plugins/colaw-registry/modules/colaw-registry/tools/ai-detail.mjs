// Read-only fetch of saved AI corporate registry analysis detail (/apiManage/ajaxLoadRegistryAnalysisHistory).
import { fetchAiAnalysisDetail } from "../lib/colaw-screens.mjs";
import { output } from "../lib/errors.mjs";
import { openColaw, runWithTempPage } from "../lib/ui.mjs";

export default async function aiDetailTool(args) {
  const { task } = await openColaw({ takeover: Boolean(args.takeover) });
  const result = await runWithTempPage(
    task,
    (tempPage) =>
      fetchAiAnalysisDetail(tempPage, {
        resultId: args.seq,
        asOfDate: args["as-of"] || new Date().toISOString().slice(0, 10),
      }),
    { keepOpen: Boolean(args["keep-open"]) },
  );
  output(result, args);
}
