// Known colaw calculation bug defenses (§8.3 of docs/colaw-fee-logic.md).

export const CRITICAL_HOUSING_ROUTES = {
  F1003: {
    targetCode: "F1015",
    targetName: "매매(주택)",
    reason: "F1003(매매 주택외 건물·토지)에서 주택 선택 시 취득세 자릿수 깨짐(세액#세율 미분리) 및 교육세 NaN 버그가 발생한다.",
  },
  F1007: {
    targetCode: "F1022",
    targetName: "낙찰이전(주택)",
    reason: "F1007(낙찰이전 주택외 건물·토지)에서 주택 선택 시 취득세 자릿수 깨짐 및 2020-01 구세율 버그가 발생한다.",
  },
  F1008: {
    targetCode: "F1017",
    targetName: "법인취득(매매-주택)",
    reason: "F1008(법인취득 주택외 건물·토지)에서 주택 선택 시 취득세 자릿수 깨짐 버그가 발생한다.",
  },
};

export const COLAW_BUG_WARNINGS = {
  F1003: {
    severity: "critical",
    code: "COLAW_BUG_F1003_HOUSING",
    title: "비주택 매매 화면 주택 선택 치명 버그",
    summary: "F1003에서 '주택' 선택 시 취득세 자릿수 깨짐 및 교육세 NaN이 발생한다. 주택 매매는 반드시 F1015(매매(주택))를 사용해야 한다.",
    statute: "지방세법 제11조①8호·제13조의2①",
  },
  F1007: {
    severity: "critical",
    code: "COLAW_BUG_F1007_HOUSING",
    title: "비주택 낙찰 화면 주택 선택 치명 버그",
    summary: "F1007에서 '주택' 선택 시 취득세 자릿수 깨짐 및 구세율 오류가 발생한다. 주택 낙찰은 반드시 F1022(낙찰이전(주택))를 사용해야 한다.",
    statute: "지방세법 제11조①8호·제13조의2①",
  },
  F1008: {
    severity: "critical",
    code: "COLAW_BUG_F1008_HOUSING",
    title: "법인 비주택 취득 화면 주택 선택 치명 버그",
    summary: "F1008에서 '주택' 선택 시 취득세 자릿수 깨짐 오류가 발생한다. 법인 주택 취득은 반드시 F1017(법인취득(매매-주택))을 사용해야 한다.",
    statute: "지방세법 제11조①8호·제13조의2①",
  },
  F7004: {
    severity: "high",
    code: "COLAW_BUG_F7004_OLD_RATE",
    title: "신탁재산처분 주택 취득세 옛 세율 주의",
    summary: "F7004에서 주택 취득 시 6~9억 구간을 2% 고정(현행 1~3% 비례산식 미반영)으로 계산하고 다주택 중과가 누락된다.",
    statute: "지방세법 제11조①8호 (2020-01-01 개정 산식)",
  },
  F7006: {
    severity: "high",
    code: "COLAW_BUG_F7006_OLD_RATE",
    title: "수탁자 고유재산 전환 주택 취득세 옛 세율 주의",
    summary: "F7006에서 주택 취득 시 6~9억 구간을 2% 고정으로 계산하고 다주택 중과가 누락된다.",
    statute: "지방세법 제11조①8호 (2020-01-01 개정 산식)",
  },
  F1005: {
    severity: "high",
    code: "COLAW_BUG_F1005_HOUSING_OLD_RATE",
    title: "비주택 부담부증여 화면 주택 선택 옛 세율 주의",
    summary: "F1005에서 주택 분기를 고르면 2020-01판 세율(4% 상한, 다주택 8%·12% 중과 누락)로 계산된다. 주택 부담부증여는 F1018(부담부증여(주택)) 사용을 권장한다.",
    statute: "지방세법 제13조의2①",
  },
  F7001: {
    severity: "medium",
    code: "COLAW_BUG_F7001_EFILING_FEE",
    title: "신탁설정 전자신청 등기신청수수료 누락 주의",
    summary: "F7001 전자신청 시 신탁등기만 전자신청하면 0원(법령 4,000원), 소유권이전+신탁 전자신청 시 10,000원(법령 14,000원)으로 4,000원이 누락된다.",
    statute: "등기사항증명서 등 수수료규칙 제5조의5③, 예규 4의2",
  },
  J3007: {
    severity: "medium",
    code: "COLAW_BUG_J3007_OLD_CANCEL_FEE",
    title: "경매개시결정 이의 말소촉탁수수료 구단가 주의",
    summary: "J3007의 경매기입등기 말소 촉탁 수수료가 2025-08-01 개정 전 단가(필지당 3,000원)로 계산된다(현행 4,000원).",
    statute: "등기사항증명서 등 수수료규칙 제5조의2④ (2025-08-01 개정)",
  },
  F2009: {
    severity: "low",
    code: "COLAW_BUG_F2009_MIN_TAX",
    title: "선박 근저당권 설정 등록면허세 최저세액 누락 주의",
    summary: "F2009에서 채권최고액 750만원 미만일 때 0.2% 계산액이 최저세액 15,000원 미만(예: 185만원 → 3,700원)으로 과소 산정된다.",
    statute: "지방세법 제28조① 단서",
  },
  H2003: {
    severity: "low",
    code: "COLAW_BUG_H2003_STAMP_ROUNDING",
    title: "임시지위 가처분 인지 끝수 처리 주의",
    summary: "H2003에서 본안 인지액을 1천원 단위로 올린 뒤 1/2로 나누어 법령상 100원 미만 버림 결과와 차이가 날 수 있다.",
    statute: "민사소송 등 인지법 제2조②·제9조②·제16조",
  },
  H4003: {
    severity: "low",
    code: "COLAW_BUG_H4003_STAMP_ROUNDING",
    title: "임시지위 가처분 이의/취소 인지 끝수 처리 주의",
    summary: "H4003에서 본안 인지액을 1천원 단위로 올린 뒤 1/2로 나누어 법령상 100원 미만 버림 결과와 차이가 날 수 있다.",
    statute: "민사소송 등 인지법 제2조②·제9조②·제16조",
  },
};

