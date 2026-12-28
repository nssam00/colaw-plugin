// colaw expense-list — 빠른비용내역(사건 없이 만든 단독 비용내역서) 목록.
//   --query 검색어 --by 의뢰인|상대방|사건명 --from/--to 작성일 --page --size
export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const set = { ...(ARGS.set || {}) };
  if (ARGS.query) { set.searchword = ARGS.query; if (!ARGS.from) set.datefrom = "2000-01-01"; }
  if (ARGS.by) set.searchnameoption = ARGS.by;
  if (ARGS.from) set.datefrom = ARGS.from;
  if (ARGS.to) set.dateto = ARGS.to;
  const d = await C.list(ctx, "/caseManage/quickExpenseMainList", { set, page: Number(ARGS.page || 1), size: ARGS.size });
  const rows = d.rows.map(({ _ids, ...r }) => { delete r["사건등록"]; delete r.log; return { ...r, _ids: { casebasicsseq: _ids?.casebasicsseq, diaryyear: _ids?.diaryyear } }; });
  const exact = await C.exactTotal(ctx, "/caseManage/quickExpenseMainList", d).catch(() => null);
  return { title: d.title, head: d.head, total: d.total ?? exact, page: d.page, lastPage: d.lastPage, pageSize: d.pageSize, conditions: set, rows,
    next: "내역: colaw expense --seq <casebasicsseq> --year <diaryyear>" };
});
