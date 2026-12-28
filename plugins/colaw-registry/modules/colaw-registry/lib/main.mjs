// Entry point invoked by bin/colaw-registry (both node and ego-browser nodejs runtimes).
import { parseArgv } from "./argv.mjs";
import { ColawRegistryError, mask } from "./errors.mjs";

const fs = await import("node:fs/promises");

export const COMMANDS = new Set([
  "analyze",
  "batch",
  "compare",
  "validate",
  "issue-plan",
  "session",
  "ai-list",
  "ai-detail",
  "issued-list",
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
    const code = e instanceof ColawRegistryError ? e.code : "COLAW_BAD_ARG";
    console.log(JSON.stringify({ error: code, message: mask(e.message) }, null, 2));
    throw new Error(code);
  }

  try {
    const mod = await import(new URL(`../tools/${cmd}.mjs`, import.meta.url));
    await mod.default(args);
  } catch (e) {
    const code = e instanceof ColawRegistryError ? e.code : "COLAW_ERROR";
    if (!(e instanceof ColawRegistryError && e.details?.alreadyPrinted)) {
      const message =
        e instanceof ColawRegistryError
          ? e.message
          : `${e?.name || "Error"}: ${String(e?.message || e).slice(0, 300)}`;
      console.log(JSON.stringify({ error: code, message: mask(message) }, null, 2));
    }
    throw new Error(code);
  }
}
