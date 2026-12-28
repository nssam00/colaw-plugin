// CLI tool: standalone — verifies CoLaw works cleanly without Peritia.
import { collectVaultSecrets, ColawPeritiaImportError, output } from "../lib/errors.mjs";
import { runStandaloneCoLawFlow } from "../lib/reconciler.mjs";
import { readLocalJson, writeSafeJsonOutput } from "./_input.mjs";

export default async function standaloneTool(args) {
  if (!args["local-case"]) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", "--local-case <json> 경로가 필요하다");
  }
  const localCase = await readLocalJson(args["local-case"], "로컬 사건 JSON");
  const vaultSecrets = collectVaultSecrets(localCase.localVault);
  const result = await runStandaloneCoLawFlow({
    localCase,
    options: { asOfDate: args["as-of"] || "" },
  });
  if (args.output) {
    await writeSafeJsonOutput(args.output, result, vaultSecrets);
  }
  output(result, args, { vaultSecrets });
}
