// colaw call — 조회용 내부 호출 브리지. 로그인된 탭에서 같은 세션으로 경로를 부르고 결과를 마스킹해 돌려준다.
//   colaw call <경로> [--json '{...}' | --form 'a=1&b=2'] [--method GET|POST] [--as json|text|list|fields|tables] [--tables 'table#id,...']
//   저장·삭제·전송·발급·결제 성격의 경로(이름에 save/insert/update/delete/send/regist/issu/pay 등)는 가드가 거부한다.
export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const p = ARGS._?.[0] || ARGS.path;
  const opts = { method: ARGS.method };
  if (ARGS.json) opts.json = JSON.parse(ARGS.json);
  if (ARGS.form) opts.form = ARGS.form;
  const r = await C.request(ctx, p, opts);
  const as = ARGS.as || (/^\s*[\[{]/.test(r.body) ? "json" : "text");
  if (as === "json") return { path: p, status: r.status, data: JSON.parse(r.body) };
  if (as === "list") return { path: p, status: r.status, ...(await C.extract(ctx, r.body, { kind: "list" })) };
  if (as === "fields") { const f = await C.extract(ctx, r.body, { kind: "fields" }); return { path: p, status: r.status, title: f.title, fields: C.groupFields(f.fields) }; }
  if (as === "tables") return { path: p, status: r.status, ...(await C.extract(ctx, r.body, { kind: "tables", tables: String(ARGS.tables || "table").split(",") })) };
  return { path: p, status: r.status, ...(await C.extract(ctx, r.body, { kind: "text", limit: Number(ARGS.limit || 20000) })) };
});
