// Offline catalog search tool across all 255 colaw calculation codes.
import { searchCatalog } from "../lib/catalog.mjs";
import { output } from "../lib/errors.mjs";

export default async function catalogTool(args) {
  const items = searchCatalog({
    code: args.code || "",
    query: args.query || "",
    tab: args.tab || "",
    category: args.category || "",
    presetOnly: Boolean(args["preset-only"]),
    warningsOnly: Boolean(args["warnings-only"]),
  });
  output(
    {
      status: "ok",
      count: items.length,
      items: items.map((it) => ({
        code: it.code,
        tab: it.tab,
        category: it.category,
        name: it.name,
        hasPreset: it.hasPreset,
        ...(it.bugSeverity ? { bugSeverity: it.bugSeverity, bugSummary: it.bugSummary } : {}),
      })),
    },
    args,
  );
}
