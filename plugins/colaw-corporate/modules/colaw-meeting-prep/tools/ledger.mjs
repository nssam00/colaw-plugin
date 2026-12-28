// Inspect office-isolated meeting-prep ledger records.
import { ColawMeetingPrepError, output } from "../lib/errors.mjs";
import { loadMeetingLedger, resolveStateLedgerPath } from "../lib/state.mjs";

export default async function ledgerTool(args) {
  const officeId = String(args["office-id"] || "").trim();
  if (!officeId) {
    throw new ColawMeetingPrepError("COLAW_BAD_ARG", "원장 조회에는 --office-id 가 필요하다");
  }
  const ledgerPath = resolveStateLedgerPath(officeId, args["state-ledger"] || "");
  const ledger = await loadMeetingLedger(ledgerPath, officeId);
  output(
    {
      officeId: ledger.officeId || officeId,
      ledgerPath,
      count: ledger.records.length,
      records: ledger.records,
    },
    args,
  );
}
