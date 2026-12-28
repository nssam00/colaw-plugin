// Command dispatcher for colaw-realestate CLI.
import fsp from "node:fs/promises";
import { parseArgs } from "./argv.mjs";
import { ColawRealEstateError, exitCodeForError, printError } from "./errors.mjs";

const TOOLS = {
  catalog: () => import("../tools/catalog.mjs"),
  preflight: () => import("../tools/preflight.mjs"),
  validate: () => import("../tools/validate.mjs"),
  "cost-payload": () => import("../tools/cost-payload.mjs"),
  draft: () => import("../tools/draft.mjs"),
  ledger: () => import("../tools/ledger.mjs"),
  wizard: () => import("../tools/wizard.mjs"),
  session: () => import("../tools/session.mjs"),
  inspect: () => import("../tools/inspect.mjs"),
};

export async function main(argsFilePath) {
  let rawArgs = [];
  if (argsFilePath) {
    const buf = await fsp.readFile(argsFilePath, "utf8");
    rawArgs = buf.split("\0").filter((x, idx, arr) => !(idx === arr.length - 1 && x === ""));
  } else {
    rawArgs = process.argv.slice(2);
  }

  const cmd = rawArgs[0] || "";
  const rest = rawArgs.slice(1);
  const opts = parseArgs(rest);

  try {
    const loader = TOOLS[cmd];
    if (!loader) {
      throw new ColawRealEstateError("COLAW_BAD_ARG", `알 수 없는 명령: ${cmd}. 가능: ${Object.keys(TOOLS).join(", ")}`);
    }
    const mod = await loader();
    await mod.default(opts);
  } catch (err) {
    printError(err);
    process.exitCode = exitCodeForError(err);
    throw err;
  }
}
