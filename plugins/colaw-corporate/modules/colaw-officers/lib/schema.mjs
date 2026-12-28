// Schema validator for colaw-officers output (v1.0.0) compatible with NSM-14106 and NSM-15276.
import { ColawOfficersError } from "./errors.mjs";
import { SCHEMA_VERSION } from "./reconciler.mjs";

export function validateReconcileSchema(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object") {
    throw new ColawOfficersError("COLAW_BAD_INPUT", "검증 대상 JSON이 객체가 아니다");
  }
  if (doc.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion 불일치: 기대 ${SCHEMA_VERSION}, 실제 ${doc.schemaVersion}`);
  }
  if (!doc.officeId || typeof doc.officeId !== "string") {
    errors.push("officeId 누락");
  }
  if (!doc.corpKey || typeof doc.corpKey !== "string") {
    errors.push("corpKey 누락");
  }
  if (!doc.idempotencyKey || typeof doc.idempotencyKey !== "string") {
    errors.push("idempotencyKey 누락");
  }
  if (!doc.asOfDate || !/^\d{4}-\d{2}-\d{2}$/.test(doc.asOfDate)) {
    errors.push(`asOfDate 형식 오류: ${doc.asOfDate}`);
  }
  if (!doc.targetMonth || !/^\d{4}-\d{2}$/.test(doc.targetMonth)) {
    errors.push(`targetMonth 형식 오류: ${doc.targetMonth}`);
  }
  if (!doc.isolation || doc.isolation.officeIsolated !== true) {
    errors.push("isolation.officeIsolated === true 누락");
  }
  if (!doc.deduplication || typeof doc.deduplication.documentVersion !== "number") {
    errors.push("deduplication 객체 누락");
  }
  if (!doc.summary || typeof doc.summary !== "object") {
    errors.push("summary 객체 누락");
  }
  if (!Array.isArray(doc.officers)) {
    errors.push("officers 배열 누락");
  }
  if (!doc.downstream?.week7_officerChange_NSM14106 || !Array.isArray(doc.downstream.week7_officerChange_NSM14106.targets)) {
    errors.push("downstream.week7_officerChange_NSM14106.targets 누락");
  }
  if (!doc.downstream?.week_meetingPrep_NSM15276 || !Array.isArray(doc.downstream.week_meetingPrep_NSM15276.agendas)) {
    errors.push("downstream.week_meetingPrep_NSM15276.agendas 누락");
  }
  if (!doc.safety || doc.safety.outboundDispatchBlocked !== true) {
    errors.push("safety.outboundDispatchBlocked === true 누락");
  }

  if (errors.length) {
    throw new ColawOfficersError("COLAW_BAD_INPUT", `정형 스키마 검증 실패: ${errors.join("; ")}`);
  }

  return {
    valid: true,
    schemaVersion: doc.schemaVersion,
    officeId: doc.officeId,
    corpKey: doc.corpKey,
    idempotencyKey: doc.idempotencyKey,
    officerCount: doc.officers.length,
    week7TargetCount: doc.downstream.week7_officerChange_NSM14106.targets.length,
    meetingAgendaCount: doc.downstream.week_meetingPrep_NSM15276.agendas.length,
    outboundDispatchBlocked: doc.safety.outboundDispatchBlocked,
  };
}
