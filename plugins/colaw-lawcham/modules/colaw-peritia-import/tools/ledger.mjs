// CLI tool: ledger — prints the office-isolated de-identified audit ledger.
import { ColawPeritiaImportError, output } from "../lib/errors.mjs";
import { loadAuditLedger, resolveAuditLedgerPath } from "../lib/state.mjs";

export default async function ledgerTool(args) {
  const officeId = String(args["office-id"] || "").trim();
  if (!officeId) {
    throw new ColawPeritiaImportError("COLAW_BAD_ARG", "--office-id <ID> 옵션이 필요하다");
  }
  const ledgerPath = resolveAuditLedgerPath(officeId, args.ledger);
  const ledger = await loadAuditLedger(ledgerPath, officeId);
  output(
    {
      plugin: "colaw-peritia-import",
      command: "ledger",
      officeId: ledger.officeId,
      entryCount: ledger.entries.length,
      entries: ledger.entries,
    },
    args,
  );
}
