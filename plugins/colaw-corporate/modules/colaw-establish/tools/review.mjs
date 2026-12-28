// Offline / loopback-synthetic promoter-incorporation draft pack review CLI tool.
// Never opens ego-browser, never connects to live colaw.co.kr, and never saves/prints/deletes/submits.
import fsp from "node:fs/promises";
import path from "node:path";
import {
  guardReviewRequest,
  guardSyntheticLoopbackUrl,
  reviewEstablishDraft,
} from "../lib/draft-review.mjs";
import { ColawEstablishError, mask, output } from "../lib/errors.mjs";
import { reTokenizeObject, resolveInputWithPii } from "../lib/pii.mjs";
import {
  assertNoSymlinkPath,
  normalizeFirmKey,
  recordReviewRun,
  writePrivateLocalFile,
} from "../lib/review-ledger.mjs";

async function loadJsonNoSymlink(filePath, label) {
  const resolved = path.resolve(String(filePath || ""));
  await assertNoSymlinkPath(resolved, { label });
  try {
    const text = await fsp.readFile(resolved, "utf8");
    return JSON.parse(text);
  } catch (e) {
    throw new ColawEstablishError("COLAW_BAD_INPUT", `${label} JSON 읽기 실패(${resolved}): ${e.message}`);
  }
}

async function fetchSyntheticSnapshot(syntheticUrl) {
  const parsed = guardSyntheticLoopbackUrl(syntheticUrl);
  const targetUrl =
    parsed.pathname === "/" || parsed.pathname === ""
      ? new URL(`/establishManage/syntheticReviewSnapshot${parsed.search}`, parsed.origin)
      : parsed;

  guardSyntheticLoopbackUrl(targetUrl.toString());

  let res;
  try {
    res = await fetch(targetUrl.toString(), {
      method: "GET",
      redirect: "error",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
  } catch (e) {
    throw new ColawEstablishError("COLAW_ERROR", `로컬 합성 서버 조회 실패: ${e.message}`);
  }

  if (res.status === 403 || res.status === 405) {
    throw new ColawEstablishError("COLAW_DENIED", `로컬 합성 서버가 요청을 차단함(HTTP ${res.status})`);
  }
  if (!res.ok) {
    throw new ColawEstablishError("COLAW_ERROR", `로컬 합성 서버 HTTP 오류(${res.status})`);
  }
  try {
    return await res.json();
  } catch (e) {
    throw new ColawEstablishError("COLAW_BAD_INPUT", `로컬 합성 스냅샷 JSON 파싱 실패: ${e.message}`);
  }
}

export default async function reviewTool(args) {
  // Block forbidden flags before touching disk or network.
  guardReviewRequest({}, args);

  if (!args.input) {
    throw new ColawEstablishError("COLAW_BAD_ARG", "--input <JSON 경로> 가 필요하다");
  }

  const raw = await loadJsonNoSymlink(args.input, "입력");
  guardReviewRequest(raw, args);

  let syntheticSnapshot = null;
  if (args["synthetic-url"]) {
    syntheticSnapshot = await fetchSyntheticSnapshot(args["synthetic-url"]);
  }

  const externalSnapshots = [];
  if (args.snapshot) {
    const snapRaw = await loadJsonNoSymlink(args.snapshot, "스냅샷");
    if (Array.isArray(snapRaw)) externalSnapshots.push(...snapRaw);
    else if (snapRaw && typeof snapRaw === "object") externalSnapshots.push(snapRaw);
  }

  const pii = resolveInputWithPii(raw, args);
  const result = reviewEstablishDraft(pii.resolvedRaw, {
    args,
    allowPlaceholderPii: Boolean(args["allow-placeholder-pii"]),
    syntheticSnapshot,
    externalSnapshots,
  });

  if (!result.ok) {
    const safeBlocked = pii.hasTokens
      ? reTokenizeObject(result, pii.tokenMap, { originalInput: raw })
      : result;
    output(safeBlocked, args);
    throw new ColawEstablishError(
      "COLAW_BAD_INPUT",
      `발기설립 초안 검토 차단(${result.errors.length}건): ${result.errors.map((e) => e.code).join(", ")}`,
      { alreadyPrinted: true },
    );
  }

  const fsDoc = result.documentPack.foundationSummary;
  const irDoc = result.documentPack.investigationReport;
  const pmDoc = result.documentPack.promotersMeetingMinutes;
  const bmDoc = result.documentPack.inauguralBoardMinutes;

  const ledgerResult = await recordReviewRun(
    args.ledger || "",
    {
      idempotencyKey: result.idempotencyKey,
      officeId: result.scope.officeId,
      officeName: result.scope.officeName,
      corpId: result.scope.corpId,
      caseRef: result.scope.caseRef,
      normalizedFirmKey: normalizeFirmKey(fsDoc.firmName),
      corporationName: fsDoc.corporationName,
      packFingerprint: result.packFingerprint,
      capitalTotal: fsDoc.capitalTotal,
      totalIssuedShares: fsDoc.totalIssuedShares,
      totalTax: result.taxEstimate.totalTax,
      heavyTax: result.taxEstimate.heavyTaxApplied,
      paymentCompleteDate: irDoc.paymentCompleteDate,
      generalMeetingDate: pmDoc.meetingDate,
      boardMeetingDate: bmDoc.applicable ? bmDoc.meetingDate : "",
      documentCount: result.summary.documentCount,
    },
    { expectedOfficeId: result.scope.officeId },
  );

  const enriched = {
    ...result,
    ...(pii.hasTokens && pii.sessionId ? { piiSession: pii.sessionId } : {}),
    ledger: ledgerResult,
  };

  const safePayload = mask(
    pii.hasTokens
      ? reTokenizeObject(enriched, pii.tokenMap, { originalInput: raw })
      : enriched,
  );

  let outputFile = null;
  if (args.output) {
    outputFile = await writePrivateLocalFile(
      args.output,
      `${JSON.stringify(safePayload, null, 2)}\n`,
      { label: "검토 출력" },
    );
  }

  output(
    outputFile ? { ...safePayload, outputFile } : safePayload,
    args,
  );
}
