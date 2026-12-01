// colaw case-detail — 사건 상세. --seq casebasicsseq --year diaryyear
//   --tabs info,expense,limitday,account (기본 info,expense,limitday). 탭마다 호출 1회(3~6초 간격).
export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const seq = String(ARGS.seq || ""), year = String(ARGS.year || "");
  if (!(Number(seq) > 0) || !(Number(year) > 0)) throw new C.ColawError("COLAW_BAD_ARG", "--seq 와 --year 가 필요하다(case-search 결과의 _ids)");
  const tabs = String(ARGS.tabs || "info,expense,limitday").split(",").map((s) => s.trim());
  const form = (tabname) => ({ casebasicsseq: seq, diaryyear: year, tabname, division: "case" });
  const out = { casebasicsseq: seq, diaryyear: year };
  for (const tab of tabs) {
    if (tab === "info") {
      const r = await C.request(ctx, "/caseManage/popupCaseInfo", { form: form("caseinfo") });
      const f = await C.extract(ctx, r.body, { kind: "fields", exclude: "^(popup|my|auction|sms|marker|receiver|send_|calllocation|call_location|tableseq|caseworkmenual|same_|add_)" });
      out.info = C.groupFields(f.fields, ["caseworkmenual"]);
    } else if (tab === "expense") {
      const r = await C.request(ctx, "/caseManage/popupExpenseView", { form: form("expense") });
      out.expense = await C.extract(ctx, r.body, { kind: "expense" });
      delete out.expense.title; out.expense.basis = C.groupFields(out.expense.basis);
      out.expense.note = "금액 판단은 페리티아 calculate 가 기준. 코로 값은 사무소가 입력·계산한 값이다.";
    } else if (tab === "limitday") {
      const r = await C.request(ctx, "/caseManage/popupCaseLimitDayList", { form: form("limitday") });
      out.limitday = (await C.extract(ctx, r.body, { kind: "tables", tables: ["table#case-limit-day-info-table", "table#table_court_linkage", "table#table_add_linkage"] })).tables;
    } else if (tab === "account") {
      const r = await C.request(ctx, "/caseManage/popupCaseAccountList", { form: form("caseaccount") });
      out.account = (await C.extract(ctx, r.body, { kind: "tables", tables: ["table#table-outcome-list", "table#table-income-list"] })).tables;
      const f = (await C.extract(ctx, r.body, { kind: "fields", exclude: "List\\[|chkbox|^(popup|my|auction|sms)" })).fields;
      out.account.summary = Object.assign({}, ...Object.values(f));
    } else throw new C.ColawError("COLAW_BAD_ARG", "알 수 없는 탭: " + tab);
  }
  return out;
});
