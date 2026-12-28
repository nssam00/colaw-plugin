// Safe private local file writer:
// - Never chmods pre-existing parent directories (only newly created subdirectories get 0700).
// - Refuses to follow symlinks on target file or any non-system ancestor directory (O_NOFOLLOW + lstat).
// - Re-checks realpath against public/SEO paths before writing.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { ColawPeritiaImportError } from "./errors.mjs";
import { guardLocalOnlyFilePath, guardNoSeoIndexing } from "./guard.mjs";

// macOS system root aliases (/var -> /private/var, /tmp -> /private/tmp, /etc -> /private/etc)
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

async function assertNoSymlinkAncestors(existingAncestor) {
  let cur = existingAncestor;
  while (true) {
    const parent = path.dirname(cur);
    if (!SYSTEM_SYMLINK_ALIASES.has(cur)) {
      const st = await lstatOrNull(cur);
      if (st && st.isSymbolicLink()) {
        throw new ColawPeritiaImportError(
          "COLAW_DENIED",
          `심볼릭 링크 상위 디렉터리를 경유한 쓰기는 차단된다(${cur})`,
          { code: "SYMLINK_WRITE_BLOCKED" },
        );
      }
    }
    if (parent === cur) break;
    cur = parent;
  }
}

/**
 * Verify that targetPath itself and its existing non-system ancestor directories are not symlinks.
 */
export async function assertNoSymlinkPath(targetPath, { label = "파일 경로" } = {}) {
  const absPath = path.resolve(String(targetPath || ""));
  const targetStat = await lstatOrNull(absPath);
  if (targetStat && targetStat.isSymbolicLink()) {
    throw new ColawPeritiaImportError(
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
        throw new ColawPeritiaImportError(
          "COLAW_DENIED",
          `${label}: 심볼릭 링크 디렉터리 경유 접근/쓰기는 차단된다(${cursor})`,
          { code: "SYMLINK_WRITE_BLOCKED" },
        );
      }
      await assertNoSymlinkAncestors(cursor);
      break;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
}

/**
 * Write UTF-8 content to a private local file (mode 0600) safely:
 * - Pre-existing parent directories keep their original permissions untouched.
 * - Only newly created subdirectories receive mode 0700.
 * - Target file and non-system ancestor symlinks are rejected with COLAW_DENIED (SYMLINK_WRITE_BLOCKED).
 * - File open uses O_NOFOLLOW when available to prevent symlink-following race conditions.
 */
export async function writePrivateLocalFile(targetPath, content, { label = "출력 파일" } = {}) {
  const safePath = guardLocalOnlyFilePath(targetPath, { allowWrite: true, label });
  guardNoSeoIndexing({ targetPath: safePath });

  const absPath = path.resolve(safePath);

  // 1. Reject symlink or directory at exact target path
  const targetStat = await lstatOrNull(absPath);
  if (targetStat) {
    if (targetStat.isSymbolicLink()) {
      throw new ColawPeritiaImportError(
        "COLAW_DENIED",
        `${label}: 심볼릭 링크 파일 대상 쓰기는 차단된다(${absPath})`,
        { code: "SYMLINK_WRITE_BLOCKED" },
      );
    }
    if (targetStat.isDirectory()) {
      throw new ColawPeritiaImportError("COLAW_BAD_INPUT", `${label}: 대상 경로가 디렉터리다(${absPath})`);
    }
  }

  // 2. Walk up from parent directory to collect non-existent subdirectories and find nearest existing ancestor
  const missingDirs = [];
  let cursor = path.dirname(absPath);
  let existingAncestor = null;
  while (true) {
    const st = await lstatOrNull(cursor);
    if (st) {
      if (st.isSymbolicLink() && !SYSTEM_SYMLINK_ALIASES.has(cursor)) {
        throw new ColawPeritiaImportError(
          "COLAW_DENIED",
          `${label}: 심볼릭 링크 디렉터리를 경유한 쓰기는 차단된다(${cursor})`,
          { code: "SYMLINK_WRITE_BLOCKED" },
        );
      }
      if (!st.isDirectory()) {
        throw new ColawPeritiaImportError("COLAW_BAD_INPUT", `${label}: 상위 경로가 디렉터리가 아니다(${cursor})`);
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
    await assertNoSymlinkAncestors(existingAncestor);
    const realAncestor = await fsp.realpath(existingAncestor);
    const relFromAncestor = path.relative(existingAncestor, absPath);
    const resolvedTarget = path.join(realAncestor, relFromAncestor);
    guardNoSeoIndexing({ targetPath: resolvedTarget });
  }

  // 4. Create ONLY missing subdirectories (shallowest first) and restrict permissions ONLY on newly created dirs
  missingDirs.reverse();
  const createdDirs = [];
  for (const dir of missingDirs) {
    try {
      await fsp.mkdir(dir, { mode: 0o700 });
      await fsp.chmod(dir, 0o700);
      createdDirs.push(dir);
    } catch (e) {
      if (e?.code === "EEXIST") {
        // Race: directory appeared concurrently; re-verify it is not a symlink and do NOT chmod it
        const st = await lstatOrNull(dir);
        if (!st || st.isSymbolicLink() || !st.isDirectory()) {
          throw new ColawPeritiaImportError(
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

  // 5. Open with O_NOFOLLOW + 0600 so the kernel refuses symlink targets atomically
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
      throw new ColawPeritiaImportError(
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
      throw new ColawPeritiaImportError("COLAW_DENIED", `${label}: 일반 파일이 아닌 대상에 쓰기를 차단했다(${absPath})`, {
        code: "SYMLINK_WRITE_BLOCKED",
      });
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
