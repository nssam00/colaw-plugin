// colaw close — colaw ego space 를 닫는다(탭 정리). 세션 쿠키는 ego 프로필에 남는다.
export default (C, ARGS) => C.run(ARGS, async () => {
  const entry = (await globalThis.listTaskSpaces()).find((s) => s.name === C.SPACE_NAME);
  if (!entry) return { closed: false, reason: "no colaw space" };
  if (entry.ownership === "agentDelegatedToUser" && !ARGS.takeover) return { closed: false, reason: "사용자가 쓰는 중", spaceId: entry.id };
  const task = entry.ownership === "user" ? await globalThis.claimTaskSpace(entry.id)
    : entry.ownership === "agentDelegatedToUser" ? await globalThis.takeOverTaskSpace(entry.id) : await globalThis.taskSpace(entry.id);
  await task.finish({ keep: [] });
  return { closed: true, spaceId: entry.id };
}, { noOpen: true });
