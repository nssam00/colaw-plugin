// 14 Tier-1 core presets with semantic input schemas, validation, and verified colaw DOM mappings.
import { ColawCalcError } from "./errors.mjs";

function toPositiveInt(v, fieldName) {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n <= 0) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `${fieldName} 은(는) 0보다 큰 숫자여야 한다: ${v}`);
  }
  return Math.round(n);
}

function toNonNegInt(v, fallback, fieldName) {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(String(v).replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n < 0) {
    throw new ColawCalcError("COLAW_BAD_INPUT", `${fieldName} 은(는) 0 이상의 정수여야 한다: ${v}`);
  }
  return Math.round(n);
}

function toBool(v, fallback = false) {
  if (v === undefined || v === null || v === "") return fallback;
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (["true", "1", "y", "yes", "on", "예"].includes(s)) return true;
  if (["false", "0", "n", "no", "off", "아니오"].includes(s)) return false;
  return Boolean(v);
}

function normalizeSubmitMethod(v, fallback = "전자") {
  const s = String(v ?? fallback).trim();
  if (["1", "서면", "paper"].includes(s)) return "서면";
  if (["2", "이폼", "eform"].includes(s)) return "이폼";
  if (["3", "전자", "electronic"].includes(s)) return "전자";
  throw new ColawCalcError("COLAW_BAD_INPUT", `제출형태(submitMethod)는 서면/이폼/전자 중 하나여야 한다: ${s}`);
}

function normalizeBuyerType(v, fallback = "개인") {
  const s = String(v ?? fallback).trim();
  if (["1", "개인", "individual"].includes(s)) return "개인";
  if (["2", "법인", "corp", "corporation"].includes(s)) return "법인";
  if (["3", "외국인", "foreigner"].includes(s)) return "외국인";
  throw new ColawCalcError("COLAW_BAD_INPUT", `매입자 구분(buyerType)은 개인/법인/외국인 중 하나여야 한다: ${s}`);
}

function normalizeBondMethod(v, fallback = "할인") {
  const s = String(v ?? fallback).trim();
  if (["1", "할인", "즉시할인", "discount"].includes(s)) return "할인";
  if (["2", "보유", "매입", "hold"].includes(s)) return "보유";
  throw new ColawCalcError("COLAW_BAD_INPUT", `채권 매입방식(bondMethod)은 할인/보유 중 하나여야 한다: ${s}`);
}

function normalizeBondLocation(v, regions) {
  if (v !== undefined && v !== null && v !== "") {
    const s = String(v).trim();
    if (["1", "metro", "특별시", "광역시", "특별시 및 광역시"].includes(s)) return "metro";
    if (["2", "other", "기타", "기타지역"].includes(s)) return "other";
    throw new ColawCalcError("COLAW_BAD_INPUT", `소재지(bondLocation)는 metro/other 중 하나여야 한다: ${s}`);
  }
  if (regions?.bondLocation?.bondLocation) return regions.bondLocation.bondLocation;
  return "metro";
}

function normalizeLocation3(v, regions) {
  if (v !== undefined && v !== null && v !== "") {
    const s = String(v).trim();
    if (["1", "seoul", "서울", "서울특별시"].includes(s)) return "1";
    if (["2", "overcrowded", "과밀", "과밀억제지역-서울외"].includes(s)) return "2";
    if (["3", "non_overcrowded", "지방", "과밀외", "지방-과밀억제지역외"].includes(s)) return "3";
  }
  if (regions?.parsed?.sido === "서울특별시") return "1";
  if (regions?.overcrowded?.isOvercrowdedArea === true) return "2";
  if (regions?.overcrowded?.isOvercrowdedArea === false) return "3";
  return "2";
}

function opRadio(id) {
  return { kind: "radio", id };
}
function opCheck(id, checked) {
  return { kind: "checkbox", id, checked: Boolean(checked) };
}
function opFill(id, value, extra = {}) {
  return { kind: "text", id, value: String(value ?? ""), ...extra };
}
function opSelect(id, value) {
  return { kind: "select", id, value: String(value ?? "") };
}

const SUBMIT_3 = { 서면: "01", 이폼: "02", 전자: "03" };
const SUBMIT_1 = { 서면: "1", 이폼: "2", 전자: "3" };
const BUYER_3 = { 개인: "01", 법인: "02", 외국인: "03" };

