// Statutory meeting-prep rules: documentVersion normalization, notice/quorum/schedule checks,
// agenda-organ mismatch detection, and per-agenda readiness matrix.
import {
  addDaysIso,
  diffDaysIso,
  isAuditorPosition,
  isCeoPosition,
  isDirectorPosition,
  normalizeAction,
  normalizeDateIso,
  normalizeOrganName,
  normalizePosition,
} from "../../colaw-corp-compare/lib/legal-rules.mjs";

export const GENERAL_NOTICE_DAYS_DEFAULT = 14;
export const GENERAL_NOTICE_DAYS_SMALL_CORP = 10;
export const BOARD_NOTICE_DAYS_DEFAULT = 7;

/**
 * Normalize numeric or string documentVersion (e.g., 1, "1", "v1", "V1") to a canonical representation
 * so colaw-corp-compare (number) and colaw-change/colaw-case (string) compare without false mismatches.
 */
export function normalizeDocumentVersion(raw) {
  if (raw === null || raw === undefined || raw === "") {
    return { raw: null, canonical: "v1", number: 1, explicit: false };
  }
  const s = String(raw).trim();
  const m = s.match(/^v?(\d+)$/i);
  if (m) {
    const n = Number(m[1]);
    return { raw, canonical: `v${n}`, number: n, explicit: true };
  }
  return { raw, canonical: s.toLowerCase(), number: null, explicit: true };
}

export function normalizeRound(raw) {
  if (raw === null || raw === undefined || raw === "") {
    return { raw: null, canonical: "1", explicit: false };
  }
  return { raw, canonical: String(raw).trim(), explicit: true };
}

export function classifyAgendaType(agenda = {}) {
  const rawType = String(agenda.agendaType || "").trim();
  const label = String(agenda.label || agenda.title || "").trim();
  if (/정관|articles/i.test(rawType) || /정관|본점이전|상호|목적/.test(label)) {
    return "articles_amendment";
  }
  if (/주주명부|shareholder/i.test(rawType)) {
    return "shareholder_check";
  }
  if (/법인기본|company/i.test(rawType)) {
    return "company_change";
  }
  if (/임원|중임|취임|퇴임|사임|해임|대표권|officer/i.test(rawType) || /임원|대표이사|사내이사|사외이사|기타비상무|감사/.test(label)) {
    return "officer_change";
  }
  return "general";
}

function inferPositionFromLabel(label = "") {
  const s = String(label || "");
  if (/공동대표이사|공동대표/.test(s)) return "공동대표이사";
  if (/대표이사/.test(s)) return "대표이사";
  if (/사내이사/.test(s)) return "사내이사";
  if (/사외이사/.test(s)) return "사외이사";
  if (/기타비상무/.test(s)) return "기타비상무이사";
  if (/감사/.test(s) && !/감사위원/.test(s)) return "감사";
  if (/이사/.test(s)) return "이사";
  return "";
}

function inferNameFromLabel(label = "", position = "") {
  const clean = String(label || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/(중임|취임|선임|사임|퇴임|해임|대표권변경|의\s*건)/g, " ")
    .replace(position ? new RegExp(position, "g") : /$^/, " ")
    .replace(/\s+/g, " ")
    .trim();
  const firstToken = clean.split(" ")[0] || "";
  return firstToken;
}

function isBoardOrgan(normOrgan) {
  return normOrgan === "이사회";
}

function isShareholderOrgan(normOrgan) {
  return normOrgan === "주주총회" || normOrgan === "주주총회_특별결의" || normOrgan === "서면결의" || normOrgan === "주주총회_및_이사회";
}

/**
 * Evaluate Commercial Act agenda-vs-resolution-organ compatibility.
 * Supports split dual-role officer agendas (e.g., 사내이사 김한빛 → 주주총회 + 대표이사 김한빛 → 이사회).
 */
