// Domain catalog and popupCaseInfo field specification for colaw-case (based on docs/colaw-site-analysis.md §3.2~3.3).

export const CASE_CATEGORIES = {
  "부동산등기": {
    managementDivision: "등기",
    defaultPartyRole: "등기권리자",
    subCategories: ["소유권이전", "근저당권설정", "근저당권말소", "전세권설정", "소유권보존", "가등기", "표시변경", "신탁", "기타"],
  },
  "상업(법인)등기": {
    managementDivision: "등기",
    defaultPartyRole: "신청인",
    subCategories: ["임원변경", "설립등기", "본점이전", "신주발행", "상호·목적변경", "지점설치", "해산·청산", "기타"],
  },
  "민사소송": {
    managementDivision: "소송",
    defaultPartyRole: "원고",
    subCategories: ["소장", "지급명령", "명도", "항소·상고", "제소전화해", "기타"],
  },
  "행정소송": {
    managementDivision: "소송",
    defaultPartyRole: "원고",
    subCategories: ["처분취소", "집행정지", "항소·상고", "기타"],
  },
  "형사소송": {
    managementDivision: "소송",
    defaultPartyRole: "피고인",
    subCategories: ["고소장", "재정신청", "보석", "형사공판", "형사보상", "기타"],
  },
  "가사(가족관계)": {
    managementDivision: "소송",
    defaultPartyRole: "청구인",
    subCategories: ["이혼", "한정승인", "상속포기", "상속재산분할", "개명", "가족관계등록정정", "기타"],
  },
  "특허소송": {
    managementDivision: "소송",
    defaultPartyRole: "원고",
    subCategories: ["무체재산권", "심결취소", "기타"],
  },
  "민사신청": {
    managementDivision: "신청",
    defaultPartyRole: "채권자",
    subCategories: ["부동산가압류", "채권가압류", "가처분", "임차권등기명령", "공시최고", "기타"],
  },
  "민사집행": {
    managementDivision: "신청",
    defaultPartyRole: "채권자",
    subCategories: ["부동산경매", "채권압류및추심", "채권압류및전부", "재산명시", "인도명령", "기타"],
  },
  "공탁": {
    managementDivision: "신청",
    defaultPartyRole: "공탁자",
    subCategories: ["변제공탁", "보증공탁", "집행공탁", "해방공탁", "출급·회수", "기타"],
  },
  "회생": {
    managementDivision: "도산",
    defaultPartyRole: "신청인",
    subCategories: ["개인회생", "법인회생", "기타"],
  },
  "파산": {
    managementDivision: "도산",
    defaultPartyRole: "신청인",
    subCategories: ["개인파산면책", "법인파산", "상속재산파산", "기타"],
  },
  "기타": {
    managementDivision: "기타",
    defaultPartyRole: "위임인",
    subCategories: ["자문", "계약검토", "내용증명", "기타"],
  },
};

export const PROGRESS_STATUSES = [
  "수임/미착수",
  "착수/검토",
  "접수/제출",
  "진행/보정",
  "종국/완료",
  "판결수령",
  "(필증)교부",
  "철회",
  "보류",
];

export const RECEIPT_METHODS = ["방문", "우편", "전자", "복대리"];

export const ENTITY_TYPES = ["법인/비법인", "자연인(사업자)", "자연인"];

export const PARTY_ROLES = [
  "신청인", "피신청인", "등기권리자", "등기의무자", "원고", "피고",
  "채권자", "채무자", "위임인", "청구인", "상대방", "고소인",
  "피고소인", "고발인", "피의자", "피고인", "항소인", "피항소인",
  "상고인", "피상고인", "항고인", "재항고인", "가압류채권자", "가압류채무자",
  "경매신청채권자", "임차인", "임대인", "공탁자", "피공탁자", "이해관계인",
];

