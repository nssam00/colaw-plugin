// colaw client-detail — 고객정보 탭. --seq clientseq [--ref ref(기본 seq)] [--reforder 0]
export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const seq = String(ARGS.seq || "");
  if (!(Number(seq) > 0)) throw new C.ColawError("COLAW_BAD_ARG", "--seq 가 필요하다(client-search 결과의 _ids.clientseq)");
  const r = await C.request(ctx, "/clientManage/clientInfo", { form: {
    casebasicsseq: "0", diaryyear: "0", clientseq: "0", client_seq: seq, client_ref: String(ARGS.ref || seq), client_reforder: String(ARGS.reforder || "0"), tabname: "caseinfo", division: "client" } });
  const f = await C.extract(ctx, r.body, { kind: "fields", exclude: "^(popup|my|auction|sms|marker|receiver|all_log|calllocation|call_location)" });
  return { clientseq: seq, client: C.groupFields(f.fields) };
});
