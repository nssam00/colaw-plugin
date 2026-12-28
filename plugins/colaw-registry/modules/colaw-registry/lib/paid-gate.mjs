// Paid registry view/issuance confirmation gate and fee estimator for colaw-registry.
import { createHash } from "node:crypto";
import { ColawRegistryError } from "./errors.mjs";

export const VALID_KINDS = new Set(["real_estate", "corporate"]);
export const VALID_MODES = new Set(["view", "issue"]);

// Reference statutory IROS fee (KRW). Actual colaw credit/point fee is shown on colaw UI before manual confirmation.
export const REFERENCE_FEES_KRW = {
  view: 700,
  issue: 1000,
};

export function normalizePaidTarget({ kind, mode, target }) {
  const k = String(kind || "").trim();
  const m = String(mode || "").trim();
  const t = String(target || "").replace(/\s+/g, " ").trim();

  if (!VALID_KINDS.has(k)) {
    throw new ColawRegistryError("COLAW_BAD_ARG", `--kind 는 real_estate 또는 corporate 여야 한다: ${kind}`);
  }
  if (!VALID_MODES.has(m)) {
    throw new ColawRegistryError("COLAW_BAD_ARG", `--mode 는 view(열람) 또는 issue(발급) 여야 한다: ${mode}`);
  }
  if (!t) {
    throw new ColawRegistryError("COLAW_BAD_ARG", "--target (고유번호·소재지번 또는 법인 상호·등기번호)이 비어 있다");
  }
  return { kind: k, mode: m, target: t };
}

export function computeConfirmToken({ kind, mode, target }) {
  const norm = normalizePaidTarget({ kind, mode, target });
  const digest = createHash("sha256")
    .update(`${norm.kind}|${norm.mode}|${norm.target}`)
    .digest("hex")
    .slice(0, 12)
    .toUpperCase();
  return `PAID-CONFIRM-${digest}`;
}

export function buildPaidIssuePlan({ kind, mode, target, copies = 1, extra = {} } = {}) {
  const norm = normalizePaidTarget({ kind, mode, target });
  const count = Number(copies);
  if (!Number.isInteger(count) || count < 1 || count > 20) {
    throw new ColawRegistryError("COLAW_BAD_ARG", `발급/열람 부수(copies)는 1~20 정수여야 한다: ${copies}`);
  }

  const unitFeeKrw = REFERENCE_FEES_KRW[norm.mode];
  const estimatedIrosFeeKrw = unitFeeKrw * count;
  const confirmToken = computeConfirmToken(norm);

  return {
    status: "confirmation_required",
    executed: false,
    paidBlockedByDefault: true,
    kind: norm.kind,
    kindLabel: norm.kind === "real_estate" ? "부동산 등기사항증명서" : "법인 등기사항증명서",
    mode: norm.mode,
    modeLabel: norm.mode === "view" ? "열람(유료)" : "발급(유료)",
    target: norm.target,
    copies: count,
    extra,
    feeEstimate: {
      unitIrosFeeKrw: unitFeeKrw,
      estimatedIrosFeeKrw,
      currency: "KRW",
      note: "대법원 인터넷등기소 기본 수수료(열람 700원 / 발급 1,000원) 참고치이며, 코로 포인트/크레딧·부가 수수료가 별도 적용될 수 있으므로 코로 화면에서 최종 금액을 확인한다.",
    },
    confirmToken,
    userChecklist: [
      `대상(${norm.kind === "real_estate" ? "부동산" : "법인"}): ${norm.target}`,
      `구분: ${norm.mode === "view" ? "열람" : "발급"} × ${count}건 (참고 수수료 ${estimatedIrosFeeKrw.toLocaleString("en-US")}원 + 코로 포인트/크레딧 별도 확인)`,
      "기발급 등기부등본 또는 로컬 PDF가 있는지 먼저 확인했는가?",
      `실행 확인이 필요하면 확인 토큰(${confirmToken})을 명시적으로 전달해 검증한다(현재 자동 과금 실행은 코드 레벨 차단).`,
    ],
  };
}

export function verifyPaidConfirmation({ kind, mode, target, confirmPaid = false, confirmToken = "" } = {}) {
  const norm = normalizePaidTarget({ kind, mode, target });
  if (!confirmPaid) {
    throw new ColawRegistryError(
      "COLAW_DENIED",
      "유료 등기부 열람·발급은 사용자 명시 확인(--confirm-paid) 없이는 실행할 수 없다. 먼저 issue-plan으로 비용·대상을 안내하고 사용자 승인을 받는다.",
    );
  }
  const expected = computeConfirmToken(norm);
  const actual = String(confirmToken || "").trim().toUpperCase();
  if (!actual || actual !== expected) {
    throw new ColawRegistryError(
      "COLAW_DENIED",
      `유료 열람·발급 확인 토큰 불일치 또는 누락 (기대값: ${expected}, 입력값: ${actual || "(없음)"}).`,
    );
  }
  return { confirmed: true, token: expected, ...norm };
}
