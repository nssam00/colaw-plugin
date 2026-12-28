// Domain catalog & 6-tab wizard field specs for colaw-change (extensible to Week 9 NSM-14126).

/**
 * 11 corporate change-registration reason types from docs/colaw-site-analysis.md §3.9.
 * Week 7 (NSM-14106) enabled officer_change; Week 9 (NSM-14126) enables head_office_transfer, firm_name_change, purpose_change.
 */
export const CHANGE_REASONS = {
  officer_change: {
    code: "officer_change",
    label: "임원변경",
    supported: true,
    wizardCode: "officer_change",
    calcCode: "G3001",
    subActions: ["reappointment", "appointment", "resignation", "representative_change"],
    description: "대표이사·사내이사·사외이사·기타비상무이사·감사의 중임, 취임, 퇴임(임기만료/사임/해임) 및 대표권 변경",
  },
  head_office_transfer: {
    code: "head_office_transfer",
    label: "본점이전",
    supported: true,
    wizardCode: "head_office_transfer",
    implementedIssue: "NSM-14126",
    calcCode: "G2002",
    inJurisdictionCalcCode: "G2001",
    outsideJurisdictionCalcCode: "G2002",
    subActions: ["in_jurisdiction", "outside_jurisdiction"],
    description: "관내·관외 본점이전 및 과밀억제권역 중과세 판별 (9주차 NSM-14126)",
  },
  firm_name_change: {
    code: "firm_name_change",
    label: "상호변경",
    supported: true,
    wizardCode: "firm_name_change",
    implementedIssue: "NSM-14126",
    calcCode: "G3003",
    subActions: ["rename"],
    description: "상호 변경 및 정관 변경 (9주차 NSM-14126)",
  },
  purpose_change: {
    code: "purpose_change",
    label: "목적변경",
    supported: true,
    wizardCode: "purpose_change",
    implementedIssue: "NSM-14126",
    calcCode: "G3004",
    subActions: ["add", "modify", "delete"],
    description: "사업목적 추가·변경·삭제 및 인허가 키워드 점검 (9주차 NSM-14126)",
  },
  new_share_issue: {
    code: "new_share_issue",
    label: "신주발행",
    supported: false,
    plannedIssue: "future",
    calcCode: "G4001",
    description: "유상증자·신주발행 변경등기 (확장 슬롯)",
  },
  branch_install: {
    code: "branch_install",
    label: "지점설치",
    supported: false,
    plannedIssue: "future",
    calcCode: null,
    description: "지점 설치·이전·폐지 등기 (확장 슬롯)",
  },
  manager_change: {
    code: "manager_change",
    label: "지배인",
    supported: false,
    plannedIssue: "future",
    calcCode: null,
    description: "지배인 선임·해임·대리권 변경 (확장 슬롯)",
  },
  stock_option: {
    code: "stock_option",
    label: "주식매수선택권",
    supported: false,
    plannedIssue: "future",
    calcCode: null,
    description: "주식매수선택권 부여·변경·취소 (확장 슬롯)",
  },
  capital_reduction: {
    code: "capital_reduction",
    label: "감자",
    supported: false,
    plannedIssue: "future",
    calcCode: null,
    description: "자본금 감소 변경등기 (확장 슬롯)",
  },
  total_share_change: {
    code: "total_share_change",
    label: "발행예정주식총수변경",
    supported: false,
    plannedIssue: "future",
    calcCode: null,
    description: "수권주식총수·1주 금액 변경 (확장 슬롯)",
  },
  public_notice_change: {
    code: "public_notice_change",
    label: "공고방법변경",
    supported: false,
    plannedIssue: "future",
    calcCode: null,
    description: "공고방법 변경등기 (확장 슬롯)",
  },
};

/**
 * 6-tab wizard structure for /changeregistManage/popupChangeRegistFoundation.
 */
