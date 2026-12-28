// Registry certificate parser for Korean real-estate and corporate registries.
import { ColawRegistryError } from "./errors.mjs";

const REGISTRY_RANK_HEAD_RE = /^\s*(\d+(?:-\d+)?)(?:\s*(?:\||	|\s{2,}|\((?:전|후|부기)\)|\s+(?=[가-힣A-Za-z0-9\[\(<])))/;

export function detectRegistryKind(text) {
  const s = String(text || "");
  const corpScore =
    (/법인등기사항|등기사항전부증명서.*법인|상호\s*[:：]|법인등록번호|임원에 관한 사항|발행주식의 총수|자본의 총액/.test(s) ? 3 : 0) +
    (/사내이사|대표이사|공동대표|지배인|목\s*적/.test(s) ? 1 : 0);
  const reScore =
    (/【\s*표\s*제\s*부\s*】|【\s*갑\s*구\s*】|【\s*을\s*구\s*】|고유번호\s*\d{4}-\d{4}-\d{6}/.test(s) ? 3 : 0) +
    (/소유권에 관한 사항|소유권 이외의 권리|대지권의 표시|전유부분의 건물의 표시|근저당권/.test(s) ? 2 : 0);

  if (corpScore === 0 && reScore === 0) {
    throw new ColawRegistryError(
      "COLAW_BAD_INPUT",
      "등기사항증명서(부동산 또는 법인) 형식을 판별할 수 없다. 표제부/갑구/을구 또는 상호/법인등록번호/임원에 관한 사항이 포함되어야 한다.",
    );
  }
  return corpScore > reScore ? "corporate" : "real_estate";
}

export function parseKoreanDate(text) {
  const s = String(text || "");
  const m1 = s.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (m1) {
    return `${m1[1]}-${m1[2].padStart(2, "0")}-${m1[3].padStart(2, "0")}`;
  }
  const m2 = s.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (m2) {
    return `${m2[1]}-${m2[2].padStart(2, "0")}-${m2[3].padStart(2, "0")}`;
  }
  return null;
}

export function parseKoreanAmount(text) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s) return null;

  // Numeric with commas: 금 360,000,000원 or 360,000,000원
  const plainNum = s.match(/(?:금\s*)?([\d,]+)\s*원/);
  if (plainNum && !/[조억만천백십]/.test(plainNum[0])) {
    const val = Number(plainNum[1].replace(/,/g, ""));
    if (Number.isFinite(val) && val > 0) return val;
  }

  // Korean unit notation: 금 3억 6,000만원, 1억2천만원, 5천만원
  const unitChunk = s.match(/(?:금\s*)?((?:\d[\d,.]*\s*(?:조|억|천만|백만|만|천|백)?\s*)+)원?/);
  if (unitChunk && /[조억만천]/.test(unitChunk[1])) {
    let total = 0;
    let matchedAny = false;
    const expr = unitChunk[1].replace(/,/g, "");
    const eokMatch = expr.match(/([\d.]+)\s*억/);
    if (eokMatch) {
      total += Number(eokMatch[1]) * 100000000;
      matchedAny = true;
    }
    const afterEok = eokMatch ? expr.slice(expr.indexOf("억") + 1) : expr;
    let manPart = 0;
    const cheonMan = afterEok.match(/(\d+)\s*천\s*만?/);
    const baekMan = afterEok.match(/(\d+)\s*백\s*만?/);
    const plainMan = afterEok.match(/([\d.]+)\s*만/);
    if (cheonMan && !/천\s*\d/.test(afterEok)) {
      manPart += Number(cheonMan[1]) * 1000;
      matchedAny = true;
    }
    if (baekMan) {
      manPart += Number(baekMan[1]) * 100;
      matchedAny = true;
    }
    if (plainMan && !cheonMan && !baekMan) {
      manPart += Number(plainMan[1]);
      matchedAny = true;
    } else if (plainMan && (cheonMan || baekMan)) {
      // e.g. 1억 2천 500만원 -> extract digits immediately before 만 if different
      const remMan = afterEok.match(/(?:천|백)\s*(\d+)\s*만/);
      if (remMan) manPart += Number(remMan[1]);
    }
    total += manPart * 10000;
    if (matchedAny && total > 0) return Math.round(total);
  }

  // Fallback raw comma number if labeled as amount
  const fallback = s.match(/([\d,]{4,})/);
  if (fallback) {
    const val = Number(fallback[1].replace(/,/g, ""));
    if (Number.isFinite(val) && val > 0) return val;
  }
  return null;
}

