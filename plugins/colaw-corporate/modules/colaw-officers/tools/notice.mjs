// Generate client-facing officer expiry notice draft (outbound dispatch strictly blocked).
import { ColawOfficersError, output } from "../lib/errors.mjs";
import { generateNoticeDraft } from "../lib/notice.mjs";
import { reconcileOfficers } from "../lib/reconciler.mjs";
import { buildReconcileOptions, loadInputSources, writeMaskedJson } from "./_io.mjs";

export default async function notice(args) {
  const format = args.format || "both";
  if (!["both", "markdown", "text"].includes(format)) {
    throw new ColawOfficersError("COLAW_BAD_ARG", `--format 은 both, markdown, text 중 하나여야 한다: ${format}`);
  }

  const { bundle, colaw, registry } = await loadInputSources(args);
  const isAlreadyReconciled =
    bundle &&
    typeof bundle === "object" &&
    bundle.schemaVersion === "1.0.0" &&
    Array.isArray(bundle.officers) &&
    Boolean(bundle.downstream?.week7_officerChange_NSM14106) &&
    colaw === undefined &&
    registry === undefined;

  const reconciled = isAlreadyReconciled
    ? bundle
    : await reconcileOfficers(
        bundle,
        buildReconcileOptions(args, {
          ...(colaw !== undefined ? { colaw } : {}),
          ...(registry !== undefined ? { registry } : {}),
        }),
      );

  const draft = generateNoticeDraft(reconciled, {
    format,
    ...(args["office-name"] ? { officeName: args["office-name"] } : {}),
    ...(args["contact-note"] ? { contactNote: args["contact-note"] } : {}),
  });

  if (args.output) {
    await writeMaskedJson(args.output, draft);
  }

  output(draft, args);
}
