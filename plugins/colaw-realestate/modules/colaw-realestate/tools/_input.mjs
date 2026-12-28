// Shared input file loader for colaw-realestate tools.
import fsp from "node:fs/promises";
import path from "node:path";
import { ColawRealEstateError } from "../lib/errors.mjs";
import { assertNoSymlinkPath } from "../lib/fs-safe.mjs";

export async function readJsonFile(filePath, label = "입력 JSON") {
  const rawPath = String(filePath || "").trim();
  if (!rawPath) {
    throw new ColawRealEstateError("COLAW_BAD_ARG", `${label} 경로가 필요하다`);
  }
  const abs = await assertNoSymlinkPath(path.resolve(rawPath), { label });
  let text;
  try {
    text = await fsp.readFile(abs, "utf8");
  } catch (e) {
    if (e?.code === "ENOENT") {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} 파일을 찾을 수 없다: ${abs}`);
    }
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} JSON 파싱 실패: ${abs}`);
  }
}

export async function readTextFile(filePath, label = "텍스트 파일") {
  const rawPath = String(filePath || "").trim();
  if (!rawPath) {
    throw new ColawRealEstateError("COLAW_BAD_ARG", `${label} 경로가 필요하다`);
  }
  const abs = await assertNoSymlinkPath(path.resolve(rawPath), { label });
  try {
    return await fsp.readFile(abs, "utf8");
  } catch (e) {
    if (e?.code === "ENOENT") {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label} 파일을 찾을 수 없다: ${abs}`);
    }
    throw e;
  }
}

export async function loadCombinedInputs(opts = {}) {
  const raw = opts.input ? await readJsonFile(opts.input, "--input") : {};
  const merged = { ...(raw && typeof raw === "object" ? raw : {}) };

  if (opts["registry-input"]) {
    merged.registry = await readJsonFile(opts["registry-input"], "--registry-input");
  }
  if (opts["registry-text"]) {
    merged.registryText = await readTextFile(opts["registry-text"], "--registry-text");
  }
  if (opts["case-input"]) {
    merged.caseInput = await readJsonFile(opts["case-input"], "--case-input");
  }

  return merged;
}

export function extractCommonOptions(opts = {}) {
  return {
    regType: typeof opts.type === "string" ? opts.type.trim() : "",
    asOfDate: typeof opts["as-of"] === "string" ? opts["as-of"] : "",
    expectedOfficeId: typeof opts["office-id"] === "string" ? opts["office-id"] : "",
    expectedUniqueNumber: typeof opts["unique-number"] === "string" ? opts["unique-number"] : "",
    expectedCaseRef: typeof opts["case-ref"] === "string" ? opts["case-ref"] : "",
    ledgerPath: typeof opts.ledger === "string" ? opts.ledger : "",
    stateless: Boolean(opts.stateless),
    save: Boolean(opts.save),
    allowSave: Boolean(opts["allow-save"]),
    noDraftPrefix: Boolean(opts["no-draft-prefix"]),
  };
}