export function detectHousingInInput(input = {}, fields = {}) {
  const prop = String(input.propertyType ?? input.estateType ?? input.부동산종류 ?? "").trim();
  if (input.isHousing === true || /^주택($|\s|\(|단독|공동|집합)/.test(prop)) {
    return true;
  }
  const f = fields || {};
  for (const [k, v] of Object.entries(f)) {
    const ks = String(k).trim();
    const vs = String(v ?? "").trim();
    if ((ks === "rdobox1_1" || ks === "#rdobox1_1") && (v === true || vs === "true" || vs === "1" || vs === "on")) {
      return true;
    }
    if ((ks === "rdobox1" || ks === "부동산종류") && (vs === "1" || /^주택/.test(vs))) {
      return true;
    }
    if (/주택\(단독/.test(ks) && (v === true || vs === "true" || vs === "on")) {
      return true;
    }
  }
  return false;
}

export function checkCriticalHousingBug(code, input = {}, fields = {}) {
  const normCode = String(code || "").trim().toUpperCase();
  const route = CRITICAL_HOUSING_ROUTES[normCode];
  if (!route) return { hasBug: false };
  const isHousing = detectHousingInInput(input, fields);
  if (!isHousing) return { hasBug: false };
  return {
    hasBug: true,
    fromCode: normCode,
    targetCode: route.targetCode,
    targetName: route.targetName,
    reason: route.reason,
  };
}

export function getBugWarnings(code) {
  const normCode = String(code || "").trim().toUpperCase();
  const entry = COLAW_BUG_WARNINGS[normCode];
  return entry ? [entry] : [];
}
