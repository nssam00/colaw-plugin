// Zero-Config PII guard logic for Claude Code UserPromptSubmit and PreToolUse(Read) hooks.
// Alternative 2: blocks raw prompt PII while auto-tokenizing into the session vault & copying to clipboard,
// and blocks direct Read of client document files/folders in favor of folder-first `colaw-establish ingest`.
import { spawnSync } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { detectPiiRulesOnly, sanitizeText, TOKEN_RE } from "../lib/pii.mjs";

const BLOCKED_PROMPT_TYPES = new Set([
  "resident_registration_number",
  "foreigner_registration_number",
  "payment_card_number",
  "bank_account",
  "account_number",
  "passport_number",
]);

const SENSITIVE_DOC_EXTS = new Set([".pdf", ".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff"]);
const SENSITIVE_DOC_NAME_RE = /등본|초본|신분증|주민|여권|운전면허|잔고증명|인감|가족관계|사업자등록/i;
const TEXT_INSPECT_EXTS = new Set([".txt", ".json", ".md", ".csv", ".log", ".yaml", ".yml"]);
const VAULT_OR_KEY_EXTS = new Set([".sqlite", ".sqlite3", ".db", ".key", ".sqlite-wal", ".sqlite-shm"]);
const MAX_READ_INSPECT_BYTES = 512 * 1024;

function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve("");
      return;
    }
    const chunks = [];
    process.stdin.on("data", (c) => chunks.push(c));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", () => resolve(""));
  });
}

function stripTokens(text) {
  return String(text ?? "").replace(TOKEN_RE, " ");
}

function deriveClaudeSessionId(payload) {
  const rawSid = typeof payload?.session_id === "string"
    ? payload.session_id.replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 48)
    : "";
  return rawSid ? `claude-${rawSid}` : "claude-default";
}

function copyToClipboard(text, clipboardFile = undefined) {
  const testFile = clipboardFile || process.env.COLAW_CLIPBOARD_FILE;
  if (testFile) {
    fsSync.mkdirSync(path.dirname(testFile), { recursive: true, mode: 0o700 });
    fsSync.writeFileSync(testFile, text, { encoding: "utf8", mode: 0o600 });
    return { ok: true, method: "file" };
  }
  if (process.platform === "darwin") {
    const res = spawnSync("pbcopy", [], { input: text, encoding: "utf8" });
    return { ok: res.status === 0, method: "pbcopy" };
  }
  if (process.platform === "win32") {
    const ps = "[Console]::InputEncoding = [Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())";
    const res = spawnSync("powershell.exe", ["-NoProfile", "-Command", ps], { input: text, encoding: "utf8" });
    if (res.status === 0) return { ok: true, method: "powershell" };
    const fallback = spawnSync("clip.exe", [], { input: text, encoding: "utf8" });
    return { ok: fallback.status === 0, method: "clip.exe" };
  }
  for (const [cmd, args] of [["wl-copy", []], ["xclip", ["-selection", "clipboard"]]]) {
    const res = spawnSync(cmd, args, { input: text, encoding: "utf8" });
    if (res.status === 0) return { ok: true, method: cmd };
  }
  return { ok: false, method: "none" };
}

function isUnderStateDir(filePath) {
  const norm = path.resolve(filePath).replace(/\\/g, "/");
  const home = os.homedir().replace(/\\/g, "/");
  return (
    norm.startsWith(`${home}/.local/state/orbit/colaw-establish/`) ||
    norm.startsWith(`${home}/.local/state/nssam/colaw-establish/`)
  );
}

function isIgnoredTestOrExample(filePath) {
  const norm = filePath.replace(/\\/g, "/");
  return norm.includes("/test/") || norm.includes("/examples/") || /\.test\.m?js$/i.test(norm);
}

async function checkUserPrompt(payload, writeErr, opts = {}) {
  const prompt = typeof payload?.prompt === "string" ? payload.prompt : "";
  if (!prompt.trim()) return 0;

  const entities = detectPiiRulesOnly(stripTokens(prompt), { bin: opts.piiBin || null });
  const hitTypes = [...new Set(entities.map((e) => e.entity_type).filter((t) => BLOCKED_PROMPT_TYPES.has(t)))];
  if (!hitTypes.length) return 0;

  const sessionId = deriveClaudeSessionId(payload);
  let clipboardCopied = false;
  let tokenCount = 0;

  try {
    const sanitized = sanitizeText(prompt, {
      sessionId,
      vaultPath: opts.vaultPath || null,
      keyFile: opts.keyFile || null,
      bin: opts.piiBin || null,
    });
    tokenCount = sanitized.tokens.length;
    const clipboardText = `${sanitized.sanitizedText.trim()}\n[piiSession: ${sessionId}]`;
    clipboardCopied = copyToClipboard(clipboardText, opts.clipboardFile).ok;
  } catch {
    clipboardCopied = false;
  }

  if (clipboardCopied) {
    writeErr(
      `[colaw-establish PII 가드] 민감 개인정보(${hitTypes.join(", ")})가 감지되어 원본 전송을 차단했습니다.\n` +
        `로컬 암호화 Vault(세션 ${sessionId}, 토큰 ${tokenCount}종)에 저장하고 비식별 문장을 클립보드에 자동 복사했습니다.\n` +
        `▶ 바로 Cmd+V (Windows: Ctrl+V) → Enter 를 눌러 안전하게 전송하세요.\n` +
        `(참고: 등본·신분증 PDF/사진은 채팅창에 올리지 말고 PC 사건 폴더에 저장한 뒤 폴더 경로만 알려주세요.)\n`,
    );
  } else {
    writeErr(
      `[colaw-establish PII 가드] 민감 개인정보(${hitTypes.join(", ")})가 감지되어 원본 전송을 차단했습니다.\n` +
        `원본을 채팅창에 붙여넣지 말고 사건 폴더에 둔 뒤 폴더 경로를 알려주거나 'colaw-establish ingest --input <경로> --pii-session ${sessionId}' 로 토큰화하세요.\n`,
    );
  }
  return 2;
}

