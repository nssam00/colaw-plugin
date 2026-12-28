// Error definitions, PII masking, and JSON/Markdown output formatting for colaw-change.

export class ColawChangeError extends Error {
  constructor(code, message, details = undefined) {
    super(`${code}: ${message}`);
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

const RRN_PATTERN = /(?<!\d)(\d{6})\s?-?\s?([1-8])\d{6}(?!\d)/g;
const PHONE_PATTERN = /(?<![\d,])(0\d{1,2})[-) .]?(\d{3,4})[- .]?(\d{4})(?!\d)/g;
const EMAIL_PATTERN = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const ACCOUNT_PATTERN = /(?<!\d)(\d{2,6})-(\d{2,6})-(\d{6,8})(?!\d)/g;

const KEY_RRN = /주민|생년|birth|registrationnumber|cergificate|resident|rrn|신분확인/i;
const KEY_PHONE = /전화|휴대|팩스|연락처|tel|phone|fax|mobile/i;
const KEY_ACCOUNT = /계좌|account|bankno/i;

function last4(s) {
  const digits = String(s).replace(/\D/g, "");
  return digits.length > 4 ? `***-${digits.slice(-4)}` : "***";
}

/**
 * Mask PII patterns (RRN, phone/fax, email, bank account) in a string value.
 */
export function maskString(s, key = "") {
  if (typeof s !== "string" || !s) return s;
  if (KEY_RRN.test(key) && /\d{4}/.test(s)) {
    return /신분확인/.test(key) ? last4(s) : "******-*******";
  }
  if (KEY_PHONE.test(key) && /\d{4}/.test(s)) {
    return s
      .split(/\s*[\/,]\s*/)
      .map((part) => (/\d{4}/.test(part) ? last4(part) : part))
      .join(" / ");
  }
  if (KEY_ACCOUNT.test(key) && /\d{4}/.test(s)) {
    return last4(s);
  }
  return s
    .replace(RRN_PATTERN, "******-*******")
    .replace(PHONE_PATTERN, (_m, _a, _b, c) => `***-****-${c}`)
    .replace(EMAIL_PATTERN, "$1***@$2")
    .replace(ACCOUNT_PATTERN, (_m, _a, _b, c) => `***-${c.slice(-4)}`);
}

/**
 * Recursively mask PII values across objects, arrays, and strings.
 */
export function mask(value, key = "") {
  if (Array.isArray(value)) return value.map((item) => mask(item, key));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mask(v, k)]));
  }
  return maskString(value, key);
}

function mdTable(rows) {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  if (!cols.length) return "(없음)";
  const esc = (x) => String(x ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  const line = (cells) => `| ${cells.map(esc).join(" | ")} |`;
  return [
    line(cols),
    line(cols.map(() => "---")),
    ...rows.map((r) =>
      line(cols.map((c) => (typeof r[c] === "object" && r[c] !== null ? JSON.stringify(r[c]) : r[c]))),
    ),
  ].join("\n");
}

/**
 * Render a plain object into GitHub-flavored Markdown sections and tables.
 */
export function toMarkdown(obj, depth = 2) {
  const parts = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v == null) continue;
    if (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length) continue;
    if (Array.isArray(v)) {
      if (!v.length) {
        parts.push(`${"#".repeat(depth)} ${k}\n\n(없음)`);
      } else if (typeof v[0] === "object" && v[0] !== null) {
        parts.push(`${"#".repeat(depth)} ${k}\n\n${mdTable(v)}`);
      } else {
        parts.push(`${"#".repeat(depth)} ${k}\n\n${v.map((x) => `- ${x}`).join("\n")}`);
      }
    } else if (typeof v === "object") {
      if (Object.values(v).every((x) => x == null || typeof x !== "object")) {
        const lines = Object.entries(v)
          .filter(([, val]) => val !== undefined)
          .map(([a, b]) => `- ${a}: ${b}`);
        parts.push(`${"#".repeat(depth)} ${k}\n\n${lines.join("\n")}`);
      } else {
        parts.push(`${"#".repeat(depth)} ${k}\n\n${toMarkdown(v, depth + 1)}`);
      }
    } else {
      const b = `- ${k}: ${v}`;
      if (parts.length && parts[parts.length - 1].startsWith("- ")) {
        parts[parts.length - 1] += `\n${b}`;
      } else {
        parts.push(b);
      }
    }
  }
  return parts.join("\n\n");
}

/**
 * Print PII-masked JSON or Markdown output to stdout.
 */
export function output(result, args = {}) {
  const safe = mask(result);
  console.log(args.md ? toMarkdown(safe) : JSON.stringify(safe, null, 2));
}
