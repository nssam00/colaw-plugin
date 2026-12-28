// Check colaw ego-browser session and active office without auto-login.
import { output } from "../lib/errors.mjs";
import { openColaw } from "../lib/ui.mjs";

export default async function sessionTool(args) {
  const { task, session } = await openColaw({ takeover: Boolean(args.takeover) });
  output(
    {
      status: "ok",
      spaceId: task.spaceId,
      alive: session.alive,
      office: session.office,
      officeId: session.officeId,
      user: session.user,
      duty: session.duty,
    },
    args,
  );
}