export const WIZARD_TABS = [
  {
    index: 1,
    tab: "foundation",
    label: "기초사항",
    path: "/changeregistManage/popupChangeRegistFoundation",
    savePaths: [
      "/changeregistManage/popupInsertChangeRegistFoundationInfo",
      "/changeregistManage/popupUpdateChangeRegistFoundationInfo",
    ],
    saveMode: "post",
  },
  {
    index: 2,
    tab: "scale",
    label: "회사의 규모/체제",
    path: "/changeregistManage/popupChangeRegistScale",
    savePaths: [
      "/changeregistManage/popupInsertChangeRegistScaleInfo",
      "/changeregistManage/popupUpdateChangeRegistScaleInfo",
    ],
    saveMode: "post",
  },
  {
    index: 3,
    tab: "baseitem",
    label: "공통기본사항",
    path: "/changeregistManage/popupChangeRegistBaseItem",
    savePaths: [
      "/changeregistManage/popupInsertChangeRegistBaseItem",
      "/changeregistManage/popupUpdateChangeRegistBaseItem",
    ],
    saveMode: "post",
  },
  {
    index: 4,
    tab: "registration",
    label: "등기할사항",
    path: "/changeregistManage/popupChangeRegistItem",
    savePaths: [
      "/changeregistManage/ajaxInsertChangeRegistItem",
      "/changeregistManage/ajaxUpdateChangeRegistItem",
    ],
    saveMode: "ajax",
  },
  {
    index: 5,
    tab: "minutes",
    label: "의사록/주주명부",
    path: "/changeregistManage/popupChangeRegistMinutes",
    savePaths: [
      "/changeregistManage/ajaxInsertChangeRegistMinutes",
      "/changeregistManage/ajaxUpdateChangeRegistMinutes",
    ],
    saveMode: "ajax",
  },
  {
    index: 6,
    tab: "tax",
    label: "세금/첨부서면",
    path: "/changeregistManage/popupChangeRegistTax",
    savePaths: [
      "/changeregistManage/ajaxInsertChangeRegistTaxAndAttachDoc",
      "/changeregistManage/ajaxUpdateChangeRegistTaxAndAttachDoc",
    ],
    saveMode: "ajax",
  },
];

export const STEP_ORDER = WIZARD_TABS.map((t) => t.tab);

export const OFFICER_POSITIONS = [
  "대표이사",
  "공동대표이사",
  "사내이사",
  "사외이사",
  "기타비상무이사",
  "이사",
  "감사",
];

export const OFFICER_ACTIONS = {
  reappointment: {
    code: "reappointment",
    label: "중임",
    requiresConsent: true,
    requiresAddress: false,
    description: "임기만료 전후 기존 임원의 연임 등기",
  },
  appointment: {
    code: "appointment",
    label: "취임",
    requiresConsent: true,
    requiresAddress: true,
    description: "신규 임원 선임 및 취임 승낙",
  },
  resignation: {
    code: "resignation",
    label: "퇴임",
    subReasons: ["임기만료퇴임", "사임", "해임"],
    requiresConsent: false,
    requiresAddress: false,
    description: "임기만료, 사임 또는 해임으로 인한 퇴임·말소 등기",
  },
  representative_change: {
    code: "representative_change",
    label: "대표권변경",
    requiresConsent: true,
    requiresAddress: true,
    description: "대표이사 선정·사임 또는 공동대표이사 변경",
  },
};

export const RESOLUTION_ORGANS = [
  "정기주주총회",
  "임시주주총회",
  "주주전원서면결의서",
  "이사회",
  "대표이사결정서",
  "이사결정서",
  "주주총회",
];

export const TRANSFER_SCOPES = {
  in_jurisdiction: {
    code: "in_jurisdiction",
    label: "관내 본점이전",
    calcCode: "G2001",
    defaultRequiresArticlesAmendment: false,
    description: "동일 관할 등기소 내 본점이전(이사회 결의 또는 소규모 법인 이사 결정)",
  },
  outside_jurisdiction: {
    code: "outside_jurisdiction",
    label: "관외 본점이전",
    calcCode: "G2002",
    defaultRequiresArticlesAmendment: true,
    description: "타 관할 등기소로의 본점이전(주총 특별결의 정관 변경 + 구본점 일괄 접수)",
  },
};

export const PURPOSE_ACTIONS = {
  add: {
    code: "add",
    label: "추가",
    requiresOldText: false,
    description: "신규 사업목적 조항 추가",
  },
  modify: {
    code: "modify",
    label: "변경",
    requiresOldText: true,
    description: "기존 사업목적 조항 문구 변경",
  },
  delete: {
    code: "delete",
    label: "삭제",
    requiresOldText: false,
    description: "기존 사업목적 조항 삭제",
  },
};

export const SUBMIT_METHODS = ["전자", "이폼", "서면"];

/**
 * Candidate DOM selectors & labels per wizard tab (verified offline against §3.9 patterns; live DOM verification pending).
 */
