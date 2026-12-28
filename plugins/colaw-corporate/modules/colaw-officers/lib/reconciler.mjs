// Officer expiry reconciliation engine: colaw clientBoardMembersList vs colaw-registry v1.0.0 corporate JSON.
import { createHash } from "node:crypto";
import { ColawOfficersError } from "./errors.mjs";
import {
  assessFineRisk,
  calculateRegistrationDeadline,
  calculateStatutoryExpiry,
  classifyExpiryBucket,
  deriveChangeMetadata,
  diffDaysIso,
  normalizeDateIso,
} from "./legal-rules.mjs";

const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");

export const SCHEMA_VERSION = "1.0.0";
export const DEFAULT_STATE_DIR = path.join(os.homedir(), ".local/state/orbit/colaw-officers");

const BUCKET_PRIORITY = {
  expired: 1,
  due_this_month: 2,
  due_30d: 3,
  missing_data: 4,
  due_60d: 5,
  due_90d: 6,
  normal: 7,
  inactive: 8,
};

const SEVERITY_ORDER = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

export function normalizeCorpRegNo(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length !== 13) return null;
  return `${digits.slice(0, 6)}-${digits.slice(6)}`;
}

export function normalizeCompanyName(raw) {
  return String(raw || "")
    .replace(/주식회사|\(주\)|㈜|유한회사|\(유\)|합명회사|합자회사/g, "")
    .replace(/\s+/g, "")
    .trim()
    .toLowerCase();
}

export function makeCorpKey({ corpKey = null, corpRegNo = null, companyName = null } = {}) {
  if (corpKey && String(corpKey).trim()) return String(corpKey).trim();
  const normReg = normalizeCorpRegNo(corpRegNo);
  if (normReg) return `corp:${normReg.replace("-", "")}`;
  const normName = normalizeCompanyName(companyName);
  if (normName) return `corp-name:${normName}`;
  return null;
}

export function normalizePosition(raw) {
  const s = String(raw || "").replace(/\s+/g, "").trim();
  if (!s) return "이사";
  if (/공동대표/.test(s)) return "공동대표이사";
  if (/대표이사|대표/.test(s)) return "대표이사";
  if (/사내이사/.test(s)) return "사내이사";
  if (/사외이사/.test(s)) return "사외이사";
  if (/기타비상무/.test(s)) return "기타비상무이사";
  if (/감사/.test(s) && !/감사위원/.test(s)) return "감사";
  if (/청산인/.test(s)) return "청산인";
  if (/이사/.test(s)) return "이사";
  return s;
}

function normalizeName(raw) {
  return String(raw || "").replace(/\s+/g, "").trim();
}

function officerMatchKey(name, position) {
  return `${normalizeName(name)}::${normalizePosition(position)}`;
}

function extractColawInput(colawInput) {
  if (!colawInput) {
    return { officeId: null, corpKey: null, corpRegNo: null, companyName: null, records: [] };
  }
  if (Array.isArray(colawInput)) {
    return { officeId: null, corpKey: null, corpRegNo: null, companyName: null, records: colawInput };
  }
  const records = Array.isArray(colawInput.records)
    ? colawInput.records
    : Array.isArray(colawInput.rows)
      ? colawInput.rows
      : Array.isArray(colawInput.officers)
        ? colawInput.officers
        : [];
  return {
    officeId: colawInput.officeId || null,
    corpKey: colawInput.corpKey || null,
    corpRegNo: normalizeCorpRegNo(colawInput.corpRegNo || colawInput.corporateRegistrationNumber),
    companyName: colawInput.companyName || colawInput.sangho || null,
    records,
  };
}

