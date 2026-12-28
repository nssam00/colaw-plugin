// Validate a saved registry analysis JSON against schema v1.0.0.
import fs from "node:fs/promises";
import { validateAnalysisSchema } from "../lib/analyzer.mjs";
import { ColawRegistryError, output } from "../lib/errors.mjs";

export default async function validateTool(args) {
  if (!args.input) {
    throw new ColawRegistryError("COLAW_BAD_ARG", "--input <analysis.json> 이 필요하다");
  }
  let raw;
  try {
    raw = await fs.readFile(args.input, "utf8");
  } catch (e) {
    throw new ColawRegistryError("COLAW_BAD_INPUT", `파일을 읽을 수 없다(${args.input}): ${e.message}`);
  }
  let doc;
  try {
    doc = JSON.parse(raw);
  } catch (e) {
    throw new ColawRegistryError("COLAW_BAD_INPUT", `JSON 파싱 실패: ${e.message}`);
  }
  const res = validateAnalysisSchema(doc);
  output(res, args);
}
