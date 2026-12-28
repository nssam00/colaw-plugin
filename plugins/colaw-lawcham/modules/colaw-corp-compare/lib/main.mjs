// CLI entrypoint for colaw-corp-compare: fixed command allowlist, zero mutations.
import fs from "node:fs/promises";
import { parseArgv } from "./argv.mjs";
import { ColawCorpCompareError } from "./errors.mjs";

const COMMANDS = {
  select: () => import("../tools/select.mjs"),
  preflight: () => import("../tools/preflight.mjs"),
  compare: () => import("../tools/compare.mjs"),
  diff: () => import("../tools/diff.mjs"),
  validate: () => import("../tools/validate.mjs"),
};

export async function main(argFilePath) {
  let raw = "";
  try {
    raw = await fs.readFile(argFilePath, "utf8");
  } finally {
    await fs.unlink(argFilePath).catch(() => {});
  }

  const parts = raw.split("\0");
  if (parts.length && parts[parts.length - 1] === "") parts.pop();
  const cmd = parts[0] || "";
  const args = parseArgv(parts.slice(1));

  if (!Object.hasOwn(COMMANDS, cmd)) {
    const err = new ColawCorpCompareError("COLAW_BAD_ARG", `알 수 없는 명령: ${cmd} (허용: ${Object.keys(COMMANDS).join(", ")})`);
    console.log(JSON.stringify({ error: err.code, message: err.message }));
    throw err;
  }

  try {
    const mod = await COMMANDS[cmd]();
    await mod.default(args);
  } catch (err) {
    const code = err?.code && String(err.code).startsWith("COLAW_") ? err.code : "COLAW_ERROR";
    const payload = { error: code, message: err?.message || String(err) };
    if (err?.details !== undefined) payload.details = err.details;
    console.log(JSON.stringify(payload));
    throw err;
  }
}
