// Unstructured Korean consultation memo parser for colaw-case.
import { CASE_CATEGORIES } from "./catalog.mjs";

const CORP_REG_RE = /(?<!\d)(\d{6})-?(\d{7})(?!\d)/g;
const BIZ_NO_RE = /(?<!\d)(\d{3})-(\d{2})-(\d{5})(?!\d)/g;

function normalizeDateToken(raw) {
  if (!raw) return "";
  const s = String(raw).trim();
  const m1 = s.match(/(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})일?/);
  if (!m1) return "";
  return `${m1[1]}-${m1[2].padStart(2, "0")}-${m1[3].padStart(2, "0")}`;
}

function parseActionWord(word) {
  const w = String(word || "").trim();
  if (/중임/.test(w)) return "reappointment";
  if (/취임|선임/.test(w)) return "appointment";
  if (/퇴임|사임|해임/.test(w)) return "resignation";
  return "reappointment";
}

function parseOfficerLine(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  // 예: 홍길동(대표이사, 중임, 임기 2023-03-25~2026-03-25, 중임일 2026-03-25)
  const paren = s.match(/^([^(]+)\(([^)]+)\)/);
  if (paren) {
    const name = paren[1].trim();
    const parts = paren[2].split(/[,/]/).map((p) => p.trim()).filter(Boolean);
    let role = "사내이사";
    let action = "reappointment";
    let termStartDate = "";
    let termEndDate = "";
    let scheduledDate = "";
    let corpName = "";

    for (const part of parts) {
      if (/(대표이사|사내이사|사외이사|기타비상무이사|감사)/.test(part)) {
        role = part.match(/(대표이사|사내이사|사외이사|기타비상무이사|감사)/)[1];
      }
      if (/(중임|취임|선임|퇴임|사임|해임)/.test(part) && !/중임일/.test(part)) {
        action = parseActionWord(part);
      }
      const range = part.match(/(\d{4}[.\-/년]\s*\d{1,2}[.\-/월]\s*\d{1,2}일?)\s*[~\-]\s*(\d{4}[.\-/년]\s*\d{1,2}[.\-/월]\s*\d{1,2}일?)/);
      if (range) {
        termStartDate = normalizeDateToken(range[1]);
        termEndDate = normalizeDateToken(range[2]);
        continue;
      }
      const sched = part.match(/(?:중임일|취임일|퇴임일|예정일|기준일)\s*[:=]?\s*(\d{4}[.\-/년]\s*\d{1,2}[.\-/월]\s*\d{1,2}일?)/);
      if (sched) {
        scheduledDate = normalizeDateToken(sched[1]);
        continue;
      }
      const corp = part.match(/(?:법인|회사)\s*[:=]?\s*(.+)/);
      if (corp) corpName = corp[1].trim();
    }
    return { name, role, action, termStartDate, termEndDate, scheduledDate, ...(corpName ? { corpName } : {}) };
  }
  return { name: s.replace(/^[-*•]\s*/, ""), role: "사내이사", action: "reappointment" };
}

function inferCategoryFromText(text) {
  for (const cat of Object.keys(CASE_CATEGORIES)) {
    if (text.includes(cat)) {
      const sub = CASE_CATEGORIES[cat].subCategories.find((s) => text.includes(s)) || CASE_CATEGORIES[cat].subCategories[0];
      return { category: cat, subCategory: sub };
    }
  }
  if (/(임원\s*중임|중임\s*등기|취임|퇴임|임원\s*변경|임기\s*만료|주주총회|주총)/.test(text)) {
    return { category: "상업(법인)등기", subCategory: "임원변경" };
  }
  if (/(법인\s*설립|발기\s*설립|모집\s*설립)/.test(text)) {
    return { category: "상업(법인)등기", subCategory: "설립등기" };
  }
  if (/(본점\s*이전)/.test(text)) {
    return { category: "상업(법인)등기", subCategory: "본점이전" };
  }
  if (/(신주\s*발행|유상\s*증자)/.test(text)) {
    return { category: "상업(법인)등기", subCategory: "신주발행" };
  }
  if (/(근저당\s*말소)/.test(text)) {
    return { category: "부동산등기", subCategory: "근저당권말소" };
  }
  if (/(근저당\s*설정|근저당)/.test(text)) {
    return { category: "부동산등기", subCategory: "근저당권설정" };
  }
  if (/(소유권\s*이전|부동산\s*매매|매매\s*등기)/.test(text)) {
    return { category: "부동산등기", subCategory: "소유권이전" };
  }
  if (/(가압류)/.test(text)) {
    return { category: "민사신청", subCategory: "부동산가압류" };
  }
  if (/(지급명령)/.test(text)) {
    return { category: "민사소송", subCategory: "지급명령" };
  }
  if (/(소장|대여금|손해배상|청구\s*소송)/.test(text)) {
    return { category: "민사소송", subCategory: "소장" };
  }
  return { category: "", subCategory: "" };
}

