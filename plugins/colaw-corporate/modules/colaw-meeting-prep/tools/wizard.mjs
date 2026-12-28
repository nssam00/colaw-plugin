// Validate meeting-prep plan offline BEFORE any browser connection, block live colaw access/save,
// and allow loopback-only synthetic preview with verified session officeId & synthetic checkpoints.
import { ColawMeetingPrepError, output } from "../lib/errors.mjs";
import {
  guardLiveColawSaveBlocked,
  guardLoopbackSyntheticUrl,
  guardNoDraftPrefixBypass,
  guardSessionOfficeVerified,
} from "../lib/guard.mjs";
import { buildMeetingPrepPlan } from "../lib/planner.mjs";
import { runMeetingPrepWizard } from "../lib/wizard-bridge.mjs";
import { readMeetingInputs } from "./_input.mjs";

export default async function wizardTool(args, deps = {}) {
  // 1. Block --save and --no-draft-prefix BEFORE reading inputs or opening any browser
  guardLiveColawSaveBlocked({ allowSave: Boolean(args.save), save: Boolean(args.save) });
  guardNoDraftPrefixBypass(args);

  // 2. Read & validate inputs offline BEFORE any browser connection (0 calls on failure)
  const inputs = await readMeetingInputs(args);
  const plan = await buildMeetingPrepPlan(inputs, {
    expectedOfficeId: args["office-id"] || "",
    expectedCorpKey: args["corp-key"] || "",
    asOfDate: args["as-of"] || "",
    changeLedgerPath: args["change-ledger"] || "",
  });

  if (!plan.readyForChangeDraft) {
    throw new ColawMeetingPrepError(
      "COLAW_BAD_INPUT",
      `안건·의결기관·서류 검증 미충족으로 위저드 실행을 차단한다(blocking=${plan.blockingIssues.length})`,
      { code: "MEETING_PREP_BLOCKED", plan },
    );
  }

  // 3. Scope lock: only local loopback synthetic preview is permitted (blocks live colaw.co.kr access)
  if (deps.syntheticMode !== true || !deps.syntheticBaseUrl) {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      "이번 범위는 로컬 합성 미리보기만 허용하며 실제 코로(colaw.co.kr) 접속을 차단한다(LIVE_COLAW_ACCESS_BLOCKED).",
      { code: "LIVE_COLAW_ACCESS_BLOCKED" },
    );
  }
  const syntheticBaseUrl = guardLoopbackSyntheticUrl(deps.syntheticBaseUrl, "wizardTool.syntheticBaseUrl");

  const { openColawFn, runWithTempPageFn, openPopupFn, ui } = deps;
  if (typeof openColawFn !== "function" || typeof runWithTempPageFn !== "function" || typeof openPopupFn !== "function") {
    throw new ColawMeetingPrepError(
      "COLAW_DENIED",
      "로컬 합성 위저드 러너 의존성이 제공되지 않아 실접속을 차단한다(LIVE_COLAW_ACCESS_BLOCKED).",
      { code: "LIVE_COLAW_ACCESS_BLOCKED" },
    );
  }

  // 4. Verify session officeId BEFORE opening popup or filling any DOM field
  const { task, session } = await openColawFn({ takeover: Boolean(args.takeover) });
  guardSessionOfficeVerified(session, plan.officeId);

  const res = await runWithTempPageFn(
    task,
    async (popupPage) => {
      await openPopupFn(popupPage, { seq: 0, year: 0, baseUrl: syntheticBaseUrl });
      return runMeetingPrepWizard(inputs, {
        popupPage,
        allowSave: false,
        fromStep: args["from-step"] || "",
        toStep: args["to-step"] || "tax",
        session,
        stateLedgerPath: args["state-ledger"] || "",
        changeLedgerPath: args["change-ledger"] || "",
        expectedOfficeId: args["office-id"] || "",
        expectedCorpKey: args["corp-key"] || "",
        asOfDate: args["as-of"] || "",
        syntheticOrigin: syntheticBaseUrl,
        ...(ui ? { ui } : {}),
      });
    },
    { keepOpen: Boolean(args["keep-open"]) },
  );

  output(res, args);
}
