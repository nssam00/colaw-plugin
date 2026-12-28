// Entry point invoked by bin/colaw-establish (both node and ego-browser nodejs runtimes).
import { parseArgv } from "./argv.mjs";
import { ColawEstablishError, mask } from "./errors.mjs";

const fs = await import("node:fs/promises");

export const COMMANDS = new Set(["session", "validate", "preflight", "create", "list-docs", "ingest", "dropzone", "review"]);

const REVIEW_FORBIDDEN_RAW_FLAGS = new Set([
  "--save",
  "--submit",
  "--live",
  "--print",
  "--delete",
  "--case-link",
  "--client-register",
  "--eform",
  "--pay",
  "--send",
  "--login",
  "--auto-save",
  "--no-draft-prefix",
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

  if (cmd === "review") {
    for (const token of argv) {
      const bare = token.split("=")[0];
      if (REVIEW_FORBIDDEN_RAW_FLAGS.has(bare)) {
        const msg =
          bare === "--no-draft-prefix"
            ? "`review` 초안 검토에서는 `[AI초안]` 표시를 끌 수 없다(--no-draft-prefix 차단)."
            : `초안 검토(\`review\`)에서 금지된 옵션이다: ${bare}`;
        console.log(JSON.stringify({ error: "COLAW_DENIED", message: msg }, null, 2));
        throw new Error("COLAW_DENIED");
      }
    }
  }

  let args;
  try {
    args = parseArgv(argv);
  } catch (e) {
    const code = e instanceof ColawEstablishError ? e.code : "COLAW_BAD_ARG";
    console.log(JSON.stringify({ error: code, message: mask(e.message) }, null, 2));
    throw new Error(code);
  }

  try {
    const mod = await import(new URL(`../tools/${cmd}.mjs`, import.meta.url));
    await mod.default(args);
  } catch (e) {
    const code = e instanceof ColawEstablishError ? e.code : "COLAW_ERROR";
    if (!(e instanceof ColawEstablishError && e.details?.alreadyPrinted)) {
      const message =
        e instanceof ColawEstablishError
          ? e.message
          : `${e?.name || "Error"}: ${String(e?.message || e).slice(0, 300)}`;
      console.log(JSON.stringify({ error: code, message: mask(message) }, null, 2));
    }
    throw new Error(code);
  }
}
