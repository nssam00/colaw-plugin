// Safe private local file writer for colaw-realestate:
// - Never chmods pre-existing parent directories (only newly created subdirectories get 0700).
// - Refuses to follow symlinks on target file or any non-system ancestor directory (lstat + O_NOFOLLOW).
// - Rejects external URLs, null bytes, and writes files strictly with mode 0600.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { ColawRealEstateError } from "./errors.mjs";

const SYSTEM_SYMLINK_ALIASES = new Set([
  "/",
  "/tmp",
  "/var",
  "/etc",
  "/private",
  "/private/tmp",
  "/private/var",
  "/private/etc",
]);

function isSymlinkBlockedError(e) {
  return e?.code === "ELOOP" || e?.code === "EMLINK";
}

async function lstatOrNull(p) {
  try {
    return await fsp.lstat(p);
  } catch (e) {
    if (e?.code === "ENOENT") return null;
    throw e;
  }
}

export function normalizeLocalFilePath(targetPath, { label = "출력 파일" } = {}) {
  const raw = String(targetPath || "").trim();
  if (!raw || raw.includes("\0")) {
    throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}: 유효한 로컬 파일 경로가 아니다`);
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)) {
    throw new ColawRealEstateError("COLAW_DENIED", `${label}: 원격 URL 경로 쓰기는 차단된다(${raw})`, {
      code: "REMOTE_PATH_BLOCKED",
    });
  }
  return path.resolve(raw);
}

async function assertNoSymlinkAncestors(existingAncestor, label) {
  let cur = existingAncestor;
  while (true) {
    const parent = path.dirname(cur);
    if (!SYSTEM_SYMLINK_ALIASES.has(cur)) {
      const st = await lstatOrNull(cur);
      if (st && st.isSymbolicLink()) {
        throw new ColawRealEstateError(
          "COLAW_DENIED",
          `${label}: 심볼릭 링크 상위 디렉터리를 경유한 쓰기는 차단된다(${cur})`,
          { code: "SYMLINK_WRITE_BLOCKED" },
        );
      }
    }
    if (parent === cur) break;
    cur = parent;
  }
}

export async function assertNoSymlinkPath(targetPath, { label = "파일 경로" } = {}) {
  const absPath = normalizeLocalFilePath(targetPath, { label });
  const targetStat = await lstatOrNull(absPath);
  if (targetStat && targetStat.isSymbolicLink()) {
    throw new ColawRealEstateError(
      "COLAW_DENIED",
      `${label}: 심볼릭 링크 파일 접근/쓰기는 차단된다(${absPath})`,
      { code: "SYMLINK_WRITE_BLOCKED" },
    );
  }
  let cursor = path.dirname(absPath);
  while (true) {
    const st = await lstatOrNull(cursor);
    if (st) {
      if (st.isSymbolicLink() && !SYSTEM_SYMLINK_ALIASES.has(cursor)) {
        throw new ColawRealEstateError(
          "COLAW_DENIED",
          `${label}: 심볼릭 링크 디렉터리 경유 접근/쓰기는 차단된다(${cursor})`,
          { code: "SYMLINK_WRITE_BLOCKED" },
        );
      }
      await assertNoSymlinkAncestors(cursor, label);
      break;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return absPath;
}

export async function writePrivateLocalFile(targetPath, content, { label = "출력 파일" } = {}) {
  const absPath = normalizeLocalFilePath(targetPath, { label });

  // 1. Reject symlink or directory at exact target path
  const targetStat = await lstatOrNull(absPath);
  if (targetStat) {
    if (targetStat.isSymbolicLink()) {
      throw new ColawRealEstateError(
        "COLAW_DENIED",
        `${label}: 심볼릭 링크 파일 대상 쓰기는 차단된다(${absPath})`,
        { code: "SYMLINK_WRITE_BLOCKED" },
      );
    }
    if (targetStat.isDirectory()) {
      throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}: 대상 경로가 디렉터리다(${absPath})`);
    }
  }

  // 2. Collect missing subdirectories and locate nearest existing ancestor
  const missingDirs = [];
  let cursor = path.dirname(absPath);
  let existingAncestor = null;
  while (true) {
    const st = await lstatOrNull(cursor);
    if (st) {
      if (st.isSymbolicLink()) {
        if (!SYSTEM_SYMLINK_ALIASES.has(cursor)) {
          throw new ColawRealEstateError(
            "COLAW_DENIED",
            `${label}: 심볼릭 링크 디렉터리를 경유한 쓰기는 차단된다(${cursor})`,
            { code: "SYMLINK_WRITE_BLOCKED" },
          );
        }
        const resolvedSt = await fsp.stat(cursor);
        if (!resolvedSt.isDirectory()) {
          throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}: 상위 경로가 디렉터리가 아니다(${cursor})`);
        }
      } else if (!st.isDirectory()) {
        throw new ColawRealEstateError("COLAW_BAD_INPUT", `${label}: 상위 경로가 디렉터리가 아니다(${cursor})`);
      }
      existingAncestor = cursor;
      break;
    }
    missingDirs.push(cursor);
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      existingAncestor = cursor;
      break;
    }
    cursor = parent;
  }

  // 3. Verify no non-system ancestor symlink exists
  if (existingAncestor) {
    await assertNoSymlinkAncestors(existingAncestor, label);
  }

  // 4. Create ONLY missing subdirectories (shallowest first) with mode 0700 (never chmod pre-existing dirs)
  missingDirs.reverse();
  const createdDirs = [];
  for (const dir of missingDirs) {
    try {
      await fsp.mkdir(dir, { mode: 0o700 });
      await fsp.chmod(dir, 0o700);
      createdDirs.push(dir);
    } catch (e) {
      if (e?.code === "EEXIST") {
        const st = await lstatOrNull(dir);
        if (!st || st.isSymbolicLink() || !st.isDirectory()) {
          throw new ColawRealEstateError(
            "COLAW_DENIED",
            `${label}: 생성 중 심볼릭 링크 또는 비정상 경로가 감지되어 차단했다(${dir})`,
            { code: "SYMLINK_WRITE_BLOCKED" },
          );
        }
      } else {
        throw e;
      }
    }
  }

  // 5. Open atomically with O_NOFOLLOW + 0600
  const flags =
    fs.constants.O_WRONLY |
    fs.constants.O_CREAT |
    fs.constants.O_TRUNC |
    (fs.constants.O_NOFOLLOW || 0);

  let fh;
  try {
    fh = await fsp.open(absPath, flags, 0o600);
  } catch (e) {
    if (isSymlinkBlockedError(e)) {
      throw new ColawRealEstateError(
        "COLAW_DENIED",
        `${label}: 커널 O_NOFOLLOW로 심볼릭 링크 따라쓰기를 차단했다(${absPath})`,
        { code: "SYMLINK_WRITE_BLOCKED" },
      );
    }
    throw e;
  }

  try {
    const fdStat = await fh.stat();
    if (!fdStat.isFile()) {
      throw new ColawRealEstateError(
        "COLAW_DENIED",
        `${label}: 일반 파일이 아닌 대상에 쓰기를 차단했다(${absPath})`,
        { code: "SYMLINK_WRITE_BLOCKED" },
      );
    }
    await fh.writeFile(content, "utf8");
    await fh.chmod(0o600);
  } finally {
    await fh.close();
  }

  return {
    written: true,
    path: absPath,
    mode: "0600",
    createdDirs,
  };
}