export function evaluateAgendaOrganCompatibility({
  agendas = [],
  officers = [],
  governance = {},
  articles = {},
  minutes = {},
} = {}) {
  const organMismatches = [];
  const hasBoard = Boolean(governance.hasBoardOfDirectors);
  const capital = governance.capital ?? null;
  const isOverOrEqual1B = capital !== null && Number(capital) >= 1_000_000_000;
  const smallCorpException = capital !== null && Number(capital) < 1_000_000_000 && !hasBoard;

  // Build map of organs configured per person name (to handle 사내이사 + 대표이사 split agendas cleanly).
  const organsByPerson = new Map();
  for (const ag of agendas) {
    const pos = ag.position ? normalizePosition(ag.position) : inferPositionFromLabel(ag.label || ag.title);
    const name = String(ag.officerName || ag.name || inferNameFromLabel(ag.label || ag.title, pos)).replace(/\s+/g, "");
    const cfg = normalizeOrganName(ag.configuredOrgan || ag.organ || "");
    if (!name || !cfg) continue;
    if (!organsByPerson.has(name)) organsByPerson.set(name, new Set());
    organsByPerson.get(name).add(cfg);
  }

  for (const ag of agendas) {
    const title = String(ag.title || ag.label || ag.agendaType || "(안건)").trim();
    const agendaType = classifyAgendaType(ag);
    const pos = ag.position ? normalizePosition(ag.position) : inferPositionFromLabel(title);
    const act = normalizeAction(ag.action || (/해임/.test(title) ? "dismissal" : /사임/.test(title) ? "resignation" : /취임|선임/.test(title) ? "appointment" : "reappointment"));
    const name = String(ag.officerName || ag.name || inferNameFromLabel(title, pos)).replace(/\s+/g, "");
    const cfgRaw = String(ag.configuredOrgan || ag.organ || "").trim();
    const cfg = normalizeOrganName(cfgRaw);
    const reqNorm = normalizeOrganName(ag.requiredOrgan || "");

    // 1. Written consent eligibility check
    if (cfg === "서면결의" || minutes.shareholderMeetingType === "주주전원서면결의서") {
      if (isOverOrEqual1B || !smallCorpException || articles.writtenResolutionAllowed === false) {
        organMismatches.push({
          code: "WRITTEN_CONSENT_NOT_ALLOWED",
          target: title,
          requiredOrgan: "주주총회",
          configuredOrgan: cfgRaw || minutes.shareholderMeetingType,
          message:
            articles.writtenResolutionAllowed === false
              ? `${title}: 정관상 주주전원서면결의가 불허되어 정규 주주총회가 필요하다.`
              : `${title}: 자본금 10억 원 이상 또는 이사회 설치 법인은 주주전원서면결의서 특례(상법 제363조 제4항) 대상이 아니다.`,
        });
      }
    }

    // 2. Non-existent board on small corporation
    if (!hasBoard && isBoardOrgan(cfg)) {
      organMismatches.push({
        code: "NONEXISTENT_BOARD_ORGAN_CONFLICT",
        target: title,
        requiredOrgan: agendaType === "articles_amendment" ? "주주총회_특별결의" : "주주총회",
        configuredOrgan: cfgRaw,
        message: `${title}: 자본금 10억 미만 이사회 미설치(소규모 특례) 법인에 존재하지 않는 이사회 의결기관이 지정되었다.`,
      });
      continue;
    }

    // 3. Articles amendment / firm name / purpose / outside transfer special resolution
    if (agendaType === "articles_amendment" || reqNorm === "주주총회_특별결의") {
      if (cfg && cfg !== "주주총회_특별결의" && cfg !== "주주총회" && !(smallCorpException && cfg === "서면결의")) {
        organMismatches.push({
          code: "SPECIAL_RESOLUTION_ORGAN_MISMATCH",
          target: title,
          requiredOrgan: "주주총회_특별결의",
          configuredOrgan: cfgRaw,
          message: `${title}: 정관 변경 등 특별결의 사안은 이사회에서 결의할 수 없으며 주주총회 특별결의가 필요하다.`,
        });
      } else if (cfg === "주주총회" && reqNorm === "주주총회_특별결의") {
        // 일반 주총으로만 표기된 경우 특별결의 요건 확인 필요 (차단 대신 명확히 표시)
        organMismatches.push({
          code: "SPECIAL_RESOLUTION_REQUIRED_DETAIL",
          target: title,
          requiredOrgan: "주주총회_특별결의",
          configuredOrgan: cfgRaw,
          severity: "high",
          message: `${title}: 정관 변경 사안은 보통결의가 아닌 주주총회 특별결의(상법 제434조)로 명시해야 한다.`,
        });
      }
      continue;
    }

    // 4. Company field change requiring special resolution
    if (agendaType === "company_change" && isBoardOrgan(cfg) && /상호|목적|관외/.test(title)) {
      organMismatches.push({
        code: "SPECIAL_RESOLUTION_ORGAN_MISMATCH",
        target: title,
        requiredOrgan: "주주총회_특별결의",
        configuredOrgan: cfgRaw,
        message: `${title}: 상호·목적·관외 본점이전 등 정관 변경 수반 안건은 이사회 결의가 불가하다(주주총회 특별결의 필수).`,
      });
      continue;
    }

    // 5. Officer agendas
    if (agendaType === "officer_change" && pos) {
      if (act === "resignation" || act === "retirement") continue;

      if (isAuditorPosition(pos) && isBoardOrgan(cfg)) {
        organMismatches.push({
          code: "AGENDA_ORGAN_MISMATCH",
          target: title,
          requiredOrgan: "주주총회",
          configuredOrgan: cfgRaw,
          message: `${title}: 감사 선임·중임 안건은 이사회에서 결의할 수 없다(주주총회 필수).`,
        });
        continue;
      }

      if (isDirectorPosition(pos) && !isCeoPosition(pos) && isBoardOrgan(cfg)) {
        organMismatches.push({
          code: "AGENDA_ORGAN_MISMATCH",
          target: title,
          requiredOrgan: "주주총회",
          configuredOrgan: cfgRaw,
          message: `${title}: ${pos} 선임·중임 안건은 이사회가 아닌 주주총회 결의 사항이다.`,
        });
        continue;
      }

      if (isCeoPosition(pos)) {
        if (hasBoard) {
          const personOrgans = name ? organsByPerson.get(name) : null;
          const hasBoardSomewhere = isBoardOrgan(cfg) || cfg === "주주총회_및_이사회" || Boolean(personOrgans?.has("이사회"));
          if (cfg && !hasBoardSomewhere) {
            organMismatches.push({
              code: "MISSING_BOARD_FOR_CEO",
              target: title,
              requiredOrgan: "이사회",
              configuredOrgan: cfgRaw,
              message: `${title}: 이사회 설치 법인의 대표이사 선정·중임에는 이사회 결의가 필요하다.`,
            });
          }
        } else if (isBoardOrgan(cfg)) {
          organMismatches.push({
            code: "NONEXISTENT_BOARD_ORGAN_CONFLICT",
            target: title,
            requiredOrgan: "주주총회",
            configuredOrgan: cfgRaw,
            message: `${title}: 이사회 미설치 소규모 법인의 대표이사 선정에는 이사회를 지정할 수 없다.`,
          });
        }
      }
    }
  }

  // Also check explicit boardMeetingDate on non-board small corporation
  if (!hasBoard && normalizeDateIso(minutes.boardMeetingDate)) {
    organMismatches.push({
      code: "NONEXISTENT_BOARD_ORGAN_CONFLICT",
      target: "회의 일정(boardMeetingDate)",
      requiredOrgan: "주주총회",
      configuredOrgan: `이사회 (${minutes.boardMeetingDate})`,
      message: "자본금 10억 미만 이사회 미설치 소규모 법인에 이사회결의일(boardMeetingDate)이 지정되었다.",
    });
  }

  // Also check CEO officer in officers[] without board organ when board exists
  const hasAnyCeo = officers.some((o) => isCeoPosition(o.position) && !["resignation", "retirement"].includes(normalizeAction(o.action)));
  if (hasAnyCeo && hasBoard && agendas.length > 0) {
    const anyBoardAgenda = agendas.some((a) => {
      const cfg = normalizeOrganName(a.configuredOrgan || a.organ || "");
      return isBoardOrgan(cfg) || cfg === "주주총회_및_이사회";
    });
    if (!anyBoardAgenda && !minutes.boardMeetingDate) {
      organMismatches.push({
        code: "MISSING_BOARD_FOR_CEO",
        target: "대표이사 변경 안건",
        requiredOrgan: "이사회",
        configuredOrgan: "미지정",
        message: "이사회 설치 법인의 대표이사 중임·선임 건이 있으나 이사회 안건과 이사회결의일이 모두 누락되었다.",
      });
    }
  }

  return organMismatches;
}

