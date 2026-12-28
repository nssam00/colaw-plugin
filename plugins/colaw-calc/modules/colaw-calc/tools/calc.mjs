// Execute quick-expense calculation (Tier-1 preset or Tier-2 generic dynamic) and optional --save [AI초안].
import { ColawCalcError, output } from "../lib/errors.mjs";
import { applyExpenseFields, openExpenseScreen, runExpenseCalculation, saveQuickExpenseDraft } from "../lib/expense-runner.mjs";
import { runPreflight } from "../lib/preflight.mjs";
import { PRESETS } from "../lib/presets.mjs";
import * as ui from "../lib/ui.mjs";

const fs = await import("node:fs/promises");

function buildRawFromArgs(args) {
  const code = String(args.code || "").trim().toUpperCase();
  if (!code) {
    throw new ColawCalcError("COLAW_BAD_ARG", "--input <JSON> 또는 --code <업무코드> 가 필요하다");
  }
  const setObj = { ...(args.set || {}) };
  const isPreset = Boolean(PRESETS[code]);
  return {
    code,
    ...(isPreset ? { input: setObj } : { fields: setObj }),
    ...(args["case-name"] || args["client-name"]
      ? {
          draft: {
            ...(args["case-name"] ? { caseName: args["case-name"] } : {}),
            ...(args["client-name"] ? { clientName: args["client-name"] } : {}),
          },
        }
      : {}),
  };
}

export default async function calcTool(args) {
  let raw;
  if (args.input) {
    try {
      raw = JSON.parse(await fs.readFile(args.input, "utf8"));
    } catch (e) {
      throw new ColawCalcError("COLAW_BAD_INPUT", `입력 JSON 읽기 실패(${args.input}): ${e.message}`);
    }
  } else {
    raw = buildRawFromArgs(args);
  }

  if (args["case-name"] || args["client-name"]) {
    raw.draft = {
      ...(raw.draft || {}),
      ...(args["case-name"] ? { caseName: args["case-name"] } : {}),
      ...(args["client-name"] ? { clientName: args["client-name"] } : {}),
    };
  }

  const draftPrefixOverride = args["no-draft-prefix"] ? false : undefined;
  const pf = runPreflight(raw, { draftPrefixOverride });
  const doSave = Boolean(args.save);

  const { task, session } = await ui.openColaw({ takeover: Boolean(args.takeover) });
  const runResult = await ui.runWithTempPage(
    task,
    async (popupPage) => {
      await openExpenseScreen(popupPage, pf.code);
      await applyExpenseFields(popupPage, pf.fieldOps);
      const calculated = await runExpenseCalculation(popupPage, pf.code);
      let savedInfo = false;
      if (doSave) {
        savedInfo = await saveQuickExpenseDraft(popupPage, pf.draft);
      }
      return { calculated, savedInfo };
    },
    { keepOpen: Boolean(args["keep-open"]) },
  );

  output(
    {
      status: "ok",
      office: session.office,
      user: session.user,
      code: pf.code,
      name: pf.name,
      mode: pf.mode,
      routedFrom: pf.routedFrom,
      colawBugWarnings: pf.colawBugWarnings,
      regions: pf.regions,
      inputs: pf.normalizedInput,
      publicCharges: runResult.calculated.publicCharges,
      remuneration: runResult.calculated.remuneration,
      totals: runResult.calculated.totals,
      basis: runResult.calculated.basis,
      requiredDocs: runResult.calculated.requiredDocs,
      notes: runResult.calculated.notes,
      saved: runResult.savedInfo,
    },
    args,
  );
}
