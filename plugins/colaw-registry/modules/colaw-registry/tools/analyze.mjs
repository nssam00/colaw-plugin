// Analyze a single registry certificate (PDF/TXT/MD/JSON or inline --text / stdin).
import fs from "node:fs/promises";
import path from "node:path";
import { analyzeRegistryText } from "../lib/analyzer.mjs";
import { ColawRegistryError, mask, output } from "../lib/errors.mjs";
import { extractRegistryText } from "../lib/pdf.mjs";

export default async function analyzeTool(args) {
  let rawText = "";
  let source = "inline";

  if (args.input) {
    const extracted = await extractRegistryText(args.input);
    rawText = extracted.text;
    source = path.basename(args.input);
  } else if (args.text !== undefined) {
    rawText = String(args.text);
  } else if (!process.stdin.isTTY) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    rawText = Buffer.concat(chunks).toString("utf8");
    source = "stdin";
  } else {
    throw new ColawRegistryError("COLAW_BAD_ARG", "--input <파일>, --text <문자열>, 또는 stdin 입력이 필요하다");
  }

  const analysis = analyzeRegistryText(rawText, {
    source,
    kind: args.kind || null,
    asOfDate: args["as-of"] || new Date().toISOString().slice(0, 10),
    includeCancelled: Boolean(args["include-cancelled"]),
    rawTextOutput: Boolean(args["raw-text"]),
  });

  if (args.output) {
    const masked = mask(analysis);
    await fs.mkdir(path.dirname(args.output), { recursive: true });
    await fs.writeFile(args.output, `${JSON.stringify(masked, null, 2)}\n`, "utf8");
  }

  output(analysis, args);
}
