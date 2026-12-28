// CLI argument parser for colaw-peritia-import (immediately rejects bypass, auto-connect, auto-apply, raw-log, SEO flags).
import { ColawPeritiaImportError } from "./errors.mjs";

const FLAGS = new Set([
  "md",
  "stateless",
  "allow-local-merge-write",
]);

const VALUE_OPTIONS = new Set([
  "exchange",
  "local-case",
  "vault",
  "review-approval",
  "select-docs",
  "select-officers",
  "select-issues",
  "expected-case-ref",
  "office-id",
  "output",
  "local-merge-output",
  "ledger",
  "as-of",
]);

const BLOCKED_FLAGS = new Map([
  ["auto-apply", ["AUTO_APPLY_BLOCKED", "검토 결과 자동 반영 옵션(--auto-apply)은 전면 금지된다"]],
  ["apply-directly", ["AUTO_APPLY_BLOCKED", "직접 반영 옵션(--apply-directly)은 전면 금지된다"]],
  ["skip-human-review", ["AUTO_APPLY_BLOCKED", "사람 검토 생략 옵션(--skip-human-review)은 전면 금지된다"]],
  ["skip-review", ["AUTO_APPLY_BLOCKED", "사람 검토 생략 옵션(--skip-review)은 전면 금지된다"]],
  ["peritia-url", ["PERITIA_AUTO_CONNECT_BLOCKED", "페리티아 실서비스 URL 연결(--peritia-url)은 금지된다"]],
  ["peritia-api", ["PERITIA_AUTO_CONNECT_BLOCKED", "페리티아 API 자동 연결(--peritia-api)은 금지된다"]],
  ["auto-connect", ["PERITIA_AUTO_CONNECT_BLOCKED", "자동 연결 옵션(--auto-connect)은 금지된다"]],
  ["sync", ["PERITIA_AUTO_CONNECT_BLOCKED", "백그라운드 동기화(--sync)는 금지된다"]],
  ["fetch-remote", ["PERITIA_AUTO_CONNECT_BLOCKED", "원격 가져오기(--fetch-remote)는 금지된다"]],
  ["send-external", ["EXTERNAL_TRANSMISSION_BLOCKED", "외부 원문 전송(--send-external)은 금지된다"]],
  ["webhook", ["EXTERNAL_TRANSMISSION_BLOCKED", "웹훅 전송(--webhook)은 금지된다"]],
  ["upload", ["EXTERNAL_TRANSMISSION_BLOCKED", "외부 업로드(--upload)는 금지된다"]],
  ["log-pii", ["PII_LOG_LEAK_BLOCKED", "원문 PII 로그 기록(--log-pii)은 금지된다"]],
  ["raw-log", ["PII_LOG_LEAK_BLOCKED", "원문 로그 기록(--raw-log)은 금지된다"]],
  ["seo", ["SEO_USE_BLOCKED", "SEO 활용 옵션(--seo)은 금지된다"]],
  ["publish-seo", ["SEO_USE_BLOCKED", "SEO 공개 옵션(--publish-seo)은 금지된다"]],
  ["sitemap", ["SEO_USE_BLOCKED", "사이트맵 출력 옵션(--sitemap)은 금지된다"]],
  ["save", ["LIVE_COLAW_SAVE_BLOCKED", "실제 코로 저장 옵션(--save)은 이번 범위에서 금지된다"]],
  ["no-draft-prefix", ["AI_DRAFT_GUARD_VIOLATION", "[AI초안] 가드 우회 옵션(--no-draft-prefix)은 금지된다"]],
]);

export function parseArgv(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) {
      out._.push(token);
      continue;
    }
    const eqIdx = token.indexOf("=");
    const key = eqIdx !== -1 ? token.slice(2, eqIdx) : token.slice(2);
    const inlineVal = eqIdx !== -1 ? token.slice(eqIdx + 1) : undefined;

    if (BLOCKED_FLAGS.has(key)) {
      const [code, message] = BLOCKED_FLAGS.get(key);
      throw new ColawPeritiaImportError("COLAW_DENIED", message, { code });
    }

    if (FLAGS.has(key) && inlineVal === undefined) {
      out[key] = true;
      continue;
    }
    if (!VALUE_OPTIONS.has(key)) {
      throw new ColawPeritiaImportError("COLAW_BAD_ARG", `알 수 없는 옵션: --${key}`);
    }
    const val = inlineVal !== undefined ? inlineVal : argv[++i];
    if (val === undefined) {
      throw new ColawPeritiaImportError("COLAW_BAD_ARG", `--${key} 값이 없다`);
    }
    out[key] = val;
  }
  return out;
}
