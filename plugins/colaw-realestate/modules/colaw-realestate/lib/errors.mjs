// Error types, exit code mapping, smart PII masking, and JSON output helpers for colaw-realestate.

export const EXIT_CODES = {
  COLAW_BAD_ARG: 2,
  COLAW_BAD_INPUT: 2,
  COLAW_SESSION_LOST: 3,
  COLAW_DENIED: 4,
  COLAW_WITH_USER: 5,
  COLAW_NO_EGO: 7,
};

export class ColawRealEstateError extends Error {
  constructor(code, message, details = undefined) {
    super(`${code}: ${message}`);
    this.name = "ColawRealEstateError";
    this.code = code;
    this.rawMessage = message;
    this.details = details;
  }
}

export function exitCodeForError(err) {
  if (!err) return 1;
  return EXIT_CODES[err.code] ?? 1;
}

const PRESERVED_KEYS = new Set([
  "uniqueNumber",
  "propertyUniqueNumber",
  "propertyKey",
  "officeId",
  "expectedOfficeId",
  "actualOfficeId",
  "companyCode",
  "corpRegNo",
  "corpKey",
  "idempotencyKey",
  "caseRef",
  "expectedCaseRef",
  "caseId",
  "jointCollateralNo",
  "existingJointCollateralNo",
  "receiptNo",
  "tradeReportNo",
  "balanceDate",
  "tradeReportDate",
  "code",
  "colawCalcCode",
  "schemaVersion",
  "causeDate",
  "receiptDate",
  "asOfDate",
  "analyzedAsOf",
  "issuedAt",
]);

const RRN_RE = /\b(\d{6})[-–]?([1-8]\d{6})\b/g;
const MOBILE_RE = /\b(01[016789])[-.\s]?(\d{3,4})[-.\s]?(\d{4})\b/g;
const TEL_RE = /\b(02|0[3-6]\d)[-.\s]?(\d{3,4})[-.\s]?(\d{4})\b/g;
const EMAIL_RE = /\b([A-Za-z0-9._%+-])([A-Za-z0-9._%+-]*)(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;
const ACCOUNT_RE = /\b(\d{3,4})[-](\d{2,6})[-](\d{4,7})\b/g;

function maskString(str) {
  return String(str)
    .replace(RRN_RE, "XXXXXX-XXXXXXX")
    .replace(MOBILE_RE, "$1-****-$3")
    .replace(TEL_RE, "$1-****-$3")
    .replace(EMAIL_RE, "$1***$3")
    .replace(ACCOUNT_RE, (match, a, b, c) => {
      // Preserve 14-digit real estate unique numbers formatted as 4-4-6 (e.g. 1144-2021-000101)
      if (a.length === 4 && b.length === 4 && c.length === 6) return match;
      return `${a}-****-${c.slice(-2).padStart(c.length, "*")}`;
    });
}

export function maskPii(value, keyHint = "") {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (PRESERVED_KEYS.has(keyHint)) return value;
    return maskString(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => maskPii(item, keyHint));
  }
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (PRESERVED_KEYS.has(k) && typeof v === "string") {
        out[k] = v;
      } else {
        out[k] = maskPii(v, k);
      }
    }
    return out;
  }
  return value;
}

export function printJson(obj) {
  process.stdout.write(`${JSON.stringify(maskPii(obj), null, 2)}\n`);
}

export function printError(err) {
  const code = err?.code || "COLAW_ERROR";
  const message = err instanceof ColawRealEstateError ? err.message : String(err?.message || err);
  const payload = {
    error: code,
    message: maskString(message),
  };
  if (err?.details?.code) {
    payload.reasonCode = err.details.code;
  }
  if (err?.details?.candidates) {
    payload.candidates = maskPii(err.details.candidates);
  }
  if (err?.details?.warnings) {
    payload.warnings = maskPii(err.details.warnings);
  }
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}