/**
 * Evaluate notice periods, meeting order, quorum, and resolution readiness.
 */
export function evaluateNoticeAndResolution({
  governance = {},
  articles = {},
  minutes = {},
  requiresShareholderMeeting = true,
  requiresBoardMeeting = false,
  requiresSpecialResolution = false,
  providedDocuments = new Set(),
} = {}) {
  const noticeItems = [];
  const resolutionItems = [];
  const scheduleConflicts = [];

  const capital = governance.capital ?? null;
  const hasBoard = Boolean(governance.hasBoardOfDirectors);
  const smallCorpException = capital !== null && Number(capital) < 1_000_000_000 && !hasBoard;
  const isWrittenConsent = minutes.shareholderMeetingType === "주주전원서면결의서" || Boolean(minutes.writtenConsent);

  const recordDate = normalizeDateIso(minutes.recordDate);
  const noticeDate = normalizeDateIso(minutes.noticeDate);
  const shDate = normalizeDateIso(minutes.shareholderMeetingDate);
  const boardNoticeDate = normalizeDateIso(minutes.boardNoticeDate);
  const boardDate = normalizeDateIso(minutes.boardMeetingDate);

  // Notice period rules
  const defaultGeneralDays = smallCorpException ? GENERAL_NOTICE_DAYS_SMALL_CORP : GENERAL_NOTICE_DAYS_DEFAULT;
  const requiredGeneralDays =
    Number.isFinite(Number(articles.noticeDaysGeneral)) && Number(articles.noticeDaysGeneral) > 0
      ? Number(articles.noticeDaysGeneral)
      : defaultGeneralDays;

  if (requiresShareholderMeeting) {
    if (isWrittenConsent && smallCorpException && articles.writtenResolutionAllowed !== false) {
      noticeItems.push({
        code: "GENERAL_NOTICE_OMITTED_WRITTEN_CONSENT",
        label: "주주총회 소집통지서(서면결의 대체)",
        status: "not_required",
        requiredDays: 0,
        reason: "자본금 10억 미만 소규모 법인 주주전원서면결의서 특례로 소집통지 생략 가능(단, 주주 전원 서명·동의 필수)",
      });
    } else {
      const shortenedConsent = Boolean(minutes.noticePeriodShortenedConsent) || providedDocuments.has("기간단축동의서");
      if (!noticeDate) {
        noticeItems.push({
          code: "SHAREHOLDER_NOTICE_DATE_MISSING",
          label: "주주총회 소집통지일·소집통지서",
          status: "missing",
          requiredDays: requiredGeneralDays,
          reason: `주총 소집통지일 누락(기준: 회일 ${requiredGeneralDays}일 전 발송 준비, 발송 자체는 사람이 직접 수행)`,
        });
      } else if (!shDate) {
        noticeItems.push({
          code: "SHAREHOLDER_MEETING_DATE_MISSING",
          label: "주주총회 개최일",
          status: "missing",
          requiredDays: requiredGeneralDays,
          reason: "주주총회 개최일 누락으로 소집통지기간 충족 여부를 계산할 수 없다.",
        });
      } else {
        const gap = diffDaysIso(noticeDate, shDate);
        if (gap !== null && gap <= 0) {
          scheduleConflicts.push({
            code: "MEETING_NOTICE_CONFLICT",
            section: "notice",
            message: `주총 소집통지일(${noticeDate})이 주주총회일(${shDate})보다 같거나 늦다.`,
          });
          noticeItems.push({
            code: "SHAREHOLDER_NOTICE_ORDER_CONFLICT",
            label: "주주총회 소집통지기간",
            status: "missing",
            requiredDays: requiredGeneralDays,
            actualDays: gap,
            reason: `일정 역전: 통지일(${noticeDate}) >= 총회일(${shDate})`,
          });
        } else if (gap !== null && gap < requiredGeneralDays && !shortenedConsent) {
          scheduleConflicts.push({
            code: "NOTICE_PERIOD_TOO_SHORT",
            section: "notice",
            message: `주총 소집통지기간(${gap}일)이 필요 기간(${requiredGeneralDays}일)에 미달한다(주주 전원 기간단축동의서 필요).`,
          });
          noticeItems.push({
            code: "SHAREHOLDER_NOTICE_PERIOD_SHORT",
            label: "주주총회 소집통지기간",
            status: "missing",
            requiredDays: requiredGeneralDays,
            actualDays: gap,
            recommendedLatestDate: addDaysIso(shDate, -requiredGeneralDays),
            reason: `${gap}일 전 통지 — ${requiredGeneralDays}일 미달(기간단축동의서 미확인)`,
          });
        } else {
          noticeItems.push({
            code: "SHAREHOLDER_NOTICE_READY",
            label: shortenedConsent && gap < requiredGeneralDays ? "주주총회 소집통지(기간단축동의 확인)" : "주주총회 소집통지 준비",
            status: "ready",
            requiredDays: requiredGeneralDays,
            actualDays: gap,
            dispatchStatus: "manual_only_blocked",
            reason: `${noticeDate} → ${shDate} (${gap}일 전, 실제 발송은 사람 직접 수행)`,
          });
        }
      }

      if (recordDate && shDate && recordDate >= shDate) {
        scheduleConflicts.push({
          code: "RECORD_DATE_CONFLICT",
          section: "notice",
          message: `주주확정 기준일(${recordDate})이 주주총회일(${shDate})보다 같거나 늦다.`,
        });
      }
    }
  }

  if (requiresBoardMeeting && hasBoard) {
    const waived = Boolean(minutes.boardNoticeWaivedByAll) || providedDocuments.has("이사회소집통지생략동의서");
    const requiredBoardDays =
      Number.isFinite(Number(articles.noticeDaysBoard)) && Number(articles.noticeDaysBoard) > 0
        ? Number(articles.noticeDaysBoard)
        : BOARD_NOTICE_DAYS_DEFAULT;

    if (waived) {
      noticeItems.push({
        code: "BOARD_NOTICE_WAIVED",
        label: "이사회 소집통지(전원 동의 생략)",
        status: "ready",
        requiredDays: 0,
        reason: "이사·감사 전원 동의로 이사회 소집절차 생략 가능(상법 제390조 제4항)",
      });
    } else if (!boardNoticeDate) {
      noticeItems.push({
        code: "BOARD_NOTICE_DATE_MISSING",
        label: "이사회 소집통지일(또는 생략 동의서)",
        status: "missing",
        requiredDays: requiredBoardDays,
        reason: `이사회 소집통지일 누락(원칙 ${requiredBoardDays}일 전, 또는 이사·감사 전원 생략 동의 확인 필요)`,
      });
    } else if (boardDate) {
      const bGap = diffDaysIso(boardNoticeDate, boardDate);
      if (bGap !== null && bGap <= 0) {
        scheduleConflicts.push({
          code: "BOARD_NOTICE_CONFLICT",
          section: "notice",
          message: `이사회 소집통지일(${boardNoticeDate})이 이사회결의일(${boardDate})보다 같거나 늦다.`,
        });
        noticeItems.push({
          code: "BOARD_NOTICE_ORDER_CONFLICT",
          label: "이사회 소집통지기간",
          status: "missing",
          requiredDays: requiredBoardDays,
          actualDays: bGap,
          reason: `일정 역전: 이사회 통지일(${boardNoticeDate}) >= 이사회결의일(${boardDate})`,
        });
      } else if (bGap !== null && bGap < requiredBoardDays) {
        scheduleConflicts.push({
          code: "BOARD_NOTICE_PERIOD_TOO_SHORT",
          section: "notice",
          message: `이사회 소집통지기간(${bGap}일)이 필요 기간(${requiredBoardDays}일)에 미달한다(전원 동의 확인 필요).`,
        });
        noticeItems.push({
          code: "BOARD_NOTICE_PERIOD_SHORT",
          label: "이사회 소집통지기간",
          status: "missing",
          requiredDays: requiredBoardDays,
          actualDays: bGap,
          reason: `${bGap}일 전 통지 — ${requiredBoardDays}일 미달`,
        });
      } else {
        noticeItems.push({
          code: "BOARD_NOTICE_READY",
          label: "이사회 소집통지 준비",
          status: "ready",
          requiredDays: requiredBoardDays,
          actualDays: bGap,
          dispatchStatus: "manual_only_blocked",
          reason: `${boardNoticeDate} → ${boardDate} (${bGap}일 전, 실제 발송은 사람 직접 수행)`,
        });
      }
    }
  }

  // Meeting order check
  if (boardDate && shDate && boardDate < shDate) {
    scheduleConflicts.push({
      code: "MEETING_ORDER_CONFLICT",
      section: "resolution",
      message: `이사회결의일(${boardDate})이 주주총회일(${shDate})보다 이전이다(선임 후 대표 선정 순서 확인 필요).`,
    });
  }

  // Resolution readiness
  const totalIssued = Number(minutes.totalIssuedShares ?? 0) || null;
  const presentShares = minutes.presentShares !== null && minutes.presentShares !== undefined && minutes.presentShares !== ""
    ? Number(minutes.presentShares)
    : null;

  if (requiresShareholderMeeting) {
    const shReady = Boolean(shDate) || providedDocuments.has("주주총회의사록") || providedDocuments.has("주주전원서면결의서");
    resolutionItems.push({
      code: isWrittenConsent ? "WRITTEN_SHAREHOLDER_CONSENT" : "SHAREHOLDER_RESOLUTION",
      label: isWrittenConsent ? "주주전원서면결의서" : requiresSpecialResolution ? "주주총회 의사록(특별결의)" : "주주총회 의사록",
      status: shReady ? "ready" : "missing",
      date: shDate || null,
      reason: shReady ? "결의일·의사록 준비 확인(서명·공증은 사람 직접 수행)" : "주주총회 개최일 및 의사록 준비 필요",
    });

    if (totalIssued && presentShares !== null && Number.isFinite(presentShares)) {
      const ratio = presentShares / totalIssued;
      const minRatio = requiresSpecialResolution ? 1 / 3 : 0.25;
      const ok = ratio >= minRatio;
      resolutionItems.push({
        code: ok ? "SHAREHOLDER_QUORUM_OK" : "SHAREHOLDER_QUORUM_SHORT",
        label: requiresSpecialResolution ? "주총 특별결의 정족수(1/3)" : "주총 보통결의 정족수(1/4)",
        status: ok ? "ready" : "missing",
        ratio: Number((ratio * 100).toFixed(2)),
        reason: ok
          ? `출석 ${presentShares.toLocaleString("en-US")}/${totalIssued.toLocaleString("en-US")}주 (${(ratio * 100).toFixed(1)}%)`
          : `정족수 미달: 출석 ${presentShares}/${totalIssued}주 (${(ratio * 100).toFixed(1)}%)`,
      });
      if (!ok) {
        scheduleConflicts.push({
          code: requiresSpecialResolution ? "SPECIAL_RESOLUTION_QUORUM_NOT_MET" : "QUORUM_NOT_MET",
          section: "resolution",
          message: `출석 주식수(${presentShares}/${totalIssued})가 최소 의사정족수(${requiresSpecialResolution ? "1/3" : "1/4"})에 미달한다.`,
        });
      }
    } else {
      resolutionItems.push({
        code: "SHAREHOLDER_QUORUM_MISSING",
        label: "주총 정족수 확인(발행주식총수·출석주식수)",
        status: "missing",
        reason: "주주명부 기준 발행주식총수 및 출석예정 주식수 확인 필요",
      });
    }
  }

  if (requiresBoardMeeting && hasBoard) {
    const bReady = Boolean(boardDate) || providedDocuments.has("이사회의사록");
    resolutionItems.push({
      code: "BOARD_RESOLUTION",
      label: "이사회 의사록",
      status: bReady ? "ready" : "missing",
      date: boardDate || null,
      reason: bReady ? "이사회결의일·의사록 준비 확인(서명·공증은 사람 직접 수행)" : "이사회결의일(boardMeetingDate) 및 의사록 준비 필요",
    });
  }

  return {
    noticeStatus: noticeItems.some((i) => i.status === "missing") ? "incomplete" : "ready",
    resolutionStatus: resolutionItems.some((i) => i.status === "missing") ? "incomplete" : "ready",
    noticeItems,
    resolutionItems,
    scheduleConflicts,
  };
}

