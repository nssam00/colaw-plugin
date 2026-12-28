// Real-estate eForm catalog: Week 5 mortgage cancellation, Week 6 mortgage setup, Week 8 reserved,
// 4-tab wizard structure, causes, submit methods (F2007/F2001 fee tiers), and unverified candidate DOM selectors.

export const SELECTOR_VERIFICATION_STATUS = "synthetic_candidate_unverified_on_live_colaw";

export const REALESTATE_TYPES = Object.freeze({
  mortgage_cancel: {
    key: "mortgage_cancel",
    label: "근저당권말소",
    week: 5,
    issue: "NSM-14124",
    active: true,
    colawCalcCode: "F2007",
    description: "을구 유효 근저당권 말소 등기 eForm 초안 작성 및 F2007 공과금 연계",
  },
  mortgage_setup: {
    key: "mortgage_setup",
    label: "근저당권설정",
    week: 6,
    issue: "NSM-14125",
    active: true,
    colawCalcCode: "F2001",
    description: "채권최고액·채무자·근저당권자 입력 기반 근저당권 설정 eForm 초안 작성 및 F2001 공과금·채권 연계",
  },
  ownership_transfer_sale: {
    key: "ownership_transfer_sale",
    label: "소유권이전(매매)",
    week: 8,
    issue: "NSM-14107",
    active: true,
    colawCalcCode: "F1015",
    supportedCalcCodes: ["F1015", "F1003"],
    description: "매도인·매수인·지분·매매대금·일자 대조 기반 소유권이전(매매) eForm 초안 작성 및 F1015/F1003 취득세·채권 연계",
  },
});

export const STEP_ORDER = Object.freeze(["property", "matter", "tax", "files"]);

export const WIZARD_TABS = Object.freeze({
  property: {
    step: "property",
    order: 1,
    label: "1. 등기유형 및 부동산정보",
    path: "/eFormManage/popupLinkRegisterType",
    selectorStatus: SELECTOR_VERIFICATION_STATUS,
  },
  matter: {
    step: "matter",
    order: 2,
    label: "2. 등기할사항",
    path: "/eFormManage/popupEFormMatter",
    selectorStatus: SELECTOR_VERIFICATION_STATUS,
  },
  tax: {
    step: "tax",
    order: 3,
    label: "3. 공과금 등",
    path: "/eFormManage/popupEFormTax",
    selectorStatus: SELECTOR_VERIFICATION_STATUS,
  },
  files: {
    step: "files",
    order: 4,
    label: "4. 파일서식함",
    path: "/eFormManage/popupEFormFile",
    selectorStatus: SELECTOR_VERIFICATION_STATUS,
  },
});

export const CANCELLATION_CAUSES = Object.freeze({
  해지: { code: "termination", label: "해지", docLabel: "근저당권 해지증서" },
  변제: { code: "repayment", label: "변제", docLabel: "변제증서(또는 해지증서)" },
  포기: { code: "waiver", label: "포기", docLabel: "근저당권 포기증서" },
  혼동: { code: "merger", label: "혼동", docLabel: "혼동 사실을 증명하는 서면(등기사항증명서 등)" },
  일부포기: { code: "partial_waiver", label: "일부포기", docLabel: "일부포기증서" },
  계약해제: { code: "rescission", label: "계약해제", docLabel: "설정계약 해제증서" },
  취소: { code: "annulment", label: "취소", docLabel: "취소 원인증서" },
});

export const SETUP_CAUSES = Object.freeze({
  설정계약: { code: "setup_contract", label: "설정계약", docLabel: "근저당권 설정계약서" },
  추가설정계약: { code: "additional_setup_contract", label: "추가설정계약", docLabel: "근저당권 추가설정계약서" },
});

export const BUYER_TYPES = Object.freeze({
  개인: { key: "개인", label: "개인" },
  법인: { key: "법인", label: "법인" },
  외국인: { key: "외국인", label: "외국인" },
});

export const BOND_METHODS = Object.freeze({
  할인: { key: "할인", label: "즉시할인(매도)" },
  보유: { key: "보유", label: "보유(매입)" },
});

export const SALE_CAUSES = Object.freeze({
  매매: { code: "sale", label: "매매", docLabel: "부동산매매계약서(검인/거래신고필증)" },
});

export const SALE_CATEGORIES = Object.freeze({
  housing: { key: "housing", label: "주택(F1015)", colawCalcCode: "F1015" },
  non_housing: { key: "non_housing", label: "주택외 건물·토지(F1003)", colawCalcCode: "F1003" },
});

export const SALE_SHARE_TYPES = Object.freeze({
  전체: { key: "전체", label: "지분 전체" },
  일부: { key: "일부", label: "지분 일부" },
});

