// List available 각종계산 (popupVariousCalculateWindow) utility tabs.
import { output } from "../lib/errors.mjs";
import { listVariousTabs } from "../lib/various-runner.mjs";

export default async function utilListTool(args) {
  const tabs = listVariousTabs();
  output({ status: "ok", count: tabs.length, tabs }, args);
}
