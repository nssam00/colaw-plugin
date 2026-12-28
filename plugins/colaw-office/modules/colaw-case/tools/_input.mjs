// Shared input loader and preflight assertion helper for CLI tools.
import fs from "node:fs/promises";
import path from "node:path";
import { ColawCaseError } from "../lib/errors.mjs";

export async function readCaseInput(args) {
  if (args.memo && !args.input) {
    return String(args.memo);
  }
  if (!args.input) {
    throw new ColawCaseError("COLAW_BAD_ARG", "--input <JSON 또는 메모 파일 경로> 또는 --memo <텍스트> 가 필요하다");
  }
  let text;
  try {
    text = await fs.readFile(args.input, "utf8");
  } catch (e) {
    throw new ColawCaseError("COLAW_BAD_INPUT", `입력 파일 읽기 실패(${args.input}): ${e.message}`);
  }
  const trimmed = text.trim();
  if (/\.json$/i.test(args.input) || trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed);
    } catch (e) {
      throw new ColawCaseError("COLAW_BAD_INPUT", `입력 JSON 파싱 실패(${args.input}): ${e.message}`);
    }
  }
  return text;
}

export async function writeSecureJson(filePath, payload) {
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fs.chmod(path.dirname(filePath), 0o700).catch(() => {});
  await fs.writeFile(filePath, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600 });
  await fs.chmod(filePath, 0o600).catch(() => {});
}
