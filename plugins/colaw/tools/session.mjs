// colaw session — 로그인 여부·사용자·권한·사무소·요금제·메뉴별 건수(사건·고객·빠른비용·회생·파산)
const GUBUN = { 0: "년회원", 1: "자동이체", 2: "무료체험", 3: "일반회원", 4: "무료회원", 5: "월결제", 7: "휴면회원", 8: "잘못가입회원", 9: "탈퇴회원", 10: "그룹회원", 11: "유료회원" };
export default (C, ARGS) => C.run(ARGS, async (ctx) => {
  const s = await C.loginStatus(ctx);
  if (!s.alive) throw new C.ColawError("COLAW_SESSION_LOST", "로그인 상태가 아니다. 조회 도구는 로그인하지 않는다. 사용자에게 알리고, 사용자가 원하면 colaw login 을 쓴다.");
  const res = await C.request(ctx, "/mainManage/ajaxMainQuickMenuCounts", { json: {} });
  const c = JSON.parse(res.body).mainQuickMenuCount || {};
  return {
    session: "ok", spaceId: ctx.task.spaceId, checkedAt: new Date().toISOString(),
    user: s.user, duty: s.duty || undefined, grade: Number(s.grade) === 1 ? "고급관리자" : "일반사용자",
    office: s.office, plan: GUBUN[s.gubun] ?? String(s.gubun ?? ""), endDate: s.endDate,
    members: s.members, point: s.point, credit: s.credit,
    counts: { 사건: c.casecount, 고객: c.clientcount, 빠른비용: c.quickexpensecount, 개인회생: c.rescurcount, 개인파산: c.bankruptcount },
  };
});
