// Zero-Config PII Gateway integration helpers for colaw-establish.
// Handles local OCR extraction, tokenization into an encrypted SQLite vault,
// in-memory restoration for preflight/create, and re-tokenization before disk/stdout output.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ColawEstablishError } from "./errors.mjs";
import { assessHeavyTax, parseAddressRegion } from "./region-tax.mjs";

export const TOKEN_RE = /\[\[[A-Z][A-Z0-9_]*_\d{4}\]\]/g;
const TOKEN_SPLIT_RE = /(\[\[[A-Z][A-Z0-9_]*_\d{4}\]\])/;
const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OCR_EXTS = new Set([".pdf", ".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff"]);
const FALLBACK_RRN_RE = /(?<!\d)\d{6}\s?-?\s?[1-8]\d{6}(?!\d)/;
const FALLBACK_CARD_RE = /(?<!\d)\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}(?!\d)/;

function binNames() {
  return process.platform === "win32" ? ["pii-gateway.exe", "pii-gateway"] : ["pii-gateway"];
}

function isExecutableFile(p) {
  try {
    const st = fsSync.statSync(p);
    if (!st.isFile()) return false;
    if (process.platform !== "win32") fsSync.accessSync(p, fsSync.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Locate the pii-gateway CLI binary across env, PATH, user install dirs, and dev sibling repo. */
export function resolvePiiGatewayBin({ required = true } = {}) {
  const names = binNames();
  const candidates = [];

  if (process.env.PII_GATEWAY_BIN) {
    candidates.push(process.env.PII_GATEWAY_BIN);
  }

  const pathDirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    for (const name of names) candidates.push(path.join(dir, name));
  }

  const home = os.homedir();
  for (const dir of [
    path.join(home, ".local", "bin"),
    path.join(home, ".local", "share", "nssam", "bin"),
  ]) {
    for (const name of names) candidates.push(path.join(dir, name));
  }

  for (const name of names) {
    candidates.push(path.resolve(PLUGIN_ROOT, "../../../pii-gateway/rust/target/release", name));
  }

  for (const candidate of candidates) {
    if (candidate && isExecutableFile(candidate)) return candidate;
  }

  if (!required) return null;
  throw new ColawEstablishError(
    "COLAW_NO_PII_GATEWAY",
    "pii-gateway 실행 파일을 찾을 수 없다. PATH 또는 PII_GATEWAY_BIN 환경변수를 확인한다.",
  );
}

/** Locate PP-OCRv5 detection and Korean recognition model directories if available. */
export function resolveOcrDirs(binPath) {
  const envDet = process.env.PII_GATEWAY_OCR_DET_DIR;
  const envRec = process.env.PII_GATEWAY_OCR_REC_DIR;
  if (envDet && envRec && fsSync.existsSync(envDet) && fsSync.existsSync(envRec)) {
    return { detDir: envDet, recDir: envRec };
  }

  const roots = [path.join(os.homedir(), ".local", "share", "nssam")];
  if (binPath) {
    roots.push(path.resolve(path.dirname(binPath), "../../.."));
  }
  roots.push(path.resolve(PLUGIN_ROOT, "../../../pii-gateway"));

  for (const root of roots) {
    const detDir = path.join(root, "ocr", "det_fp16");
    const recDir = path.join(root, "ocr", "rec_ko_fp16");
    if (fsSync.existsSync(detDir) && fsSync.existsSync(recDir)) {
      return { detDir, recDir };
    }
  }
  return null;
}

/** Default encrypted SQLite vault path under ~/.local/state/nssam/colaw-establish. */
export function defaultVaultPath() {
  const dir = path.join(os.homedir(), ".local", "state", "nssam", "colaw-establish");
  fsSync.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, "pii-vault.sqlite");
}

/** Build common SQLite vault and encryption-key arguments for pii-gateway. */
export function buildVaultArgs({ vaultPath, keyFile, keySource, keychainService } = {}) {
  const resolvedVault = vaultPath || process.env.COLAW_PII_VAULT || defaultVaultPath();
  fsSync.mkdirSync(path.dirname(resolvedVault), { recursive: true, mode: 0o700 });

  const args = ["--sqlite-path", resolvedVault];
  const resolvedKeyFile = keyFile || process.env.COLAW_PII_KEY_FILE || "";
  if (resolvedKeyFile) {
    fsSync.mkdirSync(path.dirname(resolvedKeyFile), { recursive: true, mode: 0o700 });
    args.push("--key-source", keySource || "file", "--encryption-key-file", resolvedKeyFile);
  } else {
    args.push(
      "--key-source",
      keySource || "auto",
      "--keychain-service",
      keychainService || "nssam-colaw-establish",
    );
  }
  return { vaultPath: resolvedVault, args };
}

function runGateway(bin, args, { input = undefined, maxBuffer = 20 * 1024 * 1024 } = {}) {
  const res = spawnSync(bin, args, {
    input,
    encoding: "utf8",
    maxBuffer,
    env: { ...process.env, RUST_LOG: "error" },
  });
  if (res.error) {
    throw new ColawEstablishError("COLAW_ERROR", `pii-gateway 실행 실패: ${res.error.message}`);
  }
  if (res.status !== 0) {
    const errText = (res.stderr || res.stdout || "").trim().slice(0, 300);
    throw new ColawEstablishError(
      "COLAW_ERROR",
      `pii-gateway 오류(exit ${res.status}): ${errText || "알 수 없는 오류"}`,
    );
  }
  return res.stdout;
}

export function generateSessionId() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `est-${ymd}-${randomBytes(4).toString("hex")}`;
}

