// Shared local-file-only input/output helpers for colaw-peritia-import tools.
import fsp from "node:fs/promises";
import path from "node:path";
import { ColawPeritiaImportError } from "../lib/errors.mjs";
import { writePrivateLocalFile } from "../lib/fs-safe.mjs";
import { guardLocalOnlyFilePath, guardNoLogPiiLeak } from "../lib/guard.mjs";

export async function readLocalText(filePath, label = "입력 파일") {
  const safePath = guardLocalOnlyFilePath(filePath, { allowWrite: false, label });
  try {
    return await fsp.readFile(safePath, "utf8");
  } catch (e) {
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", `${label} 읽기 실패(${safePath}): ${e.message}`);
  }
}

export async function readLocalJson(filePath, label = "입력 JSON") {
  const raw = await readLocalText(filePath, label);
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new ColawPeritiaImportError("COLAW_BAD_INPUT", `${label} JSON 파싱 실패(${filePath}): ${e.message}`);
  }
}

export async function writeSafeJsonOutput(targetPath, obj, vaultSecrets = []) {
  const serialized = JSON.stringify(obj, null, 2) + "\n";
  guardNoLogPiiLeak(serialized, vaultSecrets, `출력 파일(${path.basename(String(targetPath || ""))})`);
  const res = await writePrivateLocalFile(targetPath, serialized, { label: "출력 파일" });
  return res.path;
}

export function parseCsvList(raw) {
  if (!raw || typeof raw !== "string") return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

// Distinguish omitted option (undefined -> no filter) from explicit empty option ("" -> [])
export function parseSelection(args = {}) {
  const hasDocs = Object.prototype.hasOwnProperty.call(args, "select-docs");
  const hasOfficers = Object.prototype.hasOwnProperty.call(args, "select-officers");
  const hasIssues = Object.prototype.hasOwnProperty.call(args, "select-issues");
  return {
    docKinds: hasDocs ? parseCsvList(args["select-docs"]) : undefined,
    officerTokens: hasOfficers ? parseCsvList(args["select-officers"]) : undefined,
    issueIds: hasIssues ? parseCsvList(args["select-issues"]) : undefined,
  };
}
