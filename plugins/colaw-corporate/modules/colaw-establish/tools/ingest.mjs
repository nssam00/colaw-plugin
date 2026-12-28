// Local document/text ingestion via pii-gateway (Folder-First OCR + per-file isolated tokenization + cross-file sweep).
import fs from "node:fs/promises";
import path from "node:path";

import { ColawEstablishError, output } from "../lib/errors.mjs";
import {
  extractTextFromFile,
  generateSessionId,
  isSupportedOcrFile,
  sanitizeText,
  scrubTextWithSession,
  sweepPartsWithSession,
} from "../lib/pii.mjs";

const SUPPORTED_TEXT_EXTS = new Set([".txt", ".md", ".csv", ".json", ".log"]);

async function collectFiles(inputPath) {
  let st;
  try {
    st = await fs.stat(inputPath);
  } catch (e) {
    throw new ColawEstablishError("COLAW_BAD_INPUT", `입력 경로를 읽을 수 없다(${inputPath}): ${e.message}`);
  }
  if (st.isFile()) return [inputPath];
  if (!st.isDirectory()) {
    throw new ColawEstablishError("COLAW_BAD_INPUT", `파일 또는 디렉터리만 입력할 수 있다: ${inputPath}`);
  }
  const entries = (await fs.readdir(inputPath, { withFileTypes: true }))
    .filter((d) => d.isFile())
    .map((d) => d.name)
    .filter((name) => {
      const ext = path.extname(name).toLowerCase();
      return isSupportedOcrFile(name) || SUPPORTED_TEXT_EXTS.has(ext);
    })
    .sort();
  if (!entries.length) {
    throw new ColawEstablishError("COLAW_BAD_INPUT", `지원되는 문서 파일이 없다: ${inputPath}`);
  }
  return entries.map((name) => path.join(inputPath, name));
}

export default async function ingestTool(args) {
  const sessionId = args["pii-session"] || generateSessionId();
  const vaultPath = args["pii-vault"] || null;
  const keyFile = args["pii-key-file"] || null;
  const rulesOnly = Boolean(args["rules-only"]);

  if (args.input) {
    const files = await collectFiles(args.input);
    const extractedDocs = [];
    for (const filePath of files) {
      const extracted = await extractTextFromFile(filePath);
      extractedDocs.push({
        baseName: path.basename(filePath),
        text: extracted,
        chars: extracted.length,
      });
    }
    if (extractedDocs.every((d) => !d.text.trim())) {
      throw new ColawEstablishError("COLAW_BAD_INPUT", "추출된 텍스트가 비어 있다");
    }

    // Sanitize each file body separately so spans/NER never bleed across synthetic file boundaries.
    let activeVaultPath = vaultPath;
    const rawSanitizedParts = [];
    const blockedSet = new Set();
    const seenThisBatch = new Set();

    for (const doc of extractedDocs) {
      if (!doc.text.trim()) {
        rawSanitizedParts.push("");
        continue;
      }
      const res = sanitizeText(doc.text, {
        sessionId,
        vaultPath: activeVaultPath,
        keyFile,
        rulesOnly,
      });
      activeVaultPath = res.vaultPath;
      rawSanitizedParts.push(res.sanitizedText);
      for (const bt of res.blockedTypes) blockedSet.add(bt);
      for (const tok of res.tokens) seenThisBatch.add(tok.token);
    }

    // Final cross-file sweep so earlier docs (e.g., 01_의뢰서) also get entities introduced in later docs.
    const swept = sweepPartsWithSession(rawSanitizedParts, {
      sessionId,
      vaultPath: activeVaultPath,
      keyFile,
    });
    const scrubbedFiles = extractedDocs.map((doc, idx) => ({
      index: idx + 1,
      name: scrubTextWithSession(doc.baseName, {
        sessionId,
        vaultPath: activeVaultPath,
        keyFile,
      }),
      chars: doc.chars,
    }));

    const finalSanitizedText =
      scrubbedFiles.length > 1
        ? scrubbedFiles
            .map((f, idx) => `=== [${f.index}] ${f.name} ===\n${swept.parts[idx].trim()}`)
            .join("\n\n")
        : swept.parts[0];

    const finalTokens = swept.tokens.filter((t) => seenThisBatch.has(t.token) || t.occurrences > 0);

    output(
      {
        status: "ok",
        sessionId,
        vaultPath: activeVaultPath,
        files: scrubbedFiles,
        sanitizedText: finalSanitizedText,
        tokens: finalTokens,
        blockedTypes: [...blockedSet],
      },
      args,
    );
    return;
  }

  let combinedText = "";
  if (args.text !== undefined) {
    combinedText = String(args.text);
  } else if (!process.stdin.isTTY) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    combinedText = Buffer.concat(chunks).toString("utf8");
  } else {
    throw new ColawEstablishError("COLAW_BAD_ARG", "--input <파일/폴더>, --text <문자열>, 또는 stdin 이 필요하다");
  }

  if (!combinedText.trim()) {
    throw new ColawEstablishError("COLAW_BAD_INPUT", "추출된 텍스트가 비어 있다");
  }

  const res = sanitizeText(combinedText, {
    sessionId,
    vaultPath,
    keyFile,
    rulesOnly,
  });

  output(
    {
      status: "ok",
      sessionId: res.sessionId,
      vaultPath: res.vaultPath,
      files: [],
      sanitizedText: res.sanitizedText,
      tokens: res.tokens,
      blockedTypes: res.blockedTypes,
    },
    args,
  );
}
