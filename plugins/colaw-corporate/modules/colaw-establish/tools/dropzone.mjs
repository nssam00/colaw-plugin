// One-time localhost drag-and-drop PII dropzone: ingests files/text via pii-gateway locally and returns tokens only.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { ColawEstablishError, mask, output, toMarkdown } from "../lib/errors.mjs";
import { extractTextFromFile, generateSessionId, sanitizeText } from "../lib/pii.mjs";

const MAX_BODY_BYTES = 25 * 1024 * 1024;

function openBrowser(url) {
  try {
    let child;
    if (process.platform === "darwin") {
      child = spawn("open", [url], { detached: true, stdio: "ignore" });
    } else if (process.platform === "win32") {
      child = spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" });
    } else {
      child = spawn("xdg-open", [url], { detached: true, stdio: "ignore" });
    }
    child.unref();
  } catch {
    // Non-fatal: caller also receives DROPZONE_URL on stderr.
  }
}

function renderHtml(uploadPath, sessionId) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>법인설립 서류 안전 입력 (로컬 PII 보호)</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 720px; margin: 36px auto; padding: 0 20px; color: #111827; background: #f9fafb; }
  .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 24px; box-shadow: 0 1px 3px rgba(0,0,0,.06); }
  h1 { font-size: 20px; margin: 0 0 8px; }
  .badge { display: inline-block; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; font-size: 12px; padding: 3px 8px; border-radius: 999px; margin-bottom: 14px; }
  .desc { font-size: 14px; color: #4b5563; line-height: 1.5; margin-bottom: 18px; }
  .drop { border: 2px dashed #93c5fd; background: #eff6ff; border-radius: 10px; padding: 28px; text-align: center; cursor: pointer; margin-bottom: 16px; }
  .drop.drag { border-color: #2563eb; background: #dbeafe; }
  textarea { width: 100%; box-sizing: border-box; min-height: 120px; border: 1px solid #d1d5db; border-radius: 8px; padding: 10px; font-size: 13px; margin-top: 6px; }
  label { font-size: 13px; font-weight: 600; display: block; margin-top: 12px; }
  button { margin-top: 16px; background: #1d4ed8; color: #fff; border: 0; border-radius: 8px; padding: 12px 18px; font-size: 14px; font-weight: 600; cursor: pointer; width: 100%; }
  button:disabled { background: #9ca3af; cursor: not-allowed; }
  #fileList { font-size: 13px; color: #374151; margin: 8px 0 0; padding-left: 18px; text-align: left; }
  #status { margin-top: 16px; padding: 12px; border-radius: 8px; font-size: 13px; display: none; white-space: pre-wrap; }
  .ok { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
  .err { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
</style>
</head>
<body>
<div class="card">
  <span class="badge">로컬 전용 · 세션 ${sessionId}</span>
  <h1>법인설립 의뢰인 서류 안전 입력창</h1>
  <p class="desc">
    등본·신분증·잔고증명서(PDF/이미지)나 카톡/메모 텍스트를 여기에 넣으면,
    <b>내 PC 안의 pii-gateway</b>가 주민번호·이름·주소를 암호화 Vault에 저장하고
    Claude에는 <code>[[RRN_0001]]</code> 같은 비식별 토큰만 전달합니다.
  </p>
  <div class="drop" id="dropZone">
    <div>PDF / PNG / JPG / TXT 파일을 끌어다 놓거나 클릭해 선택하세요</div>
    <input id="fileInput" type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff,.txt,.md,.csv" hidden />
    <ul id="fileList"></ul>
  </div>
  <label for="rawText">메모 / 카톡 텍스트 붙여넣기 (선택)</label>
  <textarea id="rawText" placeholder="예: 발기인 홍길동 850101-1234567, 주소 ..."></textarea>
  <button id="submitBtn" type="button">로컬 비식별 처리 후 Claude로 전달</button>
  <div id="status"></div>
</div>
<script>
const dropZone = document.getElementById("dropZone");
const fileInput = document.getElementById("fileInput");
const fileList = document.getElementById("fileList");
const rawText = document.getElementById("rawText");
const submitBtn = document.getElementById("submitBtn");
const statusEl = document.getElementById("status");
let selectedFiles = [];

function renderFiles() {
  fileList.innerHTML = selectedFiles.map(f => "<li>" + f.name.replace(/[<>&]/g, "") + " (" + Math.ceil(f.size / 1024) + " KB)</li>").join("");
}
dropZone.onclick = () => fileInput.click();
dropZone.ondragover = (e) => { e.preventDefault(); dropZone.classList.add("drag"); };
dropZone.ondragleave = () => dropZone.classList.remove("drag");
dropZone.ondrop = (e) => {
  e.preventDefault();
  dropZone.classList.remove("drag");
  selectedFiles = [...selectedFiles, ...e.dataTransfer.files];
  renderFiles();
};
fileInput.onchange = () => { selectedFiles = [...selectedFiles, ...fileInput.files]; renderFiles(); };

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || "");
      resolve(s.includes(",") ? s.split(",")[1] : s);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

submitBtn.onclick = async () => {
  submitBtn.disabled = true;
  statusEl.style.display = "block";
  statusEl.className = "ok";
  statusEl.textContent = "로컬에서 OCR 및 개인정보 토큰화 처리 중...";
  try {
    const files = [];
    for (const f of selectedFiles) {
      files.push({ name: f.name, base64: await toBase64(f) });
    }
    const res = await fetch(${JSON.stringify(uploadPath)}, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: rawText.value, files }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "처리 오류");
    statusEl.className = "ok";
    statusEl.textContent = "처리 완료! 이 창은 닫아도 됩니다.\\n세션: " + data.sessionId + "\\n토큰 수: " + data.tokenCount + "개";
  } catch (err) {
    statusEl.className = "err";
    statusEl.textContent = "오류: " + err.message;
    submitBtn.disabled = false;
  }
};
</script>
</body>
</html>`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new ColawEstablishError("COLAW_BAD_INPUT", "업로드 크기가 25MB 제한을 초과했다"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (e) {
        reject(new ColawEstablishError("COLAW_BAD_INPUT", `업로드 JSON 파싱 실패: ${e.message}`));
      }
    });
    req.on("error", reject);
  });
}

export default async function dropzoneTool(args) {
  const sessionId = args["pii-session"] || generateSessionId();
  const vaultPath = args["pii-vault"] || null;
  const keyFile = args["pii-key-file"] || null;
  const rulesOnly = Boolean(args["rules-only"]);
  const timeoutSec = Math.max(5, Number(args.timeout || 300));
  const nonce = randomBytes(16).toString("hex");
  const uploadPath = `/upload/${nonce}`;

  let settled = false;
  let timer = null;

  const result = await new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      if (req.url !== uploadPath) {
        res.writeHead(404);
        res.end("Not Found");
        return;
      }
      if (req.method === "GET") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(renderHtml(uploadPath, sessionId));
        return;
      }
      if (req.method !== "POST") {
        res.writeHead(405);
        res.end("Method Not Allowed");
        return;
      }
      if (settled) {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "이미 제출이 완료된 1회용 세션입니다." }));
        return;
      }

      let tmpDir = null;
      try {
        const body = await readJsonBody(req);
        const sections = [];
        const filesMeta = [];
        const rawText = typeof body?.text === "string" ? body.text.trim() : "";
        if (rawText) sections.push(rawText);

        const uploadedFiles = Array.isArray(body?.files) ? body.files : [];
        if (uploadedFiles.length) {
          tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "colaw-dz-"));
          await fs.chmod(tmpDir, 0o700).catch(() => {});
          for (let i = 0; i < uploadedFiles.length; i++) {
            const f = uploadedFiles[i];
            const safeBase = path.basename(String(f?.name || `doc-${i}.txt`)).replace(/[^\w.\-가-힣]/g, "_") || `doc-${i}.txt`;
            const target = path.join(tmpDir, `${i}-${safeBase}`);
            await fs.writeFile(target, Buffer.from(String(f?.base64 || ""), "base64"), { mode: 0o600 });
            const extracted = await extractTextFromFile(target);
            filesMeta.push({ name: safeBase, chars: extracted.length });
            sections.push(uploadedFiles.length > 1 || rawText ? `=== ${safeBase} ===\n${extracted}` : extracted);
          }
        }

        const combined = sections.join("\n\n").trim();
        if (!combined) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "파일 또는 텍스트 중 하나 이상을 입력해 주세요." }));
          return;
        }

        const sanitized = sanitizeText(combined, { sessionId, vaultPath, keyFile, rulesOnly });
        settled = true;
        if (timer) clearTimeout(timer);

        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Connection": "close",
        });
        res.end(
          JSON.stringify({ ok: true, sessionId: sanitized.sessionId, tokenCount: sanitized.tokens.length }),
          () => {
            server.close(() => resolve({ files: filesMeta, ...sanitized }));
            server.closeIdleConnections?.();
          },
        );
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: err.message }));
      } finally {
        if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const url = `http://127.0.0.1:${addr.port}${uploadPath}`;
      if (args["dropzone-url-file"]) {
        fsSync.writeFileSync(args["dropzone-url-file"], `DROPZONE_URL=${url}\n`, { encoding: "utf8", mode: 0o600 });
      } else {
        console.error(`DROPZONE_URL=${url}`);
      }
      if (!args["no-open"]) openBrowser(url);
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        server.close(() =>
          reject(new ColawEstablishError("COLAW_TIMEOUT", `드롭존 입력 대기 시간(${timeoutSec}초) 초과`)),
        );
        server.closeIdleConnections?.();
      }, timeoutSec * 1000);
    });
  });

  const payload = {
    status: "ok",
    sessionId: result.sessionId,
    vaultPath: result.vaultPath,
    files: result.files,
    sanitizedText: result.sanitizedText,
    tokens: result.tokens,
    blockedTypes: result.blockedTypes,
  };
  const dropzoneOutFile = args["dropzone-out"] || process.env.COLAW_DROPZONE_OUT_FILE;
  if (dropzoneOutFile) {
    const safe = mask(payload);
    const formatted = args.md ? toMarkdown(safe) : JSON.stringify(safe, null, 2);
    await fs.writeFile(dropzoneOutFile, `${formatted}\n`, { encoding: "utf8", mode: 0o600 });
  } else {
    output(payload, args);
  }
}
