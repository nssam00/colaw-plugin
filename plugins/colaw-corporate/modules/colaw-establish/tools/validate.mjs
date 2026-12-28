// Offline JSON validation and normalization (no browser required).
import { ColawEstablishError, output } from "../lib/errors.mjs";
import { reTokenizeObject, resolveInputWithPii } from "../lib/pii.mjs";
import { validateAndNormalizeInput } from "../lib/schema.mjs";

const fs = await import("node:fs/promises");

export default async function validateTool(args) {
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
  const normalized = validateAndNormalizeInput(pii.resolvedRaw, {
    draftPrefixOverride: args["no-draft-prefix"] ? false : undefined,
  });
  const payload = pii.hasTokens
    ? reTokenizeObject(
        {
          status: "valid",
          piiSession: pii.sessionId,
          draftPrefix: normalized.draftPrefix,
          normalized,
        },
        pii.tokenMap,
        { originalInput: raw },
      )
    : {
        status: "valid",
        draftPrefix: normalized.draftPrefix,
        normalized,
      };
  output(payload, args);
}