export function parseShareFraction(text) {
  const s = String(text || "");
  if (/단독소유/.test(s)) {
    return { text: "단독소유", numerator: 1, denominator: 1, ratio: 1 };
  }
  const ko = s.match(/(\d+)\s*분의\s*(\d+)/);
  if (ko) {
    const denominator = Number(ko[1]);
    const numerator = Number(ko[2]);
    if (denominator > 0) {
      return { text: `${denominator}분의 ${numerator}`, numerator, denominator, ratio: numerator / denominator };
    }
  }
  const slash = s.match(/지분\s*(\d+)\s*\/\s*(\d+)/);
  if (slash) {
    const numerator = Number(slash[1]);
    const denominator = Number(slash[2]);
    if (denominator > 0) {
      return { text: `${numerator}/${denominator}`, numerator, denominator, ratio: numerator / denominator };
    }
  }
  return null;
}

function normalizeSectionHeaders(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

function splitRealEstateSections(rawText) {
  const text = normalizeSectionHeaders(rawText);
  const markers = [];
  const patterns = [
    { key: "title", re: /(?:【\s*표\s*제\s*부\s*】|\[\s*표\s*제\s*부\s*\]|^\s*표\s*제\s*부\b)/gm },
    { key: "gapgu", re: /(?:【\s*갑\s*구\s*】|\[\s*갑\s*구\s*\]|^\s*갑\s*구\s*(?:\(|$))/gm },
    { key: "eulgu", re: /(?:【\s*을\s*구\s*】|\[\s*을\s*구\s*\]|^\s*을\s*구\s*(?:\(|$))/gm },
    { key: "summary", re: /(?:【\s*주요\s*등기사항\s*요약\s*】|^\s*주요\s*등기사항\s*요약)/gm },
  ];
  for (const { key, re } of patterns) {
    for (const m of text.matchAll(re)) {
      markers.push({ key, index: m.index });
    }
  }
  markers.sort((a, b) => a.index - b.index);

  const headerEnd = markers.length ? markers[0].index : text.length;
  const sections = { header: text.slice(0, headerEnd), title: "", gapgu: "", eulgu: "", summary: "" };
  for (let i = 0; i < markers.length; i++) {
    const cur = markers[i];
    const nextIdx = i + 1 < markers.length ? markers[i + 1].index : text.length;
    sections[cur.key] += `${sections[cur.key] ? "\n" : ""}${text.slice(cur.index, nextIdx)}`;
  }
  return sections;
}

function classifyPurpose(purpose, details = "") {
  const p = String(purpose || "").replace(/\s+/g, "");
  const d = String(details || "").replace(/\s+/g, "");

  if (/말소/.test(p) && !/말소회복/.test(p)) return "cancellation";
  if (/임의경매|강제경매|경매개시결정/.test(p)) return "auction";
  if (/가압류/.test(p)) return "seizure";
  if (/압류/.test(p) && !/가압류/.test(p)) return "tax_seizure";
  if (/가처분/.test(p)) return "injunction";
  if (/신탁/.test(p)) return "trust";
  if (/가등기/.test(p)) return "provisional_registration";
  if (/근저당권변경|근저당권이전|저당권변경|저당권이전/.test(p)) return "mortgage_amendment";
  if (/근저당|저당권/.test(p)) return "mortgage";
  if (/전세권/.test(p)) return "jeonse";
  if (/임차권/.test(p)) return "lease";
  if (/지상권/.test(p)) return "superficies";
  if (/소유권보존/.test(p)) return "ownership_preservation";
  if (/소유권이전/.test(p) || (/지분이전/.test(p) && /소유권|지분/.test(`${p}${d}`))) return "ownership_transfer";
  return "other";
}

function splitColumnsFromLines(lines) {
  const joined = lines.join(" ").replace(/\s+/g, " ").trim();
  const firstLine = lines[0] || "";

  // Format 1: Pipe-separated columns
  if (firstLine.includes("|")) {
    const firstCols = firstLine.split("|").map((x) => x.trim());
    const rank = firstCols[0] || "";
    const purpose = firstCols[1] || "";
    const receipt = firstCols[2] || "";
    const cause = firstCols[3] || "";
    const extraCols = firstCols.slice(4).join(" ").trim();
    const cont = lines.slice(1).map((l) => l.replace(/\|/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
    const details = [extraCols, cont].filter(Boolean).join(" ").trim();
    return { rank, purpose, receipt, cause, details, rawText: joined };
  }

  // Format 2: Tab or multi-space layout columns
  const cols = firstLine.trim().split(/\t+|\s{2,}/).map((x) => x.trim()).filter(Boolean);
  const contText = lines.slice(1).map((l) => l.trim()).filter(Boolean).join(" ");
  if (cols.length >= 4) {
    return {
      rank: cols[0],
      purpose: cols[1],
      receipt: cols[2],
      cause: cols[3],
      details: [...cols.slice(4), contText].filter(Boolean).join(" ").trim(),
      rawText: joined,
    };
  }
  if (cols.length === 3) {
    return {
      rank: cols[0],
      purpose: cols[1],
      receipt: cols[2],
      cause: "",
      details: contText,
      rawText: joined,
    };
  }

  // Format 3: Compact single/multi-line text
  const m = joined.match(/^(\d+(?:-\d+)?)\s+(\S+(?:\([^)]*\))?)\s*(.*)$/);
  if (m) {
    return {
      rank: m[1],
      purpose: m[2],
      receipt: "",
      cause: "",
      details: [m[3], contText].filter(Boolean).join(" ").trim(),
      rawText: joined,
    };
  }
  return { rank: "", purpose: "", receipt: "", cause: "", details: joined, rawText: joined };
}

function parseEntryTable(sectionText, sectionName) {
  if (!sectionText || /기록사항\s*없음/.test(sectionText)) return [];
  const rawLines = sectionText.split("\n");
  const blocks = [];
  let current = null;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^(?:【|\[)?\s*(?:갑\s*구|을\s*구)\s*(?:】|\])?/.test(trimmed)) continue;
    if (/^\(\s*소유권/.test(trimmed)) continue;
    if (/^순위번호\s*[|\t ]+등기목적/.test(trimmed)) continue;
    if (/^[-=|]{4,}$/.test(trimmed)) continue;
    if (/^--\s*이\s*하\s*여\s*백\s*--$/.test(trimmed)) continue;

    if (REGISTRY_RANK_HEAD_RE.test(line)) {
      if (current) blocks.push(current);
      current = [line];
    } else if (current) {
      current.push(line);
    }
  }
  if (current) blocks.push(current);

  return blocks
    .map((blk) => parseRegistryEntryBlock(blk, sectionName))
    .filter((entry) => entry && entry.rank);
}

function extractRightsHolders(details, category) {
  const holders = [];
  const roleRe = /(소유자|공유자|근저당권자|저당권자|채권자|가압류권자|가처분권자|전세권자|임차권자|수탁자|위탁자|가등기권자|권리자)\s*[:：]?\s*([^\n]+?)(?=(?:\s+(?:소유자|공유자|근저당권자|저당권자|채무자|채권최고액|채권액|청구금액|전세금|임차보증금|공동담보|원인|접수)(?=\s|$|[:：]))|$)/g;
  for (const m of details.matchAll(roleRe)) {
    const role = m[1];
    const rest = m[2].trim();
    const share = parseShareFraction(rest);
    const nameMatch = rest.match(/^([가-힣A-Za-z0-9()주식회사유한책임회사재단법인사단법인\s]{1,40}?)(?=\s+(?:\d{6}-|\d{4,}|\(주\)|지분|\d+분의)|$)/);
    const name = (nameMatch ? nameMatch[1] : rest.split(/\s+/)[0]).trim();
    if (name && !/^(없음|해당없음)$/.test(name)) {
      holders.push({ role, name, ...(share ? { share } : {}) });
    }
  }

  if (!holders.length && (category === "ownership_preservation" || category === "ownership_transfer")) {
    const fallback = details.match(/(?:소유자|공유자)\s+([가-힣A-Za-z0-9()]{2,30})/);
    if (fallback) {
      holders.push({ role: "소유자", name: fallback[1], share: parseShareFraction(details) || { text: "단독소유", numerator: 1, denominator: 1, ratio: 1 } });
    }
  }
  return holders;
}

function parseRegistryEntryBlock(lines, sectionName) {
  const cols = splitColumnsFromLines(lines);
  const rankMatch = cols.rank.match(/(\d+(?:-\d+)?)/);
  if (!rankMatch) return null;
  const rank = rankMatch[1];
  const isSubRank = rank.includes("-");
  const parentRank = isSubRank ? rank.split("-")[0] : null;

  const fullText = `${cols.purpose} ${cols.receipt} ${cols.cause} ${cols.details}`.replace(/\s+/g, " ").trim();
  const inlineCancelled = /(?:\[말소\]|\(말소\)|<말소>|~~)/.test(cols.rawText);
  const cleanPurpose = cols.purpose.replace(/\[말소\]|\(말소\)|<말소>|~~/g, "").trim();
  const category = classifyPurpose(cleanPurpose, cols.details);

  const receiptDate = parseKoreanDate(cols.receipt) || parseKoreanDate(cols.cause);
  const receiptNoMatch = cols.receipt.match(/제\s*(\d+)\s*호/);
  const causeDate = parseKoreanDate(cols.cause);

  const amountLabelMatch =
    fullText.match(/(?:채권최고액|청구금액|채권액|전세금|임차보증금|보증금|거래가액|채권가액)\s*[:：]?\s*(금?\s*[\d,.\s조억만천백십]+원?)/) ||
    null;
  const amount = amountLabelMatch ? parseKoreanAmount(amountLabelMatch[1]) : null;
  const debtorMatch = fullText.match(/채무자\s*[:：]?\s*([가-힣A-Za-z0-9()]{2,30})/);
  const jointMatch = fullText.match(/공동담보목록\s*(?:제\s*)?([0-9-]+호?)/);
  const holders = extractRightsHolders(cols.details, category);

  let cancelsTargetRank = null;
  if (category === "cancellation") {
    const targetMatch = cleanPurpose.match(/^(\d+(?:-\d+)?)\s*번/) || fullText.match(/(\d+(?:-\d+)?)\s*번\s*[가-힣]+(?:설정|가압류|가처분|전세권|임차권|가등기|신탁)?\s*말소/);
    if (targetMatch) cancelsTargetRank = targetMatch[1];
  }

  return {
    section: sectionName,
    rank,
    isSubRank,
    parentRank,
    purpose: cleanPurpose,
    category,
    receiptDate,
    receiptNo: receiptNoMatch ? receiptNoMatch[1] : null,
    causeDate,
    cause: cols.cause || null,
    amount,
    debtor: debtorMatch ? debtorMatch[1] : null,
    jointCollateralNo: jointMatch ? jointMatch[1].replace(/호$/, "") : null,
    holders,
    details: cols.details,
    cancelled: inlineCancelled,
    cancelledBy: inlineCancelled ? "inline" : null,
    cancelledDate: null,
    cancelReason: inlineCancelled ? "표시상 말소" : null,
    cancelsTargetRank,
    amendments: [],
  };
}

function applyCancellationsAndAmendments(entries) {
  const byRank = new Map();
  for (const e of entries) {
    byRank.set(e.rank, e);
  }

  // Link cancellation entries to target rank (and sub-ranks if main rank is cancelled).
  for (const e of entries) {
    if (e.category !== "cancellation" || !e.cancelsTargetRank) continue;
    const targetRank = e.cancelsTargetRank;
    for (const candidate of entries) {
      if (candidate.rank === targetRank || (!targetRank.includes("-") && candidate.parentRank === targetRank)) {
        if (!candidate.cancelled || candidate.cancelledBy === "inline") {
          candidate.cancelled = true;
          candidate.cancelledBy = e.rank;
          candidate.cancelledDate = e.receiptDate;
          candidate.cancelReason = e.purpose;
        }
      }
    }
  }

  // Apply valid sub-rank amendments onto parent mortgage/right entries.
  for (const e of entries) {
    if (!e.isSubRank || e.cancelled || !e.parentRank) continue;
    const parent = byRank.get(e.parentRank);
    if (!parent || parent.cancelled) continue;
    parent.amendments.push({
      rank: e.rank,
      purpose: e.purpose,
      receiptDate: e.receiptDate,
      amount: e.amount,
      debtor: e.debtor,
      holders: e.holders,
      details: e.details,
    });
    if (e.amount != null) parent.effectiveAmount = e.amount;
    if (e.debtor) parent.effectiveDebtor = e.debtor;
    if (e.holders.length) parent.effectiveHolders = e.holders;
  }

  for (const e of entries) {
    if (e.effectiveAmount === undefined) e.effectiveAmount = e.amount;
    if (e.effectiveDebtor === undefined) e.effectiveDebtor = e.debtor;
    if (e.effectiveHolders === undefined) e.effectiveHolders = e.holders;
  }

  return entries;
}

function computeCurrentOwners(gapguEntries) {
  const activeOwnership = gapguEntries.filter(
    (e) => !e.cancelled && (e.category === "ownership_preservation" || e.category === "ownership_transfer"),
  );
  let owners = [];

  for (const e of activeOwnership) {
    const isPartialShareTransfer = /지분이전|일부이전/.test(e.purpose);
    const incoming = e.holders
      .filter((h) => /소유자|공유자/.test(h.role))
      .map((h) => ({
        name: h.name,
        share: h.share || { text: "단독소유", numerator: 1, denominator: 1, ratio: 1 },
        acquiredRank: e.rank,
        acquiredDate: e.receiptDate || e.causeDate,
        cause: e.cause || e.purpose,
      }));
    if (!incoming.length) continue;

    if (!isPartialShareTransfer) {
      owners = incoming;
    } else {
      for (const inc of incoming) {
        const existingIdx = owners.findIndex((o) => o.name === inc.name);
        if (existingIdx >= 0) {
          owners[existingIdx] = inc;
        } else {
          owners.push(inc);
        }
      }
    }
  }

  return owners;
}

function parseTitleSection(headerText, titleText) {
  const combined = `${headerText}\n${titleText}`;
  const uniqueMatch = combined.match(/고유번호\s*[:：]?\s*(\d{4}-\d{4}-\d{6})/);
  const issuedAt = parseKoreanDate((combined.match(/(?:열람일시|발행일시|발급일시)\s*[:：]?\s*([^\n]+)/) || [])[1] || "");
  const jurisdictionMatch = combined.match(/관할등기소\s*[:：]?\s*([^\n]+)/) || combined.match(/([가-힣]+(?:지방법원|등기국|등기소)\s*[가-힣]*등기소?)/);

  let propertyKind = "건물";
  if (/집합건물|전유부분|대지권의 표시/.test(combined)) propertyKind = "집합건물";
  else if (/【\s*표\s*제\s*부\s*】[\s\S]*?\(\s*토지의 표시\s*\)/.test(combined) && !/건물의 표시/.test(combined)) propertyKind = "토지";

  let certType = "등기사항증명서";
  if (/전부증명서/.test(combined)) certType = "등기사항전부증명서";
  else if (/일부증명서/.test(combined)) certType = "등기사항일부증명서";
  const includesCancelled = !/현재\s*유효사항/.test(combined);

  const addressMatch =
    combined.match(/\[(?:집합건물|건물|토지)\]\s*([^\n]+)/) ||
    combined.match(/(?:소재지번(?:\s*및\s*건물번호)?|소재지)\s*[:：|]\s*([^\n]+)/);
  const exclusiveMatch = combined.match(/(?:전유부분[^\n]*\n[^\n]*|전유부분\s*[:：]\s*)([^\n]*㎡[^\n]*)/) || combined.match(/(제?\d+층\s*제?\d+호[^\n]*)/);
  const landRightMatch = combined.match(/대지권(?:의\s*표시|비율)?\s*[:：|]?\s*([^\n]*\d+분의\s*[\d.]+[^\n]*)/);

  return {
    meta: {
      certType,
      includesCancelled,
      propertyKind,
      uniqueNumber: uniqueMatch ? uniqueMatch[1] : null,
      issuedAt,
      jurisdiction: jurisdictionMatch ? jurisdictionMatch[1].trim() : null,
    },
    titleSection: {
      address: addressMatch ? addressMatch[1].replace(/\|/g, " ").replace(/\s+/g, " ").trim() : null,
      exclusivePart: exclusiveMatch ? exclusiveMatch[1].replace(/\|/g, " ").replace(/\s+/g, " ").trim() : null,
      landRight: landRightMatch ? landRightMatch[1].replace(/\|/g, " ").replace(/\s+/g, " ").trim() : null,
    },
  };
}

export function parseRealEstateRegistry(rawText) {
  const sections = splitRealEstateSections(rawText);
  const { meta, titleSection } = parseTitleSection(sections.header, sections.title);

  const gapguEntries = applyCancellationsAndAmendments(parseEntryTable(sections.gapgu, "gapgu"));
  const eulguEntries = applyCancellationsAndAmendments(parseEntryTable(sections.eulgu, "eulgu"));

  const currentOwners = computeCurrentOwners(gapguEntries);
  const activeGapguRestrictions = gapguEntries.filter(
    (e) =>
      !e.cancelled &&
      ["seizure", "tax_seizure", "injunction", "auction", "trust", "provisional_registration"].includes(e.category),
  );
  const activeMortgages = eulguEntries.filter((e) => !e.cancelled && e.category === "mortgage");
  const activeLeases = eulguEntries.filter((e) => !e.cancelled && (e.category === "jeonse" || e.category === "lease"));
  const cancelledEntries = [...gapguEntries, ...eulguEntries].filter((e) => e.cancelled);

  return {
    kind: "real_estate",
    meta,
    titleSection,
    gapgu: {
      entries: gapguEntries,
      currentOwners,
      activeRestrictions: activeGapguRestrictions,
    },
    eulgu: {
      entries: eulguEntries,
      activeMortgages,
      activeLeases,
      activeMortgageTotalAmount: activeMortgages.reduce((acc, m) => acc + (m.effectiveAmount || 0), 0),
    },
    cancelledEntries,
  };
}

function addYearsIso(isoDate, years) {
  if (!isoDate) return null;
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]) + years;
  const mo = Number(m[2]);
  const d = Number(m[3]);
  // Handle Feb 29 -> Feb 28 in non-leap years
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) {
    return `${y}-${String(mo).padStart(2, "0")}-28`;
  }
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function diffDaysIso(fromIso, toIso) {
  if (!fromIso || !toIso) return null;
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

function parseCorporateOfficers(officerText, asOfDate) {
  if (!officerText) return [];
  const officers = [];
  const lines = officerText.split("\n");
  const roleRe = /^\s*(대표이사|사내이사|사외이사|기타비상무이사|공동대표이사|감사|청산인|이사)\s+([가-힣A-Za-z]{2,20})\s*(.*)$/;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\|/g, " ").replace(/\s+/g, " ").trim();
    if (!line || /^(임원에 관한 사항|직위\s+성명)/.test(line)) continue;
    const m = line.match(roleRe);
    if (!m) continue;

    const position = m[1];
    const name = m[2];
    const rest = m[3] || "";
    const inlineCancelled = /(?:\[말소\]|\(말소\)|<말소>|~~)/.test(rawLine);

    const appointedMatch = rest.match(/(\d{4}[.\-/년\s]+\d{1,2}[.\-/월\s]+\d{1,2}일?)\s*취임/);
    const reappointedMatches = [...rest.matchAll(/(\d{4}[.\-/년\s]+\d{1,2}[.\-/월\s]+\d{1,2}일?)\s*중임/g)];
    const resignedMatch = rest.match(/(\d{4}[.\-/년\s]+\d{1,2}[.\-/월\s]+\d{1,2}일?)\s*(?:사임|퇴임|해임|사망)/);

    const appointedDate = appointedMatch ? parseKoreanDate(appointedMatch[1]) : null;
    const reappointedDate = reappointedMatches.length
      ? parseKoreanDate(reappointedMatches[reappointedMatches.length - 1][1])
      : null;
    const resignedDate = resignedMatch ? parseKoreanDate(resignedMatch[1]) : null;

    const active = !inlineCancelled && !resignedDate && !/(?:사임|퇴임|해임|말소)/.test(rest);
    const termStart = reappointedDate || appointedDate;
    const estimatedExpiryDate = active && termStart ? addYearsIso(termStart, 3) : null;
    const daysUntilExpiry = active && estimatedExpiryDate ? diffDaysIso(asOfDate, estimatedExpiryDate) : null;

    let expiryStatus = "inactive";
    if (active) {
      if (daysUntilExpiry === null) expiryStatus = "unknown";
      else if (daysUntilExpiry < 0) expiryStatus = "expired";
      else if (daysUntilExpiry <= 90) expiryStatus = "expiring_soon";
      else expiryStatus = "ok";
    }

    officers.push({
      position,
      name,
      rrnMasked: /(\d{6}\s*-\s*[\d*]{6,7})/.test(rest) ? "******-*******" : null,
      appointedDate,
      reappointedDate,
      resignedDate,
      active,
      estimatedExpiryDate,
      daysUntilExpiry,
      expiryStatus,
      expiryNote:
        position === "감사" && active
          ? "상법 제410조 기준 취임 후 3년 내 최종결산기 정기주총 종결 시까지(표시일은 +3년 추정치)"
          : active
            ? "상법 제383조 기준 3년(정관 단축 여부 별도 확인 필요)"
            : null,
    });
  }

  return officers;
}

