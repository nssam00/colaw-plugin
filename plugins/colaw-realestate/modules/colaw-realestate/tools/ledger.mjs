import { ColawRealEstateError, printJson } from "../lib/errors.mjs";
import { loadLedger, resolveLedgerPath } from "../lib/idempotency.mjs";

export default async function ledgerTool(opts = {}) {
  const officeId = typeof opts["office-id"] === "string" ? opts["office-id"].trim() : "";
  if (!officeId) {
    throw new ColawRealEstateError("COLAW_BAD_ARG", "--office-id <ID> 가 필요하다");
  }
  const ledgerPath = resolveLedgerPath(officeId, typeof opts.ledger === "string" ? opts.ledger : "");
  const ledger = await loadLedger(ledgerPath, officeId);
  const summary = {
    officeId,
    ledgerPath,
    count: ledger.records.length,
    records: ledger.records,
  };
  if (opts.md) {
    const lines = [
      `# 로컬 초안 원장 (${officeId})`,
      "",
      `- **경로**: \`${ledgerPath}\``,
      `- **건수**: ${summary.count}`,
      "",
    ];
    for (const r of ledger.records) {
      if (r.regType === "ownership_transfer_sale") {
        lines.push(
          `- \`${r.idempotencyKey}\` | [매매/${r.colawCalcCode || "F1015"}] ${r.draftTitle} | ${(Number(r.salePrice) || 0).toLocaleString("en-US")}원 | 지분 ${r.transferShare || "1/1"} | \`${r.status}\` | 실저장=false`,
        );
      } else if (r.regType === "mortgage_setup") {
        lines.push(
          `- \`${r.idempotencyKey}\` | [설정/${r.colawCalcCode || "F2001"}] ${r.draftTitle} | ${(Number(r.maxClaimAmount) || 0).toLocaleString("en-US")}원 | \`${r.status}\` | 실저장=false`,
        );
      } else {
        lines.push(
          `- \`${r.idempotencyKey}\` | [말소/${r.colawCalcCode || "F2007"}] ${r.draftTitle} | 순위 ${(r.targetRanks || []).join(",")} | \`${r.status}\` | 실저장=false`,
        );
      }
    }
    process.stdout.write(`${lines.join("\n")}\n`);
  } else {
    printJson(summary);
  }
  return summary;
}
