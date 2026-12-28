// Read-only colaw.co.kr screen connectors for AI registry analysis & issued registry lists.
import { analyzeRegistryText } from "./analyzer.mjs";
import { ColawRegistryError } from "./errors.mjs";
import { COLAW_ORIGIN, guardPath } from "./guard.mjs";
import { throttle } from "./ui.mjs";

export async function fetchAiAnalysisList(page, { query = "", pageNo = 1, size = 20, throttleFn = throttle } = {}) {
  const targetPath = "/caseManage/registryAiAnalysisList";
  guardPath(targetPath);
  await throttleFn();
  await page.goto(`${COLAW_ORIGIN}${targetPath}`, { waitUntil: "load", timeout: 25000 });

  const dom = await page.evaluate(
    ({ q, pNo, pSize }) => {
      // Pick the visible main list table inside #registryAiList to avoid hidden modal tables.
      const table =
        document.querySelector("#registryAiList table.gridTable-tbl") ||
        [...document.querySelectorAll("table.gridTable-tbl")].find((t) => !!(t.offsetWidth || t.offsetHeight)) ||
        document.querySelector("table");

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
          if (cells.length === 1 && /불러오는\s*중|없습니다/.test(cells[0])) return null;

          const rowObj = {};
          cells.forEach((val, idx) => {
            const key = headers[idx] || `col_${idx + 1}`;
            rowObj[key] = val;
          });

          const openLink = tr.querySelector(".rai-open");
          if (openLink) {
            try {
              const params = JSON.parse(openLink.getAttribute("data-params") || "{}");
              if (params.resultid) rowObj.resultId = String(params.resultid);
              if (params.fileseq) rowObj.fileSeq = String(params.fileseq);
            } catch {}
          }
          return rowObj;
        })
        .filter(Boolean);

      const filtered = q
        ? rows.filter((r) => Object.values(r).some((v) => String(v).includes(q)))
        : rows;

      const start = Math.max(0, (Math.max(1, Number(pNo) || 1) - 1) * Math.max(1, Number(pSize) || 20));
      const sliced = filtered.slice(start, start + Math.max(1, Number(pSize) || 20));

      return {
        title: document.title,
        url: location.href,
        headers,
        totalMatched: filtered.length,
        rows: sliced,
      };
    },
    { q: query, pNo: pageNo, pSize: size },
  );

  return {
    status: "ok",
    readOnly: true,
    screen: targetPath,
    ...dom,
  };
}

export async function fetchAiAnalysisDetail(
  page,
  { resultId, asOfDate = new Date().toISOString().slice(0, 10), throttleFn = throttle } = {},
) {
  const id = String(resultId || "").trim();
  if (!id || !/^\d+$/.test(id)) {
    throw new ColawRegistryError("COLAW_BAD_ARG", `--seq (숫자 분석번호 resultid)가 필요하다: ${resultId || ""}`);
  }

  const endpoint = "/apiManage/ajaxLoadRegistryAnalysisHistory";
  guardPath(endpoint);
  const curUrl = await page.url();
  if (!String(curUrl).startsWith(`${COLAW_ORIGIN}/`)) {
    guardPath("/caseManage/registryAiAnalysisList");
    await throttleFn();
    await page.goto(`${COLAW_ORIGIN}/caseManage/registryAiAnalysisList`, { waitUntil: "load", timeout: 25000 });
  }
  await throttleFn();

  const res = await page.fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json; charset=UTF-8" },
    body: JSON.stringify({ resultid: id }),
    timeout: 20000,
  });

  let payload = {};
  try {
    payload = JSON.parse(res.body || "{}");
  } catch {
    throw new ColawRegistryError("COLAW_STEP_FAILED", "AI 분석 상세 응답 JSON 파싱 실패");
  }
  if (!payload || payload.result !== "success") {
    throw new ColawRegistryError(
      "COLAW_STEP_FAILED",
      `AI 분석 이력 조회 실패(resultid=${id}): ${payload?.message || "알 수 없는 오류"}`,
    );
  }

  const extractedText = String(payload.extractedText || "");
  let parsedAnalysis = null;
  if (extractedText.trim()) {
    try {
      parsedAnalysis = analyzeRegistryText(extractedText, {
        source: `colaw-ai:${id}`,
        kind: "corporate",
        asOfDate,
      });
    } catch {
      parsedAnalysis = null;
    }
  }

  return {
    status: "ok",
    readOnly: true,
    endpoint,
    resultId: String(payload.resultid || id),
    fileSeq: String(payload.fileSeq || ""),
    certifiedCopyData: payload.certifiedCopyData || {},
    boardMembersCount: Array.isArray(payload.boardMembersData) ? payload.boardMembersData.length : 0,
    boardMembersData: Array.isArray(payload.boardMembersData) ? payload.boardMembersData : [],
    branchCount: Array.isArray(payload.branchData) ? payload.branchData.length : 0,
    branchData: Array.isArray(payload.branchData) ? payload.branchData : [],
    extractedTextChars: extractedText.length,
    parsedAnalysis,
  };
}

