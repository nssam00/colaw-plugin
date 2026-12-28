// Offline catalog tool: list change-registration reasons (extensible to NSM-14126), wizard tabs, and actions.
import {
  CHANGE_REASONS,
  OFFICER_ACTIONS,
  OFFICER_POSITIONS,
  PURPOSE_ACTIONS,
  RESOLUTION_ORGANS,
  SUBMIT_METHODS,
  TRANSFER_SCOPES,
  WIZARD_TABS,
} from "../lib/catalog.mjs";
import { output } from "../lib/errors.mjs";

export default async function catalogTool(args) {
  const query = String(args.query || "").trim().toLowerCase();
  const reasonFilter = String(args.reason || "").trim().toLowerCase();

  let reasons = Object.values(CHANGE_REASONS);
  if (reasonFilter) {
    reasons = reasons.filter(
      (r) => r.code.toLowerCase() === reasonFilter || r.label.toLowerCase() === reasonFilter,
    );
  }
  if (query) {
    reasons = reasons.filter(
      (r) =>
        r.code.toLowerCase().includes(query) ||
        r.label.toLowerCase().includes(query) ||
        r.description.toLowerCase().includes(query),
    );
  }

  output(
    {
      status: "ok",
      supportedCount: reasons.filter((r) => r.supported).length,
      totalReasons: reasons.length,
      reasons,
      wizardTabs: WIZARD_TABS.map(({ index, tab, label, path, saveMode }) => ({
        index,
        tab,
        label,
        path,
        saveMode,
      })),
      officerPositions: OFFICER_POSITIONS,
      officerActions: Object.values(OFFICER_ACTIONS),
      transferScopes: Object.values(TRANSFER_SCOPES),
      purposeActions: Object.values(PURPOSE_ACTIONS),
      resolutionOrgans: RESOLUTION_ORGANS,
      submitMethods: SUBMIT_METHODS,
    },
    args,
  );
}
