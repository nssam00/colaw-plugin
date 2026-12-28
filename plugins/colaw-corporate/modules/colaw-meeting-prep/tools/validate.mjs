// Validate a colaw-meeting-prep v1.0.0 output JSON file.
import fs from "node:fs/promises";
import { ColawMeetingPrepError, output } from "../lib/errors.mjs";
import { validateMeetingPrepSchema } from "../lib/schema.mjs";

export default async function validateTool(args) {
  if (!args.input) {
    throw new ColawMeetingPrepError("COLAW_BAD_ARG", "--input <plan.json> 가 필요하다");
  }
  let parsed;
  try {
    parsed = JSON.parse((await fs.readFile(args.input, "utf8")).trim());
  } catch (e) {
    throw new ColawMeetingPrepError("COLAW_BAD_INPUT", `JSON 읽기 실패(${args.input}): ${e.message}`);
  }
  output(validateMeetingPrepSchema(parsed), args);
}
