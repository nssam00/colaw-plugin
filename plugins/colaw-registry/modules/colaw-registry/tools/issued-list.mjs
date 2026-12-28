// Read-only fetch of colaw /autoIssuanceRealEstateList and /autoIssuanceCorporateRegistList.
import { inspectIssuedRegistryList } from "../lib/colaw-screens.mjs";
import { output } from "../lib/errors.mjs";
import { openColaw, runWithTempPage } from "../lib/ui.mjs";

export default async function issuedListTool(args) {
  const { task } = await openColaw({ takeover: Boolean(args.takeover) });
  const result = await runWithTempPage(
    task,
    (tempPage) =>
      inspectIssuedRegistryList(tempPage, {
        kind: args.kind || "",
        query: args.query || "",
        pageNo: args.page ? Number(args.page) : 1,
        size: args.size ? Number(args.size) : 20,
      }),
    { keepOpen: Boolean(args["keep-open"]) },
  );
  output(result, args);
}