export function parseCorporateRegistry(rawText, { asOfDate } = {}) {
  const text = normalizeSectionHeaders(rawText);
  const effectiveAsOf = asOfDate || new Date().toISOString().slice(0, 10);

  const registryNoMatch = text.match(/등기번호\s*[:：]?\s*(\d{4,10})/);
  const corpRegNoMatch = text.match(/법인등록번호\s*[:：]?\s*(\d{6}-\d{7})/);
  const issuedAt = parseKoreanDate((text.match(/(?:열람일시|발행일시|발급일시)\s*[:：]?\s*([^\n]+)/) || [])[1] || "");
  const jurisdictionMatch = text.match(/관할등기소\s*[:：]?\s*([^\n]+)/);
  const nameMatch = text.match(/상\s*호\s*[:：|]\s*([^\n]+)/);
  const headOfficeMatch = text.match(/본\s*점\s*[:：|]\s*([^\n]+)/);
  const noticeMatch = text.match(/공고방법\s*[:：|]\s*([^\n]+)/);
  const parValueMatch = text.match(/1주의 금액\s*[:：|]\s*([^\n]+)/);
  const authSharesMatch = text.match(/발행할 주식의 총수\s*[:：|]\s*([\d,]+)\s*주/);
  const issuedSharesMatch = text.match(/발행주식의 총수[^\n]*?([\d,]+)\s*주/);
  const capitalMatch = text.match(/자본의 총액\s*[:：|]\s*([^\n]+)/);
  const establishedMatch = text.match(/(?:회사성립연월일|설립연월일)\s*[:：|]\s*([^\n]+)/);

  // Purposes section
  const purposeBlockMatch = text.match(/(?:^|\n)\s*목\s*적\s*[:：]?\s*\n([\s\S]*?)(?=\n\s*(?:임원에 관한 사항|지\s*점|해산사유|존립기간|기타사항|발행할 주식|$))/);
  const purposes = [];
  if (purposeBlockMatch) {
    for (const line of purposeBlockMatch[1].split("\n")) {
      const clean = line.trim();
      if (!clean || /\[말소\]|\(말소\)/.test(clean)) continue;
      purposes.push(clean.replace(/^\d+\.\s*/, ""));
    }
  }

  // Officers section
  const officerBlockMatch = text.match(/(?:임원에 관한 사항|【\s*임\s*원\s*】)([\s\S]*?)(?=\n\s*(?:지\s*점|해산사유|존립기간|기타사항|이\s*하\s*여\s*백|$))/);
  const officers = parseCorporateOfficers(officerBlockMatch ? officerBlockMatch[1] : text, effectiveAsOf);

  // Branches section
  const branchBlockMatch = text.match(/(?:^|\n)\s*지\s*점\s*[:：]?\s*\n([\s\S]*?)(?=\n\s*(?:임원에 관한 사항|해산사유|존립기간|기타사항|$))/);
  const branches = [];
  if (branchBlockMatch) {
    for (const line of branchBlockMatch[1].split("\n")) {
      const clean = line.trim();
      if (!clean || /기록사항\s*없음/.test(clean)) continue;
      branches.push({
        text: clean.replace(/\[말소\]|\(말소\)/g, "").trim(),
        active: !/\[말소\]|\(말소\)|폐지/.test(clean),
      });
    }
  }

  const dissolutionMatch = text.match(/(해산|청산종결|파산선고)[^\n]*/);

  return {
    kind: "corporate",
    meta: {
      certType: /전부증명서/.test(text) ? "법인등기사항전부증명서" : "법인등기사항증명서",
      includesCancelled: !/현재\s*유효사항/.test(text),
      registryNo: registryNoMatch ? registryNoMatch[1] : null,
      corpRegNo: corpRegNoMatch ? corpRegNoMatch[1] : null,
      issuedAt,
      jurisdiction: jurisdictionMatch ? jurisdictionMatch[1].trim() : null,
    },
    company: {
      name: nameMatch ? nameMatch[1].replace(/\[말소\].*/, "").trim() : null,
      headOffice: headOfficeMatch ? headOfficeMatch[1].replace(/\[말소\].*/, "").trim() : null,
      noticeMethod: noticeMatch ? noticeMatch[1].trim() : null,
      parValue: parValueMatch ? parseKoreanAmount(parValueMatch[1]) : null,
      authorizedShares: authSharesMatch ? Number(authSharesMatch[1].replace(/,/g, "")) : null,
      issuedShares: issuedSharesMatch ? Number(issuedSharesMatch[1].replace(/,/g, "")) : null,
      capital: capitalMatch ? parseKoreanAmount(capitalMatch[1]) : null,
      establishedDate: establishedMatch ? parseKoreanDate(establishedMatch[1]) : null,
      purposes,
      branches,
      dissolution: dissolutionMatch ? dissolutionMatch[0].trim() : null,
    },
    officers,
  };
}
