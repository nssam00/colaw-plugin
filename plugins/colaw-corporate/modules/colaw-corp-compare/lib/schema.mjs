// Schema validator for colaw-corp-compare output (v1.0.0) compatible with NSM-15276 & NSM-14106.
import { ColawCorpCompareError } from "./errors.mjs";
import { PLUGIN_NAME, SCHEMA_VERSION } from "./comparator.mjs";

const ALLOWED_FIELD_STATUS = new Set([
  "matched",
  "single_source_verified",
  "mismatch",
  "missing",
  "user_confirmation_required",
]);

export function validateCompareSchema(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object") {
    throw new ColawCorpCompareError("COLAW_BAD_INPUT", "검증 대상 JSON이 객체가 아니다");
  }
  if (doc.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion 불일치: 기대 ${SCHEMA_VERSION}, 실제 ${doc.schemaVersion}`);
  }
  if (doc.plugin !== PLUGIN_NAME) {
    errors.push(`plugin 불일치: 기대 ${PLUGIN_NAME}, 실제 ${doc.plugin}`);
  }
  if (!doc.officeId || typeof doc.officeId !== "string") errors.push("officeId 누락");
  if (!doc.corpKey || typeof doc.corpKey !== "string") errors.push("corpKey 누락");
  if (!doc.idempotencyKey || typeof doc.idempotencyKey !== "string") errors.push("idempotencyKey 누락");
  if (!doc.asOfDate || !/^\d{4}-\d{2}-\d{2}$/.test(doc.asOfDate)) errors.push(`asOfDate 형식 오류: ${doc.asOfDate}`);
  if (!doc.targetMonth || !/^\d{4}-\d{2}$/.test(doc.targetMonth)) errors.push(`targetMonth 형식 오류: ${doc.targetMonth}`);
  if (!doc.isolation || doc.isolation.officeIsolated !== true) errors.push("isolation.officeIsolated === true 누락");
  if (!doc.sourceRegistry || typeof doc.sourceRegistry !== "object") errors.push("sourceRegistry 누락");
  if (!doc.deduplication || typeof doc.deduplication.documentVersion !== "number") errors.push("deduplication 누락");
  if (!doc.summary || typeof doc.summary !== "object") errors.push("summary 누락");

  if (!Array.isArray(doc.fieldMatrix)) {
    errors.push("fieldMatrix 배열 누락");
  } else {
    for (let i = 0; i < doc.fieldMatrix.length; i++) {
      const f = doc.fieldMatrix[i];
      if (!f.section || !f.fieldKey || !Array.isArray(f.sources) || !ALLOWED_FIELD_STATUS.has(f.status)) {
        errors.push(`fieldMatrix[${i}] 필수 키 또는 status 오류`);
      }
      if (!("asOfDate" in f)) {
        errors.push(`fieldMatrix[${i}].asOfDate 키 누락`);
      }
    }
  }

  if (!Array.isArray(doc.officerExpiryList)) errors.push("officerExpiryList 배열 누락");
  if (!Array.isArray(doc.beforeAfterTable)) errors.push("beforeAfterTable 배열 누락");
  if (!Array.isArray(doc.userConfirmations)) errors.push("userConfirmations 배열 누락");

  if (!doc.downstream?.week_meetingPrep_NSM15276 || !Array.isArray(doc.downstream.week_meetingPrep_NSM15276.agendas)) {
    errors.push("downstream.week_meetingPrep_NSM15276.agendas 누락");
  }
  if (!doc.downstream?.week7_officerChange_NSM14106 || !Array.isArray(doc.downstream.week7_officerChange_NSM14106.targets)) {
    errors.push("downstream.week7_officerChange_NSM14106.targets 누락");
  }

  if (!doc.safety || doc.safety.readOnly !== true || doc.safety.writeBlocked !== true || doc.safety.caseCreationRequired !== false) {
    errors.push("safety 읽기 전용 잠금 필드 불충족");
  }

  if (errors.length) {
    throw new ColawCorpCompareError("COLAW_BAD_INPUT", `정형 스키마 검증 실패: ${errors.join("; ")}`);
  }

  return {
    valid: true,
    schemaVersion: doc.schemaVersion,
    plugin: doc.plugin,
    officeId: doc.officeId,
    corpKey: doc.corpKey,
    idempotencyKey: doc.idempotencyKey,
    fieldCount: doc.fieldMatrix.length,
    officerCount: doc.officerExpiryList.length,
    beforeAfterCount: doc.beforeAfterTable.length,
    userConfirmationCount: doc.userConfirmations.length,
    meetingAgendaCount: doc.downstream.week_meetingPrep_NSM15276.agendas.length,
    readOnly: doc.safety.readOnly,
    writeBlocked: doc.safety.writeBlocked,
  };
}