export const HOUSE_TYPES = Object.freeze({
  공동: { key: "공동", label: "공동주택" },
  단독: { key: "단독", label: "단독주택" },
  고급: { key: "고급", label: "고급주택" },
});

export const NON_HOUSING_PROPERTY_TYPES = Object.freeze({
  비주택: { key: "비주택", label: "비주택(상가·오피스텔 등)" },
  토지: { key: "토지", label: "토지" },
  농지: { key: "농지", label: "농지" },
});

export const BOND_LOCATIONS = Object.freeze({
  metro: { key: "metro", label: "특별시·광역시" },
  other: { key: "other", label: "기타지역" },
});

export const SALE_STATUTORY_RATES = Object.freeze({
  filingFees: {
    전자: 10000,
    이폼: 15000,
    서면: 18000,
  },
  certFeeInternet: 1000,
  certFeeCounter: 1200,
  housingBondRoundUnit: 10_000,
  nonHousingTaxRates: {
    비주택: { acq: 0.04, edu: 0.004, rural: 0.002 },
    토지: { acq: 0.04, edu: 0.004, rural: 0.002 },
    농지: { acq: 0.03, edu: 0.002, rural: 0.002 },
  },
  stampDutyTiers: [
    { maxPrice: 10_000_000, amount: 0 },
    { maxPrice: 30_000_000, amount: 20_000 },
    { maxPrice: 50_000_000, amount: 40_000 },
    { maxPrice: 100_000_000, amount: 70_000 },
    { maxPrice: 1_000_000_000, amount: 150_000 },
    { maxPrice: Number.POSITIVE_INFINITY, amount: 350_000 },
  ],
  housingBondTiers: {
    housing: [
      { min: 0, max: 20_000_000, metro: 0, other: 0 },
      { min: 20_000_000, max: 50_000_000, metro: 0.013, other: 0.013 },
      { min: 50_000_000, max: 100_000_000, metro: 0.019, other: 0.014 },
      { min: 100_000_000, max: 160_000_000, metro: 0.021, other: 0.016 },
      { min: 160_000_000, max: 260_000_000, metro: 0.023, other: 0.018 },
      { min: 260_000_000, max: 600_000_000, metro: 0.026, other: 0.021 },
      { min: 600_000_000, max: Number.POSITIVE_INFINITY, metro: 0.031, other: 0.026 },
    ],
    nonHousingBuilding: [
      { min: 0, max: 10_000_000, metro: 0, other: 0 },
      { min: 10_000_000, max: 130_000_000, metro: 0.014, other: 0.010 },
      { min: 130_000_000, max: 250_000_000, metro: 0.016, other: 0.012 },
      { min: 250_000_000, max: Number.POSITIVE_INFINITY, metro: 0.020, other: 0.017 },
    ],
    land: [
      { min: 0, max: 5_000_000, metro: 0, other: 0 },
      { min: 5_000_000, max: 50_000_000, metro: 0.025, other: 0.020 },
      { min: 50_000_000, max: 100_000_000, metro: 0.040, other: 0.035 },
      { min: 100_000_000, max: Number.POSITIVE_INFINITY, metro: 0.050, other: 0.045 },
    ],
  },
});

export const SUBMIT_METHODS = Object.freeze({
  이폼: { key: "이폼", label: "eForm(이폼)", filingFeePerUnit: 3000 },
  전자: { key: "전자", label: "전자신청", filingFeePerUnit: 1000 },
  서면: { key: "서면", label: "서면(방문)", filingFeePerUnit: 4000 },
});

export const F2007_STATUTORY_RATES = Object.freeze({
  registrationLicenseTaxPerUnit: 6000,
  localEducationTaxRate: 0.2,
  certFeeInternet: 1000,
  certFeeCounter: 1200,
  filingFees: {
    전자: 1000,
    이폼: 3000,
    서면: 4000,
  },
});

export const F2001_STATUTORY_RATES = Object.freeze({
  registrationLicenseTaxRate: 0.002,
  minRegistrationLicenseTax: 6000,
  farmerDiscountRate: 0.5,
  nameChangeTaxPerCount: 6000,
  localEducationTaxRate: 0.2,
  housingBondRate: 0.01,
  housingBondMinThreshold: 20_000_000,
  housingBondCap: 1_000_000_000,
  housingBondRoundUnit: 10_000,
  certFeeInternet: 1000,
  certFeeCounter: 1200,
  filingFees: {
    전자: 10000,
    이폼: 15000,
    서면: 18000,
  },
  nameChangeFilingFees: {
    전자: 1000,
    이폼: 3000,
    서면: 4000,
  },
});

