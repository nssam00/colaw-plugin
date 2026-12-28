// Batch-analyze multiple registry files (directory or comma-separated paths) and produce a summary table.
import fs from "node:fs/promises";
import path from "node:path";
import { analyzeRegistryText, summarizeBatch } from "../lib/analyzer.mjs";
import { ColawRegistryError, mask, output } from "../lib/errors.mjs";
import { extractRegistryText } from "../lib/pdf.mjs";

const SUPPORTED_EXTS = new Set([".pdf", ".txt", ".md", ".json"]);

async function collectFiles(rawInput) {
  if (!rawInput) {
    throw new ColawRegistryError("COLAW_BAD_ARG", "--input <디렉터리 또는 쉼표 구분 파일 목록>이 필요하다");
  }

  let st = null;
  try {
    st = await fs.stat(rawInput);
  } catch {
    st = null;
  }

  if (st?.isFile()) return [rawInput];
  if (st?.isDirectory()) {
    const entries = (await fs.readdir(rawInput, { withFileTypes: true }))
      .filter((d) => d.isFile() && SUPPORTED_EXTS.has(path.extname(d.name).toLowerCase()))
      .map((d) => path.join(rawInput, d.name))
      .sort();
    if (!entries.length) {
      throw new ColawRegistryError("COLAW_BAD_INPUT", `디렉터리에 분석 가능한 등기부 파일(.pdf/.txt/.md/.json)이 없다: ${rawInput}`);
    }
    return entries;
  }

  const parts = String(rawInput)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) {
    throw new ColawRegistryError("COLAW_BAD_ARG", `입력 경로를 찾을 수 없다: ${rawInput}`);
  }
  return parts;
}

export default async function batchTool(args) {
  const files = await collectFiles(args.input);
  const analyses = [];
  const asOfDate = args["as-of"] || new Date().toISOString().slice(0, 10);

  for (const filePath of files) {
    const { text } = await extractRegistryText(filePath);
    analyses.push(
      analyzeRegistryText(text, {
        source: path.basename(filePath),
        kind: args.kind || null,
        asOfDate,
        includeCancelled: Boolean(args["include-cancelled"]),
      }),
    );
  }

  const report = summarizeBatch(analyses);
  if (args.output) {
    const masked = mask(report);
    await fs.mkdir(path.dirname(args.output), { recursive: true });
    await fs.writeFile(args.output, `${JSON.stringify(masked, null, 2)}\n`, "utf8");
  }

  if (args.md) {
    output(
      {
        schemaVersion: report.schemaVersion,
        totals: report.totals,
        rows: report.rows,
      },
      args,
    );
    return;
  }
  output(report, args);
}
