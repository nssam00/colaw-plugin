// colaw expense — 저장된 비용내역서(공과금·보수액·부가세·합계) 읽기. 계산 버튼·저장은 누르지 않는다.
//   --seq casebasicsseq --year diaryyear [--case] (사건 비용내역서면 --case, 기본은 빠른비용)
export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const seq = String(ARGS.seq || ""), year = String(ARGS.year || "");
  if (!(Number(seq) > 0) || !(Number(year) > 0)) throw new C.ColawError("COLAW_BAD_ARG", "--seq 와 --year 가 필요하다(expense-list 결과의 _ids)");
  const r = await C.request(ctx, "/caseManage/popupExpenseView", { form: { casebasicsseq: seq, diaryyear: year, tabname: "expense", division: ARGS.case ? "case" : "single" } });
  const e = await C.extract(ctx, r.body, { kind: "expense" });
  return { casebasicsseq: seq, diaryyear: year, division: ARGS.case ? "case" : "single", items: e.items, totals: e.totals, basis: C.groupFields(e.basis),
    note: "금액 판단은 페리티아 calculate 가 기준. 코로 값은 사무소가 입력·계산한 참고값이다." };
});