async function fetchSingleIssuedList(page, targetPath, { kind, query = "", pageNo = 1, size = 20, throttleFn = throttle }) {
  guardPath(targetPath);
  await throttleFn();
  await page.goto(`${COLAW_ORIGIN}${targetPath}`, { waitUntil: "load", timeout: 25000 });

  const dom = await page.evaluate(
    ({ q, pNo, pSize, k }) => {
      const table =
        document.querySelector("#dt-basic-example") ||
        [...document.querySelectorAll("table.gridTable-tbl")].find((t) => !!(t.offsetWidth || t.offsetHeight)) ||
        document.querySelector("table");

      const headers = table
        ? [...table.querySelectorAll("thead th")].map((th) => (th.textContent || "").replace(/\s+/g, " ").trim())
        : [];

      const rows = table
        ? [...table.querySelectorAll("tbody tr")]
            .map((tr) => {
              const cells = [...tr.querySelectorAll("td")].map((td) =>
                (td.textContent || "").replace(/\s+/g, " ").trim(),
              );
              if (!cells.length) return null;
              if (cells.length === 1 && /없습니다|불러오는/.test(cells[0])) return null;

              const rowObj = {};
              cells.forEach((val, idx) => {
                const key = headers[idx] || `col_${idx + 1}`;
                rowObj[key] = val;
              });

              const dlEl = tr.querySelector(
                k === "real_estate"
                  ? ".autoissuance-realestate-file-download"
                  : ".autoissuance-corporateregist-file-download",
              );
              if (dlEl) {
                try {
                  const params = JSON.parse(dlEl.getAttribute("data-params") || "{}");
                  rowObj.seq = String(
                    params.autoissuancerealestateseq || params.autoissuancecorporateregistseq || "",
                  );
                } catch {}
                rowObj.downloadReady = true;
              } else {
                rowObj.downloadReady = false;
              }
              return rowObj;
            })
            .filter(Boolean)
        : [];

      const filtered = q
        ? rows.filter((r) => Object.values(r).some((v) => String(v).includes(q)))
        : rows;

      const start = Math.max(0, (Math.max(1, Number(pNo) || 1) - 1) * Math.max(1, Number(pSize) || 20));
      const sliced = filtered.slice(start, start + Math.max(1, Number(pSize) || 20));

      return {
        title: document.title,
        url: location.href,
        headers,
        totalMatched: filtered.length,
        rows: sliced,
      };
    },
    { q: query, pNo: pageNo, pSize: size, k: kind },
  );

  return {
    screen: targetPath,
    ...dom,
  };
}

export async function inspectIssuedRegistryList(
  page,
  { kind = "", query = "", pageNo = 1, size = 20, throttleFn = throttle } = {},
) {
  const k = String(kind || "").trim();
  if (k && k !== "all" && k !== "real_estate" && k !== "corporate") {
    throw new ColawRegistryError("COLAW_BAD_ARG", `--kind 는 real_estate, corporate, 또는 all 이어야 한다: ${k}`);
  }

  const includeRealEstate = !k || k === "all" || k === "real_estate";
  const includeCorporate = !k || k === "all" || k === "corporate";

  const out = {
    status: "ok",
    readOnly: true,
    kindFilter: k || "all",
    query: query || "",
    paidIssuanceBlockedByGuard: true,
    paidActionsBlocked: [
      "#cteate_autoissuancerealestate / .layer_autoissuancerealestate (/autoIssuanceRealEstateManage/*Layer, *View)",
      "#cteate_autoissuancecorporateregist / .layer_autoissuancecorporateregist (/autoIssuanceCorporateRegistManage/*Layer, *View)",
    ],
    note: "기발급 목록(#dt-basic-example)만 읽기 전용으로 조회하며, 유료 신규 열람/발급 버튼 및 레이어는 lib/guard.mjs에서 차단된다.",
  };

  if (includeRealEstate) {
    out.realEstate = await fetchSingleIssuedList(
      page,
      "/autoIssuanceRealEstateManage/autoIssuanceRealEstateList",
      { kind: "real_estate", query, pageNo, size, throttleFn },
    );
  }
  if (includeCorporate) {
    out.corporate = await fetchSingleIssuedList(
      page,
      "/autoIssuanceCorporateRegistManage/autoIssuanceCorporateRegistList",
      { kind: "corporate", query, pageNo, size, throttleFn },
    );
  }

  return out;
}