function inferEntityType(clientName, text) {
  if (/(주식회사|㈜|\(주\)|유한회사|유한책임회사|합자회사|합명회사|사단법인|재단법인|협동조합)/.test(clientName)) {
    return "법인/비법인";
  }
  if (/(법인등록번호|대표이사)/.test(text)) return "법인/비법인";
  if (/(사업자등록번호|개인사업자)/.test(text)) return "자연인(사업자)";
  return clientName ? "자연인" : "";
}

export function extractIdentifiersFromMemo(text) {
  const s = String(text || "");
  const corpRegNumbers = [];
  const businessNumbers = [];

  for (const m of s.matchAll(BIZ_NO_RE)) {
    const val = `${m[1]}-${m[2]}-${m[3]}`;
    if (!businessNumbers.includes(val)) businessNumbers.push(val);
  }
  for (const m of s.matchAll(CORP_REG_RE)) {
    const val = `${m[1]}-${m[2]}`;
    // Exclude obvious personal RRN gender digits if context is explicitly 주민번호
    const idx = m.index ?? 0;
    const prefix = s.slice(Math.max(0, idx - 12), idx);
    if (/주민(등록)?번호/.test(prefix)) continue;
    if (!corpRegNumbers.includes(val)) corpRegNumbers.push(val);
  }
  return { corpRegNumbers, businessNumbers };
}

