// Shared input loader (including --case-input and --officers-input adapters) and secure JSON writer.
import fs from "node:fs/promises";
import path from "node:path";
import { ColawChangeError } from "../lib/errors.mjs";
import { runPreflight } from "../lib/preflight.mjs";

async function readJsonFile(filePath, label = "--input") {
  let text;
  try {
    text = await fs.readFile(filePath, "utf8");
  } catch (e) {
    throw new ColawChangeError("COLAW_BAD_INPUT", `${label} 파일 읽기 실패(${filePath}): ${e.message}`);
  }
  try {
    return JSON.parse(text.trim());
  } catch (e) {
    throw new ColawChangeError("COLAW_BAD_INPUT", `${label} JSON 파싱 실패(${filePath}): ${e.message}`);
  }
}

export async function readChangeInputs(args) {
  if (!args.input && !args["case-input"] && !args["officers-input"]) {
    throw new ColawChangeError(
      "COLAW_BAD_ARG",
      "--input <JSON>, --case-input <colaw-case JSON>, 또는 --officers-input <colaw-officers JSON> 중 하나가 필요하다",
    );
  }
  const rawInput = args.input ? await readJsonFile(args.input, "--input") : {};
  const caseInput = args["case-input"] ? await readJsonFile(args["case-input"], "--case-input") : null;
  const officersInput = args["officers-input"] ? await readJsonFile(args["officers-input"], "--officers-input") : null;
  return { rawInput, caseInput, officersInput };
}

export function executePreflightFromArgs(inputs, args) {
  const draftPrefixOverride = args["no-draft-prefix"] ? false : undefined;
  return runPreflight(inputs.rawInput, {
    caseInput: inputs.caseInput,
    officersInput: inputs.officersInput,
    draftPrefixOverride,
    expectedOfficeId: args["office-id"] || "",
    expectedCorpKey: args["corp-key"] || "",
    ledgerPath: args.ledger || "",
    asOfDate: args["as-of"] || "",
  });
}

export async function writeSecureJson(filePath, payload) {
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fs.chmod(path.dirname(filePath), 0o700).catch(() => {});
  await fs.writeFile(filePath, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600 });
  await fs.chmod(filePath, 0o600).catch(() => {});
}
