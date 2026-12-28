// colaw-corp-compare validate — verify v1.0.0 comparison JSON schema.
import { ColawCorpCompareError, output } from "../lib/errors.mjs";
import { validateCompareSchema } from "../lib/schema.mjs";
import { readJsonFile } from "./_input.mjs";

export default async function runValidate(args) {
  if (!args.input) {
    throw new ColawCorpCompareError("COLAW_BAD_ARG", "--input <comparison.json> 이 필요하다");
  }
  const doc = await readJsonFile(args.input, "대조표 JSON");
  const result = validateCompareSchema(doc);
  output(result, args);
}
