// colaw config — 비밀값이 아닌 설정. --account <아이디> --profile <ego 프로필 id>(새 space 를 만들 때만 적용)
export default (C, ARGS) => C.run(ARGS, async () => {
  const patch = {};
  if (ARGS.account !== undefined) {
    if (!/^[A-Za-z0-9][\w.@+-]{0,63}$/.test(ARGS.account)) throw new C.ColawError("COLAW_BAD_ARG", "--account 는 영문·숫자·_.@+- 64자 이내");
    patch.account = ARGS.account;
  }
  if (ARGS.profile !== undefined) patch.profileId = ARGS.profile;
  const cfg = Object.keys(patch).length ? await C.writeConfig(patch) : await C.readConfig();
  return { file: C.CONFIG_FILE, ...cfg };
}, { noOpen: true });