export const CORPORATE_EVENT_TYPES = [
  { id: "officer_reappointment", label: "임원 중임", category: "상업(법인)등기", subCategory: "임원변경" },
  { id: "officer_appointment", label: "임원 취임", category: "상업(법인)등기", subCategory: "임원변경" },
  { id: "officer_resignation", label: "임원 퇴임", category: "상업(법인)등기", subCategory: "임원변경" },
  { id: "officer_change", label: "임원 변경(복합)", category: "상업(법인)등기", subCategory: "임원변경" },
  { id: "establishment", label: "법인 설립등기", category: "상업(법인)등기", subCategory: "설립등기" },
  { id: "address_change", label: "본점 이전", category: "상업(법인)등기", subCategory: "본점이전" },
  { id: "capital_increase", label: "신주 발행(증자)", category: "상업(법인)등기", subCategory: "신주발행" },
  { id: "general", label: "일반 사건", category: "기타", subCategory: "기타" },
];

export const POPUP_FIELD_SPECS = [
  { key: "caseInfo.category", section: "caseInfo", controlType: "select", candidateSelectors: ["#firstcategory", "select[name='firstcategory']"], labels: ["분류(대)", "대분류"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.subCategory", section: "caseInfo", controlType: "select", candidateSelectors: ["#secondcategory", "select[name='secondcategory']"], labels: ["분류(중)", "중분류"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.progressStatus", section: "caseInfo", controlType: "select", candidateSelectors: ["#progressstatus", "select[name='progressstatus']"], labels: ["진행상태"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.caseName", section: "caseInfo", controlType: "input", candidateSelectors: ["#casename", "#name", "input[name='casename']"], labels: ["사건명"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.receiptMethod", section: "caseInfo", controlType: "select", candidateSelectors: ["#receiptmethod", "select[name='receiptmethod']"], labels: ["접수방법"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.retainerDate", section: "caseInfo", controlType: "input", candidateSelectors: ["#retainerdate", "input[name='retainerdate']"], labels: ["수임일"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.filingDate", section: "caseInfo", controlType: "input", candidateSelectors: ["#receiptdate", "input[name='receiptdate']"], labels: ["접수일"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.dueDate", section: "caseInfo", controlType: "input", candidateSelectors: ["#limitday", "input[name='limitday']"], labels: ["기일"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.leadStaff", section: "caseInfo", controlType: "input", candidateSelectors: ["#chargename", "input[name='chargename']"], labels: ["담당(정)", "담당자"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.subStaff", section: "caseInfo", controlType: "input", candidateSelectors: ["#subchargename", "input[name='subchargename']"], labels: ["담당(부)"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.progressStaff", section: "caseInfo", controlType: "input", candidateSelectors: ["#progresschargename", "input[name='progresschargename']"], labels: ["진행담당"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.mandatary", section: "caseInfo", controlType: "input", candidateSelectors: ["#mandatary", "input[name='mandatary']"], labels: ["수임자"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.jurisdiction", section: "caseInfo", controlType: "input", candidateSelectors: ["#courtname", "input[name='courtname']"], labels: ["관할", "법원/등기소"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.subjectMatter", section: "caseInfo", controlType: "textarea", candidateSelectors: ["#estatemark", "#objectmark", "textarea[name='estatemark']"], labels: ["목적물 표시", "목적물표시"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.requestContent", section: "caseInfo", controlType: "textarea", candidateSelectors: ["#requestcontent", "textarea[name='requestcontent']"], labels: ["의뢰내용"], selectorStatus: "candidate_unverified" },
  { key: "caseInfo.remarks", section: "caseInfo", controlType: "textarea", candidateSelectors: ["#remark", "textarea[name='remark']"], labels: ["적요", "메모"], selectorStatus: "candidate_unverified" },
  { key: "client.entityType", section: "client", controlType: "select", candidateSelectors: ["#entitytype", "select[name='entitytype']"], labels: ["법인격구분", "법인격"], selectorStatus: "candidate_unverified" },
  { key: "client.name", section: "client", controlType: "input", candidateSelectors: ["#clientname", "#coperationname", "input[name='clientname']"], labels: ["의뢰인(상호)", "의뢰인"], selectorStatus: "candidate_unverified" },
  { key: "client.partyRole", section: "client", controlType: "select", candidateSelectors: ["#partyrole", "select[name='partyrole']"], labels: ["당사자 지위", "지위"], selectorStatus: "candidate_unverified" },
  { key: "client.representative", section: "client", controlType: "input", candidateSelectors: ["#ceoname", "input[name='ceoname']"], labels: ["대표자"], selectorStatus: "candidate_unverified" },
  { key: "client.businessNumber", section: "client", controlType: "input", candidateSelectors: ["#businessnumber", "input[name='businessnumber']"], labels: ["사업자등록번호", "사업자번호"], selectorStatus: "candidate_unverified" },
  { key: "client.corpRegNumber", section: "client", controlType: "input", candidateSelectors: ["#corpregnumber", "input[name='corpregnumber']"], labels: ["법인등록번호"], selectorStatus: "candidate_unverified" },
  { key: "client.address", section: "client", controlType: "input", candidateSelectors: ["#clientaddress", "input[name='clientaddress']"], labels: ["주소"], selectorStatus: "candidate_unverified" },
  { key: "client.phone", section: "client", controlType: "input", candidateSelectors: ["#clientphone", "input[name='clientphone']"], labels: ["연락처"], selectorStatus: "candidate_unverified" },
  { key: "client.email", section: "client", controlType: "input", candidateSelectors: ["#clientemail", "input[name='clientemail']"], labels: ["이메일"], selectorStatus: "candidate_unverified" },
  { key: "contactPerson.name", section: "contactPerson", controlType: "input", candidateSelectors: ["#contactname", "input[name='contactname']"], labels: ["담당자(의뢰측)", "의뢰측 담당자"], selectorStatus: "candidate_unverified" },
  { key: "contactPerson.phone", section: "contactPerson", controlType: "input", candidateSelectors: ["#contactphone", "input[name='contactphone']"], labels: ["담당자 연락처"], selectorStatus: "candidate_unverified" },
  { key: "counterparty.name", section: "counterparty", controlType: "input", candidateSelectors: ["#othername", "input[name='othername']"], labels: ["상대방"], selectorStatus: "candidate_unverified" },
  { key: "counterparty.partyRole", section: "counterparty", controlType: "select", candidateSelectors: ["#otherpartyrole", "select[name='otherpartyrole']"], labels: ["상대방 지위"], selectorStatus: "candidate_unverified" },
];

export function searchCatalog({ category = "", query = "" } = {}) {
  const catFilter = String(category || "").trim();
  const q = String(query || "").trim().toLowerCase();

  let categories = Object.entries(CASE_CATEGORIES).map(([name, info]) => ({
    category: name,
    managementDivision: info.managementDivision,
    defaultPartyRole: info.defaultPartyRole,
    subCategories: info.subCategories,
  }));

  if (catFilter) {
    categories = categories.filter((c) => c.category.includes(catFilter));
  }
  if (q) {
    categories = categories.filter(
      (c) =>
        c.category.toLowerCase().includes(q) ||
        c.managementDivision.toLowerCase().includes(q) ||
        c.subCategories.some((s) => s.toLowerCase().includes(q)),
    );
  }

  const corporateEvents = q
    ? CORPORATE_EVENT_TYPES.filter(
        (e) =>
          e.id.toLowerCase().includes(q) ||
          e.label.toLowerCase().includes(q) ||
          e.subCategory.toLowerCase().includes(q),
      )
    : CORPORATE_EVENT_TYPES;

  return {
    categories,
    progressStatuses: PROGRESS_STATUSES,
    receiptMethods: RECEIPT_METHODS,
    entityTypes: ENTITY_TYPES,
    partyRoles: PARTY_ROLES,
    corporateEvents,
    popupFieldCount: POPUP_FIELD_SPECS.length,
  };
}
