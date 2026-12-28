// Validate structured colaw-officers v1.0.0 output JSON.
import { output } from "../lib/errors.mjs";
import { validateReconcileSchema } from "../lib/schema.mjs";
import { readJsonFile } from "./_io.mjs";

export default async function validate(args) {
  const doc = await readJsonFile(args.input, "검증 대상");
  const result = validateReconcileSchema(doc);
  output(result, args);
}
