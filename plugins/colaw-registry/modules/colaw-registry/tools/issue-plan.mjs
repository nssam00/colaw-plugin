// Paid registry view/issuance confirmation plan & guard check tool (never triggers paid charges).
import { output } from "../lib/errors.mjs";
import { guardPaidExecution } from "../lib/guard.mjs";
import { buildPaidIssuePlan } from "../lib/paid-gate.mjs";

export default async function issuePlanTool(args) {
  const kind = args.kind || args.set?.kind || "";
  const mode = args.mode || args.set?.mode || "view";
  const target = args.target || args.set?.target || "";
  const copies = args.set?.copies ? Number(args.set.copies) : 1;

  if (args["confirm-paid"]) {
    guardPaidExecution({
      kind,
      mode,
      target,
      confirmPaid: true,
      confirmToken: args["confirm-paid-token"] || "",
    });
  }

  const plan = buildPaidIssuePlan({
    kind,
    mode,
    target,
    copies,
    extra: args.set || {},
  });
  output(plan, args);
}
