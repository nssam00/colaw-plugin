// Shared JSON input loader & 0600 secure writer for colaw-meeting-prep tools.
import fs from "node:fs/promises";
import path from "node:path";
import { ColawMeetingPrepError } from "../lib/errors.mjs";

async function readJsonFile(filePath, label) {
  let raw;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (e) {
    throw new ColawMeetingPrepError("COLAW_BAD_INPUT", `${label} 파일 읽기 실패(${filePath}): ${e.message}`);
  }
  try {
    return JSON.parse(raw.trim());
  } catch (e) {
    throw new ColawMeetingPrepError("COLAW_BAD_INPUT", `${label} JSON 파싱 실패(${filePath}): ${e.message}`);
  }
}

export async function readMeetingInputs(args) {
  if (!args.input && !args["compare-input"]) {
    throw new ColawMeetingPrepError(
      "COLAW_BAD_ARG",
      "--input <JSON> 또는 --compare-input <colaw-corp-compare JSON> 중 하나가 필요하다",
    );
  }
  const input = args.input ? await readJsonFile(args.input, "--input") : {};
  const compareInput = args["compare-input"] ? await readJsonFile(args["compare-input"], "--compare-input") : null;
  const caseInput = args["case-input"] ? await readJsonFile(args["case-input"], "--case-input") : null;
  const officersInput = args["officers-input"] ? await readJsonFile(args["officers-input"], "--officers-input") : null;
  return { input, compareInput, caseInput, officersInput };
}

export async function writeSecureJson(filePath, payload) {
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fs.chmod(path.dirname(filePath), 0o700).catch(() => {});
  await fs.writeFile(filePath, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600 });
  await fs.chmod(filePath, 0o600).catch(() => {});
}
