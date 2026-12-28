// Read-only colaw.co.kr screen connectors for clientManage/clientBoardMembersList (list & calendar).
import { ColawOfficersError } from "./errors.mjs";
import { COLAW_ORIGIN, guardAction, guardPath } from "./guard.mjs";
import { normalizeDateIso } from "./legal-rules.mjs";
import { normalizeCorpRegNo, normalizePosition } from "./reconciler.mjs";
import { throttle } from "./ui.mjs";

const pickField = (row, keys) => {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== "") {
      return String(row[k]).trim();
    }
  }
  return "";
};

export function parseColawBoardMembersDom(rawRows = [], { officeId = "", sourceTab = "list" } = {}) {
  return (Array.isArray(rawRows) ? rawRows : [])
    .map((row) => {
      if (!row || typeof row !== "object") return null;
      const companyName = pickField(row, ["companyName", "상호", "회사명", "법인명", "고객명", "의뢰인"]);
      const name = pickField(row, ["name", "임원명", "성명", "이름"]);
      const position = normalizePosition(pickField(row, ["position", "직위", "직책", "구분"]));
      const corpRegNo = normalizeCorpRegNo(pickField(row, ["corpRegNo", "법인등록번호", "등록번호"]));
      const appointedDate = normalizeDateIso(pickField(row, ["appointedDate", "취임일", "취임일자"]));
      const reappointedDate = normalizeDateIso(pickField(row, ["reappointedDate", "중임일", "중임일자"]));
      const expiryDate = normalizeDateIso(pickField(row, ["expiryDate", "만료일", "임기만료일", "만기일"]));
      const statusText = pickField(row, ["status", "상태", "비고"]);

      if (!name && !companyName) return null;

      return {
        ...(officeId ? { officeId } : {}),
        sourceTab,
        boardMemberSeq: row.boardMemberSeq || row.seq || null,
        clientSeq: row.clientSeq || null,
        companyName: companyName || null,
        corpRegNo,
        name,
        position,
        appointedDate,
        reappointedDate,
        expiryDate,
        statusText: statusText || null,
        active: !/퇴임|사임|말소|해임/.test(statusText),
      };
    })
    .filter(Boolean);
}

export async function fetchBoardMembersList(
  page,
  { query = "", month = "", pageNo = 1, size = 30, officeId = "", throttleFn = throttle } = {},
) {
  const targetPath = "/clientManage/clientBoardMembersList";
  guardPath(targetPath);
  await throttleFn();
  await page.goto(`${COLAW_ORIGIN}${targetPath}`, { waitUntil: "load", timeout: 25000 });

  const dom = await page.evaluate(
    ({ q, m, pNo, pSize }) => {
      const table =
        [...document.querySelectorAll("table.gridTable-tbl, #dt-basic-example, table")].find(
          (t) => !!(t.offsetWidth || t.offsetHeight) && t.querySelectorAll("thead th").length > 0,
        ) || document.querySelector("table");

      const headers = table
        ? [...table.querySelectorAll("thead th")].map((th) => (th.textContent || "").replace(/\s+/g, " ").trim())
        : [];

      const rawRows = table ? [...table.querySelectorAll("tbody tr")] : [];
      const rows = rawRows
        .map((tr) => {
          const cells = [...tr.querySelectorAll("td")].map((td) =>
            (td.textContent || "").replace(/\s+/g, " ").trim(),
          );
          if (!cells.length) return null;
          if (cells.length === 1 && /불러오는\s*중|없습니다|데이터가/.test(cells[0])) return null;

          const rowObj = {};
          cells.forEach((val, idx) => {
            const key = headers[idx] || `col_${idx + 1}`;
            rowObj[key] = val;
          });
          const seqAttr = tr.getAttribute("data-seq") || tr.dataset?.seq || "";
          if (seqAttr) rowObj.boardMemberSeq = String(seqAttr);
          return rowObj;
        })
        .filter(Boolean);

      const filtered = rows.filter((r) => {
        const hay = Object.values(r).join(" ");
        if (q && !hay.includes(q)) return false;
        if (m && !hay.includes(m)) return false;
        return true;
      });

      const start = Math.max(0, (Math.max(1, Number(pNo) || 1) - 1) * Math.max(1, Number(pSize) || 30));
      const sliced = filtered.slice(start, start + Math.max(1, Number(pSize) || 30));

      return {
        title: document.title,
        url: location.href,
        headers,
        totalMatched: filtered.length,
        rows: sliced,
      };
    },
    { q: query, m: month, pNo: pageNo, pSize: size },
  );

  const records = parseColawBoardMembersDom(dom.rows, { officeId, sourceTab: "list" });

  return {
    status: "ok",
    readOnly: true,
    screen: targetPath,
    title: dom.title,
    url: dom.url,
    headers: dom.headers,
    totalMatched: dom.totalMatched,
    records,
    blockedActions: [
      "알림톡·문자·메일·팩스 발송(임기 알림톡 탭 포함)",
      "자동등록 · 미등록 분석 가져오기 · 등기부로 갱신 · 임기 쓰기",
      "만기 안내문·라벨 출력 및 삭제",
    ],
  };
}

export async function fetchBoardMembersCalendar(
  page,
  { month = "", officeId = "", throttleFn = throttle } = {},
) {
  const targetPath = "/clientManage/clientBoardMembersList";
  guardPath(targetPath);
  await throttleFn();
  await page.goto(`${COLAW_ORIGIN}${targetPath}`, { waitUntil: "load", timeout: 25000 });

  // Locate and verify safe read-only calendar tab before clicking.
  const tabMeta = await page.evaluate(() => {
    const candidates = [...document.querySelectorAll("a, button, li[role='tab'], .nav-link, .tab-item")];
    const cal = candidates.find((el) => /캘린더|달력/.test((el.textContent || "").trim()));
    if (!cal) return null;
    return {
      text: (cal.textContent || "").replace(/\s+/g, " ").trim(),
      id: cal.id ? `#${cal.id}` : "",
      href: cal.getAttribute("href") || "",
    };
  });

  if (tabMeta) {
    guardAction({ selector: tabMeta.id, text: tabMeta.text });
    await page.evaluate(() => {
      const candidates = [...document.querySelectorAll("a, button, li[role='tab'], .nav-link, .tab-item")];
      const cal = candidates.find((el) => /캘린더|달력/.test((el.textContent || "").trim()));
      if (cal) cal.click();
    });
  }

  const dom = await page.evaluate(
    ({ m }) => {
      const events = [...document.querySelectorAll(".fc-event, .fc-daygrid-event, .calendar-event")].map((el) => {
        const title = (el.textContent || "").replace(/\s+/g, " ").trim();
        const dayEl = el.closest("[data-date]");
        const date = dayEl?.getAttribute("data-date") || "";
        return { date, title };
      });
      const filtered = m ? events.filter((e) => !e.date || e.date.startsWith(m)) : events;
      const heading = (document.querySelector(".fc-toolbar-title, .calendar-title")?.textContent || "").trim();
      return {
        title: document.title,
        url: location.href,
        calendarHeading: heading,
        eventCount: filtered.length,
        events: filtered,
      };
    },
    { m: month },
  );

  if (!dom) {
    throw new ColawOfficersError("COLAW_STEP_FAILED", "임원임기만료 캘린더 DOM을 읽지 못했다");
  }

  return {
    status: "ok",
    readOnly: true,
    screen: targetPath,
    tab: "calendar",
    ...(officeId ? { officeId } : {}),
    ...dom,
  };
}
