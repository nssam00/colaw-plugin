// Shared JSON file input/output helpers for colaw-officers tools.
import { ColawOfficersError, mask } from "../lib/errors.mjs";

const fs = await import("node:fs/promises");
const path = await import("node:path");

export async function readJsonFile(filePath, label = "입력") {
  if (!filePath) {
    throw new ColawOfficersError("COLAW_BAD_ARG", `${label} 파일 경로가 필요하다`);
  }
  let raw;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch (e) {
    throw new ColawOfficersError("COLAW_BAD_INPUT", `${label} 파일을 읽을 수 없다(${filePath}): ${e.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new ColawOfficersError("COLAW_BAD_INPUT", `${label} JSON 파싱 실패(${filePath}): ${e.message}`);
  }
}

export async function loadInputSources(args) {
  if (!args.input && !args.colaw && !args.registry) {
    throw new ColawOfficersError(
      "COLAW_BAD_ARG",
      "--input <bundle.json> 또는 --colaw <colaw.json> / --registry <registry.json> 중 하나 이상이 필요하다",
    );
  }
  const bundle = args.input ? await readJsonFile(args.input, "input") : {};
  const colaw = args.colaw ? await readJsonFile(args.colaw, "colaw") : undefined;
  const registry = args.registry ? await readJsonFile(args.registry, "registry") : undefined;
  return { bundle, colaw, registry };
}

export async function writeMaskedJson(filePath, payload) {
  if (!filePath) return;
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(mask(payload), null, 2), "utf8");
}

export function buildReconcileOptions(args, extra = {}) {
  return {
    ...(args["office-id"] ? { officeId: args["office-id"] } : {}),
    ...(args["corp-key"] ? { corpKey: args["corp-key"] } : {}),
    ...(args["corp-reg-no"] ? { corpRegNo: args["corp-reg-no"] } : {}),
    ...(args["company-name"] ? { companyName: args["company-name"] } : {}),
    ...(args["as-of"] ? { asOfDate: args["as-of"] } : {}),
    ...(args.month ? { month: args.month } : {}),
    ...(args["fiscal-month"] ? { fiscalMonth: Number(args["fiscal-month"]) } : {}),
    ...(args["term-years"] ? { directorTermYears: Number(args["term-years"]) } : {}),
    ...(args["agm-date"] ? { agmDate: args["agm-date"] } : {}),
    ...(args["state-dir"] ? { stateDir: args["state-dir"] } : {}),
    includeNormal: Boolean(args["include-normal"]),
    stateless: Boolean(args.stateless),
    ...extra,
  };
}
