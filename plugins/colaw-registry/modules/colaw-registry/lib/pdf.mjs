// Local PDF/text extraction for registry certificates (pdftotext -layout + pure-Node FlateDecode/ToUnicode fallback).
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { ColawRegistryError } from "./errors.mjs";

const TEXT_EXTS = new Set([".txt", ".md", ".csv", ".log"]);

function decodeUtf16Be(bytes) {
  if (bytes.length < 2) return "";
  let out = "";
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
  }
  return out;
}

function hexToBytes(hex) {
  const clean = hex.replace(/\s+/g, "");
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < padded.length; i += 2) {
    bytes[i / 2] = parseInt(padded.slice(i, i + 2), 16);
  }
  return bytes;
}

function hexToCodePointString(hex) {
  const bytes = hexToBytes(hex);
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    return decodeUtf16Be(bytes);
  }
  return Buffer.from(bytes).toString("latin1");
}

function parseCMap(text) {
  const map = new Map();
  const keyLengths = new Set();

  const bfcharBlocks = text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g);
  for (const blk of bfcharBlocks) {
    const pairs = blk[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g);
    for (const m of pairs) {
      const src = m[1].toUpperCase();
      keyLengths.add(src.length);
      map.set(src, hexToCodePointString(m[2]));
    }
  }

  const bfrangeBlocks = text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g);
  for (const blk of bfrangeBlocks) {
    const body = blk[1];
    // Array form: <start> <end> [<d1> <d2> ...]
    const arrayRanges = body.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/g);
    for (const m of arrayRanges) {
      const start = parseInt(m[1], 16);
      const end = parseInt(m[2], 16);
      const width = m[1].length;
      keyLengths.add(width);
      const dsts = [...m[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => hexToCodePointString(x[1]));
      for (let code = start, idx = 0; code <= end && idx < dsts.length; code += 1, idx += 1) {
        const key = code.toString(16).toUpperCase().padStart(width, "0");
        map.set(key, dsts[idx]);
      }
    }
    // Linear range form: <start> <end> <dstStart>
    const stripped = body.replace(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[[\s\S]*?\]/g, "");
    const simpleRanges = stripped.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g);
    for (const m of simpleRanges) {
      const start = parseInt(m[1], 16);
      const end = parseInt(m[2], 16);
      const width = m[1].length;
      keyLengths.add(width);
      let dst = parseInt(m[3], 16);
      const dstBytesWidth = Math.max(2, Math.ceil(m[3].length / 2));
      for (let code = start; code <= end && code - start <= 4096; code += 1) {
        const key = code.toString(16).toUpperCase().padStart(width, "0");
        const dstHex = dst.toString(16).toUpperCase().padStart(dstBytesWidth * 2, "0");
        map.set(key, hexToCodePointString(dstHex));
        dst += 1;
      }
    }
  }

  return { map, keyLengths: [...keyLengths].sort((a, b) => b - a) };
}

function decodePdfLiteralString(raw) {
  const bytes = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== "\\") {
      bytes.push(raw.charCodeAt(i) & 0xff);
      continue;
    }
    i += 1;
    if (i >= raw.length) break;
    const esc = raw[i];
    if (esc === "n") bytes.push(0x0a);
    else if (esc === "r") bytes.push(0x0d);
    else if (esc === "t") bytes.push(0x09);
    else if (esc === "b") bytes.push(0x08);
    else if (esc === "f") bytes.push(0x0c);
    else if (esc === "(" || esc === ")" || esc === "\\") bytes.push(esc.charCodeAt(0));
    else if (esc === "\r" || esc === "\n") {
      if (esc === "\r" && raw[i + 1] === "\n") i += 1;
    } else if (/[0-7]/.test(esc)) {
      let oct = esc;
      if (/[0-7]/.test(raw[i + 1] || "")) oct += raw[++i];
      if (/[0-7]/.test(raw[i + 1] || "")) oct += raw[++i];
      bytes.push(parseInt(oct, 8) & 0xff);
    } else {
      bytes.push(esc.charCodeAt(0) & 0xff);
    }
  }
  const arr = new Uint8Array(bytes);
  if (arr.length >= 2 && arr[0] === 0xfe && arr[1] === 0xff) {
    return decodeUtf16Be(arr.slice(2));
  }
  return Buffer.from(arr).toString("utf8");
}