export function isSupportedOcrFile(filePath) {
  return OCR_EXTS.has(path.extname(filePath).toLowerCase());
}

/** Extract plain text locally from PDF/image via pii-gateway OCR, or read UTF-8 text files directly. */
export async function extractTextFromFile(filePath, { bin = null } = {}) {
  if (isSupportedOcrFile(filePath)) {
    const gw = bin || resolvePiiGatewayBin();
    const args = ["--rules-only"];
    const ocrDirs = resolveOcrDirs(gw);
    if (ocrDirs) {
      args.push("--ocr-det-dir", ocrDirs.detDir, "--ocr-rec-dir", ocrDirs.recDir);
    }
    args.push("ocr", filePath);
    return execFileSync(gw, args, {
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
      env: { ...process.env, RUST_LOG: "error" },
    });
  }
  return fs.readFile(filePath, "utf8");
}

function sessionIndexPath(vaultPath, sessionId) {
  const safeSid = String(sessionId || "default").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  return path.join(path.dirname(vaultPath), "sessions", `${safeSid}.json`);
}

/** Load Zero-PII session token index ({ token, entity_type, masked_value, derived }) from disk. */
export function loadSessionTokenIndex(vaultPath, sessionId) {
  try {
    const raw = fsSync.readFileSync(sessionIndexPath(vaultPath, sessionId), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.tokens) ? parsed.tokens : [];
  } catch {
    return [];
  }
}

