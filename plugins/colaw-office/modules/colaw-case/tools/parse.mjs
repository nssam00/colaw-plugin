// Parse consultation memo text or JSON into canonical v1.0.0 structure without failing on missing fields.
import { output } from "../lib/errors.mjs";
import { buildCanonicalCaseRecord } from "../lib/schema.mjs";
import { readCaseInput, writeSecureJson } from "./_input.mjs";

export default async function parseTool(args) {
  const raw = await readCaseInput(args);
  const draftPrefixOverride = args["no-draft-prefix"] ? false : undefined;
  const { record, meta } = buildCanonicalCaseRecord(raw, {
    draftPrefixOverride,
    officeIdOverride: args["office-id"] || "",
    corpKeyOverride: args["corp-key"] || "",
  });

  if (args.output) {
    await writeSecureJson(args.output, record);
  }

  output(
    {
      status: "ok",
      schemaVersion: record.schemaVersion,
      officeId: record.officeId,
      corpKey: record.corpKey,
      idempotencyKey: record.idempotencyKey,
      draftPrefix: record.draftPrefix,
      extractedIdentifiers: meta.extractedIdentifiers,
      record,
      ...(args.output ? { outputFile: args.output } : {}),
    },
    args,
  );
}
