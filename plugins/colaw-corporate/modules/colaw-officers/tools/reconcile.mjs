// Reconcile colaw clientBoardMembersList data with corporate registry JSON.
import { output } from "../lib/errors.mjs";
import { reconcileOfficers } from "../lib/reconciler.mjs";
import { validateReconcileSchema } from "../lib/schema.mjs";
import { buildReconcileOptions, loadInputSources, writeMaskedJson } from "./_io.mjs";

export default async function reconcile(args) {
  const { bundle, colaw, registry } = await loadInputSources(args);
  const result = await reconcileOfficers(
    bundle,
    buildReconcileOptions(args, {
      ...(colaw !== undefined ? { colaw } : {}),
      ...(registry !== undefined ? { registry } : {}),
    }),
  );
  validateReconcileSchema(result);

  if (args.output) {
    await writeMaskedJson(args.output, result);
  }

  output(result, args);
}
