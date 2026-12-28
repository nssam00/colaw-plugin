// colaw client-search — 고객목록 검색. --query 검색어 --by 의뢰인(상호)|대표자|담당자|임원명|주소|전화|상호변경이력
//   --page N --size N, 그 밖의 조건은 --set 이름=값
export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const set = { ...(ARGS.set || {}) };
  if (ARGS.query) set.searchword = ARGS.query;
  if (ARGS.by) set.searchgubun = ARGS.by;
  const d = await C.list(ctx, "/clientManage/clientMainList", { set, page: Number(ARGS.page || 1), size: ARGS.size });
  const rows = d.rows.map(({ _ids, ...r }) => { delete r["연계작업"]; delete r["이력"]; return { ...r, _ids: { clientseq: _ids?.clientseq, ref: _ids?.ref, reforder: _ids?.reforder } }; });
  return { title: d.title, head: d.head, total: d.total, page: d.page, lastPage: d.lastPage, pageSize: d.pageSize, conditions: set, rows,
    next: "상세: colaw client-detail --seq <clientseq> [--ref <ref> --reforder <reforder>]" };
});
