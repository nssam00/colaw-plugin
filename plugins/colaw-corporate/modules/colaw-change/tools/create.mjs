// Open popupChangeRegistFoundation, fill 6 wizard tabs, and optionally save [AI초안] when --save is set (officer_change-only).
import { openChangeRegistPopup, runChangeWizard } from "../lib/change-runner.mjs";
import { ColawChangeError, output } from "../lib/errors.mjs";
import { guardChangeSaveAllowed, guardOfficeIsolation } from "../lib/guard.mjs";
import { openColaw, runWithTempPage } from "../lib/ui.mjs";
import { executePreflightFromArgs, readChangeInputs } from "./_input.mjs";

export default async function createTool(args, deps = {}) {
  const {
    openColawFn = openColaw,
    runWithTempPageFn = runWithTempPage,
    openPopupFn = openChangeRegistPopup,
    runWizardFn = runChangeWizard,
  } = deps;

  const inputs = await readChangeInputs(args);
  const pf = executePreflightFromArgs(inputs, args);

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
    throw new ColawChangeError(
      code,
      `변경등기 초안 차단(${pf.errors.length}건): ${pf.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
  }

  const doSave = Boolean(args.save);
  if (doSave) {
    try {
      guardChangeSaveAllowed(pf.normalized, { allowSave: true });
    } catch (e) {
      output(
        {
          status: "blocked",
          ok: false,
          error: "COLAW_DENIED",
          code: "WEEK9_SAVE_BLOCKED",
          saved: false,
          browserOpened: false,
          summary: pf.summary,
          message: e.message,
        },
        args,
      );
      throw new ColawChangeError("COLAW_DENIED", e.message, {
        alreadyPrinted: true,
        code: "WEEK9_SAVE_BLOCKED",
      });
    }
  }

  const { task, session } = await openColawFn({ takeover: Boolean(args.takeover) });

  if (session.officeId && pf.normalized.officeId) {
    guardOfficeIsolation({
      expectedOfficeId: pf.normalized.officeId,
      actualOfficeId: session.officeId,
      context: "코로 활성 세션",
    });
  }

  if (pf.idempotency.duplicate && !pf.idempotency.existingRecord?.resumeCheckpoint?.nextStep) {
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

  const runResult = await runWithTempPageFn(
    task,
    async (popupPage) => {
      await openPopupFn(popupPage, { seq: 0, year: 0 });
      return runWizardFn(popupPage, pf.normalized, {
        allowSave: doSave,
        fromStep: args["from-step"] || "",
        toStep: args["to-step"] || "tax",
        session,
        ledgerPath: args.ledger || "",
      });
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
      wizardResult: runResult,
      costEstimatePayload: pf.normalized.costEstimatePayload,
      downstreamHandoff: pf.normalized.downstreamHandoff,
    },
    args,
  );
}