function extractRegistryInput(registryInput, asOfDate) {
  if (!registryInput || typeof registryInput !== "object") {
    return { present: false, officeId: null, corpKey: null, corpRegNo: null, companyName: null, capital: null, issuedAt: null, officers: [], sourceMode: "none" };
  }

  // Case 1: full colaw-registry v1.0.0 corporate JSON
  if (registryInput.company || Array.isArray(registryInput.officers)) {
    const corpRegNo = normalizeCorpRegNo(
      registryInput.meta?.corpRegNo ||
        registryInput.downstreamHints?.week4_officerExpiry?.corpRegNo ||
        registryInput.corpRegNo,
    );
    const companyName =
      registryInput.company?.name ||
      registryInput.downstreamHints?.week4_officerExpiry?.companyName ||
      registryInput.companyName ||
      null;
    const rawOfficers = Array.isArray(registryInput.officers) ? registryInput.officers : [];
    const officers = rawOfficers.map((o) => ({
      officeId: o.officeId || registryInput.officeId || null,
      name: String(o.name || "").trim(),
      position: normalizePosition(o.position),
      appointedDate: normalizeDateIso(o.appointedDate),
      reappointedDate: normalizeDateIso(o.reappointedDate),
      resignedDate: normalizeDateIso(o.resignedDate),
      active: o.active !== false && !o.resignedDate,
      estimatedExpiryDate: normalizeDateIso(o.estimatedExpiryDate),
      expiryStatus: o.expiryStatus || null,
      source: "registry",
    }));
    return {
      present: true,
      officeId: registryInput.officeId || null,
      corpKey: registryInput.corpKey || makeCorpKey({ corpRegNo, companyName }),
      corpRegNo,
      companyName,
      capital: registryInput.company?.capital ?? registryInput.downstreamHints?.week7_officerChange?.capital ?? null,
      issuedAt: normalizeDateIso(registryInput.meta?.issuedAt || registryInput.analyzedAsOf),
      officers,
      sourceMode: "colaw_registry_full",
    };
  }

  // Case 2: colaw-registry downstreamHints.week4_officerExpiry (nested or direct)
  const hint = registryInput.downstreamHints?.week4_officerExpiry || registryInput.week4_officerExpiry || registryInput;
  const week7 = registryInput.downstreamHints?.week7_officerChange || registryInput.week7_officerChange || null;
  if (hint && (Array.isArray(hint.targets) || Array.isArray(week7?.activeOfficers))) {
    const corpRegNo = normalizeCorpRegNo(hint.corpRegNo || week7?.corpRegNo);
    const companyName = hint.companyName || week7?.companyName || null;
    const mergedMap = new Map();

    for (const o of week7?.activeOfficers || []) {
      const key = officerMatchKey(o.name, o.position);
      mergedMap.set(key, {
        officeId: registryInput.officeId || null,
        name: String(o.name || "").trim(),
        position: normalizePosition(o.position),
        appointedDate: normalizeDateIso(o.appointedDate),
        reappointedDate: normalizeDateIso(o.reappointedDate),
        resignedDate: null,
        active: true,
        estimatedExpiryDate: normalizeDateIso(o.estimatedExpiryDate),
        expiryStatus: null,
        source: "registry_hint",
      });
    }

    for (const t of hint.targets || []) {
      const key = officerMatchKey(t.name, t.position);
      const prev = mergedMap.get(key) || {};
      mergedMap.set(key, {
        officeId: registryInput.officeId || null,
        name: String(t.name || prev.name || "").trim(),
        position: normalizePosition(t.position || prev.position),
        appointedDate: prev.appointedDate || null,
        reappointedDate: prev.reappointedDate || null,
        resignedDate: null,
        active: t.expiryStatus !== "inactive",
        estimatedExpiryDate: normalizeDateIso(t.estimatedExpiryDate) || prev.estimatedExpiryDate || null,
        expiryStatus: t.expiryStatus || null,
        source: "registry_hint",
      });
    }

    return {
      present: true,
      officeId: registryInput.officeId || null,
      corpKey: registryInput.corpKey || makeCorpKey({ corpRegNo, companyName }),
      corpRegNo,
      companyName,
      capital: week7?.capital ?? null,
      issuedAt: normalizeDateIso(registryInput.analyzedAsOf || asOfDate),
      officers: [...mergedMap.values()],
      sourceMode: "colaw_registry_hints",
    };
  }

  return { present: false, officeId: null, corpKey: null, corpRegNo: null, companyName: null, capital: null, issuedAt: null, officers: [], sourceMode: "none" };
}

function recordBelongsToTarget(rec, target) {
  const recReg = normalizeCorpRegNo(rec.corpRegNo || rec.corporateRegistrationNumber);
  const recKey = makeCorpKey({ corpKey: rec.corpKey, corpRegNo: recReg, companyName: rec.companyName });
  if (!recKey && !recReg && !rec.companyName) return true; // Inherit target when row omits company columns in single-corp payload

  if (target.corpKey && recKey) {
    if (target.corpKey.startsWith("corp:") && recKey.startsWith("corp:")) {
      return target.corpKey === recKey;
    }
  }
  if (target.corpRegNo && recReg) {
    return target.corpRegNo === recReg;
  }
  if (target.companyName && rec.companyName) {
    return normalizeCompanyName(target.companyName) === normalizeCompanyName(rec.companyName);
  }
  if (target.corpKey && recKey) {
    return target.corpKey === recKey;
  }
  return true;
}