export const PRESETS = {
  F1015: {
    code: "F1015",
    name: "매매(주택)",
    normalize(input, regions) {
      const salePrice = toPositiveInt(input.salePrice ?? input.매매가 ?? input.과세표준액, "salePrice(매매가)");
      if (!salePrice) throw new ColawCalcError("COLAW_BAD_INPUT", "F1015 매매(주택)에는 salePrice(매매가)가 필요하다");
      const officialPrice = toNonNegInt(input.officialPrice ?? input.주택공시가격 ?? input.공시가격, 0, "officialPrice(주택공시가격)");
      const bondLocation = normalizeBondLocation(input.bondLocation, regions);
      const regulatedArea = input.regulatedArea !== undefined
        ? toBool(input.regulatedArea)
        : Boolean(regions?.regulatedArea?.isRegulatedArea);
      const rawCount = String(input.houseCount ?? input.주택수 ?? "1").replace(/\D/g, "") || "1";
      const houseCount = Number(rawCount) >= 4 ? "4" : rawCount;
      const houseTypeRaw = String(input.houseType ?? input.주택유형 ?? "공동").trim();
      const houseType = /단독/.test(houseTypeRaw) ? "1" : /고급|별장/.test(houseTypeRaw) ? "3" : "2";
      const shareRaw = String(input.shareType ?? "전체").trim();
      const isPartial = shareRaw === "일부" || shareRaw === "2";
      const taxReduction = String(input.taxReduction ?? input.감면율 ?? "").trim();
      return {
        bondLocation,
        regulatedArea,
        houseCount,
        houseType,
        under85: toBool(input.under85 ?? input.전용85이하, true),
        parcelCount: Math.max(1, toNonNegInt(input.parcelCount ?? input.필지수, 1, "parcelCount")),
        certCount: toNonNegInt(input.certCount ?? input.등본수, 1, "certCount"),
        internetCert: toBool(input.internetCert, true),
        heavyTaxExempt: toBool(input.heavyTaxExempt ?? input.중과제외, false),
        isPartial,
        shareNumerator: toNonNegInt(input.shareNumerator, 1, "shareNumerator"),
        shareDenominator: Math.max(1, toNonNegInt(input.shareDenominator, 1, "shareDenominator")),
        salePrice,
        officialPrice,
        fullOfficialPrice: toNonNegInt(input.fullOfficialPrice ?? officialPrice, officialPrice, "fullOfficialPrice"),
        taxReduction,
        buyerType: normalizeBuyerType(input.buyerType),
        bondExempt: toBool(input.bondExempt, false),
        bondMethod: normalizeBondMethod(input.bondMethod),
        discountRate: input.discountRate !== undefined ? String(input.discountRate) : undefined,
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
        confirmDoc: toBool(input.confirmDoc, false),
        tradeReport: toBool(input.tradeReport, false),
      };
    },
    toDomFields(n) {
      const ops = [
        opRadio(n.bondLocation === "metro" ? "rdobox1_1" : "rdobox1_2"),
        opRadio(n.regulatedArea ? "rdobox2_1" : "rdobox2_2"),
        opSelect("txtbox1", n.houseCount),
        opRadio(`rdobox3_${n.houseType}`),
        opCheck("chkbox1", n.under85),
        opFill("txtbox6", n.parcelCount),
        opFill("txtbox14", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opCheck("chkbox2", n.heavyTaxExempt),
        opRadio(n.isPartial ? "rdobox6_2" : "rdobox6_1"),
      ];
      if (n.isPartial) {
        ops.push(opFill("txtbox9", n.shareNumerator), opFill("txtbox10", n.shareDenominator));
      }
      ops.push(opFill("txtbox2", n.salePrice));
      if (n.isPartial && n.fullOfficialPrice > 0) {
        ops.push(opFill("txtbox11", n.fullOfficialPrice));
      }
      if (n.officialPrice > 0) {
        ops.push(opFill("txtbox3", n.officialPrice));
      }
      if (n.taxReduction !== "") {
        ops.push(opSelect("txtbox8", n.taxReduction));
      }
      ops.push(
        opRadio(`rdobox7_${BUYER_3[n.buyerType]}`),
        opCheck("chkbox3", n.bondExempt),
        opRadio(n.bondMethod === "보유" ? "rdobox4_02" : "rdobox4_01"),
      );
      if (n.discountRate !== undefined) {
        ops.push(opFill("txtbox4", n.discountRate));
      }
      ops.push(
        opRadio(`rdobox5_${SUBMIT_3[n.submitMethod]}`),
        opCheck("chkbox4", n.confirmDoc),
        opCheck("chkbox5", n.tradeReport),
      );
      return ops;
    },
  },

  F1003: {
    code: "F1003",
    name: "매매(주택외 건물,토지)",
    normalize(input, regions) {
      const salePrice = toPositiveInt(input.salePrice ?? input.매매대금 ?? input.매매가, "salePrice(매매대금)");
      if (!salePrice) throw new ColawCalcError("COLAW_BAD_INPUT", "F1003 매매(주택외)에는 salePrice(매매대금)가 필요하다");
      const propRaw = String(input.propertyType ?? "비주택").trim();
      const propCode = /농지/.test(propRaw) ? "4" : /토지/.test(propRaw) ? "3" : "2";
      const buildingOfficialPrice = toNonNegInt(input.buildingOfficialPrice ?? input.officialPrice ?? input.건물시가표준액, 0, "buildingOfficialPrice");
      const landOfficialPrice = toNonNegInt(input.landOfficialPrice ?? input.토지시가표준액, 0, "landOfficialPrice");
      return {
        propertyType: propRaw,
        propCode,
        bondLocation: normalizeBondLocation(input.bondLocation, regions),
        salePrice,
        under85: toBool(input.under85, false),
        buildingCount: toNonNegInt(input.buildingCount ?? input.parcelCount ?? 1, 1, "buildingCount"),
        isStrata: toBool(input.isStrata, false),
        landCount: toNonNegInt(input.landCount ?? (propCode === "3" || propCode === "4" ? 1 : 0), propCode === "3" || propCode === "4" ? 1 : 0, "landCount"),
        certCount: toNonNegInt(input.certCount ?? 6, 6, "certCount"),
        internetCert: toBool(input.internetCert, true),
        buildingOfficialPrice,
        landOfficialPrice,
        buyerType: normalizeBuyerType(input.buyerType),
        bondExempt: toBool(input.bondExempt, false),
        bondMethod: normalizeBondMethod(input.bondMethod),
        discountRate: input.discountRate !== undefined ? String(input.discountRate) : undefined,
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
        confirmDoc: toBool(input.confirmDoc, false),
        tradeReport: toBool(input.tradeReport, false),
      };
    },
    toDomFields(n) {
      const ops = [
        opRadio(`rdobox1_${n.propCode}`),
        opRadio(n.bondLocation === "metro" ? "rdobox2_1" : "rdobox2_2"),
        opFill("txtbox1", n.salePrice),
        opCheck("chkbox2", n.under85),
        opFill("txtbox6", n.buildingCount),
        opCheck("chkbox18", n.isStrata),
        opFill("txtbox2", n.landCount),
        opFill("txtbox4", n.certCount),
        opCheck("chkbox20", n.internetCert),
      ];
      if (n.buildingOfficialPrice > 0) {
        ops.push(opFill("dtxtbox1", n.buildingOfficialPrice, { thMatch: "건물시가표준액", visibleOnly: true }));
      }
      if (n.landOfficialPrice > 0) {
        ops.push(opFill("dtxtbox1", n.landOfficialPrice, { thMatch: "토지시가표준액", visibleOnly: true }));
      }
      ops.push(
        opRadio(`rdobox4_${BUYER_3[n.buyerType]}`),
        opCheck("chkbox16", n.bondExempt),
        opRadio(n.bondMethod === "보유" ? "rdobox3_02" : "rdobox3_01"),
      );
      if (n.discountRate !== undefined) {
        ops.push(opFill("txtbox3", n.discountRate));
      }
      ops.push(
        opRadio(`rdobox6_${SUBMIT_3[n.submitMethod]}`),
        opCheck("chkbox14", n.confirmDoc),
        opCheck("chkbox15", n.tradeReport),
      );
      return ops;
    },
  },

  F1016: {
    code: "F1016",
    name: "증여(주택)",
    normalize(input, regions) {
      const marketValue = toPositiveInt(input.marketValue ?? input.시가인정액 ?? input.salePrice, "marketValue(시가인정액)");
      const officialPrice = toNonNegInt(input.officialPrice ?? input.주택공시가격 ?? marketValue ?? 0, marketValue || 0, "officialPrice(주택공시가격)");
      if (!marketValue && !officialPrice) {
        throw new ColawCalcError("COLAW_BAD_INPUT", "F1016 증여(주택)에는 marketValue(시가인정액) 또는 officialPrice(주택공시가격)가 필요하다");
      }
      const houseTypeRaw = String(input.houseType ?? "공동").trim();
      const houseType = /단독/.test(houseTypeRaw) ? "1" : /고급|별장/.test(houseTypeRaw) ? "3" : "2";
      const donorRaw = String(input.donorHouseType ?? "2주택이상").trim();
      const donorCode = /1주택|중과배제/.test(donorRaw) ? "1" : "2";
      return {
        bondLocation: normalizeBondLocation(input.bondLocation, regions),
        regulatedArea: input.regulatedArea !== undefined ? toBool(input.regulatedArea) : Boolean(regions?.regulatedArea?.isRegulatedArea),
        houseType,
        under85: toBool(input.under85, true),
        parcelCount: Math.max(1, toNonNegInt(input.parcelCount ?? 1, 1, "parcelCount")),
        certCount: toNonNegInt(input.certCount ?? 1, 1, "certCount"),
        internetCert: toBool(input.internetCert, true),
        donorCode,
        marketValue: marketValue || officialPrice,
        officialPrice,
        bondOfficialPrice: toNonNegInt(input.bondOfficialPrice ?? officialPrice, officialPrice, "bondOfficialPrice"),
        buyerType: normalizeBuyerType(input.buyerType),
        bondExempt: toBool(input.bondExempt, false),
        bondMethod: normalizeBondMethod(input.bondMethod),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
      };
    },
    toDomFields(n) {
      return [
        opRadio(n.bondLocation === "metro" ? "rdobox1_1" : "rdobox1_2"),
        opRadio(n.regulatedArea ? "rdobox2_1" : "rdobox2_2"),
        opRadio(`rdobox3_${n.houseType}`),
        opCheck("chkbox1", n.under85),
        opFill("txtbox6", n.parcelCount),
        opFill("txtbox14", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opRadio(`rdobox6_${n.donorCode}`),
        opFill("txtbox3", n.marketValue),
        opFill("txtbox10", n.officialPrice),
        opFill("txtbox9", n.bondOfficialPrice),
        opRadio(`rdobox7_${BUYER_3[n.buyerType]}`),
        opCheck("chkbox3", n.bondExempt),
        opRadio(n.bondMethod === "보유" ? "rdobox4_02" : "rdobox4_01"),
        opRadio(`rdobox5_${SUBMIT_3[n.submitMethod]}`),
      ];
    },
  },

  F1004: {
    code: "F1004",
    name: "증여(주택외 건물,토지)",
    normalize(input, regions) {
      const marketValue = toPositiveInt(input.marketValue ?? input.시가인정액 ?? input.officialPrice, "marketValue(시가인정액)");
      if (!marketValue) throw new ColawCalcError("COLAW_BAD_INPUT", "F1004 증여(주택외)에는 marketValue(시가인정액)가 필요하다");
      const propRaw = String(input.propertyType ?? "비주택").trim();
      const propCode = /농지/.test(propRaw) ? "4" : /토지/.test(propRaw) ? "3" : "2";
      return {
        propCode,
        bondLocation: normalizeBondLocation(input.bondLocation, regions),
        marketValue,
        under85: toBool(input.under85, false),
        buildingCount: toNonNegInt(input.buildingCount ?? 1, 1, "buildingCount"),
        isStrata: toBool(input.isStrata, false),
        landCount: toNonNegInt(input.landCount ?? 0, 0, "landCount"),
        certCount: toNonNegInt(input.certCount ?? 6, 6, "certCount"),
        internetCert: toBool(input.internetCert, true),
        buildingOfficialPrice: toNonNegInt(input.buildingOfficialPrice ?? marketValue, marketValue, "buildingOfficialPrice"),
        landOfficialPrice: toNonNegInt(input.landOfficialPrice ?? 0, 0, "landOfficialPrice"),
        buyerType: normalizeBuyerType(input.buyerType),
        bondExempt: toBool(input.bondExempt, false),
        bondMethod: normalizeBondMethod(input.bondMethod),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
      };
    },
    toDomFields(n) {
      const ops = [
        opRadio(`rdobox1_${n.propCode}`),
        opRadio(n.bondLocation === "metro" ? "rdobox2_1" : "rdobox2_2"),
        opFill("txtbox1", n.marketValue),
        opCheck("chkbox2", n.under85),
        opFill("txtbox6", n.buildingCount),
        opCheck("chkbox16", n.isStrata),
        opFill("txtbox2", n.landCount),
        opFill("txtbox4", n.certCount),
        opCheck("chkbox20", n.internetCert),
      ];
      if (n.buildingOfficialPrice > 0) {
        ops.push(opFill("dtxtbox1", n.buildingOfficialPrice, { thMatch: "건물시가표준액", visibleOnly: true }));
      }
      if (n.landOfficialPrice > 0) {
        ops.push(opFill("dtxtbox1", n.landOfficialPrice, { thMatch: "토지시가표준액", visibleOnly: true }));
      }
      ops.push(
        opRadio(`rdobox4_${BUYER_3[n.buyerType]}`),
        opCheck("chkbox15", n.bondExempt),
        opRadio(n.bondMethod === "보유" ? "rdobox3_02" : "rdobox3_01"),
        opRadio(`rdobox6_${SUBMIT_3[n.submitMethod]}`),
      );
      return ops;
    },
  },

  F1006: {
    code: "F1006",
    name: "상속",
    normalize(input, regions) {
      const officialPrice = toPositiveInt(input.officialPrice ?? input.시가표준액 ?? input.주택공시가격, "officialPrice(시가표준액)");
      if (!officialPrice) throw new ColawCalcError("COLAW_BAD_INPUT", "F1006 상속에는 officialPrice(시가표준액)가 필요하다");
      const propRaw = String(input.propertyType ?? "주택").trim();
      const propCode = /농지/.test(propRaw) ? "4" : /토지/.test(propRaw) ? "3" : /비주택|상가/.test(propRaw) ? "2" : "1";
      const houseSub = /단독/.test(propRaw) ? "1" : "2";
      return {
        propCode,
        houseSub,
        bondLocation: normalizeBondLocation(input.bondLocation, regions),
        homeless1House: toBool(input.homeless1House ?? input.무주택1주택, false),
        under85: toBool(input.under85, true),
        buildingCount: toNonNegInt(input.buildingCount ?? 1, 1, "buildingCount"),
        certCount: toNonNegInt(input.certCount ?? 3, 3, "certCount"),
        internetCert: toBool(input.internetCert, true),
        officialPrice,
        heirCount: Math.max(1, toNonNegInt(input.heirCount ?? 1, 1, "heirCount")),
        buyerType: normalizeBuyerType(input.buyerType),
        bondExempt: toBool(input.bondExempt, false),
        bondMethod: normalizeBondMethod(input.bondMethod),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
      };
    },
    toDomFields(n) {
      const ops = [opRadio(`rdobox1_${n.propCode}`)];
      if (n.propCode === "1") ops.push(opRadio(`rdobox4_${n.houseSub}`));
      ops.push(
        opRadio(n.bondLocation === "metro" ? "rdobox2_1" : "rdobox2_2"),
        opCheck("chkbox1", n.homeless1House),
        opCheck("chkbox2", n.under85),
        opFill("txtbox6", n.buildingCount),
        opFill("txtbox5", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opFill("dtxtbox1", n.officialPrice, { visibleOnly: true }),
        opFill("txtbox4", n.heirCount),
        opRadio(`rdobox5_${BUYER_3[n.buyerType]}`),
        opCheck("chkbox14", n.bondExempt),
        opRadio(n.bondMethod === "보유" ? "rdobox3_02" : "rdobox3_01"),
        opRadio(`rdobox6_${SUBMIT_3[n.submitMethod]}`),
      );
      return ops;
    },
  },

  F2001: {
    code: "F2001",
    name: "(근)저당권설정",
    normalize(input) {
      const bondMaxAmount = toPositiveInt(input.bondMaxAmount ?? input.채권최고액, "bondMaxAmount(채권최고액)");
      if (!bondMaxAmount) throw new ColawCalcError("COLAW_BAD_INPUT", "F2001 근저당 설정에는 bondMaxAmount(채권최고액)가 필요하다");
      return {
        bondMaxAmount,
        propertyCount: Math.max(1, toNonNegInt(input.propertyCount ?? input.부동산수 ?? 1, 1, "propertyCount")),
        certCount: toNonNegInt(input.certCount ?? 3, 3, "certCount"),
        internetCert: toBool(input.internetCert, true),
        farmerDiscount: toBool(input.farmerDiscount, false),
        nameChangeCount: toNonNegInt(input.nameChangeCount ?? 0, 0, "nameChangeCount"),
        buyerType: normalizeBuyerType(input.buyerType),
        bondExempt: toBool(input.bondExempt, false),
        bondMethod: normalizeBondMethod(input.bondMethod),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
      };
    },
    toDomFields(n) {
      return [
        opFill("txtbox1", n.bondMaxAmount),
        opFill("txtbox2", n.propertyCount),
        opFill("txtbox6", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opCheck("chkbox1", n.farmerDiscount),
        opFill("txtbox4", n.nameChangeCount),
        opRadio(`rdobox5_${BUYER_3[n.buyerType]}`),
        opCheck("chkbox6", n.bondExempt),
        opRadio(n.bondMethod === "보유" ? "rdobox3_02" : "rdobox3_01"),
        opRadio(`rdobox4_${SUBMIT_3[n.submitMethod]}`),
      ];
    },
  },

  F2007: {
    code: "F2007",
    name: "(근)저당권말소",
    normalize(input) {
      return {
        mortgageCount: Math.max(1, toNonNegInt(input.mortgageCount ?? input.말소건수 ?? 1, 1, "mortgageCount")),
        propertyCount: Math.max(1, toNonNegInt(input.propertyCount ?? input.부동산수 ?? 1, 1, "propertyCount")),
        certCount: toNonNegInt(input.certCount ?? 3, 3, "certCount"),
        internetCert: toBool(input.internetCert, true),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
      };
    },
    toDomFields(n) {
      return [
        opFill("txtbox2", n.mortgageCount),
        opFill("txtbox4", n.propertyCount),
        opFill("txtbox6", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opRadio(`rdobox1_${SUBMIT_3[n.submitMethod]}`),
      ];
    },
  },

  F3002: {
    code: "F3002",
    name: "전세권설정",
    normalize(input) {
      const leaseAmount = toPositiveInt(input.leaseAmount ?? input.전세금, "leaseAmount(전세금)");
      if (!leaseAmount) throw new ColawCalcError("COLAW_BAD_INPUT", "F3002 전세권 설정에는 leaseAmount(전세금)가 필요하다");
      return {
        leaseAmount,
        propertyCount: Math.max(1, toNonNegInt(input.propertyCount ?? input.부동산수 ?? 1, 1, "propertyCount")),
        certCount: toNonNegInt(input.certCount ?? 3, 3, "certCount"),
        internetCert: toBool(input.internetCert, true),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
      };
    },
    toDomFields(n) {
      return [
        opFill("txtbox1", n.leaseAmount),
        opFill("txtbox2", n.propertyCount),
        opFill("txtbox6", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opRadio(`rdobox1_${SUBMIT_3[n.submitMethod]}`),
      ];
    },
  },

  G1002: {
    code: "G1002",
    name: "발기설립",
    normalize(input, regions) {
      const capital = toPositiveInt(input.capital ?? input.자본금, "capital(자본금)");
      if (!capital) throw new ColawCalcError("COLAW_BAD_INPUT", "G1002 발기설립에는 capital(자본금)이 필요하다");
      const overcrowdedArea = input.overcrowdedArea !== undefined
        ? toBool(input.overcrowdedArea)
        : Boolean(regions?.overcrowded?.isOvercrowdedArea);
      return {
        capital,
        overcrowdedArea,
        notary: toBool(input.notary, capital >= 1_000_000_000),
        articles: toBool(input.articles, true),
        shareholdersMinutes: toBool(input.shareholdersMinutes, true),
        boardMinutes: toBool(input.boardMinutes, false),
        certCount: toNonNegInt(input.certCount ?? 3, 3, "certCount"),
        internetCert: toBool(input.internetCert, true),
        sealCertCount: toNonNegInt(input.sealCertCount ?? 3, 3, "sealCertCount"),
        unmannedSeal: toBool(input.unmannedSeal, true),
        corpSealCount: toNonNegInt(input.corpSealCount ?? 1, 1, "corpSealCount"),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
        extraFeeRate: input.extraFeeRate !== undefined ? String(input.extraFeeRate) : "2",
      };
    },
    toDomFields(n) {
      return [
        opFill("txtbox1", n.capital),
        opCheck("chkbox1", n.overcrowdedArea),
        opCheck("chkbox11", n.notary),
        opCheck("chkbox3", n.articles),
        opCheck("chkbox4", n.shareholdersMinutes),
        opCheck("chkbox5", n.boardMinutes),
        opFill("txtbox2", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opFill("txtbox3", n.sealCertCount),
        opCheck("chkbox19", n.unmannedSeal),
        opFill("txtbox4", n.corpSealCount),
        opRadio(`rdobox1_${SUBMIT_3[n.submitMethod]}`),
        opFill("txtbox5", n.extraFeeRate),
      ];
    },
  },

  G3001: {
    code: "G3001",
    name: "임원변경",
    normalize(input) {
      return {
        officerCount: Math.max(1, toNonNegInt(input.officerCount ?? input.임원수 ?? 1, 1, "officerCount")),
        includeCeo: toBool(input.includeCeo, false),
        certCount: toNonNegInt(input.certCount ?? 3, 3, "certCount"),
        internetCert: toBool(input.internetCert, true),
        sealCertCount: toNonNegInt(input.sealCertCount ?? 3, 3, "sealCertCount"),
        unmannedSeal: toBool(input.unmannedSeal, true),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
      };
    },
    toDomFields(n) {
      return [
        opFill("txtbox1", n.officerCount),
        opCheck("chkbox1", n.includeCeo),
        opFill("txtbox2", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opFill("txtbox3", n.sealCertCount),
        opCheck("chkbox19", n.unmannedSeal),
        opRadio(`rdobox1_${SUBMIT_3[n.submitMethod]}`),
      ];
    },
  },

  G2002: {
    code: "G2002",
    name: "본점이전(타관)",
    normalize(input, regions, extraRegions) {
      const capital = toPositiveInt(input.capital ?? input.자본금, "capital(자본금)");
      if (!capital) throw new ColawCalcError("COLAW_BAD_INPUT", "G2002 본점이전(타관)에는 capital(자본금)이 필요하다");
      return {
        capital,
        oldLocation: normalizeLocation3(input.oldLocation, extraRegions?.oldRegions),
        newLocation: normalizeLocation3(input.newLocation, regions),
        taxReduction: toBool(input.taxReduction, false),
        shareholdersNotary: toBool(input.shareholdersNotary, true),
        boardNotary: toBool(input.boardNotary, true),
        certCount: toNonNegInt(input.certCount ?? 3, 3, "certCount"),
        internetCert: toBool(input.internetCert, true),
        sealCertCount: toNonNegInt(input.sealCertCount ?? 3, 3, "sealCertCount"),
        unmannedSeal: toBool(input.unmannedSeal, true),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
        outsideJurisdictionExtra: toBool(input.outsideJurisdictionExtra, false),
      };
    },
    toDomFields(n) {
      return [
        opFill("txtbox1", n.capital),
        opRadio(`rdobox1_${n.oldLocation}`),
        opRadio(`rdobox2_${n.newLocation}`),
        opCheck("chkbox1", n.taxReduction),
        opCheck("chkbox2", n.shareholdersNotary),
        opCheck("chkbox3", n.boardNotary),
        opFill("txtbox2", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opFill("txtbox3", n.sealCertCount),
        opCheck("chkbox19", n.unmannedSeal),
        opRadio(`rdobox3_${SUBMIT_3[n.submitMethod]}`),
        opCheck("chkbox11", n.outsideJurisdictionExtra),
      ];
    },
  },

  G4001: {
    code: "G4001",
    name: "신주발행(유상증자)",
    normalize(input, regions) {
      const increaseCapital = toPositiveInt(input.increaseCapital ?? input.capital ?? input.증자금액, "increaseCapital(증자금액)");
      if (!increaseCapital) throw new ColawCalcError("COLAW_BAD_INPUT", "G4001 유상증자에는 increaseCapital(증자금액)이 필요하다");
      const overcrowdedWithin5Years = input.overcrowdedWithin5Years !== undefined
        ? toBool(input.overcrowdedWithin5Years)
        : input.overcrowdedArea !== undefined
          ? toBool(input.overcrowdedArea)
          : Boolean(regions?.overcrowded?.isOvercrowdedArea);
      return {
        increaseCapital,
        premiumIssue: toBool(input.premiumIssue, false),
        paidInAmount: toNonNegInt(input.paidInAmount ?? increaseCapital, increaseCapital, "paidInAmount"),
        overcrowdedWithin5Years,
        authorizedShareChange: toBool(input.authorizedShareChange, false),
        classShareIssue: toBool(input.classShareIssue, false),
        shareholdersNotary: toBool(input.shareholdersNotary, false),
        boardNotary: toBool(input.boardNotary, false),
        certCount: toNonNegInt(input.certCount ?? 3, 3, "certCount"),
        internetCert: toBool(input.internetCert, true),
        sealCertCount: toNonNegInt(input.sealCertCount ?? 3, 3, "sealCertCount"),
        unmannedSeal: toBool(input.unmannedSeal, true),
        submitMethod: normalizeSubmitMethod(input.submitMethod, "전자"),
      };
    },
    toDomFields(n) {
      const ops = [
        opFill("txtbox1", n.increaseCapital),
        opCheck("chkbox6", n.premiumIssue),
      ];
      if (n.premiumIssue) {
        ops.push(opFill("txtbox4", n.paidInAmount));
      }
      ops.push(
        opCheck("chkbox1", n.overcrowdedWithin5Years),
        opCheck("chkbox3", n.authorizedShareChange),
        opCheck("chkbox7", n.classShareIssue),
        opCheck("chkbox4", n.shareholdersNotary),
        opCheck("chkbox5", n.boardNotary),
        opFill("txtbox2", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opFill("txtbox3", n.sealCertCount),
        opCheck("chkbox19", n.unmannedSeal),
        opRadio(`rdobox1_${SUBMIT_3[n.submitMethod]}`),
      );
      return ops;
    },
  },

  I1001: {
    code: "I1001",
    name: "소장",
    normalize(input) {
      const claimAmount = toPositiveInt(input.claimAmount ?? input.소가 ?? input.청구금액, "claimAmount(소가)");
      if (!claimAmount) throw new ColawCalcError("COLAW_BAD_INPUT", "I1001 소장에는 claimAmount(소가)가 필요하다");
      const rawJuris = String(input.jurisdiction ?? "").trim();
      const jurisdiction = rawJuris === "소액" || rawJuris === "1"
        ? "1"
        : rawJuris === "단독" || rawJuris === "합의" || rawJuris === "2"
          ? "2"
          : claimAmount <= 30_000_000
            ? "1"
            : "2";
      return {
        claimAmount,
        jurisdiction,
        electronicFiling: toBool(input.electronicFiling ?? input.전자소송, true),
        virtualAccount: toBool(input.virtualAccount, false),
        partyCount: Math.max(2, toNonNegInt(input.partyCount ?? input.당사자수 ?? 2, 2, "partyCount")),
        certCount: toNonNegInt(input.certCount ?? 1, 1, "certCount"),
        internetCert: toBool(input.internetCert, true),
      };
    },
    toDomFields(n) {
      return [
        opFill("txtbox1", n.claimAmount),
        opRadio(`rdobox1_${n.jurisdiction}`),
        opCheck("chkbox2", n.electronicFiling),
        opCheck("chkbox3", n.virtualAccount),
        opFill("txtbox2", n.partyCount),
        opFill("txtbox3", n.certCount),
        opCheck("chkbox20", n.internetCert),
      ];
    },
  },

  H1001: {
    code: "H1001",
    name: "부동산가압류",
    normalize(input) {
      const claimAmount = toPositiveInt(input.claimAmount ?? input.청구금액, "claimAmount(청구금액)");
      if (!claimAmount) throw new ColawCalcError("COLAW_BAD_INPUT", "H1001 부동산가압류에는 claimAmount(청구금액)가 필요하다");
      const insurerRaw = String(input.insurerType ?? "1").trim();
      const insurerCode = /금융|공공|2/.test(insurerRaw) ? "2" : /상장|3/.test(insurerRaw) ? "3" : "1";
      return {
        claimAmount,
        securityAmount: toNonNegInt(input.securityAmount ?? Math.round(claimAmount * 0.1), Math.round(claimAmount * 0.1), "securityAmount"),
        insurerCode,
        propertyCount: Math.max(1, toNonNegInt(input.propertyCount ?? 1, 1, "propertyCount")),
        certCount: toNonNegInt(input.certCount ?? 1, 1, "certCount"),
        internetCert: toBool(input.internetCert, true),
        electronicFiling: toBool(input.electronicFiling ?? input.전자접수, true),
        virtualAccount: toBool(input.virtualAccount, false),
        creditorCount: Math.max(1, toNonNegInt(input.creditorCount ?? 1, 1, "creditorCount")),
        debtorCount: Math.max(1, toNonNegInt(input.debtorCount ?? 1, 1, "debtorCount")),
      };
    },
    toDomFields(n) {
      return [
        opFill("txtbox1", n.claimAmount),
        opFill("txtbox2", n.securityAmount),
        opRadio(`rdobox1_${n.insurerCode}`),
        opFill("txtbox6", n.propertyCount),
        opFill("txtbox7", n.certCount),
        opCheck("chkbox20", n.internetCert),
        opCheck("chkbox1", n.electronicFiling),
        opCheck("chkbox2", n.virtualAccount),
        opFill("txtbox5", n.creditorCount),
        opFill("txtbox8", n.debtorCount),
      ];
    },
  },
};

export function hasPreset(code) {
  return Object.prototype.hasOwnProperty.call(PRESETS, String(code || "").trim().toUpperCase());
}
