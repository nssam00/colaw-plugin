// Read-only DOM control inspection for /caseManage/popupCaseInfo.
import { inspectCasePopupControls, openCaseInfoPopup } from "../lib/case-runner.mjs";
import { output } from "../lib/errors.mjs";
import { openColaw, runWithTempPage } from "../lib/ui.mjs";

export default async function inspectTool(args) {
  const { task, session } = await openColaw({ takeover: Boolean(args.takeover) });
  const inspected = await runWithTempPage(
    task,
    async (popupPage) => {
      await openCaseInfoPopup(popupPage, { seq: 0, year: 0 });
      return inspectCasePopupControls(popupPage);
    },
    { keepOpen: Boolean(args["keep-open"]) },
  );

  output(
    {
      status: "ok",
      office: session.office,
      officeId: session.officeId,
      user: session.user,
      ...inspected,
    },
    args,
  );
}
