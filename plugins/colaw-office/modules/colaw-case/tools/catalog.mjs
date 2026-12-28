// Offline catalog query tool for colaw-case.
import { searchCatalog } from "../lib/catalog.mjs";
import { output } from "../lib/errors.mjs";

export default async function catalogTool(args) {
  const res = searchCatalog({
    category: args.category || "",
    query: args.query || "",
  });
  output(
    {
      status: "ok",
      categoryCount: res.categories.length,
      popupFieldCount: res.popupFieldCount,
      ...res,
    },
    args,
  );
}
