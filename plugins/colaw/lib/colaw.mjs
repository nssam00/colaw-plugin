// colaw 공통 헬퍼. lib/main.mjs 가 ego-browser nodejs 런타임 안에서 import 한다.
// ego 전역(taskSpace·listTaskSpaces·claimTaskSpace)은 globalThis 로 쓴다.
//
// 지키는 것
// - 조회 도구는 화면을 클릭하지 않는다. 로그인된 탭에서 page.fetch 로 목록·조회 팝업·조회 ajax 를 받아 읽는다.
//   예외는 login 도구 하나(로그인 칸 입력)이고, 사용자가 요청할 때만 쓴다.
// - 경로 가드: 허용 목록(ALLOW)의 조회 경로만. 조회 팝업은 seq > 0 일 때만(빈 작성 폼 금지).
// - 호출 간격: 모든 요청 사이 3~6초. ego 호출마다 새 프로세스라 마지막 요청 시각을 상태 파일에 둔다.
// - 세션: 조회 도구는 로그인하지 않는다. 세션이 끊기면 COLAW_SESSION_LOST 로 멈춘다.
// - 개인정보: 주민번호·연락처·이메일은 기본 마스킹. raw 옵션일 때만 원본.

const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");

export const ORIGIN = "https://colaw.co.kr"; // www 는 세션이 다르다
export const SPACE_NAME = "colaw";
const STATE_DIR = path.join(os.homedir(), ".local/state/orbit/colaw");
export const CONFIG_FILE = path.join(os.homedir(), ".config/orbit/colaw/config.json");
const LAST_CALL = path.join(STATE_DIR, "last-call");
const MIN_GAP = 3000;
const JITTER = 3000;

export class ColawError extends Error {
  constructor(code, message) { super(`${code}: ${message}`); this.code = code; }
}

// ---------------------------------------------------------------- 경로 가드
// 1차 방어: 허용 목록. 조회만 한다는 것을 확인한 경로만 부른다. 목록에 없으면 COLAW_DENIED.
//   post: true  — 검색 폼·조회 팝업·조회 ajax 처럼 POST 로 조회하는 경로만. 없으면 GET 만.
//   seq: [...]  — 이 값이 0보다 커야 연다(빈 seq 면 작성 폼이 된다).
//   internal    — 도구 안에서만 쓰고 call 브리지에는 열지 않는다.
// 추가 절차: 화면 스크립트·응답을 보고 그 경로가 저장·전송·삭제를 하지 않는 것을 확인한 뒤에만 넣는다.
export const ALLOW = {
  "/": {},                                              // 메인(세션 확인)
  "/mainManage/ajaxMainQuickMenuCounts": { post: true }, // 메뉴별 건수 JSON
  // 응답에 비밀번호 해시·주민번호가 섞여 있어 session 도구가 필요한 값만 꺼낸다
  "/myPage/ajaxMyLoginInfoView": { post: true, internal: true, nameException: true },
  "/caseManage/caseMainList": { post: true },           // 사건목록(검색·페이징)
  "/clientManage/clientMainList": { post: true },       // 고객목록
  "/caseManage/quickExpenseMainList": { post: true },   // 빠른비용내역
  "/taxManage/taxMainList": { post: true },             // 세금계산서발행 목록
  "/cashManage/cashMainList": { post: true },           // 현금영수증발행 목록
  "/receiptManage/receiptMainList": { post: true },     // 영수증발행 목록
  "/caseManage/popupCaseInfo": { post: true, seq: ["casebasicsseq"] },        // 사건정보 탭
  "/caseManage/popupExpenseView": { post: true, seq: ["casebasicsseq"] },     // 비용내역서 탭
  "/caseManage/popupCaseAccountList": { post: true, seq: ["casebasicsseq"] }, // 사건회계 탭
  "/caseManage/popupCaseLimitDayList": { post: true, seq: ["casebasicsseq"] },// 기일정보 탭
  "/clientManage/clientInfo": { post: true, seq: ["client_seq"] },           // 고객정보 탭
  "/caseManage/caseBookMainList": {},                   // 사건부 목록(GET 확인)
  "/boardManage/boardSummary": {},                      // 요약정보(GET)
};
// 2차 방어: 허용 목록에 실수로 쓰기 경로가 들어가도 이름으로 한 번 더 거른다.
const DENY = /(insert|update|delete|del[A-Z_]|save|regist|send|transfer|cancel|upload|pay|sms|fax|mail|remove|trash|restore|move|make|create|apply|notify|lock|close|sign|issu|submit|copy|merge|integrat|reset|change|modify|write|excel|download|print|login|logout|autoAccount|admin|pwd|password|proc|exec|approve|confirm|edit|chg|upd)/i;