export function computeIdempotencyKey({ officeId, corpKey, asOfDate, targetMonth, officers }) {
  const canonical = {
    officeId,
    corpKey,
    asOfDate,
    targetMonth,
    officers: officers
      .map((o) => ({
        name: o.name,
        position: o.position,
        effectiveExpiryDate: o.effectiveExpiryDate || null,
        expiryBucket: o.expiryBucket,
        active: Boolean(o.active),
        conflicts: [...(o.conflicts || []).map((c) => c.code)].sort(),
      }))
      .sort((a, b) => `${a.name}:${a.position}`.localeCompare(`${b.name}:${b.position}`, "ko")),
  };
  const digest = createHash("sha256").update(JSON.stringify(canonical)).digest("hex").slice(0, 24);
  return `off_${digest}`;
}

async function applyDeduplicationState({
  idempotencyKey,
  officeId,
  corpKey,
  asOfDate,
  targetMonth,
  stateless = false,
  stateDir = DEFAULT_STATE_DIR,
  nowFn = () => new Date().toISOString(),
}) {
  const nowIso = nowFn();
  if (stateless) {
    return {
      idempotencyKey,
      isDuplicateRun: false,
      status: "stateless",
      documentVersion: 1,
      runId: `run_${idempotencyKey.slice(4, 16)}`,
      firstRunAt: nowIso,
      lastRunAt: nowIso,
      runCount: 1,
      duplicateNoticeSuppressed: false,
    };
  }

  const runsFile = path.join(stateDir, "runs.json");
  await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
  let store = { runs: {} };
  try {
    const raw = await fs.readFile(runsFile, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.runs === "object") store = parsed;
  } catch {}

  const existing = store.runs[idempotencyKey];
  if (existing) {
    existing.runCount = (existing.runCount || 1) + 1;
    existing.lastRunAt = nowIso;
    await fs.writeFile(runsFile, JSON.stringify(store, null, 2), { mode: 0o600 });
    return {
      idempotencyKey,
      isDuplicateRun: true,
      status: "reused_existing",
      documentVersion: existing.documentVersion || 1,
      runId: existing.runId,
      firstRunAt: existing.firstRunAt,
      lastRunAt: existing.lastRunAt,
      runCount: existing.runCount,
      duplicateNoticeSuppressed: true,
    };
  }

  const scopeEntries = Object.values(store.runs).filter(
    (r) => r.officeId === officeId && r.corpKey === corpKey && r.asOfDate === asOfDate && r.targetMonth === targetMonth,
  );
  const maxVersion = scopeEntries.reduce((m, r) => Math.max(m, r.documentVersion || 1), 0);
  const documentVersion = maxVersion + 1;
  const previous = scopeEntries.sort((a, b) => (b.documentVersion || 0) - (a.documentVersion || 0))[0];

  const runId = `run_${idempotencyKey.slice(4, 14)}_v${documentVersion}`;
  store.runs[idempotencyKey] = {
    runId,
    idempotencyKey,
    officeId,
    corpKey,
    asOfDate,
    targetMonth,
    documentVersion,
    firstRunAt: nowIso,
    lastRunAt: nowIso,
    runCount: 1,
  };
  await fs.writeFile(runsFile, JSON.stringify(store, null, 2), { mode: 0o600 });

  return {
    idempotencyKey,
    isDuplicateRun: false,
    status: documentVersion > 1 ? "superseded_new_version" : "created",
    documentVersion,
    ...(previous ? { previousIdempotencyKey: previous.idempotencyKey } : {}),
    runId,
    firstRunAt: nowIso,
    lastRunAt: nowIso,
    runCount: 1,
    duplicateNoticeSuppressed: false,
  };
}

