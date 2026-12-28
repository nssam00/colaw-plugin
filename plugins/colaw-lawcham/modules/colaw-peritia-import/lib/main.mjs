// Entry point invoked by bin/colaw-peritia-import (Node.js only; no browser/network).
import fs from "node:fs/promises";
import { parseArgv } from "./argv.mjs";
import { ColawPeritiaImportError, mask } from "./errors.mjs";

export const COMMANDS = new Set([
  "validate",
  "review",
  "merge",
  "reconcile",
  "standalone",
  "ledger",
]);

export async function main(argsFile) {
  let raw = "";
  try {
    raw = await fs.readFile(argsFile, "utf8");
  } finally {
    await fs.rm(argsFile, { force: true }).catch(() => {});
  }
  const argv = raw.split("\0");
  if (argv[argv.length - 1] === "") argv.pop();
  const cmd = argv.shift();

  if (!COMMANDS.has(cmd)) {
    console.log(
      JSON.stringify(
        { error: "COLAW_BAD_ARG", message: `알 수 없는 명령: ${cmd}. 가능한 명령: ${[...COMMANDS].join(", ")}` },
        null,
        2,
      ),
    );
    throw new Error("COLAW_BAD_ARG");
  }

  let args;
  try {
    args = parseArgv(argv);
  } catch (e) {
    const code = e instanceof ColawPeritiaImportError ? e.code : "COLAW_BAD_ARG";
    console.log(JSON.stringify({ error: code, message: mask(e.message) }, null, 2));
    throw new Error(code);
  }

  try {
    const mod = await import(new URL(`../tools/${cmd}.mjs`, import.meta.url));
    await mod.default(args);
  } catch (e) {
    const code = e instanceof ColawPeritiaImportError ? e.code : "COLAW_ERROR";
    if (!(e instanceof ColawPeritiaImportError && e.details?.alreadyPrinted)) {
      const message =
        e instanceof ColawPeritiaImportError
          ? e.message
          : `${e?.name || "Error"}: ${String(e?.message || e).slice(0, 300)}`;
      console.log(JSON.stringify({ error: code, message: mask(message) }, null, 2));
    }
    throw new Error(code);
  }
}
