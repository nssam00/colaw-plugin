import { runEFormWizard } from "../lib/eform-runner.mjs";
import { ColawRealEstateError, printJson } from "../lib/errors.mjs";
import { guardEFormAction, guardLiveColawSaveBlocked, guardLoopbackSyntheticUrl, guardNoDraftPrefixBypass } from "../lib/guard.mjs";
import { runRealEstatePreflight } from "../lib/preflight.mjs";
import { extractCommonOptions, loadCombinedInputs } from "./_input.mjs";

export default async function wizardTool(opts = {}, deps = {}) {
  const raw = await loadCombinedInputs(opts);
  const common = extractCommonOptions(opts);

  // 1. Fail-closed hard locks BEFORE opening browser (0 calls guaranteed)
  guardLiveColawSaveBlocked({ allowSave: common.allowSave, save: common.save });
  guardNoDraftPrefixBypass(opts, raw);
  guardEFormAction({ params: opts, allowSave: false });

  // 2. Offline preflight & ledger conflict check BEFORE opening browser (0 calls on conflict)
  await runRealEstatePreflight(raw, { ...common, stateless: common.stateless });

  // 3. Only loopback synthetic mode is allowed in this scope; live colaw is hard blocked
  const syntheticMode = Boolean(deps.syntheticMode || opts["synthetic-mode"]);
  const syntheticBaseUrl = String(deps.syntheticBaseUrl || opts["synthetic-url"] || "").trim();
  if (!syntheticMode) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      "실제 코로 부동산등기 eForm 접속은 이번 범위에서 보류·차단되었다(LIVE_COLAW_ACCESS_BLOCKED). 로컬 루프백 합성 모드만 허용한다.",
      { code: "LIVE_COLAW_ACCESS_BLOCKED" },
    );
  }
  guardLoopbackSyntheticUrl(syntheticBaseUrl, "wizardTool.syntheticBaseUrl");

  if (typeof deps.openColawFn !== "function") {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      "합성 브라우저 어댑터(openColawFn) 없이 실브라우저 기동을 차단한다(LIVE_COLAW_ACCESS_BLOCKED)",
      { code: "LIVE_COLAW_ACCESS_BLOCKED" },
    );
  }

  const { task, session } = await deps.openColawFn();
  if (!session?.officeId || !String(session.officeId).trim()) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      "세션 사무소 식별자(session.officeId) 미확인으로 위저드 실행을 차단한다(SESSION_OFFICE_UNVERIFIED)",
      { code: "SESSION_OFFICE_UNVERIFIED" },
    );
  }

  const executeOnPage = async (popupPage) =>
    runEFormWizard(raw, {
      popupPage,
      allowSave: false,
      save: false,
      noDraftPrefix: false,
      fromStep: typeof opts["from-step"] === "string" ? opts["from-step"] : "",
      toStep: typeof opts["to-step"] === "string" ? opts["to-step"] : "files",
      session,
      ledgerPath: common.ledgerPath,
      syntheticOrigin: syntheticBaseUrl,
      stateless: common.stateless,
      regType: common.regType,
      asOfDate: common.asOfDate,
      expectedOfficeId: common.expectedOfficeId,
      expectedUniqueNumber: common.expectedUniqueNumber,
      expectedCaseRef: common.expectedCaseRef,
      ...(deps.ui ? { ui: deps.ui } : {}),
    });

  let result;
  if (typeof deps.runWithTempPageFn === "function" && typeof deps.openPopupFn === "function") {
    result = await deps.runWithTempPageFn(task, async (tmpPage) => {
      const popup = await deps.openPopupFn(tmpPage, `${syntheticBaseUrl}/eFormManage/popupLinkRegisterType`);
      return executeOnPage(popup);
    });
  } else {
    throw new ColawRealEstateError("COLAW_DENIED", "합성 팝업 어댑터가 제공되지 않았다(LIVE_COLAW_ACCESS_BLOCKED)", {
      code: "LIVE_COLAW_ACCESS_BLOCKED",
    });
  }

  printJson(result);
  return result;
}