function buildFinalOfficerState(entry, { asOfDate, targetMonth, hasBoardOfDirectors }) {
  const effectiveExpiry = entry.effectiveExpiryDate;
  const expiryBucket = classifyExpiryBucket({
    expiryDate: effectiveExpiry,
    asOfDate,
    targetMonth,
    active: entry.active,
  });
  const daysUntilExpiry = entry.active && effectiveExpiry ? diffDaysIso(asOfDate, effectiveExpiry) : null;
  const registrationDeadline = entry.active && effectiveExpiry ? calculateRegistrationDeadline(effectiveExpiry) : null;
  const daysUntilRegistrationDeadline = registrationDeadline ? diffDaysIso(asOfDate, registrationDeadline) : null;
  const overdueDays = daysUntilRegistrationDeadline !== null && daysUntilRegistrationDeadline < 0
    ? Math.abs(daysUntilRegistrationDeadline)
    : 0;

  const fineRisk = entry.active
    ? assessFineRisk({
        bucket: expiryBucket,
        daysUntilExpiry,
        daysUntilRegistrationDeadline,
        overdueDays,
        conflicts: entry.conflicts,
      })
    : {
        level: "none",
        statutoryMaxFineKrw: 5000000,
        overdueDays: 0,
        daysUntilRegistrationDeadline: null,
        legalBasis: "상법 제635조 제1항 제1호",
        reason: entry.cancelledReintroduced
          ? "등기부상 말소·퇴임 임원 — 코로 목록 정리 대상(안내·중임 대상 제외)"
          : "현행 임원 아님",
      };

  const changeMeta = deriveChangeMetadata({
    position: entry.position,
    bucket: expiryBucket,
    conflicts: entry.conflicts,
    hasBoardOfDirectors,
  });

  return {
    ...entry,
    expiryBucket,
    daysUntilExpiry,
    registrationDeadline,
    daysUntilRegistrationDeadline,
    overdueDays,
    fineRisk,
    ...changeMeta,
  };
}