async function checkPreRead(payload, writeErr, opts = {}) {
  const filePath = payload?.tool_input?.file_path || payload?.tool_input?.path || "";
  if (!filePath || typeof filePath !== "string") return 0;

  const sessionId = deriveClaudeSessionId(payload);
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  const base = path.basename(resolved);

  if (isUnderStateDir(resolved)) {
    if (VAULT_OR_KEY_EXTS.has(ext)) {
      writeErr(
        `[colaw-establish PII 가드] 암호화 PII Vault/키 파일(${base})은 직접 열 수 없습니다.\n` +
          `'colaw-establish ingest --input <사건폴더> --pii-session ${sessionId}' 로 토큰화된 결과만 사용하세요.\n`,
      );
      return 2;
    }
    try {
      const st = fsSync.statSync(resolved);
      if (st.isFile() && st.size <= MAX_READ_INSPECT_BYTES) {
        const content = await fs.readFile(resolved, "utf8");
        const entities = detectPiiRulesOnly(stripTokens(content), { bin: opts.piiBin || null });
        if (entities.some((e) => e.entity_type === "resident_registration_number")) {
          writeErr(
            `[colaw-establish PII 가드] 상태 파일(${base})에 비식별화되지 않은 주민등록번호가 포함되어 있어 직접 읽기를 차단했습니다.\n` +
              `'colaw-establish preflight' 또는 'colaw-establish ingest --pii-session ${sessionId}' 로 토큰화해 진행하세요.\n`,
          );
          return 2;
        }
      }
    } catch {
      return 0;
    }
    return 0;
  }

  if (SENSITIVE_DOC_EXTS.has(ext) && SENSITIVE_DOC_NAME_RE.test(base)) {
    writeErr(
      `[colaw-establish PII 가드] 의뢰인 민감 문서(${base})는 Read 도구로 직접 열 수 없습니다.\n` +
        `'colaw-establish ingest --input "${resolved}" --pii-session ${sessionId}' 로 로컬 OCR·토큰화 후 진행하세요.\n`,
    );
    return 2;
  }

  if (isIgnoredTestOrExample(resolved) || !TEXT_INSPECT_EXTS.has(ext)) {
    return 0;
  }

  try {
    const st = fsSync.statSync(resolved);
    if (!st.isFile() || st.size > MAX_READ_INSPECT_BYTES) return 0;
    const content = await fs.readFile(resolved, "utf8");
    const entities = detectPiiRulesOnly(stripTokens(content), { bin: opts.piiBin || null });
    if (entities.some((e) => e.entity_type === "resident_registration_number")) {
      writeErr(
        `[colaw-establish PII 가드] 파일(${base})에서 비식별화되지 않은 주민등록번호가 감지되어 직접 읽기를 차단했습니다.\n` +
          `'colaw-establish ingest --input "${resolved}" --pii-session ${sessionId}' 로 먼저 토큰화하세요.\n`,
      );
      return 2;
    }
  } catch {
    return 0;
  }
  return 0;
}

export async function runHook(mode, opts = {}) {
  const writeErr = (msg) => {
    if (opts?.errFile) {
      fsSync.appendFileSync(opts.errFile, msg, "utf8");
    } else {
      process.stderr.write(msg);
    }
  };
  const finish = (code) => {
    if (opts?.rcFile) {
      fsSync.writeFileSync(opts.rcFile, String(code), "utf8");
      return 0;
    }
    return code;
  };

  const raw = opts?.inFile
    ? await fs.readFile(opts.inFile, "utf8").catch(() => "")
    : await readStdin();
  if (!raw.trim()) return finish(0);
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return finish(0);
  }

  let code = 0;
  if (mode === "user-prompt") code = await checkUserPrompt(payload, writeErr, opts);
  else if (mode === "pre-read") code = await checkPreRead(payload, writeErr, opts);
  return finish(code);
}
