// colaw case-search — 사건목록 검색. --query 검색어 --by 의뢰인|상대방|사건명|사건일지번호|의뢰담당자|진행담당자
//   --from/--to 일자(기본: 코로 기본값 최근 1년, 검색어만 주면 2000-01-01부터) --status 진행상태 --category 대분류
//   --page N --size 10~50, 그 밖의 조건은 --set 이름=값
export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const set = { ...(ARGS.set || {}) };
  if (ARGS.query) { set.fquery = ARGS.query; if (!ARGS.from) set.datefrom = "2000-01-01"; }
  if (ARGS.by) set.searchnameoption = ARGS.by;
  if (ARGS.from) set.datefrom = ARGS.from;
  if (ARGS.to) set.dateto = ARGS.to;
  if (ARGS.status) set.progressstatusfilter = ARGS.status;
  if (ARGS.category) set.firstcategory = ARGS.category;
  if (ARGS.mandatary) set.mandatary = ARGS.mandatary;
  const d = await C.list(ctx, "/caseManage/caseMainList", { set, page: Number(ARGS.page || 1), size: ARGS.size });
  const rows = d.rows.map(({ _ids, ...r }) => {
    delete r["인쇄/요약/업로드"]; delete r["파일"]; delete r["비용/영수증/TAX/사건부"];
    return { ...r, _ids: { casebasicsseq: _ids?.casebasicsseq, diaryyear: _ids?.diaryyear } };
  });
  return { title: d.title, head: d.head, total: d.total, page: d.page, lastPage: d.lastPage, pageSize: d.pageSize, conditions: set, rows,
    next: "상세: colaw case-detail --seq <casebasicsseq> --year <diaryyear>" };
});