export async function reconcileOfficers(input = {}, options = {}) {
  const asOfDate = normalizeDateIso(options.asOfDate || input.asOfDate) || new Date().toISOString().slice(0, 10);
  const targetMonth = String(options.month || input.targetMonth || asOfDate.slice(0, 7)).slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(targetMonth)) {
    throw new ColawOfficersError("COLAW_BAD_ARG", `--month 는 YYYY-MM 형식이어야 한다: ${targetMonth}`);
  }

  const directorTermYears = Number(options.directorTermYears ?? input.directorTermYears ?? 3);
  const fiscalMonth = Number(options.fiscalMonth ?? input.fiscalMonth ?? 12);
  const agmDate = normalizeDateIso(options.agmDate || input.agmDate);

  const colawData = extractColawInput(options.colaw ?? input.colaw ?? input.colawRecords);
  const registryData = extractRegistryInput(options.registry ?? input.registry, asOfDate);

  if (!colawData.records.length && !registryData.present) {
    throw new ColawOfficersError("COLAW_BAD_INPUT", "대조할 코로 임원 목록 또는 등기부 분석 데이터가 없다");
  }

  const targetOfficeId = String(
    options.officeId || input.officeId || colawData.officeId || registryData.officeId || "",
  ).trim();
  if (!targetOfficeId) {
    throw new ColawOfficersError("COLAW_BAD_INPUT", "사무소 격리를 위해 officeId(--office-id 또는 입력 JSON officeId)가 필수다");
  }

  // Office-level isolation check (strict fail-closed).
  const checkOffice = (found, label) => {
    if (found && String(found).trim() !== targetOfficeId) {
      throw new ColawOfficersError(
        "COLAW_DENIED",
        `타 사무소 데이터 혼입 차단(${label}: 기대=${targetOfficeId}, 발견=${found})`,
        { violation: "OFFICE_ISOLATION_VIOLATION", expectedOfficeId: targetOfficeId, foundOfficeId: found },
      );
    }
  };
  checkOffice(colawData.officeId, "colaw");
  checkOffice(registryData.officeId, "registry");
  for (const r of colawData.records) checkOffice(r.officeId, `colaw:${r.name || "row"}`);
  for (const r of registryData.officers) checkOffice(r.officeId, `registry:${r.name || "row"}`);

  // Target corporation identity resolution.
  const firstColawWithCorp = colawData.records.find((r) => r.corpRegNo || r.corpKey || r.companyName);
  const targetCorpRegNo = normalizeCorpRegNo(
    options.corpRegNo || input.corpRegNo || registryData.corpRegNo || colawData.corpRegNo || firstColawWithCorp?.corpRegNo,
  );
  const targetCompanyName =
    options.companyName ||
    input.companyName ||
    registryData.companyName ||
    colawData.companyName ||
    firstColawWithCorp?.companyName ||
    null;
  const targetCorpKey = makeCorpKey({
    corpKey: options.corpKey || input.corpKey || registryData.corpKey || colawData.corpKey || firstColawWithCorp?.corpKey,
    corpRegNo: targetCorpRegNo,
    companyName: targetCompanyName,
  });

  if (!targetCorpKey) {
    throw new ColawOfficersError("COLAW_BAD_INPUT", "대상 법인 식별자(corpKey, corpRegNo, 또는 companyName)를 확정할 수 없다");
  }

  const targetIdentity = { corpKey: targetCorpKey, corpRegNo: targetCorpRegNo, companyName: targetCompanyName };

  // Filter out foreign corporations from colaw records.
  const matchedColawRecords = [];
  const blockedForeignRecords = [];
  for (const raw of colawData.records) {
    const normalizedRec = {
      ...raw,
      name: String(raw.name || "").trim(),
      position: normalizePosition(raw.position),
      corpRegNo: normalizeCorpRegNo(raw.corpRegNo || raw.corporateRegistrationNumber),
      appointedDate: normalizeDateIso(raw.appointedDate),
      reappointedDate: normalizeDateIso(raw.reappointedDate),
      expiryDate: normalizeDateIso(raw.expiryDate || raw.estimatedExpiryDate),
      active: raw.active !== false,
    };
    if (recordBelongsToTarget(normalizedRec, targetIdentity)) {
      matchedColawRecords.push(normalizedRec);
    } else {
      blockedForeignRecords.push({
        name: normalizedRec.name || "(미상)",
        position: normalizedRec.position,
        companyName: normalizedRec.companyName || null,
        corpRegNo: normalizedRec.corpRegNo || null,
        corpKey: makeCorpKey(normalizedRec),
        reason: "타 법인 데이터 혼입 차단",
      });
    }
  }

  if (colawData.records.length > 0 && matchedColawRecords.length === 0 && blockedForeignRecords.length > 0) {
    throw new ColawOfficersError(
      "COLAW_DENIED",
      `선택된 대상 법인(${targetCompanyName || targetCorpKey})과 일치하는 코로 행이 없고 타 법인 행 ${blockedForeignRecords.length}건만 존재해 실행을 차단한다`,
      {
        violation: "CORP_MISMATCH_BLOCKED",
        targetCorpKey,
        blockedForeignCount: blockedForeignRecords.length,
      },
    );
  }

  // Index registry entries by (name, position) and also by name for cancelled-officer detection.
  const regMap = new Map();
  const regByName = new Map();
  for (const ro of registryData.officers) {
    const key = officerMatchKey(ro.name, ro.position);
    regMap.set(key, ro);
    const nKey = normalizeName(ro.name);
    if (!regByName.has(nKey)) regByName.set(nKey, []);
    regByName.get(nKey).push(ro);
  }

  const colawMap = new Map();
  for (const co of matchedColawRecords) {
    const key = officerMatchKey(co.name, co.position);
    colawMap.set(key, co);
  }

  const allKeys = new Set([...colawMap.keys(), ...regMap.keys()]);
  const capital = registryData.capital ?? input.capital ?? null;
  const activeDirectorCount = [...allKeys].filter((k) => {
    const r = regMap.get(k);
    const c = colawMap.get(k);
    const pos = r?.position || c?.position || "";
    const isAct = r ? r.active : Boolean(c?.active);
    return isAct && /이사/.test(pos) && !/감사/.test(pos);
  }).length;
  const hasBoardOfDirectors = capital === null ? activeDirectorCount >= 3 : capital >= 1000000000 || activeDirectorCount >= 3;

  const warnings = [];
  if (blockedForeignRecords.length > 0) {
    warnings.push({
      code: "CROSS_CORP_MIXING_BLOCKED",
      severity: "high",
      count: blockedForeignRecords.length,
      message: `타 법인 행 ${blockedForeignRecords.length}건이 혼입되어 대상 대조·안내문 목록에서 자동 제외했다.`,
    });
  }

  if (registryData.issuedAt) {
    const age = diffDaysIso(registryData.issuedAt, asOfDate);
    if (age !== null && age > 7) {
      warnings.push({
        code: "STALE_REGISTRY_DATA",
        severity: "medium",
        issuedAt: registryData.issuedAt,
        ageDays: age,
        message: `등기부 기준일(${registryData.issuedAt})로부터 ${age}일이 경과했다. 최신 등기사항증명서 대조를 권장한다.`,
      });
    }
  }

  let officers = [];
  for (const key of allKeys) {
    const co = colawMap.get(key) || null;
    const ro = regMap.get(key) || null;
    const name = ro?.name || co?.name || "";
    const position = ro?.position || co?.position || "이사";
    const conflicts = [];

    // Detect cancelled/resigned officer reintroduced into colaw active list.
    const sameNameReg = regByName.get(normalizeName(name)) || [];
    const inactiveRegMatch =
      (ro && !ro.active ? ro : null) ||
      (!ro && co?.active ? sameNameReg.find((x) => !x.active && !sameNameReg.some((y) => y.active && y.position === co.position)) : null);

    if (co && co.active && inactiveRegMatch) {
      conflicts.push({
        code: "CANCELLED_OFFICER_REINTRODUCED",
        severity: "high",
        message: `등기부상 이미 사임·퇴임 말소(${inactiveRegMatch.resignedDate || "말소"})된 임원(${position} ${name})이 코로 임기목록에 현행으로 재유입되었다.`,
      });
      officers.push(
        buildFinalOfficerState(
          {
            name,
            position,
            sourceMatch: ro ? "matched_cancelled" : "colaw_reintroduced_cancelled",
            active: false,
            cancelledReintroduced: true,
            manualReviewRequired: true,
            appointedDate: inactiveRegMatch.appointedDate || co.appointedDate || null,
            reappointedDate: inactiveRegMatch.reappointedDate || co.reappointedDate || null,
            resignedDate: inactiveRegMatch.resignedDate || null,
            colawExpiryDate: co.expiryDate || null,
            registryExpiryDate: null,
            effectiveExpiryDate: null,
            statutoryBasis: "등기부 말소·퇴임 기록 우선",
            conflicts,
            boardMemberSeq: co.boardMemberSeq || null,
          },
          { asOfDate, targetMonth, hasBoardOfDirectors },
        ),
      );
      continue;
    }

    // Purely inactive registry history with no colaw active record -> skip from active tracking unless requested
    if (ro && !ro.active && !co) {
      continue;
    }

    const appointedDate = ro?.appointedDate || co?.appointedDate || null;
    const reappointedDate = ro?.reappointedDate || co?.reappointedDate || null;
    const statutory = calculateStatutoryExpiry({
      position,
      appointedDate,
      reappointedDate,
      directorTermYears,
      fiscalMonth,
      agmDate,
    });

    const registryExpiryDate = statutory.statutoryExpiryDate || ro?.estimatedExpiryDate || null;
    const colawExpiryDate = co?.expiryDate || null;

    if (registryData.present && ro && !co) {
      conflicts.push({
        code: "REGISTRY_ONLY_OFFICER",
        severity: "medium",
        message: `등기부 현행 임원(${position} ${name})이 코로 임기만료 목록에 등록되어 있지 않다.`,
      });
    } else if (registryData.present && co && !ro) {
      conflicts.push({
        code: "COLAW_ONLY_OFFICER",
        severity: "medium",
        message: `코로 임기목록 임원(${position} ${name})이 대조한 등기부 임원란에서 확인되지 않는다.`,
      });
    }

    if (colawExpiryDate && registryExpiryDate && colawExpiryDate !== registryExpiryDate) {
      conflicts.push({
        code: "COLAW_REGISTRY_EXPIRY_MISMATCH",
        severity: "high",
        colawExpiryDate,
        registryExpiryDate,
        message: `코로 만료일(${colawExpiryDate})과 등기부 법정 산정 만료일(${registryExpiryDate})이 불일치한다. 과태료 예방을 위해 더 이른 날짜를 유효 기준으로 채택한다.`,
      });
    }

    // Pick conservative (earlier) date when both exist and differ.
    let effectiveExpiryDate = null;
    if (colawExpiryDate && registryExpiryDate) {
      effectiveExpiryDate = colawExpiryDate <= registryExpiryDate ? colawExpiryDate : registryExpiryDate;
    } else {
      effectiveExpiryDate = registryExpiryDate || colawExpiryDate || null;
    }

    if (!effectiveExpiryDate) {
      conflicts.push({
        code: "MISSING_TERM_DATA",
        severity: "medium",
        message: `취임일·중임일·만료일이 모두 누락되어 법정 만료일과 등기기한을 산정할 수 없다.`,
      });
    }

    officers.push(
      buildFinalOfficerState(
        {
          name,
          position,
          sourceMatch: co && ro ? "both" : ro ? "registry_only" : "colaw_only",
          active: true,
          cancelledReintroduced: false,
          manualReviewRequired: conflicts.some((c) =>
            ["COLAW_REGISTRY_EXPIRY_MISMATCH", "MISSING_TERM_DATA", "COLAW_ONLY_OFFICER"].includes(c.code),
          ),
          appointedDate,
          reappointedDate,
          resignedDate: null,
          colawExpiryDate,
          registryExpiryDate,
          effectiveExpiryDate,
          statutoryBasis: statutory.basis,
          conflicts,
          boardMemberSeq: co?.boardMemberSeq || null,
        },
        { asOfDate, targetMonth, hasBoardOfDirectors },
      ),
    );
  }

  // Detect CEO vs Director term conflict for the same natural person.
  const byName = new Map();
  for (const o of officers) {
    if (!o.active) continue;
    const nk = normalizeName(o.name);
    if (!byName.has(nk)) byName.set(nk, []);
    byName.get(nk).push(o);
  }
  for (const group of byName.values()) {
    const ceos = group.filter((o) => o.position === "대표이사" || o.position === "공동대표이사");
    const directors = group.filter((o) => ["사내이사", "이사", "사외이사", "기타비상무이사"].includes(o.position));
    if (!ceos.length || !directors.length) continue;

    const dirExp = directors.map((d) => d.effectiveExpiryDate).filter(Boolean).sort()[0] || null;
    for (const ceo of ceos) {
      if (ceo.effectiveExpiryDate && dirExp && ceo.effectiveExpiryDate !== dirExp) {
        const capped = ceo.effectiveExpiryDate > dirExp ? dirExp : ceo.effectiveExpiryDate;
        const conflict = {
          code: "CEO_DIRECTOR_TERM_CONFLICT",
          severity: "high",
          ceoExpiryDate: ceo.effectiveExpiryDate,
          directorExpiryDate: dirExp,
          message: `${ceo.name}의 대표이사 만료일(${ceo.effectiveExpiryDate})과 사내이사 만료일(${dirExp})이 충돌한다. 이사 임기 만료 시 대표이사 자격도 종료되므로 더 이른 기준일(${capped})로 보정한다.`,
        };
        ceo.conflicts.push(conflict);
        ceo.effectiveExpiryDate = capped;
        ceo.manualReviewRequired = true;
        for (const d of directors) {
          d.conflicts.push({ ...conflict });
          d.manualReviewRequired = true;
        }
      }
    }
  }

  // Re-evaluate final state after CEO/director cap & aggregate warnings.
  officers = officers.map((o) => buildFinalOfficerState(o, { asOfDate, targetMonth, hasBoardOfDirectors }));

  if (capital !== null && capital >= 1000000000) {
    const dirs = officers.filter((o) => o.active && /이사/.test(o.position) && !/감사/.test(o.position));
    const auds = officers.filter((o) => o.active && o.position === "감사");
    if (dirs.length < 3 || auds.length < 1) {
      warnings.push({
        code: "CAPITAL_1B_GOVERNANCE_CHECK",
        severity: "high",
        message: `자본금 10억 원 이상(${capital.toLocaleString("en-US")}원) 법인이다(현행 이사 ${dirs.length}명, 감사 ${auds.length}명). 상법상 이사 3인·감사 1인 이상 요건을 확인한다.`,
      });
    }
  }

  // Collect officer-level conflict warnings at top-level.
  for (const o of officers) {
    for (const c of o.conflicts) {
      warnings.push({
        code: c.code,
        severity: c.severity,
        officer: `${o.position} ${o.name}`,
        message: c.message,
      });
    }
  }

  // Sort officers deterministically by priority bucket then effectiveExpiryDate.
  officers.sort((a, b) => {
    const pa = BUCKET_PRIORITY[a.expiryBucket] ?? 99;
    const pb = BUCKET_PRIORITY[b.expiryBucket] ?? 99;
    if (pa !== pb) return pa - pb;
    const da = a.effectiveExpiryDate || "9999-12-31";
    const db = b.effectiveExpiryDate || "9999-12-31";
    if (da !== db) return da.localeCompare(db);
    return `${a.name}:${a.position}`.localeCompare(`${b.name}:${b.position}`, "ko");
  });

  const monthlyTargets = officers.filter(
    (o) => o.active && ["expired", "due_this_month", "due_30d"].includes(o.expiryBucket),
  );
  const immediateMonthTargets = officers.filter(
    (o) => o.active && ["expired", "due_this_month"].includes(o.expiryBucket),
  );

  const visibleOfficers = options.includeNormal
    ? officers
    : officers.filter((o) => o.expiryBucket !== "normal" || o.conflicts.length > 0);

  const idempotencyKey = computeIdempotencyKey({
    officeId: targetOfficeId,
    corpKey: targetCorpKey,
    asOfDate,
    targetMonth,
    officers,
  });

  const deduplication = await applyDeduplicationState({
    idempotencyKey,
    officeId: targetOfficeId,
    corpKey: targetCorpKey,
    asOfDate,
    targetMonth,
    stateless: Boolean(options.stateless),
    stateDir: options.stateDir || DEFAULT_STATE_DIR,
    nowFn: options.nowFn,
  });

  const maxRiskLevel = officers.reduce((max, o) => {
    const map = { critical: 4, high: 3, medium: 2, low: 1, none: 0 };
    return (map[o.fineRisk.level] || 0) > (map[max] || 0) ? o.fineRisk.level : max;
  }, "none");

  const summary = {
    officeId: targetOfficeId,
    corpKey: targetCorpKey,
    companyName: targetCompanyName,
    corpRegNo: targetCorpRegNo,
    asOfDate,
    targetMonth,
    totalOfficersEvaluated: officers.length,
    activeCount: officers.filter((o) => o.active).length,
    expiredCount: officers.filter((o) => o.expiryBucket === "expired").length,
    dueThisMonthCount: officers.filter((o) => o.expiryBucket === "due_this_month").length,
    due30dCount: officers.filter((o) => o.expiryBucket === "due_30d").length,
    due60dCount: officers.filter((o) => o.expiryBucket === "due_60d").length,
    due90dCount: officers.filter((o) => o.expiryBucket === "due_90d").length,
    normalCount: officers.filter((o) => o.expiryBucket === "normal").length,
    missingDataCount: officers.filter((o) => o.expiryBucket === "missing_data").length,
    cancelledReintroducedCount: officers.filter((o) => o.cancelledReintroduced).length,
    conflictCount: officers.filter((o) => o.conflicts.length > 0).length,
    blockedForeignCount: blockedForeignRecords.length,
    highestFineRiskLevel: maxRiskLevel,
  };

  warnings.sort((a, b) => (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0));

  const downstream = {
    week7_officerChange_NSM14106: {
      schemaVersion: SCHEMA_VERSION,
      officeId: targetOfficeId,
      corpKey: targetCorpKey,
      idempotencyKey,
      asOfDate,
      companyName: targetCompanyName,
      corpRegNo: targetCorpRegNo,
      capital,
      hasBoardOfDirectors,
      scenario: "officer_reappointment",
      targets: monthlyTargets.map((o) => ({
        position: o.position,
        name: o.name,
        appointedDate: o.appointedDate,
        reappointedDate: o.reappointedDate,
        effectiveExpiryDate: o.effectiveExpiryDate,
        registrationDeadline: o.registrationDeadline,
        expiryBucket: o.expiryBucket,
        fineRiskLevel: o.fineRisk.level,
        changeTypeCandidates: o.changeTypeCandidates,
        recommendedPrimaryAction: o.recommendedPrimaryAction,
        requiredResolutionOrgan: o.requiredResolutionOrgan,
        manualReviewRequired: o.manualReviewRequired,
      })),
    },
    week_meetingPrep_NSM15276: {
      schemaVersion: SCHEMA_VERSION,
      officeId: targetOfficeId,
      corpKey: targetCorpKey,
      idempotencyKey,
      documentVersion: deduplication.documentVersion,
      asOfDate,
      targetMonth,
      companyName: targetCompanyName,
      corpRegNo: targetCorpRegNo,
      agendas: monthlyTargets.map((o) => ({
        agendaType: "임원_중임_또는_개선",
        officerName: o.name,
        position: o.position,
        effectiveExpiryDate: o.effectiveExpiryDate,
        registrationDeadline: o.registrationDeadline,
        requiredResolutionOrgan: o.requiredResolutionOrgan,
        changeTypeCandidates: o.changeTypeCandidates,
      })),
      requiredOrgans: [...new Set(monthlyTargets.map((o) => o.requiredResolutionOrgan))],
      missingInputs: officers
        .filter((o) => o.manualReviewRequired || o.expiryBucket === "missing_data")
        .map((o) => ({
          officer: `${o.position} ${o.name}`,
          reasons: o.conflicts.map((c) => c.code),
        })),
    },
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    officeId: targetOfficeId,
    corpKey: targetCorpKey,
    companyName: targetCompanyName,
    corpRegNo: targetCorpRegNo,
    idempotencyKey,
    asOfDate,
    targetMonth,
    registrySourceMode: registryData.sourceMode,
    isolation: {
      officeIsolated: true,
      targetOfficeId,
      targetCorpKey,
      blockedForeignCount: blockedForeignRecords.length,
      blockedForeignRecords,
    },
    deduplication,
    summary,
    warnings,
    immediateMonthTargets,
    monthlyTargets,
    officers: visibleOfficers,
    allOfficersCount: officers.length,
    downstream,
    safety: {
      readOnly: true,
      outboundDispatchBlocked: true,
      blockedChannels: ["alimtalk", "sms", "email", "fax"],
      liveWriteBlocked: true,
    },
  };
}
