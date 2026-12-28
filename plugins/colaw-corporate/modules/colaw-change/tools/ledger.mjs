// Inspect office-isolated local draft ledger.
import { ColawChangeError, output } from "../lib/errors.mjs";
import { loadLedger, resolveLedgerPath } from "../lib/idempotency.mjs";

export default async function ledgerTool(args) {
  const officeId = String(args["office-id"] || "").trim();
  if (!officeId && !args.ledger) {
    throw new ColawChangeError("COLAW_BAD_ARG", "--office-id <사무소ID> 또는 --ledger <경로> 가 필요하다");
  }
  const ledgerPath = resolveLedgerPath(officeId, args.ledger || "");
  const ledger = await loadLedger(ledgerPath, officeId);
  output(
    {
      status: "ok",
      officeId: ledger.officeId || officeId,
      ledgerPath,
      count: ledger.records.length,
      records: ledger.records,
    },
    args,
  );
}