/** Persist Zero-PII session token index to disk (mode 0600, never raw PII). */
export function saveSessionTokenIndex(vaultPath, sessionId, tokens) {
  const idxPath = sessionIndexPath(vaultPath, sessionId);
  fsSync.mkdirSync(path.dirname(idxPath), { recursive: true, mode: 0o700 });
  const clean = tokens.map((t) => ({
    token: t.token.startsWith("[[") ? t.token : `[[${t.token}]]`,
    entity_type: t.entity_type,
    ...(t.masked_value ? { masked_value: t.masked_value } : {}),
    ...(t.derived ? { derived: t.derived } : {}),
  }));
  fsSync.writeFileSync(idxPath, `${JSON.stringify({ sessionId, tokens: clean }, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
}

function assessRrnDerived(orig) {
  const digits = String(orig || "").replace(/\D/g, "");
  if (digits.length !== 13) {
    return { rrnFormatValid: false, isForeigner: false, isMinor: null, ageBand: null };
  }
  const yy = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  const genderDigit = Number(digits[6]);
  let century = null;
  if ([1, 2, 5, 6].includes(genderDigit)) century = 1900;
  else if ([3, 4, 7, 8].includes(genderDigit)) century = 2000;
  else if ([9, 0].includes(genderDigit)) century = 1800;

  let rrnFormatValid = false;
  let age = null;
  if (century !== null && mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
    const yyyy = century + yy;
    const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
    if (dt.getUTCFullYear() === yyyy && dt.getUTCMonth() === mm - 1 && dt.getUTCDate() === dd) {
      rrnFormatValid = true;
      const now = new Date();
      age = now.getFullYear() - yyyy;
      if (now.getMonth() + 1 < mm || (now.getMonth() + 1 === mm && now.getDate() < dd)) {
        age -= 1;
      }
    }
  }
  const isForeigner = [5, 6, 7, 8].includes(genderDigit);
  const isMinor = age !== null ? age < 19 : null;
  const ageBand = age !== null && age >= 0 ? `${Math.floor(age / 10) * 10}대` : null;
  return { rrnFormatValid, isForeigner, isMinor, ageBand };
}

function deriveEntityMetadata(entityType, orig) {
  if (!orig) return undefined;
  if (entityType === "address") {
    const reg = parseAddressRegion(orig);
    if (!reg.sido) return undefined;
    const tax = assessHeavyTax({
      sido: reg.sido,
      gugun: reg.gugun,
      sigungu: reg.sigungu,
      address: orig,
    });
    return {
      sido: reg.sido,
      gugun: reg.gugun,
      sigungu: reg.sigungu,
      heavyTax: tax.recommendedHeavyTax,
      regionCategory: tax.regionCategory,
    };
  }
  if (entityType === "resident_registration_number" || entityType === "foreigner_registration_number") {
    return assessRrnDerived(orig);
  }
  return undefined;
}

function sweepTextOutsideTokens(text, tokenMap, { minLength = 2 } = {}) {
  if (!tokenMap || !tokenMap.size) return String(text ?? "");
  const replacements = buildReverseReplacements(tokenMap, { minLength });
  if (!replacements.length) return String(text ?? "");
  const parts = String(text ?? "").split(TOKEN_SPLIT_RE);
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = scrubString(parts[i], replacements);
  }
  return parts.join("");
}

/** Sanitize text locally into vault tokens with 2-pass session sweep and derived legal/tax metadata. */
export function sanitizeText(
  text,
  { sessionId = null, vaultPath = null, keyFile = null, rulesOnly = false, bin = null } = {},
) {
  const gw = bin || resolvePiiGatewayBin();
  const sid = sessionId || generateSessionId();
  const vault = buildVaultArgs({ vaultPath, keyFile });

  const args = [];
  if (rulesOnly) args.push("--rules-only");
  args.push("sanitize", ...vault.args, "--session-id", sid, "--json");

  const stdout = runGateway(gw, args, { input: String(text ?? "") });
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch (e) {
    throw new ColawEstablishError("COLAW_ERROR", `pii-gateway sanitize JSON 파싱 실패: ${e.message}`);
  }

  const rawTokens = Array.isArray(parsed.tokens) ? parsed.tokens : [];
  const prevIndex = loadSessionTokenIndex(vault.vaultPath, sid);
  const byBracket = new Map();

  for (const prev of prevIndex) {
    if (!prev?.token) continue;
    const bracket = prev.token.startsWith("[[") ? prev.token : `[[${prev.token}]]`;
    byBracket.set(bracket, {
      token: bracket.slice(2, -2),
      bracket,
      entity_type: prev.entity_type,
      ...(prev.masked_value ? { masked_value: prev.masked_value } : {}),
      ...(prev.derived ? { derived: prev.derived } : {}),
    });
  }
  for (const cur of rawTokens) {
    if (!cur?.token) continue;
    const bracket = cur.token.startsWith("[[") ? cur.token : `[[${cur.token}]]`;
    const short = bracket.slice(2, -2);
    const existing = byBracket.get(bracket);
    byBracket.set(bracket, {
      token: short,
      bracket,
      entity_type: cur.entity_type || existing?.entity_type || "unknown",
      ...(cur.masked_value || existing?.masked_value
        ? { masked_value: cur.masked_value || existing?.masked_value }
        : {}),
      ...(existing?.derived ? { derived: existing.derived } : {}),
    });
  }

  let sanitizedText = parsed.sanitized_text ?? "";
  if (byBracket.size > 0) {
    const tokenMap = restoreTokensMap([...byBracket.keys()], {
      sessionId: sid,
      vaultPath: vault.vaultPath,
      keyFile,
      bin: gw,
    });
    for (const [bracket, entry] of byBracket.entries()) {
      if (!entry.derived) {
        const orig = tokenMap.get(bracket);
        const derived = deriveEntityMetadata(entry.entity_type, orig);
        if (derived) entry.derived = derived;
      }
    }
    sanitizedText = sweepTextOutsideTokens(sanitizedText, tokenMap, { minLength: 2 });
    saveSessionTokenIndex(vault.vaultPath, sid, [...byBracket.values()]);
  }

  const occurrenceCounts = new Map();
  for (const m of sanitizedText.matchAll(TOKEN_RE)) {
    occurrenceCounts.set(m[0], (occurrenceCounts.get(m[0]) || 0) + 1);
  }

  const emittedTokens = [];
  const seenOut = new Set();
  for (const cur of rawTokens) {
    const bracket = cur?.token ? (cur.token.startsWith("[[") ? cur.token : `[[${cur.token}]]`) : "";
    if (!bracket || seenOut.has(bracket)) continue;
    seenOut.add(bracket);
    const entry = byBracket.get(bracket);
    emittedTokens.push({
      token: entry.token,
      entity_type: entry.entity_type,
      masked_value: entry.masked_value,
      occurrences: occurrenceCounts.get(bracket) || 1,
      ...(entry.derived ? { derived: entry.derived } : {}),
    });
  }
  for (const [bracket, count] of occurrenceCounts.entries()) {
    if (seenOut.has(bracket) || !byBracket.has(bracket)) continue;
    seenOut.add(bracket);
    const entry = byBracket.get(bracket);
    emittedTokens.push({
      token: entry.token,
      entity_type: entry.entity_type,
      masked_value: entry.masked_value,
      occurrences: count,
      ...(entry.derived ? { derived: entry.derived } : {}),
    });
  }

  return {
    sessionId: sid,
    vaultPath: vault.vaultPath,
    sanitizedText,
    tokens: emittedTokens,
    blockedTypes: Array.isArray(parsed.blocked_types) ? parsed.blocked_types : [],
  };
}

const HARD_FILENAME_PII_TYPES = new Set([
  "resident_registration_number",
  "foreigner_registration_number",
  "payment_card_number",
  "account_number",
  "passport_number",
]);

/** Scrub a filename or short label using existing session tokens without invoking NER on underscores. */
export function scrubTextWithSession(
  text,
  { sessionId, vaultPath = null, keyFile = null, bin = null } = {},
) {
  let out = String(text ?? "");
  if (!out) return out;
  const vault = buildVaultArgs({ vaultPath, keyFile });
  const index = loadSessionTokenIndex(vault.vaultPath, sessionId);
  if (index.length) {
    const tokens = index.map((t) => (t.token.startsWith("[[") ? t.token : `[[${t.token}]]`));
    const tokenMap = restoreTokensMap(tokens, {
      sessionId,
      vaultPath: vault.vaultPath,
      keyFile,
      bin,
    });
    out = sweepTextOutsideTokens(out, tokenMap, { minLength: 2 });
  }
  const remainder = out.replace(TOKEN_RE, " ");
  const hardHits = detectPiiRulesOnly(remainder, { bin }).filter((e) =>
    HARD_FILENAME_PII_TYPES.has(e.entity_type),
  );
  if (hardHits.length) {
    out = sanitizeText(out, { sessionId, vaultPath: vault.vaultPath, keyFile, rulesOnly: true, bin })
      .sanitizedText;
  }
  return out;
}

/** Re-sweep already sanitized strings against the full merged session token index and recompute counts. */
export function sweepPartsWithSession(
  parts,
  { sessionId, vaultPath = null, keyFile = null, bin = null } = {},
) {
  const vault = buildVaultArgs({ vaultPath, keyFile });
  const index = loadSessionTokenIndex(vault.vaultPath, sessionId);
  if (!index.length) return { parts, tokens: [] };

  const tokens = index.map((t) => (t.token.startsWith("[[") ? t.token : `[[${t.token}]]`));
  const tokenMap = restoreTokensMap(tokens, {
    sessionId,
    vaultPath: vault.vaultPath,
    keyFile,
    bin,
  });
  const sweptParts = parts.map((p) => sweepTextOutsideTokens(p, tokenMap, { minLength: 2 }));

  const counts = new Map();
  for (const part of sweptParts) {
    for (const m of part.matchAll(TOKEN_RE)) {
      counts.set(m[0], (counts.get(m[0]) || 0) + 1);
    }
  }
  const mergedTokens = index.map((entry) => {
    const bracket = entry.token.startsWith("[[") ? entry.token : `[[${entry.token}]]`;
    return {
      token: bracket.slice(2, -2),
      entity_type: entry.entity_type,
      ...(entry.masked_value ? { masked_value: entry.masked_value } : {}),
      occurrences: counts.get(bracket) || 0,
      ...(entry.derived ? { derived: entry.derived } : {}),
    };
  });
  return { parts: sweptParts, tokens: mergedTokens };
}

/** Detect PII entities using rules-only pii-gateway (stdin JSONL), with JS regex fallback. */
export function detectPiiRulesOnly(text, { bin = null } = {}) {
  const s = String(text ?? "");
  if (!s.trim()) return [];
  const gw = bin || resolvePiiGatewayBin({ required: false });
  if (gw) {
    try {
      const payload = `${JSON.stringify({ text: s, verify: false })}\n`;
      const stdout = runGateway(gw, ["--rules-only", "detect", "--stdin-jsonl"], { input: payload });
      const firstLine = stdout.split(/\r?\n/).find((line) => line.trim());
      if (firstLine) {
        const parsed = JSON.parse(firstLine);
        if (Array.isArray(parsed.entities)) return parsed.entities;
      }
    } catch {
      // Fall through to deterministic JS fallback so guards never silently allow on transient binary error.
    }
  }
  const entities = [];
  const rrnMatch = s.match(FALLBACK_RRN_RE);
  if (rrnMatch) {
    entities.push({ entity_type: "resident_registration_number", start: rrnMatch.index ?? 0 });
  }
  const cardMatch = s.match(FALLBACK_CARD_RE);
  if (cardMatch) {
    entities.push({ entity_type: "payment_card_number", start: cardMatch.index ?? 0 });
  }
  return entities;
}

/** Recursively collect unique [[TYPE_0001]] tokens from any JSON structure. */
export function collectPiiTokens(value, acc = new Set()) {
  if (typeof value === "string") {
    for (const m of value.matchAll(TOKEN_RE)) {
      acc.add(m[0]);
    }
    return acc;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectPiiTokens(item, acc);
    return acc;
  }
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) collectPiiTokens(v, acc);
  }
  return acc;
}

export function hasPiiTokens(value) {
  return collectPiiTokens(value).size > 0;
}

/** Restore a list of unique tokens into Map<token, original> using stdin separator isolation. */
export function restoreTokensMap(
  tokens,
  { sessionId, vaultPath = null, keyFile = null, bin = null } = {},
) {
  const unique = [...new Set(tokens)].filter(Boolean);
  if (!unique.length) return new Map();
  if (!sessionId) {
    throw new ColawEstablishError(
      "COLAW_BAD_INPUT",
      "토큰([[...]])을 복원하려면 --pii-session 또는 입력 JSON의 piiSession 이 필요하다",
    );
  }

  const gw = bin || resolvePiiGatewayBin();
  const vault = buildVaultArgs({ vaultPath, keyFile });
  const sep = `__COLAW_PII_SEP_${randomBytes(6).toString("hex")}__`;
  const stdinText = unique.join(`\n${sep}\n`);

  const args = [
    "--rules-only",
    "restore",
    ...vault.args,
    "--session-id",
    sessionId,
    "--restore-mode",
    "original",
  ];
  const stdout = runGateway(gw, args, { input: stdinText }).replace(/\r\n/g, "\n");
  const normalizedOut = stdout.endsWith("\n") ? stdout.slice(0, -1) : stdout;
  const parts = normalizedOut.split(`\n${sep}\n`);
  if (parts.length !== unique.length) {
    throw new ColawEstablishError(
      "COLAW_ERROR",
      `pii-gateway restore 응답 개수가 일치하지 않는다(${parts.length} != ${unique.length})`,
    );
  }

  const map = new Map();
  const missing = [];
  for (let i = 0; i < unique.length; i++) {
    const tok = unique[i];
    const orig = parts[i].trim();
    if (orig === tok) {
      missing.push(tok);
    } else {
      map.set(tok, orig);
    }
  }
  if (missing.length) {
    throw new ColawEstablishError(
      "COLAW_BAD_INPUT",
      `PII Vault(세션 ${sessionId})에서 토큰을 복원할 수 없다: ${missing.join(", ")}`,
    );
  }
  return map;
}

function replaceTokensInValue(value, tokenMap) {
  if (typeof value === "string") {
    return value.replace(TOKEN_RE, (m) => (tokenMap.has(m) ? tokenMap.get(m) : m));
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceTokensInValue(item, tokenMap));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replaceTokensInValue(v, tokenMap)]));
  }
  return value;
}

/** Resolve [[TYPE_0001]] tokens in input JSON strictly in-memory for preflight/validate/create. */
export function resolveInputWithPii(raw, args = {}) {
  const sessionId =
    args["pii-session"] || raw?.piiSession || raw?._piiSession || null;
  const vaultPath = args["pii-vault"] || raw?.piiVault || null;
  const keyFile = args["pii-key-file"] || null;
  const tokens = [...collectPiiTokens(raw)];

  if (!tokens.length) {
    return {
      resolvedRaw: raw,
      tokenMap: new Map(),
      sessionId,
      vaultPath: null,
      hasTokens: false,
    };
  }
  if (!sessionId) {
    throw new ColawEstablishError(
      "COLAW_BAD_INPUT",
      "토큰([[...]])이 포함되어 있으나 --pii-session 또는 piiSession이 지정되지 않았다",
    );
  }

  const resolvedVault = buildVaultArgs({ vaultPath, keyFile }).vaultPath;
  const tokenMap = restoreTokensMap(tokens, {
    sessionId,
    vaultPath: resolvedVault,
    keyFile,
  });
  return {
    resolvedRaw: replaceTokensInValue(raw, tokenMap),
    tokenMap,
    sessionId,
    vaultPath: resolvedVault,
    hasTokens: true,
  };
}

function buildReverseReplacements(tokenMap, { minLength = 1 } = {}) {
  const entries = [];
  for (const [tok, orig] of tokenMap.entries()) {
    if (!orig) continue;
    if (minLength > 1 && Array.from(orig).length < minLength) continue;
    entries.push([orig, tok]);
    if (tok.startsWith("[[RRN_") || tok.startsWith("[[FRN_")) {
      const compact = orig.replace(/[\s-]+/g, "");
      if (/^\d{13}$/.test(compact)) {
        const hyphenated = `${compact.slice(0, 6)}-${compact.slice(6)}`;
        if (compact !== orig) entries.push([compact, tok]);
        if (hyphenated !== orig) entries.push([hyphenated, tok]);
      }
    }
  }
  entries.sort((a, b) => b[0].length - a[0].length);
  return entries;
}

function scrubString(s, replacements) {
  let out = s;
  for (const [needle, tok] of replacements) {
    if (needle && out.includes(needle)) {
      out = out.split(needle).join(tok);
    }
  }
  return out;
}

function scrubValue(value, replacements) {
  if (typeof value === "string") return scrubString(value, replacements);
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, replacements));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrubValue(v, replacements)]));
  }
  return value;
}

function restoreTokenFieldsFromOriginal(target, orig) {
  if (!target || typeof target !== "object" || !orig || typeof orig !== "object") return;
  if (orig.baseitem?.officeAddress && typeof orig.baseitem.officeAddress === "string") {
    if (hasPiiTokens(orig.baseitem.officeAddress) && target.baseitem) {
      target.baseitem.officeAddress = orig.baseitem.officeAddress;
    }
  }
  if (Array.isArray(orig.executives) && Array.isArray(target.executives)) {
    const len = Math.min(orig.executives.length, target.executives.length);
    for (let i = 0; i < len; i++) {
      const oe = orig.executives[i];
      const te = target.executives[i];
      if (!oe || !te) continue;
      for (const field of ["name", "rrn", "birthDate", "address"]) {
        if (typeof oe[field] === "string" && hasPiiTokens(oe[field])) {
          if (field === "rrn" && "rrn1" in te && "rrn2" in te) {
            te.rrn1 = oe[field];
            te.rrn2 = "";
          } else {
            te[field] = oe[field];
          }
        }
      }
    }
  }
}

/** Re-tokenize restored values inside output objects and attach piiSession when requested. */
export function reTokenizeObject(obj, tokenMap, { sessionId = null, originalInput = null, attachSession = false } = {}) {
  const replacements = tokenMap && tokenMap.size ? buildReverseReplacements(tokenMap) : [];
  const scrubbed = replacements.length ? scrubValue(obj, replacements) : structuredClone(obj);
  if (originalInput && scrubbed && typeof scrubbed === "object") {
    restoreTokenFieldsFromOriginal(scrubbed, originalInput);
    if (scrubbed.normalized) restoreTokenFieldsFromOriginal(scrubbed.normalized, originalInput);
    if (scrubbed.establishInput) restoreTokenFieldsFromOriginal(scrubbed.establishInput, originalInput);
  }
  if (attachSession && sessionId && scrubbed && typeof scrubbed === "object" && !Array.isArray(scrubbed)) {
    scrubbed.piiSession = sessionId;
  }
  return scrubbed;
}
