// Compare two registry snapshots (or check on-demand watch delta against a baseline).
import fs from "node:fs/promises";
import path from "node:path";
import { SCHEMA_VERSION } from "../lib/analyzer.mjs";
import { compareRegistries } from "../lib/comparator.mjs";
import { ColawRegistryError, mask, output } from "../lib/errors.mjs";
import { extractRegistryText } from "../lib/pdf.mjs";

async function loadSnapshot(filePath, inlineText, label) {
  if (filePath) {
    const ext = path.extname(filePath).toLowerCase();
    const source = path.basename(filePath);
    if (ext === ".json") {
      try {
        const raw = await fs.readFile(filePath, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.schemaVersion === SCHEMA_VERSION) {
          return { ...parsed, source: parsed.source || source };
        }
        const extractedText =
          typeof parsed === "string" ? parsed : parsed?.rawText || parsed?.text || parsed?.extractedText || "";
        return { rawText: String(extractedText), source };
      } catch (e) {
        return { rawText: "", source, extractionError: e.message };
      }
    }
    try {
      const extracted = await extractRegistryText(filePath);
      return { rawText: extracted.text, source };
    } catch (e) {
      return { rawText: "", source, extractionError: e.message };
    }
  }
  if (inlineText !== undefined) {
    return { rawText: String(inlineText), source: label };
  }
  throw new ColawRegistryError(
    "COLAW_BAD_ARG",
    `--${label} <파일> 또는 --${label}-text <문자열> 입력이 필요하다`,
  );
}

export default async function compareTool(args) {
  const before = await loadSnapshot(args.before, args["before-text"], "before");
  const after = await loadSnapshot(args.after, args["after-text"], "after");

  const result = compareRegistries(before, after, {
    watch: Boolean(args.watch),
    kind: args.kind || null,
    beforeDate: args["before-date"],
    afterDate: args["after-date"],
    asOfDate: args["as-of"] || new Date().toISOString().slice(0, 10),
  });

  // Never auto-save unless the user explicitly requested --output.
  if (args.output) {
    const saved = mask({
      ...result,
      safety: { ...result.safety, autoSaved: false },
    });
    await fs.mkdir(path.dirname(args.output), { recursive: true });
    await fs.writeFile(args.output, `${JSON.stringify(saved, null, 2)}\n`, "utf8");
  }

  output(result, args);
}