function decodePdfHexString(hex, cmap) {
  const clean = hex.replace(/\s+/g, "").toUpperCase();
  if (!clean) return "";
  if (cmap && cmap.map.size > 0 && cmap.keyLengths.length > 0) {
    let out = "";
    let idx = 0;
    let matchedAll = true;
    while (idx < clean.length) {
      let matched = false;
      for (const len of cmap.keyLengths) {
        if (idx + len <= clean.length) {
          const slice = clean.slice(idx, idx + len);
          if (cmap.map.has(slice)) {
            out += cmap.map.get(slice);
            idx += len;
            matched = true;
            break;
          }
        }
      }
      if (!matched) {
        matchedAll = false;
        break;
      }
    }
    if (matchedAll && out) return out;
  }

  const bytes = hexToBytes(clean);
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return decodeUtf16Be(bytes.slice(2));
  }
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    const candidate = decodeUtf16Be(bytes);
    if (/[\uAC00-\uD7A3\u3130-\u318F]/.test(candidate)) {
      return candidate;
    }
  }
  return Buffer.from(bytes).toString("latin1");
}

function extractTextFromContentStream(streamText, cmap) {
  const lines = [];
  let currentLine = "";
  let prevTy = null;

  const pushLine = () => {
    if (currentLine.trim()) {
      lines.push(currentLine.replace(/\s+$/g, ""));
    }
    currentLine = "";
  };

  // Tokenize BT ... ET blocks or standalone text operators
  const blocks = [...streamText.matchAll(/BT\b([\s\S]*?)ET\b/g)];
  const targets = blocks.length ? blocks.map((b) => b[1]) : [streamText];

  for (const block of targets) {
    let i = 0;
    const stack = [];
    while (i < block.length) {
      const ch = block[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if (ch === "%") {
        const nl = block.indexOf("\n", i);
        i = nl === -1 ? block.length : nl + 1;
        continue;
      }
      if (ch === "(") {
        let depth = 1;
        let j = i + 1;
        while (j < block.length && depth > 0) {
          if (block[j] === "\\") {
            j += 2;
            continue;
          }
          if (block[j] === "(") depth += 1;
          else if (block[j] === ")") depth -= 1;
          j += 1;
        }
        stack.push({ type: "lit", value: block.slice(i + 1, j - 1) });
        i = j;
        continue;
      }
      if (ch === "<" && block[i + 1] !== "<") {
        const end = block.indexOf(">", i + 1);
        if (end === -1) break;
        stack.push({ type: "hex", value: block.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
      if (ch === "[") {
        const items = [];
        i += 1;
        while (i < block.length && block[i] !== "]") {
          if (/\s/.test(block[i])) {
            i += 1;
          } else if (block[i] === "(") {
            let depth = 1;
            let j = i + 1;
            while (j < block.length && depth > 0) {
              if (block[j] === "\\") {
                j += 2;
                continue;
              }
              if (block[j] === "(") depth += 1;
              else if (block[j] === ")") depth -= 1;
              j += 1;
            }
            items.push({ type: "lit", value: block.slice(i + 1, j - 1) });
            i = j;
          } else if (block[i] === "<") {
            const end = block.indexOf(">", i + 1);
            if (end === -1) break;
            items.push({ type: "hex", value: block.slice(i + 1, end) });
            i = end + 1;
          } else {
            let j = i;
            while (j < block.length && !/[\s\]\(<]/.test(block[j])) j += 1;
            const num = Number(block.slice(i, j));
            if (!Number.isNaN(num)) items.push({ type: "num", value: num });
            i = j;
          }
        }
        if (block[i] === "]") i += 1;
        stack.push({ type: "arr", value: items });
        continue;
      }
      // Read word/operator/number
      let j = i;
      while (j < block.length && !/[\s\(\)<>\[\]]/.test(block[j])) j += 1;
      if (j === i) {
        i += 1;
        continue;
      }
      const word = block.slice(i, j);
      i = j;

      if (word === "Tj" || word === "'" || word === '"') {
        if (word === "'" || word === '"') pushLine();
        const tok = stack.pop();
        if (tok?.type === "lit") currentLine += decodePdfLiteralString(tok.value);
        else if (tok?.type === "hex") currentLine += decodePdfHexString(tok.value, cmap);
        stack.length = 0;
      } else if (word === "TJ") {
        const tok = stack.pop();
        if (tok?.type === "arr") {
          for (const item of tok.value) {
            if (item.type === "lit") currentLine += decodePdfLiteralString(item.value);
            else if (item.type === "hex") currentLine += decodePdfHexString(item.value, cmap);
            else if (item.type === "num" && item.value <= -180 && currentLine && !currentLine.endsWith(" ")) {
              currentLine += " ";
            }
          }
        }
        stack.length = 0;
      } else if (word === "T*") {
        pushLine();
        stack.length = 0;
      } else if (word === "Td" || word === "TD") {
        const ty = Number(stack.pop()?.value ?? 0);
        const tx = Number(stack.pop()?.value ?? 0);
        if (Math.abs(ty) > 1) {
          pushLine();
        } else if (tx > 15 && currentLine && !currentLine.endsWith(" ")) {
          currentLine += "    ";
        }
        stack.length = 0;
      } else if (word === "Tm") {
        const f = Number(stack.pop()?.value ?? 0);
        const e = Number(stack.pop()?.value ?? 0);
        stack.length = 0;
        if (prevTy !== null && Math.abs(f - prevTy) > 2) {
          pushLine();
        } else if (prevTy !== null && e > 0 && currentLine && !currentLine.endsWith(" ")) {
          currentLine += "    ";
        }
        prevTy = f;
      } else {
        const n = Number(word);
        if (!Number.isNaN(n)) stack.push({ type: "num", value: n });
        else stack.length = 0;
      }
    }
    pushLine();
    prevTy = null;
  }

  return lines.join("\n");
}

function inflateBestEffort(bytes) {
  try {
    return zlib.inflateSync(bytes);
  } catch {
    try {
      return zlib.inflateRawSync(bytes);
    } catch {
      return null;
    }
  }
}

export function extractPdfTextPureNode(pdfBuffer) {
  const buf = Buffer.isBuffer(pdfBuffer) ? pdfBuffer : Buffer.from(pdfBuffer);
  const raw = buf.toString("latin1");

  const mergedMap = new Map();
  const keyLengths = new Set();
  const contentStreams = [];

  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  for (const m of raw.matchAll(streamRegex)) {
    const dict = m[1];
    let data = Buffer.from(m[2], "latin1");
    if (/\/FlateDecode\b/.test(dict)) {
      const inflated = inflateBestEffort(data);
      if (!inflated) continue;
      data = inflated;
    }
    const text = data.toString("latin1");
    if (/beginbfchar|beginbfrange/.test(text)) {
      const parsed = parseCMap(text);
      for (const [k, v] of parsed.map.entries()) mergedMap.set(k, v);
      for (const len of parsed.keyLengths) keyLengths.add(len);
    } else if (/\bBT\b|\bTj\b|\bTJ\b/.test(text)) {
      contentStreams.push(text);
    }
  }

  const cmap = {
    map: mergedMap,
    keyLengths: [...keyLengths].sort((a, b) => b - a),
  };

  return contentStreams
    .map((s) => extractTextFromContentStream(s, cmap))
    .filter((s) => s.trim())
    .join("\n")
    .trim();
}

function hasPdftotext() {
  try {
    execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export async function extractRegistryText(filePath, { forcePureNode = false } = {}) {
  if (!filePath) {
    throw new ColawRegistryError("COLAW_BAD_ARG", "입력 파일 경로(--input)가 필요하다");
  }
  let st;
  try {
    st = await fs.stat(filePath);
  } catch (e) {
    throw new ColawRegistryError("COLAW_BAD_INPUT", `파일을 읽을 수 없다(${filePath}): ${e.message}`);
  }
  if (!st.isFile()) {
    throw new ColawRegistryError("COLAW_BAD_INPUT", `파일 경로만 지원한다: ${filePath}`);
  }

  const ext = path.extname(filePath).toLowerCase();
  if (TEXT_EXTS.has(ext)) {
    const text = await fs.readFile(filePath, "utf8");
    if (!text.trim()) throw new ColawRegistryError("COLAW_BAD_INPUT", `텍스트 파일이 비어 있다: ${filePath}`);
    return { text, method: "text_file" };
  }

  if (ext === ".json") {
    const raw = await fs.readFile(filePath, "utf8");
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      throw new ColawRegistryError("COLAW_BAD_INPUT", `JSON 파싱 실패(${filePath}): ${e.message}`);
    }
    const text = typeof parsed === "string" ? parsed : parsed?.rawText || parsed?.text || "";
    if (!String(text).trim()) {
      throw new ColawRegistryError("COLAW_BAD_INPUT", `JSON 내 rawText/text 필드가 비어 있다: ${filePath}`);
    }
    return { text: String(text), method: "json_text" };
  }

  if (ext === ".pdf") {
    if (!forcePureNode && hasPdftotext()) {
      try {
        const text = execFileSync("pdftotext", ["-layout", filePath, "-"], {
          encoding: "utf8",
          maxBuffer: 20 * 1024 * 1024,
        });
        if (text && text.trim()) {
          return { text, method: "pdftotext" };
        }
      } catch {
        // Fallback to pure Node extraction below.
      }
    }

    const buf = await fs.readFile(filePath);
    const pureText = extractPdfTextPureNode(buf);
    if (pureText && pureText.trim()) {
      return { text: pureText, method: "pure_node_pdf" };
    }

    throw new ColawRegistryError(
      "COLAW_BAD_INPUT",
      `PDF에서 텍스트를 추출하지 못했다(스캔 이미지 PDF일 수 있음): ${filePath}. 텍스트 복사본(.txt)을 제공하거나 로컬 OCR(pii-gateway ocr 등)으로 텍스트 변환 후 다시 분석한다.`,
    );
  }

  throw new ColawRegistryError(
    "COLAW_BAD_INPUT",
    `지원하지 않는 확장자(${ext || "없음"}): .pdf, .txt, .md, .json 만 지원한다`,
  );
}
