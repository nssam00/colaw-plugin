// Run steps 1-6 of corporation establishment draft creation and inspect print list.
import { ColawEstablishError, output } from "../lib/errors.mjs";
import { reTokenizeObject, resolveInputWithPii } from "../lib/pii.mjs";
import { runPreflight } from "../lib/preflight.mjs";
import { validateAndNormalizeInput } from "../lib/schema.mjs";
import { openEstablishPopup, STEP_HANDLERS, STEP_ORDER, verifyPrintList } from "../lib/steps.mjs";
import * as ui from "../lib/ui.mjs";

const fs = await import("node:fs/promises");

export default async function createTool(args) {
  if (!args.input) {
    throw new ColawEstablishError("COLAW_BAD_ARG", "--input <JSON 경로> 가 필요하다");
  }

  let raw;
  try {
    raw = JSON.parse(await fs.readFile(args.input, "utf8"));
  } catch (e) {
    throw new ColawEstablishError("COLAW_BAD_INPUT", `입력 JSON 읽기 실패(${args.input}): ${e.message}`);
  }

  const pii = resolveInputWithPii(raw, args);
  const draftPrefixOverride = args["no-draft-prefix"] ? false : undefined;
  let data;
  let preflightSummary = null;
  if (args.preflight) {
    const pf = runPreflight(pii.resolvedRaw, { draftPrefixOverride });
    if (!pf.ok) {
      const blockedPayload = {
        status: "blocked",
        ok: false,
        error: "COLAW_BAD_INPUT",
        ...(pii.hasTokens && pii.sessionId ? { piiSession: pii.sessionId } : {}),
        summary: pf.summary,
        errors: pf.errors,
        warnings: pf.warnings,
        fixes: pf.fixes,
        taxAssessment: pf.taxAssessment,
        guidance: pf.guidance,
      };
      output(
        pii.hasTokens ? reTokenizeObject(blockedPayload, pii.tokenMap, { originalInput: raw }) : blockedPayload,
        args,
      );
      throw new ColawEstablishError(
        "COLAW_BAD_INPUT",
        `사전 검증 실패(${pf.errors.length}건): ${pf.errors.map((e) => e.code).join(", ")}`,
        { alreadyPrinted: true },
      );
    }
    data = pf.normalized;
    preflightSummary = {
      summary: pf.summary,
      warnings: pf.warnings,
      fixes: pf.fixes,
      taxAssessment: pf.taxAssessment,
    };
  } else {
    data = validateAndNormalizeInput(pii.resolvedRaw, { draftPrefixOverride });
  }

  const fromStep = args.from || STEP_ORDER[0];
  const toStep = args.to || STEP_ORDER[STEP_ORDER.length - 1];
  const fromIdx = STEP_ORDER.indexOf(fromStep);
  const toIdx = STEP_ORDER.indexOf(toStep);
  if (fromIdx === -1) {
    throw new ColawEstablishError("COLAW_BAD_ARG", `알 수 없는 --from 단계: ${fromStep} (${STEP_ORDER.join(", ")})`);
  }
  if (toIdx === -1 || toIdx < fromIdx) {
    throw new ColawEstablishError("COLAW_BAD_ARG", `올바르지 않은 --to 단계: ${toStep}`);
  }

  const seq = args.seq ? Number(args.seq) : 0;
  const year = args.year ? Number(args.year) : 0;
  if (fromIdx > 0 && !(seq > 0)) {
    throw new ColawEstablishError("COLAW_BAD_ARG", `--from ${fromStep} 으로 재개하려면 --seq <casebasicsseq> 가 필요하다`);
  }

  const selectedSteps = STEP_ORDER.slice(fromIdx, toIdx + 1);
  const { task, page, session } = await ui.openColaw({ takeover: Boolean(args.takeover) });
  const popupPage = await openEstablishPopup(page, task, { seq, year }, ui);

  const stepResults = {};
  let ids = {
    casebasicsseq: seq ? String(seq) : "",
    diaryyear: year ? String(year) : "",
    establishfoundationseq: "",
  };

  try {
    for (const step of selectedSteps) {
      const handler = STEP_HANDLERS[step];
      const res = await handler(popupPage, data, ui);
      stepResults[step] = res;
      if (step === "foundation") {
        ids = {
          casebasicsseq: res.casebasicsseq,
          diaryyear: res.diaryyear,
          establishfoundationseq: res.establishfoundationseq,
        };
      }
    }

    let documents = null;
    if (toStep === "tax") {
      documents = await verifyPrintList(popupPage, ui);
    }

    const okPayload = {
      status: "ok",
      ...(pii.hasTokens && pii.sessionId ? { piiSession: pii.sessionId } : {}),
      office: session.office,
      user: session.user,
      draftPrefix: data.draftPrefix,
      corporationName: data.foundation.corporationName,
      ids,
      ...(preflightSummary ? { preflight: preflightSummary } : {}),
      steps: stepResults,
      ...(documents ? { documents } : {}),
    };
    output(
      pii.hasTokens ? reTokenizeObject(okPayload, pii.tokenMap, { originalInput: raw }) : okPayload,
      args,
    );
  } finally {
    if (!args["keep-open"]) {
      await popupPage.close().catch(() => {});
    }
  }
}
