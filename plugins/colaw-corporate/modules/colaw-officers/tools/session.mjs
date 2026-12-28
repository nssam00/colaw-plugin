// Check live colaw.co.kr session status (no auto-login).
import { output } from "../lib/errors.mjs";
import { openColaw } from "../lib/ui.mjs";

export default async function session(args) {
  const { task, session: sess } = await openColaw({ takeover: Boolean(args.takeover) });
  output(
    {
      status: "ok",
      alive: sess.alive,
      spaceId: task.spaceId,
      user: sess.user,
      duty: sess.duty,
      office: sess.office,
      companyCode: sess.companyCode,
    },
    args,
  );
}