// method: 실제로 보낼 HTTP 메서드. internal: 도구 내부 호출 여부(call 브리지는 false)
export function guardPath(p, params = {}, { method = "GET", internal = false } = {}) {
  if (typeof p !== "string" || !p.startsWith("/") || p.startsWith("//")) throw new ColawError("COLAW_BAD_PATH", `상대 경로(/로 시작)만 허용: ${p}`);
  const bare = p.split("?")[0];
  const rule = Object.prototype.hasOwnProperty.call(ALLOW, bare) ? ALLOW[bare] : null;
  if (!rule) throw new ColawError("COLAW_DENIED", `허용 목록(lib/colaw.mjs ALLOW)에 없는 경로: ${bare}. 조회 전용임을 확인한 뒤에만 추가한다.`);
  if (rule.internal && !internal) throw new ColawError("COLAW_DENIED", `도구 내부 전용 경로: ${bare}`);
  if (!rule.nameException && DENY.test(bare)) throw new ColawError("COLAW_DENIED", `쓰기·전송 성격의 경로 이름: ${bare}`);
  const m = String(method).toUpperCase();
  if (m !== "GET" && !(m === "POST" && rule.post)) throw new ColawError("COLAW_DENIED", `${bare} 는 ${rule.post ? "GET·POST" : "GET"} 만 허용(${m})`);
  for (const k of rule.seq || []) {
    if (!(Number(params[k]) > 0)) throw new ColawError("COLAW_DENIED", `${bare} 는 ${k} > 0 이 필요하다(빈 값이면 작성 폼)`);
  }
}

// ---------------------------------------------------------------- 호출 간격
export async function throttle() {
  await fs.mkdir(STATE_DIR, { recursive: true });
  let last = 0;
  try { last = Number(await fs.readFile(LAST_CALL, "utf8")) || 0; } catch {}
  const wait = last + MIN_GAP + Math.floor(Math.random() * JITTER) - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  await fs.writeFile(LAST_CALL, String(Date.now()));
}

// ---------------------------------------------------------------- 설정(비밀값 아님)
// { "account": "로그인 아이디", "profileId": "ego 프로필(선택)" }. 비밀번호는 OS 자격증명 저장소에만 둔다(lib/creds.mjs).
export async function readConfig() {
  try { return JSON.parse(await fs.readFile(CONFIG_FILE, "utf8")); } catch { return {}; }
}
export async function writeConfig(patch) {
  const cur = await readConfig();
  const next = { ...cur, ...patch };
  for (const k of Object.keys(next)) if (next[k] === "" || next[k] == null) delete next[k];
  if (/pass|pwd|secret|token/i.test(Object.keys(next).join(","))) throw new ColawError("COLAW_BAD_ARG", "설정 파일에는 비밀값을 두지 않는다");
  await fs.mkdir(path.dirname(CONFIG_FILE), { recursive: true });
  await fs.writeFile(CONFIG_FILE, JSON.stringify(next, null, 2) + "\n");
  return next;
}

// ---------------------------------------------------------------- 공간·탭
// takeover: 사용자에게 넘긴 공간(인증번호 입력 중 등)을 되찾을지. 기본은 되찾지 않고 멈춘다.
export async function open({ takeover = false } = {}) {
  const g = globalThis;
  const entry = (await g.listTaskSpaces()).find((s) => s.name === SPACE_NAME);
  if (entry && entry.ownership === "agentDelegatedToUser" && !takeover) {
    throw new ColawError("COLAW_WITH_USER", `ego space ${entry.id} 는 사용자가 쓰는 중이다(로그인 인증 등). 사용자가 끝냈다고 하면 --takeover 를 붙여 다시 실행한다.`);
  }
  const cfg = await readConfig();
  const task = !entry
    ? await g.taskSpace(SPACE_NAME, cfg.profileId ? { profileId: cfg.profileId } : undefined)
    : entry.ownership === "user"
      ? await g.claimTaskSpace(entry.id)
      : entry.ownership === "agentDelegatedToUser"
        ? await g.takeOverTaskSpace(entry.id)
        : await g.taskSpace(entry.id);
  let page = (await task.pages())[0];
  if (!page) {
    const tab = (await task.tabs())[0];
    page = tab ? await task.adopt(tab.page) : await task.newPage();
  }
  const url = await page.url();
  if (!url.startsWith(ORIGIN + "/")) {
    await throttle();
    await page.goto(ORIGIN + "/", { waitUntil: "load", timeout: 30000 });
  }
  return { task, page };
}