// Candidate DOM selectors for each tab. Live colaw eForm DOM is NOT yet verified in this scope.
export const TAB_FIELD_SPECS = Object.freeze({
  property: [
    { key: "draftTitle", label: "초안명", selector: "#drafttitle", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "regType", label: "등기유형", selector: "#regtype", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "jurisdiction", label: "관할등기소", selector: "#jurisdiction", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "propertyKind", label: "부동산구분", selector: "#propertykind", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "uniqueNumber", label: "부동산 고유번호", selector: "#uniquenumber", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "propertyAddress", label: "부동산 소재지", selector: "#propertyaddress", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "landRightRatio", label: "대지권비율", selector: "#landrightratio", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "submitMethod", label: "제출형태", selector: "#submitmethod", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
  ],
  matter: [
    { key: "rightHolders", label: "등기권리자", selector: "#rightholders", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "regPurpose", label: "등기의 목적", selector: "#regpurpose", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "causeType", label: "등기원인", selector: "#causetype", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "causeDate", label: "원인일자", selector: "#causedate", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "targetRanks", label: "말소 대상 순위", selector: "#targetranks", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "receiptDate", label: "대상 접수일자", selector: "#receiptdate", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "receiptNo", label: "대상 접수번호", selector: "#receiptno", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "maxClaimAmount", label: "유효 채권최고액 합계", selector: "#maxclaimamount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "debtor", label: "채무자", selector: "#debtor", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "obligor", label: "등기의무자(근저당권자)", selector: "#obligor", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "jointCollateralNo", label: "공동담보목록", selector: "#jointcollateralno", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "cancelMatterText", label: "말소할 등기 문안", selector: "#cancelmattertext", kind: "textarea", selectorStatus: SELECTOR_VERIFICATION_STATUS },
  ],
  tax: [
    { key: "mortgageCount", label: "말소 건수", selector: "#mortgagecount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "propertyCount", label: "부동산 수", selector: "#propertycount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "certCount", label: "등본 통수", selector: "#certcount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "internetCert", label: "인터넷등본 여부", selector: "#internetcert", kind: "checkbox", selectorStatus: SELECTOR_VERIFICATION_STATUS },
  ],
  files: [
    { key: "attachDocs", label: "첨부서면 체크리스트", selector: "#attachdocs", kind: "textarea", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "reviewMemo", label: "실무 검토 메모", selector: "#reviewmemo", kind: "textarea", selectorStatus: SELECTOR_VERIFICATION_STATUS },
  ],
});

export const SETUP_TAB_FIELD_SPECS = Object.freeze({
  property: TAB_FIELD_SPECS.property,
  matter: [
    { key: "rightHolders", label: "등기권리자(근저당권자)", selector: "#rightholders", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "regPurpose", label: "등기의 목적", selector: "#regpurpose", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "causeType", label: "등기원인", selector: "#causetype", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "causeDate", label: "원인일자", selector: "#causedate", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "maxClaimAmount", label: "채권최고액", selector: "#maxclaimamount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "debtor", label: "채무자", selector: "#debtor", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "obligor", label: "등기의무자(소유자/설정자)", selector: "#obligor", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "jointCollateralNo", label: "공동담보목록", selector: "#jointcollateralno", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "setupMatterText", label: "설정할 등기 문안", selector: "#setupmattertext", kind: "textarea", selectorStatus: SELECTOR_VERIFICATION_STATUS },
  ],
  tax: [
    { key: "bondMaxAmount", label: "채권최고액(과세표준)", selector: "#bondmaxamount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "propertyCount", label: "부동산 수", selector: "#propertycount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "certCount", label: "등본 통수", selector: "#certcount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "internetCert", label: "인터넷등본 여부", selector: "#internetcert", kind: "checkbox", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "farmerDiscount", label: "농업인 융자 50% 감면", selector: "#farmerdiscount", kind: "checkbox", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "nameChangeCount", label: "표시변경 건수", selector: "#namechangecount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "buyerType", label: "채권 매입자 구분", selector: "#buyertype", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "bondExempt", label: "국민주택채권 면제", selector: "#bondexempt", kind: "checkbox", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "bondMethod", label: "채권 매입방식", selector: "#bondmethod", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
  ],
  files: TAB_FIELD_SPECS.files,
});

export const SALE_TAB_FIELD_SPECS = Object.freeze({
  property: TAB_FIELD_SPECS.property,
  matter: [
    { key: "rightHolders", label: "등기권리자(매수인)", selector: "#rightholders", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "regPurpose", label: "등기의 목적", selector: "#regpurpose", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "causeType", label: "등기원인", selector: "#causetype", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "causeDate", label: "계약일자(원인일자)", selector: "#causedate", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "balanceDate", label: "잔금일자", selector: "#balancedate", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "tradeReportNo", label: "부동산거래신고 관리번호", selector: "#tradereportno", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "tradeReportDate", label: "거래신고일자", selector: "#tradereportdate", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "salePrice", label: "거래가액(매매대금)", selector: "#saleprice", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "obligor", label: "등기의무자(매도인)", selector: "#obligor", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "shareSummary", label: "이전 지분 요약", selector: "#sharesummary", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "saleMatterText", label: "소유권이전 등기 문안", selector: "#salemattertext", kind: "textarea", selectorStatus: SELECTOR_VERIFICATION_STATUS },
  ],
  tax: [
    { key: "saleCategory", label: "매매 세목 구분", selector: "#salecategory", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "salePriceTax", label: "매매대금(과세표준)", selector: "#salepricetax", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "officialPrice", label: "주택공시가격(이전분)", selector: "#officialprice", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "fullOfficialPrice", label: "전체 주택공시가격", selector: "#fullofficialprice", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "buildingOfficialPrice", label: "건물 시가표준액", selector: "#buildingofficialprice", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "landOfficialPrice", label: "토지 시가표준액", selector: "#landofficialprice", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "propertyCount", label: "부동산(필지) 수", selector: "#propertycount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "certCount", label: "등본 통수", selector: "#certcount", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "internetCert", label: "인터넷등본 여부", selector: "#internetcert", kind: "checkbox", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "bondLocation", label: "채권 소재지 구분", selector: "#bondlocation", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "regulatedArea", label: "조정대상지역 여부", selector: "#regulatedarea", kind: "checkbox", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "houseCount", label: "1세대 주택 수", selector: "#housecount", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "houseType", label: "주택 유형", selector: "#housetype", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "propertyType", label: "비주택 부동산 유형", selector: "#propertytype", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "under85", label: "전용 85㎡ 이하", selector: "#under85", kind: "checkbox", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "heavyTaxExempt", label: "다주택 중과 제외", selector: "#heavytaxexempt", kind: "checkbox", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "shareType", label: "이전 지분 구분", selector: "#sharetype", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "shareNumerator", label: "이전 지분 분자", selector: "#sharenumerator", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "shareDenominator", label: "이전 지분 분모", selector: "#sharedenominator", kind: "text", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "buyerType", label: "매입자 구분", selector: "#buyertype", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "bondExempt", label: "국민주택채권 면제", selector: "#bondexempt", kind: "checkbox", selectorStatus: SELECTOR_VERIFICATION_STATUS },
    { key: "bondMethod", label: "채권 매입방식", selector: "#bondmethod", kind: "select", selectorStatus: SELECTOR_VERIFICATION_STATUS },
  ],
  files: TAB_FIELD_SPECS.files,
});

export const TAB_FIELD_SPECS_BY_TYPE = Object.freeze({
  mortgage_cancel: TAB_FIELD_SPECS,
  mortgage_setup: SETUP_TAB_FIELD_SPECS,
  ownership_transfer_sale: SALE_TAB_FIELD_SPECS,
});

export function getTabFieldSpecs(regType = "mortgage_cancel") {
  return TAB_FIELD_SPECS_BY_TYPE[regType] || TAB_FIELD_SPECS;
}

export const TAX_OUTPUT_SELECTORS = Object.freeze({
  calcButton: "#btn-calc-tax",
  acqTax: "#acqtax",
  regTax: "#regtax",
  eduTax: "#edutax",
  ruralTax: "#ruraltax",
  stampDuty: "#stampduty",
  courtFee: "#courtfee",
  certFee: "#certfee",
  bondPurchase: "#bondpurchase",
  taxTotal: "#taxtotal",
});

export function getCatalogSummary() {
  return {
    plugin: "colaw-realestate",
    schemaVersion: "1.0.0",
    selectorVerification: SELECTOR_VERIFICATION_STATUS,
    types: Object.values(REALESTATE_TYPES),
    steps: STEP_ORDER.map((s) => WIZARD_TABS[s]),
    cancellationCauses: Object.values(CANCELLATION_CAUSES),
    setupCauses: Object.values(SETUP_CAUSES),
    saleCauses: Object.values(SALE_CAUSES),
    saleCategories: Object.values(SALE_CATEGORIES),
    saleShareTypes: Object.values(SALE_SHARE_TYPES),
    houseTypes: Object.values(HOUSE_TYPES),
    nonHousingPropertyTypes: Object.values(NON_HOUSING_PROPERTY_TYPES),
    bondLocations: Object.values(BOND_LOCATIONS),
    buyerTypes: Object.values(BUYER_TYPES),
    bondMethods: Object.values(BOND_METHODS),
    submitMethods: Object.values(SUBMIT_METHODS),
    statutoryRatesF2007: F2007_STATUTORY_RATES,
    statutoryRatesF2001: F2001_STATUTORY_RATES,
    statutoryRatesSale: SALE_STATUTORY_RATES,
  };
}