export const WIZARD_FIELD_SPECS = [
  // Tab 1: foundation (기초사항)
  { key: "foundation.draftTitle", tab: "foundation", controlType: "input", candidateSelectors: ["#coperationname", "#drafttitle", "input[name='coperationname']"], labels: ["안건명", "건명", "법인명(건명)"], selectorStatus: "candidate_unverified_offline" },
  { key: "foundation.companyName", tab: "foundation", controlType: "input", candidateSelectors: ["#firmname", "#sangho", "input[name='firmname']"], labels: ["상호", "법인상호"], selectorStatus: "candidate_unverified_offline" },
  { key: "foundation.corpRegNo", tab: "foundation", controlType: "input", candidateSelectors: ["#corpregno", "#registrationnumber", "input[name='corpregno']"], labels: ["법인등록번호"], selectorStatus: "candidate_unverified_offline" },
  { key: "foundation.primaryReasonLabel", tab: "foundation", controlType: "select", candidateSelectors: ["#changereason", "#registreason", "select[name='changereason']"], labels: ["등기사유", "변경사유"], selectorStatus: "candidate_unverified_offline" },
  { key: "foundation.jurisdiction", tab: "foundation", controlType: "input", candidateSelectors: ["#registry", "#courtname", "input[name='registry']"], labels: ["관할등기소", "관할"], selectorStatus: "candidate_unverified_offline" },
  { key: "foundation.newJurisdiction", tab: "foundation", controlType: "input", candidateSelectors: ["#newregistry", "#newcourtname", "input[name='newregistry']"], labels: ["신본점 관할등기소", "이전할 관할등기소", "신관할"], selectorStatus: "candidate_unverified_offline" },
  { key: "foundation.submitMethod", tab: "foundation", controlType: "select", candidateSelectors: ["#submitmethod", "select[name='submitmethod']"], labels: ["제출형태", "신청방법"], selectorStatus: "candidate_unverified_offline" },

  // Tab 2: scale (회사의 규모/체제)
  { key: "scale.capital", tab: "scale", controlType: "input", candidateSelectors: ["#capital", "#totalmoney", "input[name='capital']"], labels: ["자본금"], selectorStatus: "candidate_unverified_offline" },
  { key: "scale.capitalScale", tab: "scale", controlType: "radio", candidateSelectors: ["input[name='capitalscale']", "#capitalscale_1", "#directorsnumber_1", "#directorsnumber_0"], labels: ["자본금 규모", "이사회 구성"], selectorStatus: "candidate_unverified_offline" },
  { key: "scale.hasBoardOfDirectors", tab: "scale", controlType: "checkbox", candidateSelectors: ["#hasboard", "input[name='hasboard']"], labels: ["이사회 설치 여부", "이사회"], selectorStatus: "candidate_unverified_offline" },
  { key: "scale.auditSystem", tab: "scale", controlType: "radio", candidateSelectors: ["input[name='auditsystem']", "#auditsystem_2", "#auditsystem_3"], labels: ["감사제도"], selectorStatus: "candidate_unverified_offline" },
  { key: "scale.totalIssuedShares", tab: "scale", controlType: "input", candidateSelectors: ["#totalissuedshares", "input[name='totalissuedshares']"], labels: ["발행주식총수"], selectorStatus: "candidate_unverified_offline" },

  // Tab 3: baseitem (공통기본사항)
  { key: "baseitem.officeAddress", tab: "baseitem", controlType: "input", candidateSelectors: ["#officeaddress", "#address", "input[name='officeaddress']"], labels: ["본점소재지", "본점 주소"], selectorStatus: "candidate_unverified_offline" },
  { key: "baseitem.fiscalMonth", tab: "baseitem", controlType: "select", candidateSelectors: ["#settlementperiod", "select[name='settlementperiod']"], labels: ["결산기", "결산월"], selectorStatus: "candidate_unverified_offline" },
  { key: "baseitem.directorTermYears", tab: "baseitem", controlType: "input", candidateSelectors: ["#directorterm", "input[name='directorterm']"], labels: ["이사 임기"], selectorStatus: "candidate_unverified_offline" },
  { key: "baseitem.filingDate", tab: "baseitem", controlType: "input", candidateSelectors: ["#filingdate", "#receiptdate", "input[name='filingdate']"], labels: ["등기접수예정일", "신청예정일"], selectorStatus: "candidate_unverified_offline" },
  { key: "baseitem.agentName", tab: "baseitem", controlType: "input", candidateSelectors: ["#agentname", "input[name='agentname']"], labels: ["대리인 성명", "대리인"], selectorStatus: "candidate_unverified_offline" },

  // Tab 4: registration (등기할사항)
  { key: "registration.officerSummaryText", tab: "registration", controlType: "textarea", candidateSelectors: ["#registitems", "#officerssummary", "textarea[name='registitems']"], labels: ["등기할 사항", "임원변경 내역"], selectorStatus: "candidate_unverified_offline" },
  { key: "registration.transferScopeLabel", tab: "registration", controlType: "select", candidateSelectors: ["#transferscope", "select[name='transferscope']"], labels: ["이전구분", "관내/관외 구분"], selectorStatus: "candidate_unverified_offline" },
  { key: "registration.newOfficeAddress", tab: "registration", controlType: "input", candidateSelectors: ["#newofficeaddress", "#newaddress", "input[name='newofficeaddress']"], labels: ["신본점 소재지", "이전할 본점주소"], selectorStatus: "candidate_unverified_offline" },
  { key: "registration.newCompanyName", tab: "registration", controlType: "input", candidateSelectors: ["#newfirmname", "#newsangho", "input[name='newfirmname']"], labels: ["변경후 상호", "신상호"], selectorStatus: "candidate_unverified_offline" },
  { key: "registration.purposeSummaryText", tab: "registration", controlType: "textarea", candidateSelectors: ["#purposechanges", "#purposesummary", "textarea[name='purposechanges']"], labels: ["목적 변경 내역", "변경할 목적"], selectorStatus: "candidate_unverified_offline" },
  { key: "registration.combinedRegistrationSummaryText", tab: "registration", controlType: "textarea", candidateSelectors: ["#combinedregistitems", "textarea[name='combinedregistitems']"], labels: ["통합 등기할 사항", "등기할 사항 요약"], selectorStatus: "candidate_unverified_offline" },
  { key: "registration.effectiveDate", tab: "registration", controlType: "input", candidateSelectors: ["#effectivedate", "input[name='effectivedate']"], labels: ["원인일자", "변경일자"], selectorStatus: "candidate_unverified_offline" },

  // Tab 5: minutes (의사록/주주명부)
  { key: "minutes.shareholderMeetingType", tab: "minutes", controlType: "select", candidateSelectors: ["#shareholdermeetingtype", "select[name='shareholdermeetingtype']"], labels: ["주주총회 구분", "의결기관"], selectorStatus: "candidate_unverified_offline" },
  { key: "minutes.shareholderMeetingDate", tab: "minutes", controlType: "input", candidateSelectors: ["#shareholdermeetingdate", "input[name='shareholdermeetingdate']"], labels: ["주주총회일", "총회일자"], selectorStatus: "candidate_unverified_offline" },
  { key: "minutes.boardMeetingDate", tab: "minutes", controlType: "input", candidateSelectors: ["#boardmeetingdate", "input[name='boardmeetingdate']"], labels: ["이사회결의일", "이사회 일자"], selectorStatus: "candidate_unverified_offline" },
  { key: "minutes.agendaSummaryText", tab: "minutes", controlType: "textarea", candidateSelectors: ["#agendasummary", "textarea[name='agendasummary']"], labels: ["의안 요지", "부의안건"], selectorStatus: "candidate_unverified_offline" },

  // Tab 6: tax (세금/첨부서면)
  { key: "tax.registrationTax", tab: "tax", controlType: "input", candidateSelectors: ["#regtax", "input[name='regtax']"], labels: ["등록면허세"], selectorStatus: "candidate_unverified_offline" },
  { key: "tax.localEducationTax", tab: "tax", controlType: "input", candidateSelectors: ["#edutax", "input[name='edutax']"], labels: ["지방교육세"], selectorStatus: "candidate_unverified_offline" },
  { key: "tax.courtFee", tab: "tax", controlType: "input", candidateSelectors: ["#courtfee", "input[name='courtfee']"], labels: ["등기신청수수료"], selectorStatus: "candidate_unverified_offline" },
  { key: "tax.attachmentSummaryText", tab: "tax", controlType: "textarea", candidateSelectors: ["#attachdocs", "textarea[name='attachdocs']"], labels: ["첨부서면", "첨부서류 목록"], selectorStatus: "candidate_unverified_offline" },
];
