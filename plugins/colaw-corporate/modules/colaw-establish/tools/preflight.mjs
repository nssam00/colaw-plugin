// Offline preflight pipeline: collect, normalize, verify legal/tax consistency, and optionally emit prepared JSON.
import { ColawEstablishError, output } from "../lib/errors.mjs";
import { reTokenizeObject, resolveInputWithPii } from "../lib/pii.mjs";
import { runPreflight } from "../lib/preflight.mjs";

const fs = await import("node:fs/promises");
const path = await import("node:path");

export default async function preflightTool(args) {
  if (!args.input) {
    throw new ColawEstablishError("COLAW_BAD_ARG", "--input <JSON 경로> 가 필요하다");
  }

  let raw;
  try {
    raw = JSON.parse(await fs.readFile(args.input, "utf8"));
  } catch (e) {
    throw new ColawEstablishError("COLAW_BAD_INPUT", `입력 JSON 읽기 실패(${args.input}): ${e.message}`);
  }

  const pii = resolveInputWithPii(raw, args);
  const result = runPreflight(pii.resolvedRaw, {
    draftPrefixOverride: args["no-draft-prefix"] ? false : undefined,
  });

  const safeEstablishInput = pii.hasTokens
    ? reTokenizeObject(result.establishInput, pii.tokenMap, {
        sessionId: pii.sessionId,
        originalInput: raw,
        attachSession: true,
      })
    : result.establishInput;

  let outputFile = null;
  if (result.ok && args.output) {
    const outPath = path.resolve(args.output);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, `${JSON.stringify(safeEstablishInput, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    outputFile = outPath;
  }

  const rawPayload = {
    status: result.ok ? "ready" : "blocked",
    ok: result.ok,
    ...(result.ok ? {} : { error: "COLAW_BAD_INPUT" }),
    ...(pii.hasTokens && pii.sessionId ? { piiSession: pii.sessionId } : {}),
    ...(outputFile ? { outputFile } : {}),
    summary: result.summary,
    errors: result.errors,
    warnings: result.warnings,
    fixes: result.fixes,
    taxAssessment: result.taxAssessment,
    guidance: result.guidance,
    establishInput: safeEstablishInput,
    ...(result.normalized ? { normalized: result.normalized } : {}),
  };

  const safePayload = pii.hasTokens
    ? reTokenizeObject(rawPayload, pii.tokenMap, { originalInput: raw })
    : rawPayload;

  output(safePayload, args);

  if (!result.ok) {
    throw new ColawEstablishError(
      "COLAW_BAD_INPUT",
      `사전 검증 실패(${result.errors.length}건): ${result.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
  }
}