export function parseConsultationMemo(rawText, { officeId = "" } = {}) {
  const text = String(rawText ?? "").replace(/\r\n/g, "\n").trim();
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  const out = {
    officeId: String(officeId || "").trim(),
    caseInfo: {
      category: "",
      subCategory: "",
      progressStatus: "수임/미착수",
      caseName: "",
      receiptMethod: "전자",
      retainerDate: "",
      filingDate: "",
      dueDate: "",
      leadStaff: "",
      subStaff: "",
      progressStaff: "",
      mandatary: "",
      jurisdiction: "",
      subjectMatter: "",
      requestContent: "",
      remarks: "",
    },
    client: {
      entityType: "",
      name: "",
      partyRole: "",
      representative: "",
      businessNumber: "",
      corpRegNumber: "",
      address: "",
      phone: "",
      email: "",
    },
    contactPerson: {
      name: "",
      title: "",
      phone: "",
      email: "",
    },
    counterparty: null,
    corporateEvent: {
      eventType: "",
      corpName: "",
      round: "",
      documentVersion: "",
      officers: [],
      meetingSchedule: {},
    },
    rawMemo: text,
    extractedIdentifiers: extractIdentifiersFromMemo(text),
  };

  const requestLines = [];

  for (const line of lines) {
    const kv = line.match(/^([^:：]{1,24})\s*[:：]\s*(.+)$/);
    if (!kv) {
      requestLines.push(line);
      continue;
    }
    const key = kv[1].replace(/\s+/g, "").toLowerCase();
    const val = kv[2].trim();

    if (/^(사무소id|officeid|사무소코드|사무소)$/.test(key)) {
      if (!out.officeId) out.officeId = val;
    } else if (/^(대분류|사건분류|분류대)$/.test(key)) {
      out.caseInfo.category = val;
    } else if (/^(중분류|세부분류|분류중)$/.test(key)) {
      out.caseInfo.subCategory = val;
    } else if (/^(진행상태|상태)$/.test(key)) {
      out.caseInfo.progressStatus = val;
    } else if (/^(사건명|제목)$/.test(key)) {
      out.caseInfo.caseName = val;
    } else if (/^(접수방법|제출형태)$/.test(key)) {
      out.caseInfo.receiptMethod = val;
    } else if (/^(수임일|상담일)$/.test(key)) {
      out.caseInfo.retainerDate = normalizeDateToken(val) || val;
    } else if (/^(접수예정일|접수일|등기예정일)$/.test(key)) {
      out.caseInfo.filingDate = normalizeDateToken(val) || val;
    } else if (/^(기일|만료일|임기만료일|처리시한)$/.test(key)) {
      out.caseInfo.dueDate = normalizeDateToken(val) || val;
    } else if (/^(담당자?\(정\)|담당\(정\)|주담당|담당)$/.test(key)) {
      out.caseInfo.leadStaff = val;
    } else if (/^(담당\(부\)|부담당)$/.test(key)) {
      out.caseInfo.subStaff = val;
    } else if (/^(진행담당|스태프)$/.test(key)) {
      out.caseInfo.progressStaff = val;
    } else if (/^(수임자|수임법무사|담당법무사)$/.test(key)) {
      out.caseInfo.mandatary = val;
    } else if (/^(관할|관할법원|관할등기소|등기소)$/.test(key)) {
      out.caseInfo.jurisdiction = val;
    } else if (/^(목적물|목적물표시|부동산표시)$/.test(key)) {
      out.caseInfo.subjectMatter = val;
    } else if (/^(의뢰내용|상담내용|요청사항)$/.test(key)) {
      requestLines.push(val);
    } else if (/^(적요|비고|특이사항)$/.test(key)) {
      out.caseInfo.remarks = out.caseInfo.remarks ? `${out.caseInfo.remarks}\n${val}` : val;
    } else if (/^(법인격|법인격구분)$/.test(key)) {
      out.client.entityType = val;
    } else if (/^(의뢰인|상호|의뢰인상호|성명|회사명)$/.test(key)) {
      out.client.name = val;
    } else if (/^(당사자지위|지위)$/.test(key)) {
      out.client.partyRole = val;
    } else if (/^(대표자|대표이사)$/.test(key)) {
      out.client.representative = val;
    } else if (/^(사업자등록번호|사업자번호)$/.test(key)) {
      out.client.businessNumber = val;
    } else if (/^(법인등록번호|법인번호)$/.test(key)) {
      out.client.corpRegNumber = val;
    } else if (/^(주소|본점주소|소재지)$/.test(key)) {
      out.client.address = val;
    } else if (/^(연락처|전화번호|휴대폰)$/.test(key)) {
      out.client.phone = val;
    } else if (/^(이메일|email)$/.test(key)) {
      out.client.email = val;
    } else if (/^(의뢰측담당자|실무담당자|연락담당자)$/.test(key)) {
      out.contactPerson.name = val;
    } else if (/^(담당자연락처|실무자연락처)$/.test(key)) {
      out.contactPerson.phone = val;
    } else if (/^(담당자이메일|실무자이메일)$/.test(key)) {
      out.contactPerson.email = val;
    } else if (/^(상대방|피고|매도인|채무자)$/.test(key)) {
      out.counterparty = { ...(out.counterparty || {}), name: val };
    } else if (/^(상대방지위)$/.test(key)) {
      out.counterparty = { ...(out.counterparty || {}), partyRole: val };
    } else if (/^(이벤트유형|등기사유)$/.test(key)) {
      out.corporateEvent.eventType = val;
    } else if (/^(회차)$/.test(key)) {
      out.corporateEvent.round = val;
    } else if (/^(문서버전)$/.test(key)) {
      out.corporateEvent.documentVersion = val;
    } else if (/^(소집통지일|통지일)$/.test(key)) {
      out.corporateEvent.meetingSchedule.noticeDate = normalizeDateToken(val) || val;
    } else if (/^(주주총회일|주총일|총회일)$/.test(key)) {
      out.corporateEvent.meetingSchedule.shareholderMeetingDate = normalizeDateToken(val) || val;
    } else if (/^(이사회일|이사회결의일)$/.test(key)) {
      out.corporateEvent.meetingSchedule.boardMeetingDate = normalizeDateToken(val) || val;
    } else if (/^(기준일)$/.test(key)) {
      out.corporateEvent.meetingSchedule.recordDate = normalizeDateToken(val) || val;
    } else if (/^(임원|대상임원)$/.test(key)) {
      const officer = parseOfficerLine(val);
      if (officer) out.corporateEvent.officers.push(officer);
    } else {
      requestLines.push(line);
    }
  }

  if (!out.caseInfo.requestContent) {
    out.caseInfo.requestContent = requestLines.join("\n").trim() || text;
  }

  // Fallback category inference
  if (!out.caseInfo.category) {
    const inferred = inferCategoryFromText(text);
    out.caseInfo.category = inferred.category;
    if (!out.caseInfo.subCategory) out.caseInfo.subCategory = inferred.subCategory;
  } else if (!out.caseInfo.subCategory && CASE_CATEGORIES[out.caseInfo.category]) {
    const inferred = inferCategoryFromText(text);
    out.caseInfo.subCategory = inferred.subCategory || CASE_CATEGORIES[out.caseInfo.category].subCategories[0];
  }

  // Fallback client name from inline text if missing
  if (!out.client.name) {
    const corpMatch = text.match(/((?:주식회사|㈜|\(주\)|유한회사)\s*[가-힣A-Za-z0-9_]+|[가-힣A-Za-z0-9_]+\s*(?:주식회사|㈜))/);
    if (corpMatch) out.client.name = corpMatch[1].trim();
  }

  if (!out.client.entityType) {
    out.client.entityType = inferEntityType(out.client.name, text);
  }
  if (!out.client.partyRole && CASE_CATEGORIES[out.caseInfo.category]) {
    out.client.partyRole = CASE_CATEGORIES[out.caseInfo.category].defaultPartyRole;
  }
  if (!out.client.corpRegNumber && out.extractedIdentifiers.corpRegNumbers.length === 1) {
    out.client.corpRegNumber = out.extractedIdentifiers.corpRegNumbers[0];
  }
  if (!out.client.businessNumber && out.extractedIdentifiers.businessNumbers.length === 1) {
    out.client.businessNumber = out.extractedIdentifiers.businessNumbers[0];
  }

  if (!out.caseInfo.caseName && out.client.name && out.caseInfo.subCategory) {
    out.caseInfo.caseName = `${out.client.name} ${out.caseInfo.subCategory}`;
  }

  if (!out.corporateEvent.eventType) {
    const hasReappoint = /(?:^|[^가-힣])중임(?!일)/.test(text);
    const hasAppoint = /(취임|선임)/.test(text);
    const hasResign = /(퇴임|사임)/.test(text);
    if ((hasAppoint && hasResign) || (hasReappoint && (hasAppoint || hasResign))) {
      out.corporateEvent.eventType = "officer_change";
    } else if (hasReappoint) {
      out.corporateEvent.eventType = "officer_reappointment";
    } else if (hasAppoint) {
      out.corporateEvent.eventType = "officer_appointment";
    } else if (hasResign) {
      out.corporateEvent.eventType = "officer_resignation";
    } else if (out.caseInfo.category === "상업(법인)등기" && out.caseInfo.subCategory === "임원변경") {
      out.corporateEvent.eventType = "officer_change";
    } else {
      out.corporateEvent.eventType = "general";
    }
  }

  if (out.client.entityType === "법인/비법인" && out.client.name) {
    out.corporateEvent.corpName = out.client.name;
  }

  return out;
}
