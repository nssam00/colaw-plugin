// Open popupCaseInfo, fill normalized fields, and optionally save [AI초안] when --save is explicitly set.
import { fillCasePopupFields, openCaseInfoPopup, saveCaseDraft } from "../lib/case-runner.mjs";
import { ColawCaseError, output } from "../lib/errors.mjs";
import { guardOfficeIsolation } from "../lib/guard.mjs";
import { runPreflight } from "../lib/preflight.mjs";
import { openColaw, runWithTempPage } from "../lib/ui.mjs";
import { readCaseInput } from "./_input.mjs";

export default async function createTool(args) {
  const raw = await readCaseInput(args);
  const draftPrefixOverride = args["no-draft-prefix"] ? false : undefined;
  const pf = runPreflight(raw, {
    draftPrefixOverride,
    expectedOfficeId: args["office-id"] || "",
    expectedCorpKey: args["corp-key"] || "",
    ledgerPath: args.ledger || "",
  });

  if (!pf.ok) {
    const code = pf.isolationBlocked ? "COLAW_DENIED" : "COLAW_BAD_INPUT";
    output(
      {
        status: "blocked",
        ok: false,
        error: code,
        isolationBlocked: pf.isolationBlocked,
        summary: pf.summary,
        errors: pf.errors,
        warnings: pf.warnings,
      },
      args,
    );
    throw new ColawCaseError(
      code,
      `사건 등록 차단(${pf.errors.length}건): ${pf.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
  }

  const doSave = Boolean(args.save);
  const { task, session } = await openColaw({ takeover: Boolean(args.takeover) });

  if (session.officeId && pf.normalized.officeId) {
    guardOfficeIsolation({
      expectedOfficeId: pf.normalized.officeId,
      actualOfficeId: session.officeId,
      context: "코로 활성 세션",
    });
  }

  if (pf.idempotency.duplicate) {
    output(
      {
        status: "ok",
        mode: doSave ? "reused_existing" : "dry-run-duplicate",
        saved: false,
        duplicate: true,
        action: "reused_existing",
        office: session.office,
        officeId: session.officeId || pf.normalized.officeId,
        user: session.user,
        summary: pf.summary,
        existingRecord: pf.idempotency.existingRecord,
      },
      args,
    );
    return;
  }

  const runResult = await runWithTempPage(
    task,
    async (popupPage) => {
      await openCaseInfoPopup(popupPage, { seq: 0, year: 0 });
      const fillRes = await fillCasePopupFields(popupPage, pf.normalized);
      let saveRes = { saved: false, mode: "dry-run" };
      if (doSave) {
        saveRes = await saveCaseDraft(popupPage, pf.normalized, {
          allowSave: true,
          session,
          ledgerPath: args.ledger || "",
        });
      }
      return { fillRes, saveRes };
    },
    { keepOpen: Boolean(args["keep-open"]) },
  );

  output(
    {
      status: "ok",
      mode: doSave ? "save" : "dry-run",
      office: session.office,
      officeId: session.officeId || pf.normalized.officeId,
      user: session.user,
      summary: pf.summary,
      fillResult: runResult.fillRes,
      saveResult: runResult.saveRes,
      downstreamHandoff: pf.normalized.downstreamHandoff,
    },
    args,
  );
}
