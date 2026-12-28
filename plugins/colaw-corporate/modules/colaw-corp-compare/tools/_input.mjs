// Shared input loader & safe 0600 masked output writer for colaw-corp-compare tools.
import fs from "node:fs/promises";
import path from "node:path";
import { ColawCorpCompareError, mask } from "../lib/errors.mjs";

export async function readJsonFile(filePath, label = "JSON") {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    throw new ColawCorpCompareError("COLAW_BAD_INPUT", `${label} 파일 읽기·파싱 실패(${filePath}): ${err.message}`);
  }
}

export async function loadBundle(args) {
  let bundle = {};
  if (args.input) {
    bundle = await readJsonFile(args.input, "입력 번들");
    if (!bundle || typeof bundle !== "object" || Array.isArray(bundle)) {
      throw new ColawCorpCompareError("COLAW_BAD_INPUT", "--input JSON은 객체여야 한다");
    }
  }
  const copy = { ...bundle };
  if (args.colaw) copy.colaw = await readJsonFile(args.colaw, "코로 고객");
  if (args.registry) copy.registry = await readJsonFile(args.registry, "등기부 분석");
  if (args.officers) copy.officers = await readJsonFile(args.officers, "임원 목록");
  if (args.shareholders) copy.shareholders = await readJsonFile(args.shareholders, "주주명부");
  if (args.articles) copy.articles = await readJsonFile(args.articles, "정관");
  if (args.changes) copy.proposedChanges = await readJsonFile(args.changes, "변경안");

  if (!copy.colaw && !copy.registry && !copy.officers && !copy.shareholders && !copy.articles) {
    throw new ColawCorpCompareError(
      "COLAW_BAD_INPUT",
      "대조할 입력이 없다. --input 또는 --colaw/--registry/--officers/--shareholders/--articles 중 하나 이상을 지정한다.",
    );
  }
  return copy;
}

export function buildCompareOptions(args) {
  return {
    officeId: args["office-id"],
    corpKey: args["corp-key"],
    corpRegNo: args["corp-reg-no"],
    companyName: args["company-name"],
    clientSeq: args["client-seq"],
    asOfDate: args["as-of"],
    month: args.month,
    round: args.round,
    fiscalMonth: args["fiscal-month"],
    directorTermYears: args["term-years"],
    agmDate: args["agm-date"],
    stateless: Boolean(args.stateless),
    includeNormal: Boolean(args["include-normal"]),
    onlyIssues: Boolean(args["only-issues"]),
    stateDir: args["state-dir"],
  };
}

export async function writeMaskedJson(filePath, data) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const safe = mask(data);
  await fs.writeFile(filePath, `${JSON.stringify(safe, null, 2)}\n`, { mode: 0o600 });
}