function sessionLost(task) {
  throw new ColawError("COLAW_SESSION_LOST",
    `코로 세션이 끊겼다(중복 로그인 또는 만료). 조회 도구는 로그인하지 않는다. 사용자에게 알리고 멈출 것. ` +
    `사용자가 로그인을 요청하면 colaw login 을 쓴다(ego space ${task?.spaceId ?? SPACE_NAME}).`);
}

// 로그인 상태(조회 ajax). 응답에 비밀번호 해시·주민번호가 섞여 있어 여기서 필요한 값만 꺼낸다.
export async function loginStatus(ctx) {
  const me = await request(ctx, "/myPage/ajaxMyLoginInfoView", { internal: true, allowLoggedOut: true,
    json: { seq: "0", sendid: "", receiveid: "", companycode: "", writedate: "", id: "", mypostitseq: "", call_location: "basic-header" } });
  let j = {};
  try { j = JSON.parse(me.body); } catch { return { alive: false }; }
  const i = j.myInfo || {}, u = j.usingPeriodMonth || {}, w = j.myReceiveWorkInfo || {};
  return { alive: j.isLoginStatus === "Alive", user: i.name, duty: i.duty, grade: i.grade, gubun: i.gubun, office: u.sangho || i.sangho,
    endDate: u.enddate, members: j.companyMembersCount, point: w.freepoint, credit: w.paidpoint };
}

// ---------------------------------------------------------------- 요청
// opts: { method, form: {k:v} | URLSearchParams 문자열, json: object, timeout }
export async function request(ctx, p, opts = {}) {
  const params = opts.form && typeof opts.form === "object" ? opts.form : Object.fromEntries(new URLSearchParams(opts.form || ""));
  const method = String(opts.method || (opts.form || opts.json ? "POST" : "GET")).toUpperCase();
  guardPath(p, { ...params, ...(opts.json || {}) }, { method, internal: opts.internal === true });
  await throttle();
  const init = { method, timeout: opts.timeout || 20000, headers: {} };
  if (opts.json) {
    init.headers["content-type"] = "application/json; charset=utf-8";
    init.body = JSON.stringify(opts.json);
  } else if (opts.form) {
    init.headers["content-type"] = "application/x-www-form-urlencoded";
    init.body = typeof opts.form === "string" ? opts.form : new URLSearchParams(opts.form).toString();
  }
  const res = await ctx.page.fetch(p, init);
  if (!opts.allowLoggedOut) {
    if (String(res.url).includes("pleaseLoginAgain")) sessionLost(ctx.task);
    if (typeof res.body === "string" && res.body.includes('id="colawCaptchaAnswer"') && res.body.includes('id="pwd"')) sessionLost(ctx.task);
  }
  if (res.status >= 400) throw new ColawError("COLAW_HTTP", `${res.status} ${p}`);
  return res;
}

