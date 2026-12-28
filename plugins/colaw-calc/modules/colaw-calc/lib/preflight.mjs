// Offline preflight pipeline: catalog lookup, §8.3 bug routing/warnings, region tax/bond assessment, and draft prefixing.
import { checkCriticalHousingBug, getBugWarnings } from "./bugs.mjs";
import { getCatalogEntry } from "./catalog.mjs";
import { ColawCalcError } from "./errors.mjs";
import { PRESETS } from "./presets.mjs";
import { assessAllRegions } from "./region.mjs";

export const DRAFT_PREFIX = "[AI초안]";

export function applyDraftPrefix(value, enabled, fallback = "") {
  const base = String(value ?? "").trim() || fallback;
  if (!base) return "";
  if (!enabled) return base;
  return base.startsWith(DRAFT_PREFIX) ? base : `${DRAFT_PREFIX} ${base}`;
}

function normalizeGenericFields(fields) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw new ColawCalcError("COLAW_BAD_INPUT", "범용 계산 모드에서는 fields 객체(또는 --set key=value)가 필요하다");
  }
  const ops = [];
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    const key = String(k).trim();
    if (!key) continue;
    if (typeof v === "boolean") {
      ops.push({ kind: "auto", key, value: v });
    } else {
      ops.push({ kind: "auto", key, value: String(v) });
    }
  }
  return ops;
}

export function runPreflight(raw, { draftPrefixOverride = undefined, autoRoute = true } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new ColawCalcError("COLAW_BAD_INPUT", "입력은 JSON 객체여야 한다");
  }

  let code = String(raw.code || "").trim().toUpperCase();
  if (!code) {
    throw new ColawCalcError("COLAW_BAD_INPUT", "업무 코드(code)가 필요하다 (예: F1015, G1002, I1001)");
  }

  let entry = getCatalogEntry(code);
  if (!entry) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `카탈로그에 없는 업무 코드다: ${code}`);
  }

  const rawInput = raw.input && typeof raw.input === "object" ? { ...raw.input } : { ...raw };
  delete rawInput.code;
  delete rawInput.input;
  delete rawInput.fields;
  delete rawInput.draft;
  delete rawInput.draftPrefix;

  const rawFields = raw.fields && typeof raw.fields === "object" ? { ...raw.fields } : null;
  const draftPrefix = draftPrefixOverride !== undefined ? Boolean(draftPrefixOverride) : raw.draftPrefix !== false;

  const bugCheck = checkCriticalHousingBug(code, rawInput, rawFields || {});
  let routedFrom = null;
  if (bugCheck.hasBug) {
    if (autoRoute && !rawFields && PRESETS[bugCheck.targetCode]) {
      routedFrom = {
        fromCode: bugCheck.fromCode,
        toCode: bugCheck.targetCode,
        toName: bugCheck.targetName,
        reason: bugCheck.reason,
      };
      code = bugCheck.targetCode;
      entry = getCatalogEntry(code);
      if (rawInput.salePrice === undefined && rawInput.매매대금 !== undefined) {
        rawInput.salePrice = rawInput.매매대금;
      }
      if (rawInput.officialPrice === undefined && rawInput.buildingOfficialPrice !== undefined) {
        rawInput.officialPrice = rawInput.buildingOfficialPrice;
      }
      if (rawInput.parcelCount === undefined && rawInput.buildingCount !== undefined) {
        rawInput.parcelCount = rawInput.buildingCount;
      }
    } else {
      throw new ColawCalcError(
        "COLAW_BAD_INPUT",
        `${bugCheck.reason} 전용 화면 ${bugCheck.targetCode}(${bugCheck.targetName})을 사용하세요.`,
      );
    }
  }

  const address = String(rawInput.address ?? rawInput.newAddress ?? rawInput.주소 ?? "").trim();
  const regions = address || rawInput.sido || rawInput.gugun
    ? assessAllRegions({
        address,
        sido: rawInput.sido || "",
        gugun: rawInput.gugun || "",
        sigungu: rawInput.sigungu || "",
      })
    : null;

  const oldAddress = String(rawInput.oldAddress ?? rawInput.구본점주소 ?? "").trim();
  const oldRegions = oldAddress ? assessAllRegions({ address: oldAddress }) : null;

  const usePreset = Boolean(PRESETS[code]) && !rawFields;
  let normalizedInput = null;
  let fieldOps = [];
  if (usePreset) {
    normalizedInput = PRESETS[code].normalize(rawInput, regions, { oldRegions });
    fieldOps = PRESETS[code].toDomFields(normalizedInput);
  } else if (rawFields) {
    normalizedInput = rawFields;
    fieldOps = normalizeGenericFields(rawFields);
  } else {
    throw new ColawCalcError(
      "COLAW_BAD_INPUT",
      `${code}(${entry.name})는 범용 동적 모드 대상이다. inspect --code ${code} 로 컨트롤을 확인한 뒤 fields(또는 --set key=value)를 제공하세요.`,
    );
  }

  const draftIn = raw.draft && typeof raw.draft === "object" ? raw.draft : {};
  const draft = {
    caseName: applyDraftPrefix(draftIn.caseName ?? raw.caseName ?? entry.name, draftPrefix, entry.name),
    clientName: applyDraftPrefix(draftIn.clientName ?? raw.clientName ?? "", draftPrefix, "빠른비용"),
    otherName: String(draftIn.otherName ?? raw.otherName ?? "").trim(),
    propertyMark: String(draftIn.propertyMark ?? raw.propertyMark ?? address).trim(),
    courtOrOffice: String(draftIn.courtOrOffice ?? raw.courtOrOffice ?? "").trim(),
  };

  const warnings = getBugWarnings(code);

  return {
    ok: true,
    code,
    baseCode: entry.baseCode,
    subCode: entry.subCode,
    firstCategory: entry.firstCategory,
    name: entry.name,
    tab: entry.tab,
    category: entry.category,
    mode: usePreset ? "preset" : "generic",
    draftPrefix,
    draft,
    routedFrom,
    regions,
    oldRegions,
    normalizedInput,
    fieldOps,
    colawBugWarnings: warnings,
  };
}

export function validateInput(raw, opts = {}) {
  return runPreflight(raw, opts);
}
