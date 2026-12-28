// colaw-corp-compare preflight — offline isolation, source presence, and selection readiness check.
import { selectCorporation } from "../lib/corp-selector.mjs";
import { output } from "../lib/errors.mjs";
import { buildCompareOptions, loadBundle, writeMaskedJson } from "./_input.mjs";

export default async function runPreflight(args) {
  const bundle = await loadBundle(args);
  const opts = buildCompareOptions(args);
  const selection = selectCorporation(bundle, { ...opts, strict: false });
  const sourcesPresent = {
    colaw: Boolean(bundle.colaw),
    registry: Boolean(bundle.registry),
    officers: Boolean(bundle.officers),
    shareholders: Boolean(bundle.shareholders && bundle.shareholders.verifiedOriginal !== false),
    articles: Boolean(bundle.articles && bundle.articles.verifiedOriginal !== false),
    proposedChanges: Boolean(bundle.proposedChanges),
  };
  const missingOriginals = [];
  if (!sourcesPresent.registry) missingOriginals.push("registry(법인등기부 원본)");
  if (!sourcesPresent.shareholders) missingOriginals.push("shareholders(주주명부 원본 — 미제출 시 사용자 확인으로 남김)");
  if (!sourcesPresent.articles) missingOriginals.push("articles(정관 원본 — 미제출 시 사용자 확인으로 남김)");

  const result = {
    ready: selection.status === "SINGLE_SELECTED",
    selectionStatus: selection.status,
    officeId: selection.officeId,
    selected: selection.selected,
    otherCorporationsInOffice: selection.otherCorporationsInOffice,
    sourcesPresent,
    missingOriginals,
    readOnly: true,
    caseCreationRequired: false,
    ...(selection.message ? { message: selection.message } : {}),
  };
  if (args.output) await writeMaskedJson(args.output, result);
  output(result, args);
}
