// Client-facing officer expiry notice draft generator (outbound dispatch strictly blocked).
import { mask } from "./errors.mjs";
import { guardNoOutboundDispatch } from "./guard.mjs";

const RISK_LABEL_KO = {
  critical: "매우높음(등기기한 경과·과태료 위험)",
  high: "높음(즉시 확인)",
  medium: "주의(당월·30일 내 만료)",
  low: "사전안내(60~90일)",
  none: "정상",
};

const BUCKET_LABEL_KO = {
  expired: "만료 경과",
  due_this_month: "당월 만료",
  due_30d: "30일 내 임박",
  due_60d: "60일 내 임박",
  due_90d: "90일 내 임박",
  missing_data: "일자 누락",
  normal: "정상",
  inactive: "말소/퇴임",
};

export function generateNoticeDraft(
  reconciled,
  {
    format = "both",
    officeName = "[법무사 사무소명]",
    contactNote = "[담당자/연락처 수동 기입]",
    send = false,
    channel = "",
  } = {},
) {
  if (send || channel) {
    guardNoOutboundDispatch(channel || "notice");
  }

  const companyDisplay = reconciled.companyName || reconciled.corpKey;
  const regNoDisplay = reconciled.corpRegNo ? ` (법인등록번호: ${reconciled.corpRegNo})` : "";
  const clientTargets = (reconciled.officers || []).filter(
    (o) =>
      o.active &&
      !o.cancelledReintroduced &&
      ["expired", "due_this_month", "due_30d"].includes(o.expiryBucket),
  );

  const internalReviewItems = (reconciled.officers || []).filter(
    (o) => o.cancelledReintroduced || o.manualReviewRequired || o.expiryBucket === "missing_data",
  );

  const mdLines = [
    `> **[안내문 초안 — 알림톡·문자·메일·팩스 자동 발송 차단됨 / 법무사 검토 후 수동 안내 필요]**`,
    ``,
    `# [${companyDisplay}] 임원 임기만료 및 변경등기 안내`,
    ``,
    `- 수신: ${companyDisplay}${regNoDisplay} 대표이사 귀하`,
    `- 기준일: ${reconciled.asOfDate} (대상 월: ${reconciled.targetMonth})`,
    `- 문서 식별자: \`${reconciled.idempotencyKey}\` (v${reconciled.deduplication?.documentVersion || 1})`,
    ``,
    `안녕하세요, ${officeName}입니다.`,
    `귀사의 법인등기사항증명서 및 임기 관리 내역을 대조한 결과, 아래와 같이 임기 만료(또는 경과) 예정 임원이 확인되어 안내드립니다.`,
    ``,
    `## 1. 만기 대상 임원 및 법정 등기기한`,
    ``,
  ];

  if (clientTargets.length === 0) {
    mdLines.push(`이번 기준 월(${reconciled.targetMonth}) 및 30일 이내에 만료되는 현행 임원이 없습니다.`);
  } else {
    mdLines.push(
      `| 직위 | 성명 | 구분 | 유효 만료일 | 법정 등기기한(2주) | 과태료 위험 | 변경유형 후보 |`,
      `| --- | --- | --- | --- | --- | --- | --- |`,
    );
    for (const o of clientTargets) {
      mdLines.push(
        `| ${o.position} | ${o.name} | ${BUCKET_LABEL_KO[o.expiryBucket] || o.expiryBucket} | ${o.effectiveExpiryDate || "-"} | ${o.registrationDeadline || "-"} | ${RISK_LABEL_KO[o.fineRisk?.level] || "-"} | ${(o.changeTypeCandidates || []).join("/")} |`,
      );
    }
  }

  mdLines.push(
    ``,
    `## 2. 상법상 등기기한 및 과태료 유의사항`,
    ``,
    `- **등기기한(본점 2주 원칙)**: 임원이 중임(연임)하거나 퇴임·신규 취임하는 경우, 만료일(또는 결의일)로부터 **2주(14일) 이내**에 본점 소재지 관할 등기소에 변경등기를 신청해야 합니다.`,
    `- **과태료 위험(상법 제635조)**: 정당한 사유 없이 등기기한을 경과하면 대표이사 개인에게 **500만 원 이하의 과태료**가 부과될 수 있습니다.`,
    `- **임기 연장 착오 주의**: 법인 정관에 별도 규정이나 정기주총 종결 시 연장 요건이 없는 한, 등기부상 만료일이 지나면 즉시 후임 선임 또는 중임 결의가 필요합니다.`,
    ``,
    `## 3. 진행 의사 회신 요청 및 기본 준비서류(중임 기준)`,
    ``,
    `각 대상 임원별로 **① 중임(연임)** / **② 퇴임** / **③ 후임자 선임** 중 원하시는 방향을 회신해 주시면 주주총회·이사회 의사록 및 등기 서류를 준비하겠습니다.`,
    `- 법인인감도장 및 법인인감증명서(필요 시)`,
    `- 중임·취임 임원의 인감증명서 1통, 주민등록표초본 1통, 인감도장(취임승낙서 날인용)`,
    `- 주주명부(최신본) 및 정관 사본(임기 단축·연장 및 이사회 규정 확인용)`,
    ``,
    `---`,
    `문의: ${officeName} / ${contactNote}`,
  );

  if (internalReviewItems.length > 0 || (reconciled.isolation?.blockedForeignCount || 0) > 0) {
    mdLines.push(
      ``,
      `## [내부 법무사 확인용 메모 — 의뢰인 전달 제외]`,
      ``,
    );
    for (const o of internalReviewItems) {
      const codes = (o.conflicts || []).map((c) => `${c.code}: ${c.message}`).join(" / ");
      mdLines.push(`- **${o.position} ${o.name}** (${BUCKET_LABEL_KO[o.expiryBucket] || o.expiryBucket}): ${codes || "수동 검토 필요"}`);
    }
    if ((reconciled.isolation?.blockedForeignCount || 0) > 0) {
      mdLines.push(`- **타 법인 혼입 차단**: 타 법인 행 ${reconciled.isolation.blockedForeignCount}건을 자동 격리 제외했습니다.`);
    }
  }

  const markdown = mdLines.join("\n");
  const textLines = [
    `[안내문 초안 - 자동 발송 차단됨 / 법무사 확인 후 수동 전달]`,
    `[${companyDisplay}] 임원 임기만료 안내 (기준일 ${reconciled.asOfDate})`,
    ``,
    ...clientTargets.map(
      (o, i) =>
        `${i + 1}. ${o.position} ${o.name} | ${BUCKET_LABEL_KO[o.expiryBucket]} | 만료일 ${o.effectiveExpiryDate || "-"} | 등기기한 ${o.registrationDeadline || "-"} | 위험 ${RISK_LABEL_KO[o.fineRisk?.level] || "-"}`,
    ),
    ...(clientTargets.length === 0 ? [`당월 및 30일 내 만료 대상 임원이 없습니다.`] : []),
    ``,
    `※ 임기 만료일로부터 2주 이내 본점 변경등기 미신청 시 상법 제635조에 따라 500만 원 이하 과태료가 부과될 수 있습니다.`,
    `※ 중임/퇴임 여부를 회신해 주시면 의사록 등 변경등기 초안을 안내드리겠습니다. (${officeName} / ${contactNote})`,
  ];
  const text = textLines.join("\n");

  const payload = {
    schemaVersion: reconciled.schemaVersion,
    officeId: reconciled.officeId,
    corpKey: reconciled.corpKey,
    companyName: reconciled.companyName,
    corpRegNo: reconciled.corpRegNo,
    idempotencyKey: reconciled.idempotencyKey,
    documentVersion: reconciled.deduplication?.documentVersion || 1,
    duplicateNoticeSuppressed: Boolean(reconciled.deduplication?.duplicateNoticeSuppressed),
    dispatchStatus: "DRAFT_ONLY_DISPATCH_BLOCKED",
    outboundDispatchBlocked: true,
    blockedChannels: ["alimtalk", "sms", "email", "fax"],
    clientTargetCount: clientTargets.length,
    internalMemoCount: internalReviewItems.length,
    ...(format === "markdown" ? { markdown } : format === "text" ? { text } : { markdown, text }),
  };

  return mask(payload);
}