/**
 * Build per-agenda readiness entries connecting required inputs, organs, and document statuses.
 */
export function buildAgendaReadinessMatrix({
  agendas = [],
  officers = [],
  organMismatches = [],
  noticeReadiness,
  resolutionReadiness,
  attachmentItems = [],
  shareholdersVerified = false,
  articlesVerified = false,
} = {}) {
  const mismatchByTarget = new Map();
  for (const m of organMismatches) {
    const k = String(m.target || "").trim();
    if (!mismatchByTarget.has(k)) mismatchByTarget.set(k, []);
    mismatchByTarget.get(k).push(m);
  }

  const missingAttachments = attachmentItems.filter((a) => a.required && a.status !== "ready");
  const missingNotices = (noticeReadiness?.items || []).filter((i) => i.status === "missing");
  const missingResolutions = (resolutionReadiness?.items || []).filter((i) => i.status === "missing");

  return agendas.map((ag, index) => {
    const title = String(ag.title || ag.label || ag.agendaType || `안건 ${index + 1}`).trim();
    const agendaType = classifyAgendaType(ag);
    const pos = ag.position ? normalizePosition(ag.position) : inferPositionFromLabel(title);
    const name = String(ag.officerName || ag.name || inferNameFromLabel(title, pos)).replace(/\s+/g, "");
    const action = normalizeAction(ag.action || (/해임/.test(title) ? "dismissal" : /사임/.test(title) ? "resignation" : /취임|선임/.test(title) ? "appointment" : "reappointment"));
    const cfgOrgan = String(ag.configuredOrgan || ag.organ || "").trim();
    const reqOrgan = String(ag.requiredOrgan || (agendaType === "articles_amendment" ? "주주총회_특별결의" : isCeoPosition(pos) ? "이사회" : "주주총회")).trim();

    const matchedOfficer = officers.find(
      (o) => String(o.name || "").replace(/\s+/g, "") === name && (!pos || normalizePosition(o.position) === pos),
    ) || null;

    const missingInputs = [];
    const requiredInputs = [];

    if (agendaType === "officer_change") {
      requiredInputs.push("임원 성명·직위", "임기만료일", "효력발생일", "정관 원본(임기 조항)", "주주명부 원본(정족수)");
      if (!matchedOfficer?.termEndDate && action === "reappointment") {
        missingInputs.push({ field: "termEndDate", label: `${pos} ${name} 임기만료일` });
      }
      if (!matchedOfficer?.effectiveDate && !ag.effectiveDate) {
        missingInputs.push({ field: "effectiveDate", label: `${pos} ${name} 효력발생일` });
      }
      if (!articlesVerified) {
        missingInputs.push({ field: "articles.original", label: "정관 원본 확인" });
      }
      if (!shareholdersVerified && /주주총회|서면결의/.test(reqOrgan + cfgOrgan)) {
        missingInputs.push({ field: "shareholders.original", label: "주주명부 원본 확인" });
      }
    } else if (agendaType === "articles_amendment" || agendaType === "company_change") {
      requiredInputs.push("정관 원본", "주주명부 원본(특별결의 정족수)", "신·구 대조 문구");
      if (!articlesVerified) missingInputs.push({ field: "articles.original", label: "정관 원본 확인" });
      if (!shareholdersVerified) missingInputs.push({ field: "shareholders.original", label: "주주명부 원본 확인" });
    } else if (agendaType === "shareholder_check") {
      requiredInputs.push("주주명부 원본");
      if (!shareholdersVerified) missingInputs.push({ field: "shareholders.original", label: "주주명부 원본 확인" });
    }

    const organIssues = mismatchByTarget.get(title) || [];
    const hasOrganIssue = organIssues.length > 0;
    const isOfficerDraftTarget = agendaType === "officer_change";
    const status = hasOrganIssue
      ? "organ_mismatch"
      : missingInputs.length > 0 || (isOfficerDraftTarget && (missingNotices.length > 0 || missingResolutions.length > 0 || missingAttachments.length > 0))
        ? "missing_inputs"
        : "ready";

    return {
      index,
      title,
      agendaType,
      isOfficerChangeTarget: isOfficerDraftTarget,
      officerName: name || null,
      position: pos || null,
      action: isOfficerDraftTarget ? action : null,
      requiredOrgan: reqOrgan,
      configuredOrgan: cfgOrgan || null,
      effectiveDate: matchedOfficer?.effectiveDate || normalizeDateIso(ag.effectiveDate) || null,
      requiredInputs,
      missingInputs,
      organIssues,
      relatedDocGaps: isOfficerDraftTarget
        ? [
            ...missingNotices.map((n) => `통지:${n.label}`),
            ...missingResolutions.map((r) => `결의:${r.label}`),
            ...missingAttachments.map((a) => `첨부:${a.name}`),
          ]
        : [],
      status,
    };
  });
}
