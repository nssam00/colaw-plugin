// colaw-corp-compare select — list/select target corporation inside an office without creating a case.
import { selectCorporation } from "../lib/corp-selector.mjs";
import { output } from "../lib/errors.mjs";
import { loadBundle, writeMaskedJson } from "./_input.mjs";

export default async function runSelect(args) {
  const bundle = await loadBundle(args);
  const result = selectCorporation(bundle, {
    officeId: args["office-id"],
    corpKey: args["corp-key"],
    corpRegNo: args["corp-reg-no"],
    companyName: args["company-name"],
    clientSeq: args["client-seq"],
    strict: false,
  });
  if (args.output) await writeMaskedJson(args.output, result);
  output(result, args);
}
