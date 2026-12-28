// CLI argument parser for colaw-realestate.
const BOOLEAN_FLAGS = new Set([
  "md",
  "json",
  "save",
  "resume",
  "stateless",
  "select-all-active",
  "no-draft-prefix",
  "takeover",
  "synthetic-mode",
  "help",
]);

export function parseArgs(argv = []) {
  const opts = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i] ?? "");
    if (!a.startsWith("--")) {
      rest.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    if (eq > 0) {
      const key = a.slice(2, eq);
      const val = a.slice(eq + 1);
      opts[key] = BOOLEAN_FLAGS.has(key) ? val !== "false" && val !== "0" : val;
      continue;
    }
    const key = a.slice(2);
    if (BOOLEAN_FLAGS.has(key)) {
      opts[key] = true;
    } else if (i + 1 < argv.length) {
      opts[key] = String(argv[++i]);
    } else {
      opts[key] = true;
    }
  }
  opts._ = rest;
  return opts;
}
