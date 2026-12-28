// colaw accounting — 회계 목록. --kind tax(세금계산서)|cash(현금영수증)|receipt(영수증)
//   --from/--to 기간(코로 기본: tax·cash 최근 3개월, receipt 작년~올해) --query 검색어 --page --size --exact(마지막 페이지까지 세어 총건수)
const KIND = {
  tax: { path: "/taxManage/taxMainList", from: "datefrom", to: "dateto", q: "searchword" },
  cash: { path: "/cashManage/cashMainList", from: "datefrom", to: "dateto", q: "searchword" },
  receipt: { path: "/receiptManage/receiptMainList", from: "from", to: "to", q: "searchword" },
};
export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const k = KIND[ARGS.kind || ARGS._?.[0]];
  if (!k) throw new C.ColawError("COLAW_BAD_ARG", "--kind tax|cash|receipt 가 필요하다");
  const set = { ...(ARGS.set || {}) };
  if (ARGS.from) set[k.from] = ARGS.from;
  if (ARGS.to) set[k.to] = ARGS.to;
  if (ARGS.query) set[k.q] = ARGS.query;
  const d = await C.list(ctx, k.path, { set, page: Number(ARGS.page || 1), size: ARGS.size });
  const rows = d.rows.map(({ _ids, ...r }) => { delete r["복사후생성"]; return { ...r, _ids }; });
  const total = ARGS.exact ? await C.exactTotal(ctx, k.path, d) : null;
  return { title: d.title, head: d.head, kind: ARGS.kind, page: d.page, lastPage: d.lastPage, pageSize: d.pageSize, total, conditions: set, rows,
    note: total == null ? "총건수는 --exact 로 센다(호출 1회 추가)." : undefined };
});