// ---------------------------------------------------------------- 페이지 안 추출기
// page.evaluate 로 넘기는 자기완결 함수. spec.kind: list | fields | tables | expense | text
function EXTRACT({ html, spec }) {
  const d = new DOMParser().parseFromString(html, "text/html");
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const scripts = [...d.querySelectorAll("script")].map((s) => s.textContent).join("\n");
  // select 값은 인라인 스크립트 $("#id").val("X") 로 정해진다(서버가 selected 를 안 찍는다)
  const scriptVal = {};
  for (const m of scripts.matchAll(/\$\(\s*["']#([\w\\.\-]+)["']\s*\)\.val\(\s*["']([^"']*)["']\s*\)/g)) {
    const id = m[1].replace(/\\\\/g, "").replace(/\\/g, "");
    if (!(id in scriptVal)) scriptVal[id] = m[2];
  }
  const ctlValue = (el) => {
    const tag = el.tagName;
    if (tag === "SELECT") {
      let opt = [...el.options].find((o) => o.hasAttribute("selected"));
      if ((!opt || !opt.value) && el.id && scriptVal[el.id] != null) opt = [...el.options].find((o) => o.value === scriptVal[el.id]) || { value: scriptVal[el.id], text: scriptVal[el.id] };
      const txt = opt ? norm(opt.text) : "";
      return opt && opt.value !== "" && !/선택$/.test(txt) ? txt : ""; // '그룹선택' 같은 안내 항목은 값 아님
    }
    if (tag === "TEXTAREA") return norm(el.textContent);
    if (el.type === "checkbox" || el.type === "radio") return el.hasAttribute("checked") ? "✓" : "";
    return norm(el.getAttribute("value"));
  };
  const cellValue = (td) => {
    const ctls = [...td.querySelectorAll("input,select,textarea")].filter((e) => !["hidden", "button", "submit", "file", "checkbox"].includes(e.type));
    if (ctls.length) return ctls.map(ctlValue).filter(Boolean).join(" ");
    const c = td.cloneNode(true);
    for (const b of c.querySelectorAll("button, .btn, script")) b.remove(); // '복사&등록' 같은 버튼 글자 제외
    return norm(c.textContent);
  };
  const tableRows = (t) => {
    let head = [...t.querySelectorAll("thead th")].map((th) => norm(th.textContent));
    const trs = [...t.querySelectorAll("tbody > tr")].filter((tr) => !tr.innerHTML.includes("_inx_") && getComputedStyleSafe(tr));
    if (!head.length) {
      // th/td 쌍으로 된 표(키-값)
      const kv = {};
      for (const tr of t.querySelectorAll("tr")) {
        const cells = [...tr.children];
        for (let i = 0; i < cells.length - 1; i++) if (cells[i].tagName === "TH" && cells[i + 1].tagName === "TD") kv[norm(cells[i].textContent)] = cellValue(cells[i + 1]);
      }
      return { kv };
    }
    const rows = [];
    for (const tr of trs) {
      const tds = [...tr.children];
      if (tds.length < 2 || tds.length < head.length - 2) continue; // '데이터 없음' 같은 단일 칸
      const row = {};
      tds.forEach((td, i) => { const k = head[i] || `col${i}`; if (k && k !== "삭제" && !k.includes("동적TR")) { const v = cellValue(td); if (v) row[k] = v; } });
      const ids = {};
      for (const e of tr.querySelectorAll("[data-params]")) { try { for (const [k, v] of Object.entries(JSON.parse(e.getAttribute("data-params")))) if (!(k in ids) && v !== "") ids[k] = v; } catch {} }
      if (Object.keys(ids).length) row._ids = ids;
      if (Object.keys(row).length) rows.push(row);
    }
    return { head: head.filter((h) => h && h !== "삭제" && !h.includes("동적TR")), rows };
  };
  function getComputedStyleSafe(tr) { return !/display\s*:\s*none/i.test(tr.getAttribute("style") || ""); }

  const thLabel = (el) => {
    const td = el.closest("td");
    let p = td && td.previousElementSibling;
    while (p && p.tagName !== "TH") p = p.previousElementSibling;
    return p ? norm(p.textContent).replace(/\*$/, "").trim() : "";
  };
  const fields = (root, exclude) => {
    const out = {};
    for (const el of root.querySelectorAll("input[name],select[name],textarea[name]")) {
      if (["hidden", "button", "submit", "file", "password", "image", "reset"].includes(el.type)) continue;
      if (exclude && exclude.test(el.name)) continue;
      const h = el.getAttribute("hname") || "";
      let v;
      if (el.type === "radio" || el.type === "checkbox") {
        if (!el.hasAttribute("checked")) continue;
        const lab = el.id ? { textContent: [...d.querySelectorAll(`label[for="${el.id}"]`)].map((l) => l.textContent).join(" ") } : null;
        const sib = el.nextSibling && el.nextSibling.nodeType === 3 ? el.nextSibling.textContent : "";
        v = h || norm(lab?.textContent) || norm(sib) || el.getAttribute("value") || "✓";
      }
      else v = ctlValue(el);
      if (!v && !spec.keepEmpty) continue;
      const pre = el.name.includes("_") ? el.name.split("_")[0] : "";
      const multi = root.querySelectorAll(`[name="${CSS.escape(el.name)}"]`).length > 1; // 사업자등록번호1~3 같은 분할 칸은 하나로
      const label = (el.type === "radio" || el.type === "checkbox") ? (thLabel(el) || el.name) : ((multi ? h.replace(/\d+$/, "") : h) || thLabel(el) || el.name);
      const g = (out[pre] ||= {});
      g[label] = g[label] && g[label] !== v ? `${g[label]}-${v}` : v;
    }
    return out;
  };
  const title = (scripts.match(/_setTitle\("([^"]+)"/) || [])[1] || norm(d.querySelector(".sub-title h4")?.textContent) || norm(d.title);

  if (spec.kind === "list") {
    const t = d.querySelector(spec.table || "table#dt-basic-example") || d.querySelector("table.gridTable-tbl");
    const { head, rows } = t ? tableRows(t) : { head: [], rows: [] };
    const tot = d.querySelector(".grid-count-wrap strong");
    const pg = d.querySelector(".paging-wrap");
    const lastBtn = pg && [...pg.querySelectorAll("[onclick]")].find((b) => b.getAttribute("title") === "제일 뒤로");
    const lastPage = lastBtn ? Number((lastBtn.getAttribute("onclick").match(/\((?:'|")?(\d+)/) || [])[1]) : (pg ? 1 : null);
    const sf = d.querySelector("#searchForm");
    const search = {};
    if (sf) for (const e of sf.querySelectorAll("[name]")) {
      if (["button", "submit"].includes(e.type)) continue;
      search[e.name] = e.tagName === "SELECT"
        ? { value: ([...e.options].find((o) => o.hasAttribute("selected")) || e.options[0] || {}).value ?? "", options: [...e.options].map((o) => o.value).filter((v) => v !== "").slice(0, 40) }
        : { value: e.getAttribute("value") || "" };
    }
    return {
      title, head, rows,
      total: tot ? Number(tot.textContent.replace(/[^\d]/g, "")) : null,
      page: pg ? Number(norm(pg.querySelector("li.active")?.textContent)) || 1 : null,
      lastPage,
      pageSize: Number(d.querySelector("#pagingForm [name=forcePaging]")?.getAttribute("value")) || null,
      paging: Object.fromEntries([...d.querySelectorAll("#pagingForm input[name]")].map((e) => [e.name, e.getAttribute("value") || ""])),
      search,
    };
  }
  if (spec.kind === "fields") {
    const root = spec.root ? d.querySelector(spec.root) || d : d;
    return { title, fields: fields(root, spec.exclude ? new RegExp(spec.exclude) : null) };
  }
  if (spec.kind === "tables") {
    const out = {};
    for (const sel of spec.tables) { const t = d.querySelector(sel); if (t) out[sel.replace(/^table#?/, "")] = tableRows(t); }
    return { title, tables: out };
  }
  if (spec.kind === "expense") {
    const lists = {};
    for (const el of d.querySelectorAll("input[name],select[name]")) {
      const m = el.name.match(/^(\w+List)\[(\d+)\]\.(\w+)$/);
      if (!m) continue;
      ((lists[m[1]] ||= {})[m[2]] ||= {})[m[3]] = ctlValue(el);
    }
    const items = {};
    for (const [ln, rows] of Object.entries(lists)) {
      const arr = Object.values(rows).filter((r) => (r.money && r.money !== "0") || r.name).map((r) => ({ name: r.name || "", money: r.money || "", ...(r.code ? { code: r.code } : {}) }));
      const LN = { gongMoneyList: "공과금", boMoneyList: "보수액" };
      if (arr.length) items[LN[ln] || ln] = arr;
    }
    const totals = {};
    for (const el of d.querySelectorAll("input[id$=sumvalue]")) { const v = ctlValue(el); if (v) totals[el.getAttribute("hname") || el.id] = v; }
    return { title, items, totals, basis: fields(d, /List\[|sumvalue$|^(popup|my|auction|sms|marker|receiver)/) };
  }
  if (spec.kind === "text") {
    for (const s of d.querySelectorAll("script,style,noscript,[style*='display:none'],[style*='display: none']")) s.remove();
    return { title, text: norm(d.body?.textContent).slice(0, spec.limit || 20000) };
  }
  throw new Error("unknown extract kind " + spec.kind);
}

export async function extract(ctx, html, spec) {
  return ctx.page.evaluate(EXTRACT, { html, spec });
}

// ---------------------------------------------------------------- 목록 조회 공통
// 조건이 없으면 GET 한 번. 조건·크기가 있으면 GET(기본 조건 확보) → 검색 폼 필드 POST.
// 2쪽 이후는 응답의 pagingForm 숨은 필드(queryPage 등)를 그대로 보내고 currentPage 만 바꾼다.
export async function list(ctx, listPath, { set = {}, page = 1, size } = {}) {
  const first = await request(ctx, listPath);
  let data = await extract(ctx, first.body, { kind: "list" });
  if (Object.keys(set).length || size) {
    const form = Object.fromEntries(Object.entries(data.search).map(([k, v]) => [k, v.value]));
    for (const [k, v] of Object.entries(set)) {
      if (!(k in form)) throw new ColawError("COLAW_BAD_ARG", `${listPath} 검색 조건에 없는 이름: ${k}. 가능한 이름: ${Object.keys(form).join(", ")}`);
      form[k] = v;
    }
    if (size) form.forcePaging = String(size);
    const res = await request(ctx, listPath, { form });
    data = await extract(ctx, res.body, { kind: "list" });
  }
  if (page > 1) data = await goPage(ctx, listPath, data, page);
  return data;
}

async function goPage(ctx, listPath, data, page) {
  if (!data.paging || !("currentPage" in data.paging)) throw new ColawError("COLAW_BAD_ARG", `${listPath} 페이지 폼이 없다`);
  const res = await request(ctx, listPath, { form: { ...data.paging, currentPage: String(page) } });
  return extract(ctx, res.body, { kind: "list" });
}

// 마지막 페이지 행 수까지 세서 정확한 총건수(호출 1회 추가)
export async function exactTotal(ctx, listPath, data) {
  if (data.total != null) return data.total;
  if (!data.lastPage || data.lastPage === 1) return data.rows.length;
  const last = data.page === data.lastPage ? data : await goPage(ctx, listPath, data, data.lastPage);
  return (data.lastPage - 1) * (data.pageSize || 10) + last.rows.length;
}

// ---------------------------------------------------------------- 마스킹
const RRN = /(?<!\d)(\d{6})\s?-?\s?([1-8])\d{6}(?!\d)/g;
const PHONE = /(?<![\d,])(0\d{1,2})[-) .]?(\d{3,4})[- .]?(\d{4})(?![\d,])/g;
const EMAIL = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const KEY_RRN = /주민|생년|birthday|registrationnumber|신분확인/i;
const KEY_PHONE = /전화|휴대|팩스|연락처|tel|phone|fax|기타번호/i;

const last4 = (s) => { const d = String(s).replace(/\D/g, ""); return d.length > 4 ? `***-${d.slice(-4)}` : "***"; };
export function maskString(s, key = "") {
  if (typeof s !== "string" || !s) return s;
  if (KEY_RRN.test(key) && /\d{4}/.test(s)) return /신분확인/.test(key) ? last4(s) : "******-*******";
  if (KEY_PHONE.test(key) && /\d{4}/.test(s)) return s.split(/\s*[\/,]\s*/).map((p) => (/\d{4}/.test(p) ? last4(p) : p)).join(" / ");
  return s.replace(RRN, "******-*******").replace(PHONE, (_m, _a, _b, c) => `***-****-${c}`).replace(EMAIL, "$1***@$2");
}
export function mask(v, key = "") {
  if (Array.isArray(v)) return v.map((x) => mask(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mask(x, k)]));
  return maskString(v, key);
}

// ---------------------------------------------------------------- 출력
const GROUP = { casebasics: "사건", casebasicslinkage: "사건연계", client: "의뢰인", clientcharge: "의뢰인 담당자", caseothers: "상대방", caselawsuitagent: "소송대리인", casetaxbill: "세금계산서 수신", caseworkmenual: "업무매뉴얼", "": "기본" };
export function groupFields(fields, drop = []) {
  const out = {};
  for (const [pre, g] of Object.entries(fields)) { if (drop.includes(pre)) continue; out[GROUP[pre] || pre] = g; }
  return out;
}

function mdTable(rows, head) {
  const cols = head && head.length ? head.filter((h) => rows.some((r) => r[h] != null)) : [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const hasIds = rows.some((r) => r._ids);
  const esc = (x) => String(x ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
  const all = hasIds ? [...cols.filter((c) => c !== "_ids"), "_ids"] : cols;
  const line = (cells) => `| ${cells.map(esc).join(" | ")} |`;
  return [line(all), line(all.map(() => "---")), ...rows.map((r) => line(all.map((c) => (c === "_ids" ? Object.entries(r._ids || {}).map(([k, v]) => `${k}=${v}`).join(" ") : r[c]))))].join("\n");
}
function toMd(obj, depth = 2) {
  const parts = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v == null || k === "search" || k === "paging" || k === "head") continue;
    if (typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length) continue;
    if (Array.isArray(v) && v.length && typeof v[0] === "object") parts.push(`${"#".repeat(depth)} ${k}\n\n${mdTable(v, obj.head)}`);
    else if (v && typeof v === "object" && !Array.isArray(v)) {
      if (Array.isArray(v.rows)) parts.push(`${"#".repeat(depth)} ${k}\n\n${v.rows.length ? mdTable(v.rows, v.head) : "(없음)"}`);
      else if (v.kv) parts.push(`${"#".repeat(depth)} ${k}\n\n${Object.entries(v.kv).map(([a, b]) => `- ${a}: ${b}`).join("\n")}`);
      else if (Object.values(v).every((x) => typeof x !== "object")) parts.push(`${"#".repeat(depth)} ${k}\n\n${Object.entries(v).map(([a, b]) => `- ${a}: ${b}`).join("\n")}`);
      else parts.push(`${"#".repeat(depth)} ${k}\n\n${toMd(v, depth + 1)}`);
    } else {
      const b = `- ${k}: ${Array.isArray(v) ? v.join(", ") : v}`;
      if (parts.length && parts[parts.length - 1].startsWith("- ")) parts[parts.length - 1] += "\n" + b; else parts.push(b);
    }
  }
  return parts.join("\n\n");
}

export function output(result, args = {}) {
  const r = args.raw ? result : mask(result);
  console.log(args.md ? toMd(r) : JSON.stringify(r, null, 2));
}

// ---------------------------------------------------------------- 인자
// argv: ["--query", "홍길동", "--md", "--set", "a=b", ...] → { _: [], set: {}, query, md, ... }
const FLAGS = new Set(["raw", "md", "exact", "all", "case", "takeover"]);
export function parseArgv(argv) {
  const out = { _: [], set: {} };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith("--")) { out._.push(t); continue; }
    const k = t.slice(2);
    if (FLAGS.has(k)) { out[k] = true; continue; }
    if (i + 1 >= argv.length) throw new ColawError("COLAW_BAD_ARG", `--${k} 값이 없다`);
    const v = argv[++i];
    if (k === "set") {
      const j = v.indexOf("=");
      if (j < 1) throw new ColawError("COLAW_BAD_ARG", "--set 은 이름=값");
      out.set[v.slice(0, j)] = v.slice(j + 1);
    } else out[k] = v;
  }
  return out;
}

// 도구 공통 진입점. 오류는 code·message JSON 한 줄로 내고, 런처가 code 로 종료코드를 정한다.
export async function run(args, fn, { openOpts, noOpen = false } = {}) {
  try {
    const ctx = noOpen ? {} : await open({ takeover: !!args.takeover, ...(openOpts || {}) });
    const result = await fn(ctx);
    output(result, args);
  } catch (e) {
    const code = e instanceof ColawError ? e.code : "COLAW_ERROR";
    // ColawError 메시지는 도구가 고정 문구로 만든다. 그 밖의 예외는 이름만 낸다(입력값이 메시지에 섞일 수 있다).
    const message = e instanceof ColawError ? e.message : `${e?.name || "Error"}: ${String(e?.message || e).slice(0, 300)}`;
    console.log(JSON.stringify({ error: code, message: mask(message) }, null, 2));
    throw new Error(code);
  }
}
