// Read-only DOM control inspection for /changeregistManage/popupChangeRegistFoundation.
import { inspectChangeWizardControls, openChangeRegistPopup } from "../lib/change-runner.mjs";
import { output } from "../lib/errors.mjs";
import { guardTab } from "../lib/guard.mjs";
import { navigateChangeTab, openColaw, runWithTempPage } from "../lib/ui.mjs";

export default async function inspectTool(args) {
  const targetTab = args.tab ? guardTab(args.tab) : "foundation";
  const { task, session } = await openColaw({ takeover: Boolean(args.takeover) });
  const inspected = await runWithTempPage(
    task,
    async (popupPage) => {
      await openChangeRegistPopup(popupPage, { seq: 0, year: 0 });
      if (targetTab !== "foundation") {
        await navigateChangeTab(popupPage, targetTab);
      }
      return inspectChangeWizardControls(popupPage, { tab: targetTab });
    },
    { keepOpen: Boolean(args["keep-open"]) },
  );

  output(
    {
      status: "ok",
      office: session.office,
      officeId: session.officeId,
      user: session.user,
      targetTab,
      ...inspected,
    },
    args,
  );
}
