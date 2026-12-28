// Schema validator for colaw-meeting-prep output (v1.0.0).
import { ColawMeetingPrepError } from "./errors.mjs";
import { PLUGIN_NAME, SCHEMA_VERSION } from "./planner.mjs";

export function validateMeetingPrepSchema(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object") {
    throw new ColawMeetingPrepError("COLAW_BAD_INPUT", "검증 대상 JSON이 객체가 아니다");
  }
  if (doc.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion 불일치: 기대 ${SCHEMA_VERSION}, 실제 ${doc.schemaVersion}`);
  }
  if (doc.plugin !== PLUGIN_NAME) {
    errors.push(`plugin 불일치: 기대 ${PLUGIN_NAME}, 실제 ${doc.plugin}`);
  }
  for (const key of ["officeId", "corpKey", "asOfDate", "round", "documentVersion", "meetingPrepKey"]) {
    if (!doc[key] || typeof doc[key] !== "string") {
      errors.push(`${key} 누락`);
    }
  }
  if (!doc.reusedKeys || !Array.isArray(doc.reusedKeys.officers) || !doc.reusedKeys.asOfDate || !doc.reusedKeys.round || !doc.reusedKeys.documentVersion) {
    errors.push("reusedKeys(officers, asOfDate, round, documentVersion) 누락");
  }
  if (!doc.isolation || doc.isolation.officeIsolated !== true) {
    errors.push("isolation.officeIsolated === true 누락");
  }
  if (!Array.isArray(doc.agendaReadiness)) errors.push("agendaReadiness 배열 누락");
  if (!Array.isArray(doc.organMismatches)) errors.push("organMismatches 배열 누락");
  if (!doc.noticeReadiness || !Array.isArray(doc.noticeReadiness.items)) errors.push("noticeReadiness.items 누락");
  if (!doc.resolutionReadiness || !Array.isArray(doc.resolutionReadiness.items)) errors.push("resolutionReadiness.items 누락");
  if (!doc.attachmentReadiness || !Array.isArray(doc.attachmentReadiness.items)) errors.push("attachmentReadiness.items 누락");
  if (!Array.isArray(doc.missingInputs)) errors.push("missingInputs 배열 누락");
  if (!doc.changeHandoff || doc.changeHandoff.targetIssue !== "NSM-14106") {
    errors.push("changeHandoff(targetIssue=NSM-14106) 누락");
  }
  if (
    !doc.safety ||
    doc.safety.dispatchBlocked !== true ||
    doc.safety.signingBlocked !== true ||
    doc.safety.filingBlocked !== true ||
    doc.safety.paymentBlocked !== true ||
    doc.safety.paidIssuanceBlocked !== true ||
    doc.safety.autoLoginBlocked !== true
  ) {
    errors.push("safety 하드 차단 필드 불충족");
  }

  if (errors.length) {
    throw new ColawMeetingPrepError("COLAW_BAD_INPUT", `정형 스키마 검증 실패: ${errors.join("; ")}`);
  }

  return {
    valid: true,
    schemaVersion: doc.schemaVersion,
    plugin: doc.plugin,
    officeId: doc.officeId,
    corpKey: doc.corpKey,
    meetingPrepKey: doc.meetingPrepKey,
    agendaCount: doc.agendaReadiness.length,
    organMismatchCount: doc.organMismatches.length,
    missingInputCount: doc.missingInputs.length,
    readyForChangeDraft: Boolean(doc.readyForChangeDraft),
    aiDraftGuardApplied: Boolean(doc.safety.aiDraftGuardApplied),
  };
}
