// Canonical JSON serializer, payload_sha256 checksum, and DeidCaseRef parity with RAG-15274 (Go canonical.go).
import crypto from "node:crypto";

/**
 * Serialize any JSON value deterministically:
 * - Object keys sorted by UTF-8 byte order (matches Go sort.Strings)
 * - Array order preserved
 * - No insignificant whitespace, no HTML escaping
 */
export function canonicalizeJsonValue(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalizeJsonValue).join(",") + "]";
  }
  const keys = Object.keys(value)
    .filter((k) => value[k] !== undefined)
    .sort((a, b) => Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8")));
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalizeJsonValue(value[k])).join(",") + "}";
}

export function computePayloadSha256(rawOrObj) {
  const obj = typeof rawOrObj === "string" || Buffer.isBuffer(rawOrObj)
    ? JSON.parse(rawOrObj.toString("utf8"))
    : rawOrObj;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw new Error("top-level json value must be an object");
  }
  const rest = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k !== "payload_sha256" && v !== undefined) {
      rest[k] = v;
    }
  }
  const canonical = canonicalizeJsonValue(rest);
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * One-way case reference token matching peritia corpexchange.DeidCaseRef.
 */
export function computeDeidCaseRef(caseId) {
  const trimmed = String(caseId || "").trim();
  if (!trimmed) return "CASE-ANON";
  const digest = crypto
    .createHash("sha256")
    .update("corp-officer-case:" + trimmed, "utf8")
    .digest("hex")
    .slice(0, 10)
    .toUpperCase();
  return `CASE-${digest}`;
}
